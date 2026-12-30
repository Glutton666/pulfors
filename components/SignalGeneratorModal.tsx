import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  TextInput,
  PanResponder,
  ScrollView,
  KeyboardAvoidingView,
  FlatList,
  useWindowDimensions,
} from "react-native";
import { AnimatedModal } from "@/components/AnimatedModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@/lib/profile-storage";
import { logger } from "@/lib/logger";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import {
  AudioModule,
  createAudioPlayer,
  type AudioPlayer,
} from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import { safePlay } from "@/lib/audio-utils";
import { ensurePermission } from "@/lib/permissions";
import { createNativeMicrophone, NativeMicrophoneUnavailableError } from "@/lib/signal-native-microphone";
import { captureBreadcrumb } from "@/lib/error-tracking";
import Colors from "@/constants/colors";
import { Radius, FontSize, Spacing } from "@/constants/tokens";
import { useTheme } from "@/contexts/ThemeContext";
import { onAccentColor } from "@/lib/color-contrast";
import { useScale } from "@/lib/scale";
import type { ScaleValues } from "@/lib/scale";
import {
  WaveType,
  SignalGeneratorEngine,
  generateToneBase64,
} from "@/lib/signal-generator-engine";
import { TUNING_DATA } from "@/lib/tuning-data";
import { SIGNAL_SENSITIVITY_KEY, parseSignalSensitivity, signalGateRms } from "@/lib/signal-noise-gate";
import { createDominantTuner } from "@/lib/signal-dominant-tuner";
import { createDrumLugDiscovery, createDrumLugMeasurement, type LugReading, type LugReferenceCandidate } from "@/lib/drum-lug-measurement";
import { openWebLugPcmInput, type WebLugPcmInput } from "@/lib/web-lug-pcm-input";
import {
  NOTE_NAMES,
  realFFT,
  frequencyToNote,
  noteToFreq,
} from "@/lib/signal-analysis";
import {
  ANALYSIS_BUCKET_MS,
  analyzePcmFrame,
  analyzeSpectrumFrame,
  buildAnalysisSummary,
  encodePcm16WavBase64,
  type AnalysisFrame,
  type AnalysisSummary,
} from "@/lib/signal-analysis-session";
import { useLanguage } from "@/contexts/LanguageContext";
import { TunerPanel } from "@/components/signal-generator/TunerPanel";
import { LugComparison, LugReferenceCandidates } from "@/components/signal-generator/LugTuningReadout";
import { SensitivityControl } from "@/components/signal-generator/SensitivityControl";
import { CustomTuningSetsPanel } from "@/components/signal-generator/CustomTuningSetsPanel";

const WAVE_CONFIGS: { type: WaveType; key: "sine" | "square" | "triangle" | "saw"; icon: string }[] = [
  { type: "sine", key: "sine", icon: "sine-wave" },
  { type: "square", key: "square", icon: "square-wave" },
  { type: "triangle", key: "triangle", icon: "triangle-wave" },
  { type: "sawtooth", key: "saw", icon: "sawtooth-wave" },
];

const OCTAVES = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const PICKER_ITEM_H = 36;
const PICKER_VISIBLE = 3;
const PICKER_H = PICKER_ITEM_H * PICKER_VISIBLE;


const DEFAULT_KNOB_SIZE = 165;
const KNOB_STROKE = 5;
const ARC_START = 135;
const ARC_END = 405;
const ARC_RANGE = ARC_END - ARC_START;

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const VOLUME_LINEAR = 0.3;

type AnalysisPhase = "idle" | "recording" | "processing" | "results" | "tooShort";

interface AnalysisCapture {
  sampleRate: number;
  startedAt: number;
  frames: AnalysisFrame[];
  samples: number[];
  lugDiscovery: ReturnType<typeof createDrumLugDiscovery> | null;
  lugPcmAvailable: boolean;
  drainingLugPcm: boolean;
}

function freqToNorm(freq: number): number {
  const logMin = Math.log10(MIN_FREQ);
  const logMax = Math.log10(MAX_FREQ);
  return (Math.log10(freq) - logMin) / (logMax - logMin);
}

function normToFreq(norm: number): number {
  const logMin = Math.log10(MIN_FREQ);
  const logMax = Math.log10(MAX_FREQ);
  return Math.pow(10, logMin + norm * (logMax - logMin));
}

function polarToXY(angleDeg: number, r: number, cx: number, cy: number) {
  const rad = (angleDeg - 90) * (Math.PI / 180);
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

interface KnobProps {
  value: number;
  onChange: (v: number) => void;
  displayValue: string;
  displayUnit: string;
  accentColor: string;
  accentDim: string;
  onTapCenter?: () => void;
  onLongPress?: () => void;
  noteLabel?: string;
  knobSize?: number;
}

function Knob({ value, onChange, displayValue, displayUnit, accentColor, accentDim, onTapCenter, onLongPress, noteLabel, knobSize = DEFAULT_KNOB_SIZE }: KnobProps) {
  const { colors: C } = useTheme();
  const styles = useMemo(() => make_styles(C), [C]);
  const knobRef = useRef<View>(null);
  const valRef = useRef(value);
  const startValRef = useRef(value);
  const movedRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);
  valRef.current = value;
  const knobRadius = knobSize / 2;
  const indicatorRadius = knobRadius - 14;

  const haptic = useCallback(() => {
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  const panResponder = useMemo(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        movedRef.current = false;
        longPressFiredRef.current = false;
        startValRef.current = valRef.current;
        haptic();
        if (onLongPress) {
          longPressTimerRef.current = setTimeout(() => {
            if (!movedRef.current) {
              longPressFiredRef.current = true;
              onLongPress();
            }
          }, 400);
        }
      },
      onPanResponderMove: (_, gs) => {
        if (Math.abs(gs.dy) > 3) {
          movedRef.current = true;
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
        }
        const sensitivity = 0.0004;
        const delta = -gs.dy * sensitivity;
        const next = Math.max(0, Math.min(1, startValRef.current + delta));
        if (Math.abs(next - valRef.current) > 0.001) {
          onChange(next);
        }
      },
      onPanResponderRelease: () => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        if (!movedRef.current && !longPressFiredRef.current && onTapCenter) {
          onTapCenter();
        }
      },
    }), [onChange, haptic, onTapCenter, onLongPress]);

  const angle = ARC_START + value * ARC_RANGE;
  const indicator = polarToXY(angle, indicatorRadius, knobRadius, knobRadius);
  const dotR = Math.max(8, knobSize * 0.042);
  const valueFontSize = Math.max(18, knobSize * 0.17);
  const unitFontSize = Math.max(10, knobSize * 0.085);

  return (
    <View style={styles.knobContainer}>
      <View
        ref={knobRef}
        {...panResponder.panHandlers}
        style={[styles.knobOuter, { width: knobSize, height: knobSize }]}
      >
        <View style={[styles.knobBg, { width: knobSize, height: knobSize, borderRadius: knobRadius, borderColor: accentDim }]}>
          <View style={[styles.knobIndicatorDot, { backgroundColor: accentColor, width: dotR * 2, height: dotR * 2, borderRadius: dotR, left: indicator.x - dotR, top: indicator.y - dotR }]} />
        </View>
        <Pressable style={styles.knobCenter} onPress={onTapCenter}>
          <Text style={[styles.knobValue, { color: accentColor, fontSize: valueFontSize }]}>{displayValue}</Text>
          <Text style={[styles.knobUnit, { fontSize: unitFontSize }]}>{displayUnit}</Text>
          {noteLabel ? <Text style={[styles.knobNoteLabel, { color: accentColor }]}>{noteLabel}</Text> : null}
        </Pressable>
      </View>
    </View>
  );
}

function formatHz(freq: number): string {
  if (freq >= 10000) return (freq / 1000).toFixed(1) + "k";
  if (freq >= 1000) return (freq / 1000).toFixed(2) + "k";
  if (freq >= 100) return Math.round(freq).toString();
  return freq.toFixed(1);
}

function PickerColumn<T extends string | number>({
  data,
  selected,
  onSelect,
  accentColor,
  accentDim,
  renderLabel,
}: {
  data: T[];
  selected: T;
  onSelect: (item: T) => void;
  accentColor: string;
  accentDim: string;
  renderLabel?: (item: T) => string;
}) {
  const { colors: C } = useTheme();
  const pickerStyles = make_pickerStyles(C);
  const flatListRef = useRef<FlatList<T>>(null);
  const scrollingRef = useRef(false);
  const programmaticRef = useRef(false);
  const selectedIdx = data.indexOf(selected);

  useEffect(() => {
    if (!scrollingRef.current && selectedIdx >= 0) {
      programmaticRef.current = true;
      setTimeout(() => {
        flatListRef.current?.scrollToOffset({
          offset: selectedIdx * PICKER_ITEM_H,
          animated: true,
        });
        setTimeout(() => { programmaticRef.current = false; }, 300);
      }, 50);
    }
  }, [selectedIdx]);

  const onMomentumEnd = useCallback(
    (e: any) => {
      if (programmaticRef.current) {
        scrollingRef.current = false;
        return;
      }
      const y = e.nativeEvent.contentOffset.y;
      const idx = Math.round(y / PICKER_ITEM_H);
      const clamped = Math.max(0, Math.min(data.length - 1, idx));
      if (data[clamped] !== selected) {
        onSelect(data[clamped]);
        if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      scrollingRef.current = false;
    },
    [data, selected, onSelect]
  );

  const getItemLayout = useCallback(
    (_: any, index: number) => ({
      length: PICKER_ITEM_H,
      offset: PICKER_ITEM_H * index,
      index,
    }),
    []
  );

  return (
    <View style={[pickerStyles.column, { height: PICKER_H }]}>
      <View style={[pickerStyles.highlight, { backgroundColor: accentDim, borderColor: accentColor }]} />
      <FlatList
        ref={flatListRef}
        data={data}
        keyExtractor={(item) => String(item)}
        showsVerticalScrollIndicator={false}
        snapToInterval={PICKER_ITEM_H}
        decelerationRate="fast"
        onScrollBeginDrag={() => { scrollingRef.current = true; }}
        onMomentumScrollEnd={onMomentumEnd}
        onScrollEndDrag={(e) => {
          if (Platform.OS === "web") onMomentumEnd(e);
        }}
        getItemLayout={getItemLayout}
        contentContainerStyle={{ paddingVertical: PICKER_ITEM_H }}
        renderItem={({ item }) => {
          const isSelected = item === selected;
          return (
            <Pressable
              onPress={() => { onSelect(item); if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
              style={pickerStyles.item}
            >
              <Text
                style={[
                  pickerStyles.itemText,
                  isSelected && { color: accentColor, fontFamily: "SpaceGrotesk_700Bold" },
                ]}
              >
                {renderLabel ? renderLabel(item) : String(item)}
              </Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const make_pickerStyles = (C: typeof Colors) => StyleSheet.create({
  column: {
    width: 90,
    overflow: "hidden",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
  },
  highlight: {
    position: "absolute",
    top: PICKER_ITEM_H,
    left: 0,
    right: 0,
    height: PICKER_ITEM_H,
    borderRadius: Radius.md,
    borderWidth: 1,
    zIndex: 1,
    pointerEvents: "none",
  },
  item: {
    height: PICKER_ITEM_H,
    alignItems: "center",
    justifyContent: "center",
  },
  itemText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: 16,
    color: C.textTertiary,
  },
});

const _TG_LOG_MIN_HZ = 30;
const _TG_LOG_MAX_HZ = 1000;
const _TG_LOG_MIN = Math.log10(_TG_LOG_MIN_HZ);
const _TG_LOG_RANGE = Math.log10(_TG_LOG_MAX_HZ) - _TG_LOG_MIN;
function freqToBarPos(freq: number): number {
  return (Math.log10(Math.max(freq, _TG_LOG_MIN_HZ)) - _TG_LOG_MIN) / _TG_LOG_RANGE;
}
const CAT_COLORS: Record<string, string> = {
  guitar: "#FF7043",
  ukulele: "#26C6DA",
  orchestra: "#5C6BC0",
  western_other: "#66BB6A",
  asian_traditional: "#FFA726",
  percussion: "#AB47BC",
};
const RULER_TICKS: { hz: number; label: string }[] = [
  { hz: 30, label: "30" },
  { hz: 100, label: "100" },
  { hz: 300, label: "300" },
  { hz: 1000, label: "1k" },
];

interface TuningGuideModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectFreq: (freq: number) => void;
  lang: "ko" | "en";
  accentColor: string;
  accentDim: string;
  onRequestCapture?: (label: string, onCaptured: (frequency: number) => Promise<void>) => void;
}

export function TuningGuideModal({ visible, onClose, onSelectFreq, lang, accentColor, accentDim, onRequestCapture }: TuningGuideModalProps) {
  const { colors: C } = useTheme();
  const insets = useSafeAreaInsets();
  const S = useScale();
  const tgStyles = make_tgStyles(C);
  const [tgNote, setTgNote] = useState("A");
  const [tgOctave, setTgOctave] = useState(4);
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [expandedInstrument, setExpandedInstrument] = useState<string | null>(null);
  const [showCustomSets, setShowCustomSets] = useState(!!onRequestCapture);
  const { t } = useLanguage();

  const handleClose = useCallback(() => {
    setExpandedCategory(null);
    setExpandedInstrument(null);
    onClose();
  }, [onClose]);

  const pickerFreq = noteToFreq(tgNote, tgOctave);

  return (
    <AnimatedModal visible={visible} onRequestClose={handleClose} statusBarTranslucent>
      <View testID="tuning-guide-screen" style={[tgStyles.overlay, { backgroundColor: C.background, paddingTop: Math.max(insets.top, Platform.OS === "web" ? 67 : Spacing.md), paddingBottom: Math.max(insets.bottom, Platform.OS === "web" ? 34 : Spacing.md) }]}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={0}
          style={tgStyles.keyboardAvoiding}
        >
        <View
          testID="tuning-guide-card"
          style={[tgStyles.card, { width: "100%", maxWidth: 900, height: "100%", maxHeight: "100%", borderRadius: 0, borderWidth: 0, backgroundColor: C.background }]}
        >
          {/* Header */}
          <View style={tgStyles.header}>
            <MaterialCommunityIcons name="music-note-outline" size={S.ms(18, 0.4)} color={accentColor} />
            <Text style={[tgStyles.title, { color: accentColor }]}>{t("signalGenerator", "tuningGuide")}</Text>
            <Pressable
              onPress={handleClose}
              hitSlop={12}
              style={tgStyles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={t("signalGenerator", "close")}
              accessibilityHint={t("signalGenerator", "closeHint")}
            >
              <Ionicons name="close" size={S.ms(18, 0.4)} color={C.textSecondary} />
            </Pressable>
          </View>
          {/* Note / Octave picker */}
          {!showCustomSets && <>
          <View style={tgStyles.noteSection}>
            <View style={tgStyles.notePickerRow}>
              <PickerColumn
                data={NOTE_NAMES}
                selected={tgNote}
                onSelect={setTgNote}
                accentColor={accentColor}
                accentDim={accentDim}
              />
              <PickerColumn
                data={OCTAVES}
                selected={tgOctave}
                onSelect={setTgOctave}
                accentColor={accentColor}
                accentDim={accentDim}
              />
            </View>
            <Pressable
              onPress={() => {
                if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                onSelectFreq(pickerFreq);
              }}
              style={[tgStyles.setTargetBtn, { backgroundColor: accentColor }]}
            >
              <Text style={[tgStyles.setTargetBtnText, { color: onAccentColor(accentColor) }]}>{t("signalGenerator", "setTargetNote")}</Text>
              <Text style={[tgStyles.setTargetFreq, { color: onAccentColor(accentColor), opacity: 0.75 }]}>{pickerFreq} Hz</Text>
            </Pressable>
          </View>
          <View style={tgStyles.divider} />
          <Text style={tgStyles.hint}>{t("signalGenerator", "tapToSet")}</Text>
          </>}
          {onRequestCapture && <View style={{ flexDirection: "row", gap: Spacing.sm, marginBottom: Spacing.xs }}>
            <Pressable testID="tuning-guide-custom-tab" accessibilityRole="button" onPress={() => setShowCustomSets(true)}
              style={{ flex: 1, minHeight: 38, justifyContent: "center", alignItems: "center", borderRadius: 9, backgroundColor: showCustomSets ? accentDim : C.surfaceLight }}>
              <Text style={{ color: showCustomSets ? accentColor : C.textSecondary, fontSize: FontSize.caption, fontWeight: "600" }}>
                {lang === "ko" ? "내 튜닝 세트" : "My tuning sets"}
              </Text>
            </Pressable>
            <Pressable testID="tuning-guide-builtins-tab" accessibilityRole="button" onPress={() => setShowCustomSets(false)}
              style={{ flex: 1, minHeight: 38, justifyContent: "center", alignItems: "center", borderRadius: 9, backgroundColor: !showCustomSets ? accentDim : C.surfaceLight }}>
              <Text style={{ color: !showCustomSets ? accentColor : C.textSecondary, fontSize: FontSize.caption, fontWeight: "600" }}>
                {lang === "ko" ? "기본 악기" : "Built-in guide"}
              </Text>
            </Pressable>
          </View>}
          {onRequestCapture && showCustomSets ? <View style={{ flex: 1, minHeight: 0 }}>
            <CustomTuningSetsPanel visible={visible} lang={lang} onSelectFreq={onSelectFreq} onRequestCapture={onRequestCapture} />
          </View> : <ScrollView
            style={tgStyles.scrollBody}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {TUNING_DATA.map((cat) => (
              <View key={cat.id}>
                <Pressable
                  onPress={() => {
                    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setExpandedCategory(expandedCategory === cat.id ? null : cat.id);
                    setExpandedInstrument(null);
                  }}
                  style={[tgStyles.categoryRow, expandedCategory === cat.id && { backgroundColor: accentDim }]}
                >
                  <View style={[tgStyles.catDot, { backgroundColor: CAT_COLORS[cat.id] ?? accentColor }]} />
                  <MaterialCommunityIcons
                    name={cat.icon}
                    size={S.ms(16, 0.4)}
                    color={expandedCategory === cat.id ? accentColor : C.textSecondary}
                  />
                  <Text style={[tgStyles.categoryText, expandedCategory === cat.id && { color: accentColor }]}>
                    {cat.name[lang]}
                  </Text>
                  <Ionicons
                    name={expandedCategory === cat.id ? "chevron-up" : "chevron-forward"}
                    size={S.ms(14, 0.4)}
                    color={C.textTertiary}
                  />
                </Pressable>

                {expandedCategory === cat.id && cat.instruments.map((inst) => (
                  <View key={inst.id}>
                    <Pressable
                      onPress={() => {
                        if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        setExpandedInstrument(expandedInstrument === inst.id ? null : inst.id);
                      }}
                      style={[tgStyles.instrumentRow, expandedInstrument === inst.id && { backgroundColor: C.overlay05 }]}
                    >
                      <Text style={[tgStyles.instrumentText, expandedInstrument === inst.id && { color: accentColor }]}>
                        {inst.name[lang]}
                      </Text>
                      <Ionicons
                        name={expandedInstrument === inst.id ? "chevron-down" : "chevron-forward"}
                        size={S.ms(12, 0.4)}
                        color={C.textTertiary}
                      />
                    </Pressable>

                    {expandedInstrument === inst.id && (
                      <View style={tgStyles.stringList}>
                        {inst.strings.map((s, i) => (
                          <Pressable
                            key={`${inst.id}-${i}`}
                            onPress={() => {
                              if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                              onSelectFreq(s.freq);
                            }}
                            hitSlop={8}
                            style={({ pressed }) => [
                              tgStyles.stringRow,
                              pressed && { backgroundColor: accentDim },
                            ]}
                          >
                            <Text style={[tgStyles.stringNote, { color: accentColor }]}>
                              {s.note}{s.octave}
                            </Text>
                            <Text style={tgStyles.stringLabel}>
                              {s.label[lang]}
                            </Text>
                            <Text style={tgStyles.stringFreq}>
                              {s.freq} Hz
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>}
        </View>
        </KeyboardAvoidingView>
      </View>
    </AnimatedModal>
  );
}

const make_tgStyles = (C: typeof Colors) => StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  keyboardAvoiding: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    width: "100%",
    maxWidth: 338,
    maxHeight: "83%",
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: C.border,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  title: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 16,
    color: C.text,
    flex: 1,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: C.surfaceLight,
    alignItems: "center",
    justifyContent: "center",
  },
  noteSection: {
    marginTop: 12,
    alignItems: "center",
    gap: 10,
  },
  notePickerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xxs,
    backgroundColor: C.surfaceLight,
    borderRadius: 12,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    alignSelf: "center",
  },
  setTargetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 10,
    alignSelf: "stretch",
    justifyContent: "center",
  },
  setTargetBtnText: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 14,
    color: "#fff",
  },
  setTargetFreq: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.small,
    color: "rgba(255,255,255,0.75)",
  },
  hint: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.caption,
    color: C.textTertiary,
    marginTop: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  divider: {
    height: 1,
    backgroundColor: C.border,
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  scrollBody: {
    flex: 1,
    minHeight: 0,
  },
  rulerRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  rulerLabel: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: 9,
    color: C.textTertiary,
    textAlign: "center",
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    borderRadius: Radius.md,
    gap: Spacing.xs,
  },
  legendLabel: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.micro,
    color: C.textSecondary,
    width: 66,
    lineHeight: 13,
  },
  legendFreq: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: 9,
    color: C.textTertiary,
    width: 30,
    textAlign: "right",
    lineHeight: 11,
  },
  catDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  categoryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: Radius.md,
  },
  categoryText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: 13,
    color: C.textSecondary,
    flex: 1,
  },
  instrumentRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 7,
    paddingHorizontal: 24,
    borderRadius: Radius.sm,
  },
  instrumentText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.small,
    color: C.textSecondary,
    flex: 1,
  },
  stringList: {
    paddingLeft: 20,
    paddingBottom: Spacing.xs,
  },
  stringRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: Radius.sm,
    gap: Spacing.sm,
  },
  stringNote: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 13,
    color: C.text,
    width: 36,
  },
  stringLabel: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.small,
    color: C.textSecondary,
    flex: 1,
  },
  stringFreq: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.caption,
    color: C.textTertiary,
  },
});

interface SignalGeneratorModalProps {
  visible: boolean;
  onClose: () => void;
  /** 2.5초 14연타 이스터에그를 위해 실제 마이크 토글 전에 호출한다.
   * true를 반환하면 이번 탭은 게임 진입에 사용되므로 마이크 권한 요청을 생략한다. */
  onMicTap?: () => boolean;
  /**
   * 앱 레벨에서 TuningGuideModal을 렌더링하도록 위임. 두 모달이 동시에
   * 활성화되어 입력이 한쪽에 묶이는 'ghost' 상태를 막기 위해 SignalGenerator
   * 내부에서는 TuningGuideModal을 중첩 렌더링하지 않는다. 이 prop은 필수이며,
   * 누락 시 튜닝 가이드 트리거가 무동작이 되는 것을 막기 위해 타입 레벨에서
   * 강제한다.
   */
  onOpenTuningGuide: (currentFreq: number, onSelectFreq: (freq: number) => void) => void;
  captureRequest?: {
    id: number;
    label: string;
    onCapture: (frequency: number) => Promise<void>;
    onCancel: () => void;
  } | null;
}

export function SignalGeneratorModal({ visible, onClose, onMicTap, onOpenTuningGuide, captureRequest }: SignalGeneratorModalProps) {
  const { colors: C } = useTheme();
  const insets = useSafeAreaInsets();
  const pickerStyles = useMemo(() => make_pickerStyles(C), [C]);
  const tgStyles = useMemo(() => make_tgStyles(C), [C]);
  const styles = useMemo(() => make_styles(C), [C]);
  const { t, language: lang } = useLanguage();
  const [sensitivity, setSensitivity] = useState(1);
  const [sensitivityLoading, setSensitivityLoading] = useState(false);
  const [sensitivityLoadError, setSensitivityLoadError] = useState(false);
  const sensitivityRef = useRef(1);
  const sensitivityWriteEpochRef = useRef(0);
  const dominantTunerRef = useRef(createDominantTuner());
  const lugMeasurementRef = useRef(createDrumLugMeasurement());
  const lugReferenceRef = useRef<number | null>(null);
  const lugStartupRef = useRef<object | null>(null);
  const lugInputRef = useRef<WebLugPcmInput | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const analysisPanelYRef = useRef(0);
  const analysisScrollEpochRef = useRef(-1);
  const [lugReference, setLugReference] = useState<number | null>(null);
  const [lugReading, setLugReading] = useState<LugReading>({ kind: "waiting" });
  const [lugCandidates, setLugCandidates] = useState<{ available: boolean; options: LugReferenceCandidate[] } | null>(null);
  const acceptLugPcm = useCallback((samples: Float32Array, sampleRate: number) => {
    const result = lugMeasurementRef.current.push(samples, sampleRate, sensitivityRef.current);
    if (result) setLugReading(result);
  }, []);
  const closeLugInput = useCallback(() => {
    const input = lugInputRef.current;
    lugInputRef.current = null;
    input?.close();
  }, []);
  const updateLugReference = useCallback((hz: number | null) => {
    lugReferenceRef.current = hz;
    lugMeasurementRef.current.setReference(hz);
    setLugReference(hz);
    setLugReading({ kind: "waiting" });
  }, []);
  const [captureSaving, setCaptureSaving] = useState(false);
  const captureSavingRef = useRef(false);
  const [captureError, setCaptureError] = useState(false);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    const epoch = sensitivityWriteEpochRef.current;
    setSensitivityLoading(true);
    setSensitivityLoadError(false);
    AsyncStorage.getItem(SIGNAL_SENSITIVITY_KEY).then((raw) => {
      const value = raw === null ? 1 : parseSignalSensitivity(raw);
      if (value === null) throw new Error("Invalid saved sensitivity");
      if (active && epoch === sensitivityWriteEpochRef.current) {
        sensitivityRef.current = value;
        setSensitivity(value);
        dominantTunerRef.current.reset();
      }
    }).catch(() => { if (active) setSensitivityLoadError(true); })
      .finally(() => { if (active) setSensitivityLoading(false); });
    return () => { active = false; };
  }, [visible]);
  const saveSensitivity = useCallback(async (value: number) => {
    ++sensitivityWriteEpochRef.current;
    await AsyncStorage.setItem(SIGNAL_SENSITIVITY_KEY, value.toFixed(1));
    sensitivityRef.current = value;
    dominantTunerRef.current.reset();
    if (lugReferenceRef.current !== null) {
      lugMeasurementRef.current.resetCapture();
      setLugReading({ kind: "waiting" });
    }
    setSensitivity(value);
    setMicDetectedFreq(null);
    setMicDetectedNote(null);
    setSensitivityLoadError(false);
  }, []);
  const { width: winW, height: winH } = useWindowDimensions();
  const isLandscape = winW > winH;
  const S = useScale();
  const isWeb = Platform.OS === "web";
  const webMaxCard = isWeb && S.isTablet ? Math.min(520, winW * 0.45) : 460;
  const dynamicKnobSize = isLandscape
    ? Math.min(Math.max(120, winH * 0.52), 280)
    : Math.min(Math.max(Math.min(100, winH * 0.22), Math.min(S.minDim, webMaxCard) * 0.42), S.isTablet ? 280 : 240);
  const landscapePadH = isLandscape ? Math.max(12, winW * 0.018) : 0;
  const landscapePadV = isLandscape ? Math.max(10, winH * 0.025) : 0;
  const cardPad = isLandscape ? undefined : Math.max(16, S.ms(20, 0.4));
  const cardGap = isLandscape ? undefined : Math.max(16, S.ms(18, 0.4));
  const [frequency, setFrequency] = useState(440);
  const [waveType, setWaveType] = useState<WaveType>("sine");
  const [isPlaying, setIsPlaying] = useState(false);
  const [editingFreq, setEditingFreq] = useState(false);
  const [freqInput, setFreqInput] = useState("440");
  const freqInputRef = useRef("440");
  const [selectedNote, setSelectedNote] = useState("A");
  const [selectedOctave, setSelectedOctave] = useState(4);
  const preGuideFreqRef = useRef<number | null>(null);
  const [pickerLockFlash, setPickerLockFlash] = useState(false);

  const pickerDrivenRef = useRef(false);

  const handleNoteSelect = useCallback((note: string) => {
    setSelectedNote(note);
    pickerDrivenRef.current = true;
    const octave = noteToFreq(note, selectedOctave) < MIN_FREQ ? 1 : selectedOctave;
    setSelectedOctave(octave);
    const f = noteToFreq(note, octave);
    if (f >= MIN_FREQ && f <= MAX_FREQ) {
      setFrequency(f);
    }
    setTimeout(() => { pickerDrivenRef.current = false; }, 150);
  }, [selectedOctave]);

  const handleOctaveSelect = useCallback((oct: number) => {
    const octave = noteToFreq(selectedNote, oct) < MIN_FREQ ? 1 : oct;
    setSelectedOctave(octave);
    pickerDrivenRef.current = true;
    const f = noteToFreq(selectedNote, octave);
    if (f >= MIN_FREQ && f <= MAX_FREQ) {
      setFrequency(f);
    }
    setTimeout(() => { pickerDrivenRef.current = false; }, 150);
  }, [selectedNote]);

  useEffect(() => {
    if (pickerDrivenRef.current) return;
    const note = frequencyToNote(frequency);
    setSelectedNote(note.name);
    setSelectedOctave(Math.max(0, Math.min(8, note.octave)));
  }, [frequency]);

  const [micListening, setMicListening] = useState(false);
  const [micDetectedFreq, setMicDetectedFreq] = useState<number | null>(null);
  const [micDetectedNote, setMicDetectedNote] = useState<string | null>(null);
  const [micAnalyzed, setMicAnalyzed] = useState(false);
  const [micError, setMicError] = useState<"permission" | "startFailed" | "nativeUnavailable" | null>(null);
  const [micNoInput, setMicNoInput] = useState(false);
  const [analysisPhase, setAnalysisPhase] = useState<AnalysisPhase>("idle");
  const [analysisElapsedMs, setAnalysisElapsedMs] = useState(0);
  const [analysisPositionSec, setAnalysisPositionSec] = useState(0);
  const [analysisDurationSec, setAnalysisDurationSec] = useState(0);
  const [analysisPlaying, setAnalysisPlaying] = useState(false);
  const [analysisSummary, setAnalysisSummary] = useState<AnalysisSummary | null>(null);
  const [analysisAudioUri, setAnalysisAudioUri] = useState<string | null>(null);
  const micDetectedFreqRef = useRef<number | null>(null);
  const micActiveRef = useRef(false);
  const micAudioCtxRef = useRef<any>(null);
  const micAnalyserRef = useRef<any>(null);
  const micSourceRef = useRef<any>(null);
  const micStreamRef = useRef<any>(null);
  const micRafRef = useRef<number | null>(null);
  const spectrumDataRef = useRef<Float32Array | null>(null);
  const spectrumPeakBinRef = useRef<number>(-1);
  const [spectrumTick, setSpectrumTick] = useState(0);
  const nativeMicRef = useRef<ReturnType<typeof createNativeMicrophone> | null>(null);
  const micStartupEpochRef = useRef(0);
  const nativeSampleRateRef = useRef(44100);
  const pcmBufferRef = useRef<number[]>([]);
  const micInputWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const micDataReceivedRef = useRef(false);
  const analysisActiveRef = useRef(false);
  const analysisEpochRef = useRef(0);
  const analysisCaptureRef = useRef<AnalysisCapture | null>(null);
  const analysisRecorderRef = useRef<any>(null);
  const analysisRecorderChunksRef = useRef<Blob[]>([]);
  const analysisRecorderResolveRef = useRef<((blob: Blob | null) => void) | null>(null);
  const analysisPlayerRef = useRef<AudioPlayer | null>(null);
  const analysisAudioUriRef = useRef<string | null>(null);
  const analysisAnalysisTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const analysisPlaybackTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const analysisPlaybackSubscriptionRef = useRef<{ remove: () => void } | null>(null);
  const analysisPlaybackAnchorSecRef = useRef(0);
  const analysisPlaybackStartedAtRef = useRef(0);
  const analysisPlaybackEpochRef = useRef(0);
  const analysisTimelineWidthRef = useRef(1);
  const micToggleDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startMicRef = useRef<() => void>(() => {});

  const engineRef = useRef(new SignalGeneratorEngine());
  const isPlayingRef = useRef(false);
  const playbackEpochRef = useRef(0);
  const referenceHeldRef = useRef(false);
  const nativeSoundRef = useRef<AudioPlayer | null>(null);
  const nativeRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lugPreviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hapticFeedback = useCallback(() => {
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  const stopNativeSound = useCallback(async () => {
    if (nativeSoundRef.current) {
      try { nativeSoundRef.current.pause(); } catch {}
      try { nativeSoundRef.current.remove(); } catch {}
      nativeSoundRef.current = null;
    }
  }, []);

  const disposeAnalysisPlayback = useCallback(() => {
    analysisPlaybackEpochRef.current++;
    if (analysisPlaybackTimerRef.current) {
      clearInterval(analysisPlaybackTimerRef.current);
      analysisPlaybackTimerRef.current = null;
    }
    if (analysisPlaybackSubscriptionRef.current) {
      analysisPlaybackSubscriptionRef.current.remove();
      analysisPlaybackSubscriptionRef.current = null;
    }
    analysisPlaybackAnchorSecRef.current = 0;
    analysisPlaybackStartedAtRef.current = 0;
    setAnalysisPlaying(false);
    if (analysisPlayerRef.current) {
      try { analysisPlayerRef.current.pause(); } catch {}
      try { analysisPlayerRef.current.remove(); } catch {}
      analysisPlayerRef.current = null;
    }
    setAnalysisAudioUri((uri) => {
      if (uri?.startsWith("blob:")) {
        try { URL.revokeObjectURL(uri); } catch {}
      }
      analysisAudioUriRef.current = null;
      return null;
    });
  }, []);

  const stopPlayback = useCallback(() => {
    playbackEpochRef.current++;
    if (lugPreviewTimerRef.current) {
      clearTimeout(lugPreviewTimerRef.current);
      lugPreviewTimerRef.current = null;
    }
    referenceHeldRef.current = false;
    if (nativeRestartTimerRef.current) {
      clearTimeout(nativeRestartTimerRef.current);
      nativeRestartTimerRef.current = null;
    }
    isPlayingRef.current = false;
    if (Platform.OS === "web") {
      engineRef.current.stopWeb();
    } else {
      stopNativeSound();
    }
    setIsPlaying(false);
  }, [stopNativeSound]);

  const startPlayback = useCallback(async (previewHz?: number) => {
    const epoch = ++playbackEpochRef.current;
    const toneFrequency = previewHz ?? frequency;
    isPlayingRef.current = true;
    if (Platform.OS === "web") {
      await engineRef.current.startWeb(toneFrequency, waveType, VOLUME_LINEAR);
    } else {
      try {
        await stopNativeSound();
        if (epoch !== playbackEpochRef.current) return;
        const base64 = generateToneBase64(toneFrequency, waveType, VOLUME_LINEAR);
        const fileUri = (FileSystem.cacheDirectory || FileSystem.documentDirectory || "") + "signal_tone.wav";
        await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: FileSystem.EncodingType.Base64 });
        if (epoch !== playbackEpochRef.current) return;
        const player = createAudioPlayer({ uri: fileUri });
        player.loop = true;
        player.volume = 1.0;
        safePlay(player, "signalGen.tone");
        nativeSoundRef.current = player;
      } catch (e) {
        logger.warn("[SignalGen] native playback error:", e);
      }
    }
    if (epoch === playbackEpochRef.current) {
      // A candidate is an audition, not a new locked target. Keep the target
      // frequency effect from retuning the web preview to the old target.
      if (previewHz === undefined) setIsPlaying(true);
      else lugPreviewTimerRef.current = setTimeout(stopPlayback, 1200);
    }
  }, [frequency, waveType, stopNativeSound, stopPlayback]);

  const startPlaybackRef = useRef(startPlayback);
  useEffect(() => { startPlaybackRef.current = startPlayback; }, [startPlayback]);

  useEffect(() => {
    if (isPlaying && Platform.OS === "web") {
      engineRef.current.updateFrequency(frequency);
    }
  }, [frequency, isPlaying]);

  useEffect(() => {
    if (isPlaying && Platform.OS === "web") {
      engineRef.current.updateWaveType(waveType);
    }
  }, [waveType, isPlaying]);

  useEffect(() => {
    if (!isPlayingRef.current || Platform.OS === "web") return;
    if (nativeRestartTimerRef.current) {
      clearTimeout(nativeRestartTimerRef.current);
      nativeRestartTimerRef.current = null;
    }
    nativeRestartTimerRef.current = setTimeout(() => {
      nativeRestartTimerRef.current = null;
      if (isPlayingRef.current) startPlaybackRef.current();
    }, 80);
    return () => {
      playbackEpochRef.current++;
      analysisEpochRef.current++;
      analysisActiveRef.current = false;
      if (nativeRestartTimerRef.current) {
        clearTimeout(nativeRestartTimerRef.current);
        nativeRestartTimerRef.current = null;
      }
    };
  }, [frequency, waveType]);

  useEffect(() => {
    return () => {
      playbackEpochRef.current++;
      if (lugPreviewTimerRef.current) clearTimeout(lugPreviewTimerRef.current);
      engineRef.current.stopWeb();
      stopNativeSound();
      analysisPlaybackEpochRef.current++;
      micActiveRef.current = false;
      micStartupEpochRef.current++;
      closeLugInput();
      if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
      if (micSourceRef.current) { try { micSourceRef.current.disconnect(); } catch {} micSourceRef.current = null; }
      if (micAudioCtxRef.current) { try { micAudioCtxRef.current.close(); } catch {} micAudioCtxRef.current = null; }
      if (micStreamRef.current) { micStreamRef.current.getTracks().forEach((t: any) => t.stop()); micStreamRef.current = null; }
      nativeMicRef.current?.stop(); nativeMicRef.current = null;
      if (micInputWatchdogRef.current) { clearTimeout(micInputWatchdogRef.current); micInputWatchdogRef.current = null; }
      if (analysisAnalysisTimerRef.current) clearInterval(analysisAnalysisTimerRef.current);
      if (analysisPlaybackTimerRef.current) clearInterval(analysisPlaybackTimerRef.current);
      if (analysisPlaybackSubscriptionRef.current) {
        analysisPlaybackSubscriptionRef.current.remove();
        analysisPlaybackSubscriptionRef.current = null;
      }
      if (analysisRecorderRef.current && analysisRecorderRef.current.state !== "inactive") {
        try { analysisRecorderRef.current.stop(); } catch {}
      }
      if (analysisPlayerRef.current) {
        try { analysisPlayerRef.current.remove(); } catch {}
        analysisPlayerRef.current = null;
      }
      const analysisUri = analysisAudioUriRef.current;
      if (analysisUri?.startsWith("blob:")) {
        try { URL.revokeObjectURL(analysisUri); } catch {}
      }
    };
  // The cleanup deliberately captures only stable refs; the audio URI is
  // released here as well so an unmounted modal cannot retain a Blob URL.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  const stopMic = useCallback(() => {
    micStartupEpochRef.current++;
    micActiveRef.current = false;
    dominantTunerRef.current.reset();
    lugStartupRef.current = null;
    closeLugInput();
    lugMeasurementRef.current.resetCapture();
    setLugReading({ kind: "waiting" });
    setMicListening(false);
    setMicError(null);
    setMicNoInput(false);
    micDataReceivedRef.current = false;
    if (analysisRecorderRef.current && analysisRecorderRef.current.state !== "inactive") {
      try { analysisRecorderRef.current.stop(); } catch {}
    }
    if (micInputWatchdogRef.current) {
      clearTimeout(micInputWatchdogRef.current);
      micInputWatchdogRef.current = null;
    }
    if (Platform.OS === "web") {
      if (micRafRef.current) { cancelAnimationFrame(micRafRef.current); micRafRef.current = null; }
      if (micSourceRef.current) { try { micSourceRef.current.disconnect(); } catch {} micSourceRef.current = null; }
      if (micAudioCtxRef.current) { try { micAudioCtxRef.current.close(); } catch {} micAudioCtxRef.current = null; }
      if (micStreamRef.current) { micStreamRef.current.getTracks().forEach((t: any) => t.stop()); micStreamRef.current = null; }
    } else {
      nativeMicRef.current?.stop(); nativeMicRef.current = null;
      pcmBufferRef.current = [];
    }
    setMicAnalyzed(false);
    spectrumDataRef.current = null;
    spectrumPeakBinRef.current = -1;
  }, [closeLugInput]);

  const clearMicToggleDebounce = useCallback(() => {
    if (micToggleDebounceRef.current) {
      clearTimeout(micToggleDebounceRef.current);
      micToggleDebounceRef.current = null;
    }
  }, []);

  const finishAnalysis = useCallback(async () => {
    const capture = analysisCaptureRef.current;
    if (!capture || !analysisActiveRef.current) return;
    if (!micActiveRef.current && capture.frames.length === 0 && capture.samples.length === 0) {
      analysisEpochRef.current++;
      analysisActiveRef.current = false;
      if (analysisAnalysisTimerRef.current) clearInterval(analysisAnalysisTimerRef.current);
      analysisAnalysisTimerRef.current = null;
      analysisCaptureRef.current = null;
      stopMic();
      setAnalysisPhase("tooShort");
      return;
    }
    const epoch = analysisEpochRef.current;
    const durationMs = Math.max(1, Date.now() - capture.startedAt);
    analysisActiveRef.current = false;
    if (analysisAnalysisTimerRef.current) {
      clearInterval(analysisAnalysisTimerRef.current);
      analysisAnalysisTimerRef.current = null;
    }
    setAnalysisPhase("processing");

    if (capture.lugDiscovery && lugInputRef.current) {
      capture.drainingLugPcm = true;
      await lugInputRef.current.flush();
      capture.drainingLugPcm = false;
      if (epoch !== analysisEpochRef.current) return;
    }

    const recorder = analysisRecorderRef.current;
    const blobPromise = recorder && recorder.state !== "inactive"
      ? new Promise<Blob | null>((resolve) => {
        analysisRecorderResolveRef.current = resolve;
        try {
          recorder.stop();
        } catch {
          resolve(null);
        }
      })
      : Promise.resolve<Blob | null>(null);
    stopMic();

    const [blob] = await Promise.all([
      Promise.race([
        blobPromise,
        new Promise<Blob | null>((resolve) => setTimeout(() => resolve(null), 700)),
      ]),
    ]);
    if (epoch !== analysisEpochRef.current) return;
    const summary = buildAnalysisSummary(capture.frames, durationMs);
    setLugCandidates(capture.lugDiscovery ? {
      available: capture.lugPcmAvailable,
      options: capture.lugDiscovery.finish(),
    } : null);
    analysisCaptureRef.current = null;
    setAnalysisSummary(summary);
    setAnalysisElapsedMs(durationMs);
    setAnalysisDurationSec(durationMs / 1000);
    setAnalysisPositionSec(0);

    disposeAnalysisPlayback();
    let uri: string | null = null;
    try {
      if (blob && blob.size > 0 && Platform.OS === "web") {
        uri = URL.createObjectURL(blob);
      } else if (capture.samples.length > 0) {
        const base64 = encodePcm16WavBase64(new Float32Array(capture.samples), capture.sampleRate);
        const fileUri = `${FileSystem.cacheDirectory || FileSystem.documentDirectory || ""}signal_analysis_${Date.now()}.wav`;
        await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: FileSystem.EncodingType.Base64 });
        if (epoch !== analysisEpochRef.current) {
          void FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
          return;
        }
        uri = fileUri;
      }
    } catch (error) {
      logger.warn("[SignalAnalysis] Could not prepare replay audio:", error);
    }

    if (epoch !== analysisEpochRef.current) {
      if (uri?.startsWith("blob:")) URL.revokeObjectURL(uri);
      return;
    }
    if (uri) {
      try {
        analysisPlayerRef.current = createAudioPlayer({ uri });
        analysisAudioUriRef.current = uri;
        setAnalysisAudioUri(uri);
      } catch (error) {
        logger.warn("[SignalAnalysis] Could not create replay player:", error);
      }
    }
    setAnalysisPhase("results");
  }, [disposeAnalysisPlayback, stopMic]);

  const startAnalysis = useCallback(() => {
    if (analysisActiveRef.current) return;
    analysisEpochRef.current++;
    hapticFeedback();
    clearMicToggleDebounce();
    stopPlayback();
    stopMic();
    disposeAnalysisPlayback();
    analysisCaptureRef.current = {
      sampleRate: Platform.OS === "web" ? 48000 : 44100,
      startedAt: Date.now(),
      frames: [],
      samples: [],
      lugDiscovery: captureRequest ? null : createDrumLugDiscovery(),
      lugPcmAvailable: false,
      drainingLugPcm: false,
    };
    analysisActiveRef.current = true;
    setAnalysisSummary(null);
    setLugCandidates(null);
    setAnalysisElapsedMs(0);
    setAnalysisPositionSec(0);
    setAnalysisPhase("recording");
    startMicRef.current();
    if (analysisAnalysisTimerRef.current) clearInterval(analysisAnalysisTimerRef.current);
    analysisAnalysisTimerRef.current = setInterval(() => {
      const capture = analysisCaptureRef.current;
      const elapsed = capture ? Math.max(0, Date.now() - capture.startedAt) : 0;
      setAnalysisElapsedMs(elapsed);
    }, 100);
  }, [captureRequest, clearMicToggleDebounce, stopPlayback, stopMic, disposeAnalysisPlayback, hapticFeedback]);

  const cancelAnalysis = useCallback((keepComparisonMic = false) => {
    analysisEpochRef.current++;
    analysisActiveRef.current = false;
    if (analysisAnalysisTimerRef.current) {
      clearInterval(analysisAnalysisTimerRef.current);
      analysisAnalysisTimerRef.current = null;
    }
    if (!keepComparisonMic) stopMic();
    disposeAnalysisPlayback();
    analysisCaptureRef.current = null;
    setAnalysisSummary(null);
    setLugCandidates(null);
    setAnalysisPhase("idle");
  }, [disposeAnalysisPlayback, stopMic]);

  useEffect(() => {
    if (micError && analysisActiveRef.current) {
      cancelAnalysis();
      setMicError(micError);
    }
  }, [micError, cancelAnalysis]);

  useEffect(() => {
    if (!visible) {
      cancelAnalysis();
      stopPlayback();
      if (lugReferenceRef.current !== null) updateLugReference(null);
    }
  }, [visible, cancelAnalysis, stopPlayback, updateLugReference]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const cancelHeldInput = (visibilityChanged = false) => {
      if (analysisActiveRef.current && (visibilityChanged || micActiveRef.current)) cancelAnalysis();
      if (referenceHeldRef.current) stopPlayback();
    };
    const onBlur = () => cancelHeldInput();
    const onVisibility = () => { if (document.hidden) cancelHeldInput(true); };
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [cancelAnalysis, stopPlayback]);

  const playAnalysis = useCallback(async () => {
    const player = analysisPlayerRef.current;
    if (!player) return;
    if (lugReferenceRef.current !== null && (micActiveRef.current || lugStartupRef.current)) stopMic();
    const epoch = ++analysisPlaybackEpochRef.current;
    try {
      if (analysisPlaybackTimerRef.current) clearInterval(analysisPlaybackTimerRef.current);
      if (analysisPlaybackSubscriptionRef.current) {
        analysisPlaybackSubscriptionRef.current.remove();
      }
      const startPosition = analysisPositionSec >= Math.max(0, analysisDurationSec - 0.05)
        ? 0
        : Math.max(0, analysisPositionSec);
      await player.seekTo(startPosition);
      if (epoch !== analysisPlaybackEpochRef.current || analysisPlayerRef.current !== player) return;
      if (startPosition === 0 && analysisPositionSec >= Math.max(0, analysisDurationSec - 0.05)) {
        setAnalysisPositionSec(0);
      }
      player.play();
      setAnalysisPlaying(true);
      analysisPlaybackAnchorSecRef.current = startPosition;
      analysisPlaybackStartedAtRef.current = Date.now();
      const finishPlayback = () => {
        if (epoch !== analysisPlaybackEpochRef.current) return;
        analysisPlaybackEpochRef.current++;
        if (analysisPlaybackTimerRef.current) {
          clearInterval(analysisPlaybackTimerRef.current);
          analysisPlaybackTimerRef.current = null;
        }
        if (analysisPlaybackSubscriptionRef.current) {
          analysisPlaybackSubscriptionRef.current.remove();
          analysisPlaybackSubscriptionRef.current = null;
        }
        try { player.pause(); } catch {}
        setAnalysisPositionSec(analysisDurationSec);
        setAnalysisPlaying(false);
      };
      analysisPlaybackSubscriptionRef.current = player.addListener("playbackStatusUpdate", (status) => {
        if (epoch !== analysisPlaybackEpochRef.current) return;
        const next = Number(status.currentTime);
        if (Number.isFinite(next)) {
          setAnalysisPositionSec(Math.min(analysisDurationSec, Math.max(0, next)));
        }
        if (status.didJustFinish || (Number.isFinite(next) && next >= analysisDurationSec - 0.05)) {
          finishPlayback();
        }
      });
      analysisPlaybackTimerRef.current = setInterval(() => {
        if (epoch !== analysisPlaybackEpochRef.current) return;
        const nativeTime = Number(player.currentTime);
        const elapsedTime = analysisPlaybackAnchorSecRef.current
          + (Date.now() - analysisPlaybackStartedAtRef.current) / 1000;
        const next = Number.isFinite(nativeTime) && nativeTime > analysisPlaybackAnchorSecRef.current + 0.02
          ? nativeTime
          : elapsedTime;
        if (next >= analysisDurationSec - 0.05) {
          finishPlayback();
          return;
        }
        setAnalysisPositionSec(Math.min(analysisDurationSec, Math.max(0, next)));
      }, 50);
    } catch (error) {
      logger.warn("[SignalAnalysis] Replay failed:", error);
    }
  }, [analysisDurationSec, analysisPositionSec, stopMic]);

  const pauseAnalysis = useCallback(() => {
    analysisPlaybackEpochRef.current++;
    try { analysisPlayerRef.current?.pause(); } catch {}
    if (analysisPlaybackTimerRef.current) {
      clearInterval(analysisPlaybackTimerRef.current);
      analysisPlaybackTimerRef.current = null;
    }
    if (analysisPlaybackSubscriptionRef.current) {
      analysisPlaybackSubscriptionRef.current.remove();
      analysisPlaybackSubscriptionRef.current = null;
    }
    setAnalysisPlaying(false);
  }, []);

  const seekAnalysis = useCallback((seconds: number) => {
    const clamped = Math.max(0, Math.min(analysisDurationSec, seconds));
    setAnalysisPositionSec(clamped);
    if (analysisPlaying) {
      analysisPlaybackAnchorSecRef.current = clamped;
      analysisPlaybackStartedAtRef.current = Date.now();
    }
    void analysisPlayerRef.current?.seekTo(clamped);
  }, [analysisDurationSec, analysisPlaying]);

  const timelinePanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (event) => {
      const x = event.nativeEvent.locationX;
      seekAnalysis((x / Math.max(1, analysisTimelineWidthRef.current)) * analysisDurationSec);
    },
    onPanResponderMove: (event) => {
      const x = event.nativeEvent.locationX;
      seekAnalysis((x / Math.max(1, analysisTimelineWidthRef.current)) * analysisDurationSec);
    },
  }), [analysisDurationSec, seekAnalysis]);

  const startMicWeb = useCallback(async () => {
    const epoch = ++micStartupEpochRef.current;
    const heldCapture = analysisActiveRef.current ? analysisCaptureRef.current : null;
    const isLugCapture = lugReferenceRef.current !== null && !heldCapture;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        logger.warn("[MicTuner] getUserMedia not available");
        setMicListening(false);
        setMicError("startFailed");
        return;
      }
      setMicError(null);
      setMicNoInput(false);
      setMicAnalyzed(false);
      setMicDetectedFreq(null);
      setMicDetectedNote(null);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: { ideal: 48000 },
          channelCount: 1,
        },
      });
      if (epoch !== micStartupEpochRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      micStreamRef.current = stream;
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: 48000,
      });
      if (audioCtx.state === "suspended") await audioCtx.resume();
      if (epoch !== micStartupEpochRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        void audioCtx.close();
        return;
      }
      micAudioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      micSourceRef.current = source;
      if (isLugCapture || heldCapture?.lugDiscovery) {
        try {
          const input = await openWebLugPcmInput(audioCtx, source, {
            isCurrent: () => epoch === micStartupEpochRef.current,
            onPcm: (data) => {
              if (!micActiveRef.current || epoch !== micStartupEpochRef.current) return;
              if (isLugCapture) acceptLugPcm(data, audioCtx.sampleRate);
              else if (heldCapture?.lugDiscovery && (analysisActiveRef.current || heldCapture.drainingLugPcm)
                && analysisCaptureRef.current === heldCapture) {
                heldCapture.lugPcmAvailable = true;
                heldCapture.lugDiscovery.push(data, audioCtx.sampleRate, sensitivityRef.current);
              }
            },
            onError: () => {
              if (epoch !== micStartupEpochRef.current) return;
              if (isLugCapture) {
                stopMic();
                setMicError("startFailed");
              } else closeLugInput();
            },
          });
          if (epoch !== micStartupEpochRef.current) { input?.close(); return; }
          lugInputRef.current = input;
        } catch (error) {
          if (epoch !== micStartupEpochRef.current) return;
          if (isLugCapture) throw error;
          closeLugInput();
          logger.warn("[SignalAnalysis] Per-hit microphone input unavailable:", error);
        }
        if (isLugCapture) {
          micActiveRef.current = true;
          setMicListening(true);
          return;
        }
      }
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 8192;
      analyser.smoothingTimeConstant = 0;
      micAnalyserRef.current = analyser;
      source.connect(analyser);

      if (analysisActiveRef.current && typeof MediaRecorder !== "undefined") {
        try {
          const recorder = new MediaRecorder(stream);
          const chunks: Blob[] = [];
          analysisRecorderChunksRef.current = chunks;
          recorder.ondataavailable = (event: any) => {
            if (event.data?.size > 0) chunks.push(event.data);
          };
          recorder.onstop = () => {
            const blob = chunks.length > 0 ? new Blob(chunks, { type: chunks[0].type || "audio/webm" }) : null;
            if (analysisRecorderRef.current === recorder) {
              analysisRecorderRef.current = null;
              analysisRecorderResolveRef.current?.(blob);
              analysisRecorderResolveRef.current = null;
            }
          };
          recorder.start(250);
          analysisRecorderRef.current = recorder;
        } catch (error) {
          logger.warn("[SignalAnalysis] Web recorder unavailable:", error);
        }
      }

      micActiveRef.current = true;
      setMicListening(true);
      if (analysisActiveRef.current && analysisCaptureRef.current) {
        analysisCaptureRef.current.startedAt = Date.now();
      }

      const freqBinCount = analyser.frequencyBinCount;
      const fftBuf = new Float32Array(freqBinCount);
      const timeBuf = new Float32Array(analyser.fftSize);
      const spectrumCopy = new Float32Array(freqBinCount);

      // 연속 감지: 임팩트 전용이 아닌 RMS 게이트 기반 지속 분석
      // 임팩트 전용 모드는 지속음/약한 연주를 놓치는 문제가 있었음
      dominantTunerRef.current.reset();
      let lastDisplayTime = -Infinity;
      let lastAnalysisFrameTime = -ANALYSIS_BUCKET_MS;
      let spectrumFrameCount = 0;
      let frameCount = 0;

      const detect = () => {
        if (!micActiveRef.current || epoch !== micStartupEpochRef.current) return;
        analyser.getFloatTimeDomainData(timeBuf);
        let rms = 0;
        for (let i = 0; i < timeBuf.length; i++) rms += timeBuf[i] * timeBuf[i];
        rms = Math.sqrt(rms / timeBuf.length);
        const nowMs = Date.now();

        if (rms >= signalGateRms(sensitivityRef.current)) {
          // 신호가 있을 때마다 스펙트럼 분석 (연속 감지)
          analyser.getFloatFrequencyData(fftBuf);

          // 스펙트럼 디스플레이용 데이터 캡처 (매 4프레임마다 UI 업데이트)
          frameCount++;
          if (frameCount % 4 === 0) {
            spectrumCopy.set(fftBuf);
            spectrumDataRef.current = spectrumCopy;
            spectrumFrameCount++;
            setSpectrumTick(spectrumFrameCount);
          }

        }
        const result = dominantTunerRef.current.update(
          fftBuf, audioCtx.sampleRate, analyser.fftSize, rms, nowMs, sensitivityRef.current,
        );
        if (result) spectrumPeakBinRef.current = result.peakBin;
        if (nowMs - lastDisplayTime >= 100) {
          lastDisplayTime = nowMs;
          setMicAnalyzed(true);
          setMicDetectedFreq(result ? Math.round(result.freq * 10) / 10 : null);
          const info = result ? frequencyToNote(result.freq) : null;
          setMicDetectedNote(info ? `${info.name}${info.octave}` : null);
        }

        if (analysisActiveRef.current && analysisCaptureRef.current && nowMs - lastAnalysisFrameTime >= ANALYSIS_BUCKET_MS) {
          if (rms >= signalGateRms(sensitivityRef.current)) analyser.getFloatFrequencyData(fftBuf);
          const capture = analysisCaptureRef.current;
          const frameTime = Math.max(0, nowMs - capture.startedAt);
          capture.frames.push(analyzeSpectrumFrame(
            fftBuf,
            audioCtx.sampleRate,
            analyser.fftSize,
            frameTime,
            ANALYSIS_BUCKET_MS,
            rms,
            sensitivityRef.current,
          ));
          lastAnalysisFrameTime = nowMs;
        }

        micRafRef.current = requestAnimationFrame(detect);
      };
      detect();
    } catch (e) {
      if (epoch !== micStartupEpochRef.current) return;
      logger.warn("[MicTuner] Web mic error:", e);
      closeLugInput();
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t: any) => t.stop());
        micStreamRef.current = null;
      }
      if (micRafRef.current) {
        cancelAnimationFrame(micRafRef.current);
        micRafRef.current = null;
      }
      if (micSourceRef.current) {
        try { micSourceRef.current.disconnect(); } catch {}
        micSourceRef.current = null;
      }
      if (micAudioCtxRef.current) {
        try { micAudioCtxRef.current.close(); } catch {}
        micAudioCtxRef.current = null;
      }
      micActiveRef.current = false;
      setMicListening(false);
      const errorName = typeof e === "object" && e !== null && "name" in e
        ? String((e as { name?: unknown }).name)
        : "";
      setMicError(errorName === "NotAllowedError" || errorName === "PermissionDeniedError" ? "permission" : "startFailed");
    }
  }, [acceptLugPcm, closeLugInput, stopMic]);

  const startNativeMic = useCallback(async () => {
    const epoch = ++micStartupEpochRef.current;
    const isLugCapture = lugReferenceRef.current !== null && !analysisActiveRef.current;
    const ok = await ensurePermission("mic", t);
    if (epoch !== micStartupEpochRef.current) return;
    if (!ok) {
      setMicError("permission");
      setMicListening(false);
      return;
    }
    try {
      setMicError(null);
      setMicNoInput(false);
      setMicAnalyzed(false);
      setMicDetectedFreq(null);
      setMicDetectedNote(null);
      micDataReceivedRef.current = false;
      const WINDOW_SIZE = 8192;
      nativeSampleRateRef.current = 44100;
      pcmBufferRef.current = [];
      dominantTunerRef.current.reset();
      const session = createNativeMicrophone((samples, sampleRate) => {
        if (!micActiveRef.current || epoch !== micStartupEpochRef.current) return;
        if (!samples.length || samples.some((value) => !Number.isFinite(value))) return;
        // A hardware route change may change the real capture sample rate.
        if (sampleRate !== nativeSampleRateRef.current) {
          nativeSampleRateRef.current = sampleRate;
          pcmBufferRef.current = [];
        }
        micDataReceivedRef.current = true;
        setMicNoInput(false);
        if (micInputWatchdogRef.current) {
          clearTimeout(micInputWatchdogRef.current);
          micInputWatchdogRef.current = null;
        }
        if (isLugCapture) {
          acceptLugPcm(samples, sampleRate);
          return;
        }
        const analysisCapture = analysisActiveRef.current ? analysisCaptureRef.current : null;
        if (analysisCapture) {
          if (analysisCapture.lugDiscovery) {
            analysisCapture.lugPcmAvailable = true;
            analysisCapture.lugDiscovery.push(samples, sampleRate, sensitivityRef.current);
          }
          if (!analysisCapture.samples.length) {
            analysisCapture.sampleRate = sampleRate;
            analysisCapture.startedAt = Date.now();
          }
          // Keep earlier audio if a hardware route changes rate mid-session.
          // All replay samples must still have one consistent WAV sample rate.
          const step = sampleRate / analysisCapture.sampleRate;
          for (let position = 0; position < samples.length; position += step) {
            const left = Math.floor(position);
            const fraction = position - left;
            analysisCapture.samples.push(samples[left] +
              ((samples[Math.min(left + 1, samples.length - 1)] - samples[left]) * fraction));
          }
        }
        const buf = pcmBufferRef.current;
        for (let i = 0; i < samples.length; i++) buf.push(samples[i]);
        while (buf.length >= WINDOW_SIZE) {
          const win = new Float32Array(buf.splice(0, WINDOW_SIZE));
          // Analyze unwindowed PCM, including quiet frames. Applying Hann twice
          // changes the gate level and skipping silence shifts the timeline.
          if (analysisCapture) {
            const frameTime = Math.max(0, Date.now() - analysisCapture.startedAt);
            analysisCapture.frames.push(analyzePcmFrame(win, sampleRate, frameTime, ANALYSIS_BUCKET_MS, sensitivityRef.current));
          }
          let rms = 0;
          for (let i = 0; i < win.length; i++) rms += win[i] * win[i];
          rms = Math.sqrt(rms / win.length);
          if (rms < signalGateRms(sensitivityRef.current)) {
            dominantTunerRef.current.reset();
            setMicAnalyzed(true);
            setMicDetectedFreq(null);
            setMicDetectedNote(null);
            continue;
          }
          for (let i = 0; i < WINDOW_SIZE; i++) {
            win[i] *= 0.5 * (1 - Math.cos(2 * Math.PI * i / (WINDOW_SIZE - 1)));
          }
          const mag = realFFT(win);
          const result = dominantTunerRef.current.update(
            mag, sampleRate, WINDOW_SIZE, rms, Date.now(), sensitivityRef.current,
          );
          setMicAnalyzed(true);
          if (result && result.freq > 20 && result.freq <= 4200) {
            const freq = Math.round(result.freq * 10) / 10;
            setMicDetectedFreq(freq);
            const noteInfo = frequencyToNote(freq);
            setMicDetectedNote(`${noteInfo.name}${noteInfo.octave}`);
          } else {
            setMicDetectedFreq(null);
            setMicDetectedNote(null);
          }
        }
      }, (error) => {
        if (epoch !== micStartupEpochRef.current) return;
        logger.warn("[NativeMic] Capture error:", error);
        nativeMicRef.current?.stop(); nativeMicRef.current = null;
        micActiveRef.current = false;
        setMicListening(false); setMicError("startFailed"); setMicNoInput(false);
        if (micInputWatchdogRef.current) clearTimeout(micInputWatchdogRef.current);
        micInputWatchdogRef.current = null;
      });
      nativeMicRef.current = session;
      micActiveRef.current = true;
      const started = await session.start();
      if (epoch !== micStartupEpochRef.current) { session.stop(); return; }
      if (!started) return;
      setMicListening(true);
      micInputWatchdogRef.current = setTimeout(() => {
        micInputWatchdogRef.current = null;
        if (micActiveRef.current && !micDataReceivedRef.current) {
          setMicNoInput(true);
          captureBreadcrumb({ category: "micTuner", message: "Native PCM recorder produced no input data", level: "warning" });
        }
      }, 2000);
    } catch (e) {
      logger.warn("[NativeMic] Error starting:", e);
      if (epoch !== micStartupEpochRef.current) return;
      captureBreadcrumb({ category: "micTuner", message: `Native PCM start error: ${e instanceof Error ? e.message : String(e)}`, level: "error" });
      nativeMicRef.current?.stop(); nativeMicRef.current = null;
      setMicListening(false);
      setMicError(e instanceof NativeMicrophoneUnavailableError ? "nativeUnavailable" : "startFailed");
      setMicNoInput(false);
      micActiveRef.current = false;
      if (micInputWatchdogRef.current) {
        clearTimeout(micInputWatchdogRef.current);
        micInputWatchdogRef.current = null;
      }
    }
  }, [acceptLugPcm, t]);

  const startMic = useCallback(async () => {
    if (Platform.OS === "web") {
      await startMicWeb();
    } else {
      await startNativeMic();
    }
  }, [startMicWeb, startNativeMic]);
  startMicRef.current = startMic;
  const captureRequestId = captureRequest?.id;
  useEffect(() => {
    setCaptureError(false);
    if (!visible || !captureRequestId) return;
    if (lugReferenceRef.current !== null) {
      stopMic();
      updateLugReference(null);
    }
    const timer = setTimeout(() => {
      if (!micActiveRef.current) startMicRef.current();
    }, 250);
    return () => clearTimeout(timer);
  }, [visible, captureRequestId, stopMic, updateLugReference]);

  const toggleMic = useCallback(() => {
    hapticFeedback();
    if (micListening || nativeMicRef.current) {
      stopMic();
    } else {
      startMic();
    }
  }, [micListening, stopMic, startMic, hapticFeedback]);

  // 이스터에그(14연타) 카운팅 중에도 매 탭마다 실제 toggleMic()이 불려서
  // 마이크가 13번 연속으로 켜졌다 꺼지는 문제가 있었다 (2026-08-24 실기기
  // 확인 — 마이크 상태가 꼬여 이스터에그 종료 후 버튼이 안 먹음, 오디오
  // 세션도 반복적으로 흔들림). 실제 토글을 짧게 지연시켜, 그 사이 다음 탭이
  // 오면(연타 중) 취소하고 다시 지연시킨다. 연타가 아닌 진짜 단일 탭만
  // 지연 후 한 번 토글된다.
  useEffect(() => clearMicToggleDebounce, [clearMicToggleDebounce]);

  const handleMicPress = useCallback(() => {
    clearMicToggleDebounce();
    if (onMicTap?.()) {
      stopPlayback();
      stopMic();
      return;
    }
    micToggleDebounceRef.current = setTimeout(() => {
      micToggleDebounceRef.current = null;
      toggleMic();
    }, 260);
  }, [onMicTap, stopPlayback, stopMic, toggleMic, clearMicToggleDebounce]);

  const startLugComparison = () => {
    const token = {};
    lugStartupRef.current = token;
    void startMic().finally(() => {
      if (lugStartupRef.current === token) lugStartupRef.current = null;
    });
  };
  const handleTunerMicPress = () => {
    if (lugReferenceRef.current === null) {
      handleMicPress();
      return;
    }
    hapticFeedback();
    if (micListening || lugStartupRef.current || nativeMicRef.current) stopMic();
    else {
      pauseAnalysis();
      startLugComparison();
    }
  };
  const lockLugCandidate = (hz: number) => {
    if (captureRequest || analysisPhase !== "results" ||
      !lugCandidates?.options.some(({ frequency }) => frequency === hz)) return;
    clearMicToggleDebounce();
    stopPlayback();
    pauseAnalysis();
    stopMic();
    setEditingFreq(false);
    // The selected lug becomes both the comparison reference and the
    // generator's fixed tone, so the audible target matches the detected lug.
    setFrequency(hz);
    updateLugReference(hz);
    scrollRef.current?.scrollTo?.({ y: 0, animated: true });
    startLugComparison();
  };
  const previewLugCandidate = (hz: number) => {
    clearMicToggleDebounce();
    stopPlayback();
    pauseAnalysis();
    stopMic();
    void startPlayback(hz);
  };
  const unlockLug = () => {
    if (analysisPhase === "recording" || analysisPhase === "processing") {
      updateLugReference(null);
      return;
    }
    const keepListening = micActiveRef.current && micListening;
    stopMic();
    updateLugReference(null);
    if (keepListening) void startMic();
  };
  const dismissAnalysis = () => {
    cancelAnalysis(analysisPhase === "results" && lugReferenceRef.current !== null);
  };

  const handleClose = useCallback(() => {
    clearMicToggleDebounce();
    stopPlayback();
    cancelAnalysis();
    if (lugReferenceRef.current !== null) updateLugReference(null);
    setEditingFreq(false);
    onClose();
  }, [stopPlayback, cancelAnalysis, onClose, clearMicToggleDebounce, updateLugReference]);

  const handleFreqKnob = useCallback((norm: number) => {
    const f = normToFreq(norm);
    setFrequency(Math.round(f * 10) / 10);
  }, []);

  const freqNorm = freqToNorm(frequency);

  const currentNote = useMemo(() => frequencyToNote(frequency), [frequency]);
  const currentNoteLabel = `${currentNote.name}${currentNote.octave}`;

  useEffect(() => { micDetectedFreqRef.current = micDetectedFreq; }, [micDetectedFreq]);

  const liveFrequency = micListening && !micError && !micNoInput &&
    micDetectedFreq !== null && Number.isFinite(micDetectedFreq) &&
    micDetectedFreq >= MIN_FREQ && micDetectedFreq <= MAX_FREQ ? micDetectedFreq : null;
  const confirmCapture = async () => {
    if (!captureRequest || liveFrequency === null || captureSavingRef.current) return;
    captureSavingRef.current = true;
    setCaptureSaving(true);
    setCaptureError(false);
    try {
      await captureRequest.onCapture(liveFrequency);
    } catch {
      setCaptureError(true);
    } finally {
      captureSavingRef.current = false;
      setCaptureSaving(false);
    }
  };
  const centsDifference = liveFrequency === null ? null :
    Math.round(1200 * Math.log2(liveFrequency / frequency));
  const microphoneStatus = micError
    ? t("signalGenerator", micError === "permission" ? "micPermissionRequired" : micError === "nativeUnavailable" ? "micNativeUnavailable" : "micStartFailed")
    : micNoInput ? t("signalGenerator", "micNoInput")
    : !micListening ? t("signalGenerator", "micOffPrompt")
    : liveFrequency !== null ? t("signalGenerator", "micActive")
    : t("signalGenerator", micAnalyzed ? "noSignal" : "detecting");
  const useDetectedTarget = () => {
    if (liveFrequency === null) return;
    hapticFeedback();
    setFrequency(liveFrequency);
  };
  const openTuningGuide = () => {
    if (analysisActiveRef.current || analysisPhase === "processing") return;
    hapticFeedback();
    const capturedFreq = frequency;
    onOpenTuningGuide(capturedFreq, (selectedFreq) => {
      if (preGuideFreqRef.current === null) preGuideFreqRef.current = capturedFreq;
      setFrequency(selectedFreq);
    });
  };
  const toggleReference = () => {
    if (analysisActiveRef.current || analysisPhase === "processing") return;
    hapticFeedback();
    isPlaying ? stopPlayback() : startPlayback();
  };
  const startReferenceHold = () => {
    if (analysisActiveRef.current || analysisPhase === "processing" || lugReferenceRef.current !== null) return;
    referenceHeldRef.current = true;
    disposeAnalysisPlayback();
    void startPlayback();
  };
  const endReferenceHold = () => {
    if (referenceHeldRef.current) stopPlayback();
  };

  const formatFreqDisplay = (f: number) => {
    if (f >= 1000) return (f / 1000).toFixed(f >= 10000 ? 1 : 2);
    return f >= 100 ? Math.round(f).toString() : f.toFixed(1);
  };

  const freqDisplayUnit = frequency >= 1000 ? "kHz" : t("signalGenerator", "hzUnit");

  const updateFreqInput = useCallback((text: string) => {
    freqInputRef.current = text;
    setFreqInput(text);
  }, []);

  const commitFreqInput = useCallback((submittedText?: string) => {
    setEditingFreq(false);
    const val = parseFloat(submittedText ?? freqInputRef.current);
    if (!isNaN(val) && val >= MIN_FREQ && val <= MAX_FREQ) {
      setFrequency(Math.round(val * 10) / 10);
    }
  }, []);

  const openFreqEdit = useCallback(() => {
    updateFreqInput(String(frequency));
    setEditingFreq(true);
  }, [frequency, updateFreqInput]);

  const topPeaks = useMemo(() => {
    const data = spectrumDataRef.current;
    if (!data) return [];
    const sampleRate = micAudioCtxRef.current?.sampleRate ?? 48000;
    const fftSize = micAnalyserRef.current?.fftSize ?? 8192;
    const freqPerBin = sampleRate / fftSize;
    const MIN_DB = -65;
    const peaks: { hz: number; db: number; note: string }[] = [];
    for (let i = 2; i < data.length - 2; i++) {
      if (
        data[i] > MIN_DB &&
        data[i] >= data[i - 1] && data[i] >= data[i + 1] &&
        data[i] >= data[i - 2] && data[i] >= data[i + 2]
      ) {
        const hz = i * freqPerBin;
        if (hz >= 20 && hz <= 20000) {
          const info = frequencyToNote(hz);
          peaks.push({ hz: Math.round(hz), db: Math.round(data[i]), note: `${info.name}${info.octave}` });
        }
      }
    }
    peaks.sort((a, b) => b.db - a.db);
    return peaks.slice(0, 15);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spectrumTick]);

  const analysisPositionRatio = analysisDurationSec > 0
    ? Math.min(1, analysisPositionSec / analysisDurationSec)
    : 0;
  const analysisSelectedBucket = useMemo(() => {
    const buckets = analysisSummary?.buckets ?? [];
    if (buckets.length === 0) return null;
    return buckets.find((bucket) =>
      analysisPositionSec >= bucket.startMs / 1000
      && analysisPositionSec < bucket.endMs / 1000,
    ) ?? buckets[buckets.length - 1];
  }, [analysisPositionSec, analysisSummary]);
  const analysisChartNotes = analysisSelectedBucket?.noteShares ?? [];
  const analysisWaveformAmplitudes = useMemo(() => {
    const buckets = analysisSummary?.buckets ?? [];
    if (buckets.length === 0) return [];
    const maxRms = Math.max(...buckets.map((bucket) => bucket.rms), 0.001);
    return buckets.map((bucket) => bucket.rms > 0
      ? Math.max(6, Math.min(88, Math.sqrt(bucket.rms / maxRms) * 88))
      : 6);
  }, [analysisSummary]);
  const analysisTimeLabel = (seconds: number) => {
    const safe = Math.max(0, seconds);
    return `${Math.floor(safe)}.${Math.floor((safe % 1) * 10)}s`;
  };
  const showAnalysisResult = () => {
    if ((analysisPhase === "results" || analysisPhase === "tooShort") &&
        analysisScrollEpochRef.current !== analysisEpochRef.current && analysisPanelYRef.current > 0) {
      analysisScrollEpochRef.current = analysisEpochRef.current;
      scrollRef.current?.scrollTo?.({ y: Math.max(0, analysisPanelYRef.current - Spacing.sm), animated: true });
    }
  };
  const analysisPanel = (
    <View
      style={styles.analysisPanel}
      testID="signal-analysis-panel"
      onLayout={({ nativeEvent }) => { analysisPanelYRef.current = nativeEvent.layout.y; showAnalysisResult(); }}
    >
      <View style={styles.analysisHeader}>
        <View style={styles.analysisTitleRow}>
          <MaterialCommunityIcons name="waveform" size={S.ms(20, 0.4)} color={C.accent} />
          <Text style={[styles.analysisTitle, { color: C.accent }]}>
            {t("signalGenerator", "analysisTitle")}
          </Text>
        </View>
        <Pressable
          onPress={dismissAnalysis}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t("signalGenerator", "analysisCancel")}
        >
          <Ionicons name="close" size={S.ms(20, 0.4)} color={C.textSecondary} />
        </Pressable>
      </View>

      {analysisPhase === "recording" && (
        <View style={styles.analysisRecording}>
          <Text style={styles.analysisHeadline}>{t("signalGenerator", micListening ? "analysisRecording" : "analysisConnecting")}</Text>
          <Text style={[styles.analysisTimer, { color: C.accent }]}>
            {analysisTimeLabel(analysisElapsedMs / 1000)}
          </Text>
          <Text style={styles.analysisDescription}>{t("signalGenerator", "analysisRecordingHint")}</Text>
        </View>
      )}
      {analysisPhase === "processing" && (
        <Text accessibilityLiveRegion="polite" style={styles.analysisDescription}>
          {t("signalGenerator", "analysisProcessing")}
        </Text>
      )}

      {analysisPhase === "tooShort" && (
        <Text onLayout={showAnalysisResult} accessibilityLiveRegion="polite" style={styles.analysisDescription}>
          {t("signalGenerator", "analysisTooShort")}
        </Text>
      )}
      {analysisPhase === "results" && (
        <View style={styles.analysisResultsContent} onLayout={showAnalysisResult}>
          <View style={styles.analysisResultSummary}>
            <Text style={styles.analysisEyebrow}>{t("signalGenerator", "analysisResult")}</Text>
            <Text style={[styles.analysisResultDuration, { color: C.accent }]}>
              {analysisTimeLabel(analysisDurationSec)}
            </Text>
          </View>
          {!captureRequest && lugCandidates && (
            <LugReferenceCandidates
              candidates={lugCandidates.options}
              available={lugCandidates.available}
              reference={lugReference}
              onLock={lockLugCandidate}
              onPreview={previewLugCandidate}
            />
          )}
          <View
            style={styles.analysisTimeline}
            onLayout={(event) => { analysisTimelineWidthRef.current = event.nativeEvent.layout.width; }}
            {...timelinePanResponder.panHandlers}
            testID="signal-analysis-timeline"
          >
            <View pointerEvents="none" style={styles.analysisWaveform}>
              <View style={styles.analysisWaveformCenterLine} />
              {analysisWaveformAmplitudes.map((amplitude, index) => {
                const bucket = analysisSummary?.buckets[index];
                const isActive = bucket
                  ? analysisPositionSec >= bucket.startMs / 1000
                    && analysisPositionSec < bucket.endMs / 1000
                  : false;
                return (
                  <View key={bucket?.startMs ?? index} style={styles.analysisWaveformColumn}>
                    <View
                      style={[
                        styles.analysisWaveformHalf,
                        {
                          height: `${amplitude / 2}%`,
                          bottom: "50%",
                          backgroundColor: C.accent,
                          opacity: isActive ? 1 : 0.62,
                        },
                      ]}
                    />
                    <View
                      style={[
                        styles.analysisWaveformHalf,
                        {
                          height: `${amplitude / 2}%`,
                          top: "50%",
                          backgroundColor: C.accent,
                          opacity: isActive ? 1 : 0.62,
                        },
                      ]}
                    />
                  </View>
                );
              })}
            </View>
            <View pointerEvents="none" style={[styles.analysisScrubber, { left: `${analysisPositionRatio * 100}%`, backgroundColor: C.accent }]} />
          </View>
          <View style={styles.analysisTimelineLabels}>
            <Text style={styles.analysisSmallText}>{analysisTimeLabel(analysisPositionSec)}</Text>
            <Text style={styles.analysisSmallText}>{t("signalGenerator", "analysisDragHint")}</Text>
            <Text style={styles.analysisSmallText}>{analysisTimeLabel(analysisDurationSec)}</Text>
          </View>
          <View style={styles.analysisPlaybackRow}>
            <Pressable
              onPress={analysisPlaying ? pauseAnalysis : playAnalysis}
              style={[styles.analysisPlayButton, { backgroundColor: C.accent }]}
              testID="signal-analysis-play"
              disabled={!analysisAudioUri}
              accessibilityRole="button"
              accessibilityState={{ disabled: !analysisAudioUri }}
            >
              <Ionicons name={analysisPlaying ? "pause" : "play"} size={16} color={onAccentColor(C.accent)} />
              <Text style={[styles.analysisButtonText, { color: onAccentColor(C.accent) }]}>
                {analysisPlaying ? t("signalGenerator", "analysisPause") : t("signalGenerator", "analysisReplay")}
              </Text>
            </Pressable>
            <Text style={styles.analysisSmallText}>
              {analysisAudioUri ? t("signalGenerator", "analysisAudioReady") : t("signalGenerator", "analysisAudioUnavailable")}
            </Text>
          </View>
          <View style={styles.analysisChartHeading}>
            <Text style={styles.analysisSectionTitle}>{t("signalGenerator", "analysisDistribution")}</Text>
            <Text style={styles.analysisSmallText}>
              {analysisSelectedBucket
                ? `${analysisTimeLabel(analysisSelectedBucket.startMs / 1000)}–${analysisTimeLabel(analysisSelectedBucket.endMs / 1000)}`
                : ""}
            </Text>
          </View>
          {analysisChartNotes.length > 0 ? (
            <View style={styles.analysisChart}>
              {analysisChartNotes.slice(0, 6).map((note) => (
                <View key={note.note} style={styles.analysisChartRow}>
                  <Text style={styles.analysisChartLabel}>{note.note}</Text>
                  <View style={styles.analysisChartTrack}>
                    <View style={[styles.analysisChartFill, { width: `${Math.max(3, note.share * 100)}%`, backgroundColor: C.accent }]} />
                  </View>
                  <Text style={styles.analysisChartValue}>{Math.round(note.share * 100)}%</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.analysisSmallText}>{t("signalGenerator", "analysisNoNotes")}</Text>
          )}
          <Text style={styles.analysisSectionTitle}>{t("signalGenerator", "analysisTimelineTitle")}</Text>
          <View style={styles.analysisBucketList}>
            {(analysisSummary?.buckets ?? []).map((bucket) => (
              <Pressable
                key={`row-${bucket.startMs}`}
                style={styles.analysisBucketRow}
                onPress={() => seekAnalysis(bucket.startMs / 1000)}
              >
                <Text style={styles.analysisBucketTime}>{analysisTimeLabel(bucket.startMs / 1000)}</Text>
                <Text style={[styles.analysisBucketNotes, { color: bucket.dominantNote ? C.text : C.textTertiary }]}>
                  {bucket.notes.length > 0 ? bucket.notes.join(" · ") : t("signalGenerator", "analysisSilence")}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            onPress={dismissAnalysis}
            style={styles.analysisSecondaryButton}
            testID="signal-analysis-again"
          >
            <Ionicons name="refresh" size={15} color={C.accent} />
            <Text style={[styles.analysisSecondaryButtonText, { color: C.accent }]}>
              {t("signalGenerator", "analysisAgain")}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  return (
    <AnimatedModal
      visible={visible}
      onRequestClose={handleClose}
      statusBarTranslucent
    >
      <View testID="signal-generator-screen" style={[styles.overlay, { backgroundColor: C.background, paddingTop: Math.max(insets.top, Platform.OS === "web" ? 67 : Spacing.md), paddingBottom: Math.max(insets.bottom, Platform.OS === "web" ? 34 : Spacing.md) }]}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={0}
          style={styles.keyboardAvoiding}
        >
        <View style={[styles.card, { backgroundColor: C.background, borderColor: C.border, width: "100%", height: "100%", maxWidth: "100%", maxHeight: "100%", borderRadius: 0, borderWidth: 0 }, !isLandscape && { padding: cardPad, gap: cardGap }, isLandscape && { paddingVertical: landscapePadV, paddingHorizontal: landscapePadH, maxHeight: "100%" as const, alignItems: "stretch" as const }]}>
          {isLandscape && (
            <Pressable
              onPress={handleClose}
              hitSlop={12}
              style={{ position: "absolute" as const, top: landscapePadV * 0.6, right: landscapePadH * 0.6, zIndex: 10 }}
              accessibilityRole="button"
              accessibilityLabel={t("signalGenerator", "close")}
              accessibilityHint={t("signalGenerator", "closeHint")}
            >
              <Ionicons name="close" size={S.ms(20, 0.4)} color={C.textSecondary} />
            </Pressable>
          )}
          {!isLandscape && (
            <>
              <View style={styles.header}>
                <MaterialCommunityIcons name="waveform" size={S.ms(20, 0.4)} color={C.accent} />
                <Text style={[styles.title, { color: C.accent }]}>{t("signalGenerator", "title")}</Text>
                <Pressable
                  onPress={handleClose}
                  hitSlop={12}
                  style={styles.closeBtn}
                  accessibilityRole="button"
                  accessibilityLabel={t("signalGenerator", "close")}
                  accessibilityHint={t("signalGenerator", "closeHint")}
                >
                  <Ionicons name="close" size={S.ms(20, 0.4)} color={C.textSecondary} />
                </Pressable>
              </View>
              <View style={[styles.divider, { backgroundColor: C.border }]} />
            </>
          )}

          <View style={{ flex: 1, minHeight: 0, alignSelf: "stretch" }}>
          <ScrollView
            ref={scrollRef}
            style={{ flex: 1, minHeight: 0 }}
            contentContainerStyle={{ flexGrow: 1, gap: Spacing.md, paddingBottom: Spacing.sm }}
            showsVerticalScrollIndicator={false}
            bounces={false}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            testID="signal-scroll"
          >
          <TunerPanel
            lugComparison={lugReference !== null && !captureRequest ? (
              <LugComparison
                reference={lugReference}
                reading={lugReading}
                listening={micListening && analysisPhase !== "recording"}
                micStatus={analysisPhase === "recording" ? t("signalGenerator", "analysisRecording") : microphoneStatus}
                hasMicError={micError !== null || micNoInput}
                sensitivity={sensitivity}
                onUnlock={unlockLug}
              />
            ) : undefined}
            detectedFrequency={liveFrequency}
            detectedNote={liveFrequency === null ? null : micDetectedNote}
            listening={micListening}
            statusText={microphoneStatus}
            targetFrequency={frequency}
            targetNote={currentNoteLabel}
            cents={centsDifference}
            referencePlaying={isPlaying}
            onToggleMic={handleTunerMicPress}
            onDecrease={() => setFrequency((value) => Math.max(MIN_FREQ, Math.round((value - 1) * 10) / 10))}
            onIncrease={() => setFrequency((value) => Math.min(MAX_FREQ, Math.round((value + 1) * 10) / 10))}
            onEditTarget={openFreqEdit}
            onUseDetected={useDetectedTarget}
            onToggleReference={toggleReference}
            onOpenGuide={captureRequest ? () => captureRequest.onCancel() : openTuningGuide}
            selectedNote={selectedNote}
            selectedOctave={selectedOctave}
            onSelectNote={handleNoteSelect}
            onSelectOctave={handleOctaveSelect}
            onReferenceHoldStart={startReferenceHold}
            onReferenceHoldEnd={endReferenceHold}
            onAnalysisHoldStart={startAnalysis}
            onAnalysisHoldEnd={() => { void finishAnalysis(); }}
            analysisHolding={analysisPhase === "recording"}
            analysisBusy={analysisPhase === "processing"}
            analysisElapsedMs={analysisElapsedMs}
          />
          <SensitivityControl value={sensitivity} onChange={saveSensitivity} disabled={sensitivityLoading} />
          {sensitivityLoadError && (
            <Text accessibilityLiveRegion="polite" style={{ color: C.danger }}>
              {t("signalGenerator", "sensitivityLoadError")}
            </Text>
          )}
          {captureRequest && (
            <View testID="tuning-capture-registration" style={{ gap: Spacing.sm, padding: 12, borderWidth: 1, borderColor: C.accentDim, borderRadius: 12 }}>
              <Text style={{ color: C.text }}>{captureRequest.label}</Text>
              <Text style={{ color: C.textSecondary }}>{t("signalGenerator", "captureHint")}</Text>
              <Pressable
                testID="tuning-capture-save"
                accessibilityRole="button"
                disabled={liveFrequency === null || captureSaving}
                onPress={() => { void confirmCapture(); }}
                style={{ minHeight: 44, padding: 12, borderRadius: Radius.md, backgroundColor: C.accent, opacity: liveFrequency === null || captureSaving ? 0.4 : 1 }}
              >
                <Text style={{ color: onAccentColor(C.accent), textAlign: "center" }}>
                  {captureSaving ? t("signalGenerator", "captureSaving") : t("signalGenerator", "captureSave")}
                  {liveFrequency !== null ? ` · ${liveFrequency.toFixed(1)} Hz` : ""}
                </Text>
              </Pressable>
              <Pressable testID="tuning-capture-cancel" disabled={captureSaving} onPress={captureRequest.onCancel} style={{ minHeight: 44, justifyContent: "center" }}>
                <Text style={{ color: C.textSecondary, textAlign: "center" }}>{t("signalGenerator", "captureCancel")}</Text>
              </Pressable>
              {captureError && <Text accessibilityLiveRegion="polite" style={{ color: C.danger }}>{t("signalGenerator", "captureError")}</Text>}
            </View>
          )}
          {editingFreq && (
            <View style={styles.freqEditRow}>
              <TextInput
                testID="signal-frequency-input"
                accessibilityLabel={t("signalGenerator", "editTarget")}
                style={[styles.freqEditInput, { color: C.accent, borderBottomColor: C.accent }]}
                value={freqInput}
                onChangeText={updateFreqInput}
                onSubmitEditing={(event) => commitFreqInput(event.nativeEvent.text)}
                keyboardType="numeric"
                autoFocus
                selectTextOnFocus
              />
              <Pressable onPress={() => commitFreqInput()} accessibilityRole="button" accessibilityLabel={t("signalGenerator", "applyTarget")} style={{ padding: 12 }}>
                <Text style={{ color: C.accent }}>{t("signalGenerator", "applyTarget")}</Text>
              </Pressable>
            </View>
          )}
          {analysisPhase !== "idle" && analysisPanel}
          </ScrollView>
          </View>


        </View>
        </KeyboardAvoidingView>
      </View>
    </AnimatedModal>
  );
}

const BUBBLE_COUNT = 3;
const LERP_GROW = 0.6;
const LERP_SHRINK = 0.03;
const HOLD_MS = 1800;
const AVG_WINDOW_MS = 200;

function noteNameFromFreq(freq: number): string {
  if (freq <= 0) return "";
  const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const midi = 69 + 12 * Math.log2(freq / 440);
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  const noteIdx = ((rounded % 12) + 12) % 12;
  return `${noteNames[noteIdx]}${octave}`;
}

interface BubbleState {
  freq: number;
  size: number;
  isPrimary: boolean;
}

function SpectrumGraph({
  spectrumData,
  peakBin,
  sampleRate,
  fftSize,
  accentColor,
  surfaceColor,
  textColor,
  tick: _tick,
  micActive,
}: {
  spectrumData: Float32Array | null;
  peakBin: number;
  sampleRate: number;
  fftSize: number;
  accentColor: string;
  surfaceColor: string;
  textColor: string;
  tick: number;
  micActive: boolean;
}) {
  const binRes = sampleRate / fftSize;
  const hasData = !!(micActive && spectrumData);

  const targetRef = useRef<BubbleState[]>(Array.from({ length: BUBBLE_COUNT }, () => ({ freq: 0, size: 0, isPrimary: false })));
  const animRef = useRef<BubbleState[]>(Array.from({ length: BUBBLE_COUNT }, () => ({ freq: 0, size: 0, isPrimary: false })));
  const holdRef = useRef<BubbleState[]>(Array.from({ length: BUBBLE_COUNT }, () => ({ freq: 0, size: 0, isPrimary: false })));
  const holdTimeRef = useRef<number[]>(Array.from({ length: BUBBLE_COUNT }, () => 0));
  const [display, setDisplay] = useState<BubbleState[]>(Array.from({ length: BUBBLE_COUNT }, () => ({ freq: 0, size: 0, isPrimary: false })));
  const rafRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  interface PeakSample { freq: number; mag: number; isPrimary: boolean; time: number }
  const historyRef = useRef<PeakSample[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  if (hasData && spectrumData) {
    const minBin = Math.max(1, Math.ceil(27.5 / binRes));
    const maxBin = Math.min(spectrumData.length - 1, Math.floor(4200 / binRes));

    const candidates: { bin: number; mag: number }[] = [];
    for (let b = minBin + 1; b < maxBin; b++) {
      if (spectrumData[b] > spectrumData[b - 1] && spectrumData[b] > spectrumData[b + 1] && spectrumData[b] > -60) {
        candidates.push({ bin: b, mag: spectrumData[b] });
      }
    }
    candidates.sort((a, b) => b.mag - a.mag);

    const now = performance.now();
    const topRaw = candidates.slice(0, BUBBLE_COUNT);
    for (const c of topRaw) {
      historyRef.current.push({ freq: c.bin * binRes, mag: c.mag, isPrimary: c.bin === peakBin, time: now });
    }

    const cutoff = now - AVG_WINDOW_MS;
    historyRef.current = historyRef.current.filter(s => s.time > cutoff);

    const groups: { freqs: number[]; mags: number[]; primaryCount: number }[] = [];
    for (const s of historyRef.current) {
      let found = false;
      for (const g of groups) {
        const gAvg = g.freqs.reduce((a, b) => a + b, 0) / g.freqs.length;
        if (Math.abs(s.freq - gAvg) / gAvg < 0.06) {
          g.freqs.push(s.freq);
          g.mags.push(s.mag);
          if (s.isPrimary) g.primaryCount++;
          found = true;
          break;
        }
      }
      if (!found) {
        groups.push({ freqs: [s.freq], mags: [s.mag], primaryCount: s.isPrimary ? 1 : 0 });
      }
    }

    groups.sort((a, b) => {
      const aMax = Math.max(...a.mags);
      const bMax = Math.max(...b.mags);
      return bMax - aMax;
    });

    const topGroups = groups.slice(0, BUBBLE_COUNT);
    const globalMax = topGroups.length > 0 ? Math.max(...topGroups[0].mags) : -100;

    const newTargets: BubbleState[] = [];
    for (const g of topGroups) {
      const avgFreq = g.freqs.reduce((a, b) => a + b, 0) / g.freqs.length;
      const avgMag = g.mags.reduce((a, b) => a + b, 0) / g.mags.length;
      const normalized = Math.max(0.1, Math.min(1, (avgMag - (-100)) / (globalMax - (-100) + 1)));
      newTargets.push({
        freq: avgFreq,
        size: normalized,
        isPrimary: g.primaryCount > g.freqs.length * 0.3,
      });
    }
    newTargets.sort((a, b) => b.size - a.size);
    while (newTargets.length < BUBBLE_COUNT) {
      newTargets.push({ freq: 0, size: 0, isPrimary: false });
    }

    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const prev = targetRef.current[i];
      const next = newTargets[i];
      if (next.freq > 0 && next.size > 0) {
        holdRef.current[i] = { ...next };
        holdTimeRef.current[i] = now;
      } else if (prev.freq > 0 && next.freq <= 0) {
        holdTimeRef.current[i] = holdTimeRef.current[i] || now;
      }
    }
    targetRef.current = newTargets;
  } else {
    const now = performance.now();
    historyRef.current = [];
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      if (targetRef.current[i].freq > 0 && holdTimeRef.current[i] === 0) {
        holdTimeRef.current[i] = now;
      }
    }
    targetRef.current = Array.from({ length: BUBBLE_COUNT }, () => ({ freq: 0, size: 0, isPrimary: false }));
  }

  useEffect(() => {
    let lastTime = performance.now();
    const animate = (now: number) => {
      if (!mountedRef.current) return;
      const dt = Math.min(now - lastTime, 50);
      lastTime = now;

      const targets = targetRef.current;
      const anims = animRef.current;
      let changed = false;

      for (let i = 0; i < BUBBLE_COUNT; i++) {
        let t = targets[i];
        const a = anims[i];

        const shrinking = t.size < a.size || (t.freq <= 0 && a.freq > 0);
        if (shrinking) {
          const elapsed = now - holdTimeRef.current[i];
          if (elapsed < HOLD_MS && holdRef.current[i].freq > 0) {
            t = holdRef.current[i];
          }
        }

        const speed = shrinking ? LERP_SHRINK : LERP_GROW;
        const factor = 1 - Math.pow(1 - speed, dt / 16.67);

        const newFreq = a.freq + (t.freq - a.freq) * factor;
        const newSize = a.size + (t.size - a.size) * factor;

        if (Math.abs(newFreq - a.freq) > 0.1 || Math.abs(newSize - a.size) > 0.001) {
          changed = true;
        }

        anims[i] = {
          freq: Math.abs(t.freq - newFreq) < 0.5 ? t.freq : newFreq,
          size: Math.abs(t.size - newSize) < 0.002 ? t.size : newSize,
          isPrimary: t.isPrimary,
        };
      }

      if (changed) {
        setDisplay(anims.map(a => ({ ...a })));
      }

      rafRef.current = requestAnimationFrame(animate);
    };
    rafRef.current = requestAnimationFrame(animate);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const formatFreq = (f: number) => {
    if (f <= 0) return "";
    if (f >= 1000) return `${(f / 1000).toFixed(1)}k`;
    return `${Math.round(f)}`;
  };

  const containerRef = useRef<View>(null);
  const [containerSize, setContainerSize] = useState({ w: 120, h: 120 });

  const anyVisible = display.some(b => b.freq > 0 || b.size > 0.01);

  const bubbles = useMemo(() => {
    const cw = containerSize.w;
    const ch = containerSize.h;
    const minDim = Math.min(cw, ch);
    const pad = 6;

    const active = display.filter(b => b.freq > 0 || b.size > 0.01);
    const count = active.length;
    const maxR = count <= 1 ? minDim * 0.32 : count === 2 ? minDim * 0.26 : minDim * 0.22;
    const minR = 6;

    const items: { cx: number; cy: number; r: number; freq: number; size: number; isPrimary: boolean }[] = [];

    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const b = display[i];
      if (b.freq <= 0 && b.size <= 0.01) continue;

      const r = minR + b.size * (maxR - minR);

      let cx: number;
      let cy: number;
      if (count === 1) {
        cx = cw * 0.5;
        cy = ch * 0.48;
      } else if (count === 2) {
        const slot = items.length;
        cx = cw * (slot === 0 ? 0.33 : 0.67);
        cy = ch * 0.48;
      } else {
        const slot = items.length;
        cx = cw * (slot === 0 ? 0.5 : slot === 1 ? 0.2 : 0.8);
        cy = ch * (slot === 0 ? 0.38 : 0.6);
      }

      items.push({ cx, cy, r, freq: b.freq, size: b.size, isPrimary: b.isPrimary });
    }

    for (let iter = 0; iter < 10; iter++) {
      let anyOverlap = false;
      for (let a = 0; a < items.length; a++) {
        for (let b = a + 1; b < items.length; b++) {
          const ia = items[a];
          const ib = items[b];
          const dx = ib.cx - ia.cx;
          const dy = ib.cy - ia.cy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const needed = ia.r + ib.r + pad;
          if (dist < needed) {
            anyOverlap = true;
            const overlap = needed - dist;
            const nx = dist > 0.1 ? dx / dist : 1;
            const ny = dist > 0.1 ? dy / dist : 0;
            const half = overlap * 0.55;
            ia.cx -= nx * half;
            ia.cy -= ny * half;
            ib.cx += nx * half;
            ib.cy += ny * half;
          }
        }
      }
      for (const it of items) {
        it.cx = Math.max(it.r + 2, Math.min(cw - it.r - 2, it.cx));
        it.cy = Math.max(it.r + 2, Math.min(ch - it.r - 2, it.cy));
      }
      if (!anyOverlap) break;
    }

    return items;
  }, [display, containerSize]);

  const bgRings = useMemo(() => {
    const cw = containerSize.w;
    const ch = containerSize.h;
    const maxR = Math.min(cw, ch) * 0.42;
    return [
      { r: maxR * 0.33, cx: cw * 0.5, cy: ch * 0.5 },
      { r: maxR * 0.66, cx: cw * 0.5, cy: ch * 0.5 },
      { r: maxR * 1.0, cx: cw * 0.5, cy: ch * 0.5 },
    ];
  }, [containerSize]);

  return (
    <View
      ref={containerRef}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) setContainerSize({ w: width, h: height });
      }}
      style={{ flex: 1, backgroundColor: surfaceColor, borderRadius: 12, overflow: "hidden" as const }}
    >
      <View style={{ flex: 1, position: "relative" as const }}>
        {bgRings.map((ring, i) => (
          <View
            key={`ring-${i}`}
            style={{
              position: "absolute" as const,
              left: ring.cx - ring.r,
              top: ring.cy - ring.r,
              width: ring.r * 2,
              height: ring.r * 2,
              borderRadius: ring.r,
              borderWidth: 1,
              borderColor: `${accentColor}12`,
            }}
          />
        ))}
        {!anyVisible && (
          <>
            <View style={{
              position: "absolute" as const,
              left: containerSize.w * 0.5 - 3,
              top: 6,
              bottom: 6,
              width: 1,
              backgroundColor: `${accentColor}10`,
            }} />
            <View style={{
              position: "absolute" as const,
              top: containerSize.h * 0.5 - 3,
              left: 6,
              right: 6,
              height: 1,
              backgroundColor: `${accentColor}10`,
            }} />
            <View style={{ flex: 1, alignItems: "center" as const, justifyContent: "center" as const }}>
              <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: `${accentColor}15`, alignItems: "center" as const, justifyContent: "center" as const, marginBottom: 6 }}>
                <Ionicons name="mic-outline" size={18} color={`${accentColor}50`} />
              </View>
              <Text style={{ fontSize: 9, color: textColor, fontFamily: "SpaceGrotesk_500Medium", opacity: 0.35 }}>
                {micActive ? "Listening..." : "Mic off"}
              </Text>
            </View>
          </>
        )}
        {bubbles.map((item, i) => {
          const diameter = item.r * 2;
          const opacity = Math.max(0.35, item.size);
          const isLarge = diameter > 36;

          return (
            <View
              key={i}
              style={{
                position: "absolute" as const,
                left: item.cx - item.r,
                top: item.cy - item.r,
                width: diameter,
                height: diameter,
                borderRadius: item.r,
                backgroundColor: item.isPrimary ? accentColor : `${accentColor}80`,
                opacity,
                alignItems: "center" as const,
                justifyContent: "center" as const,
                borderWidth: item.isPrimary ? 2 : 1,
                borderColor: item.isPrimary ? `${accentColor}` : `${accentColor}40`,
              }}
            >
              {isLarge ? (
                <View style={{ alignItems: "center" as const, paddingHorizontal: Spacing.xs }}>
                  <Text
                    style={{ fontSize: Math.min(12, diameter * 0.18), color: "#fff", fontFamily: "SpaceGrotesk_700Bold", textAlign: "center" as const }}
                    numberOfLines={1}
                  >
                    {formatFreq(item.freq)} Hz
                  </Text>
                  <Text
                    style={{ fontSize: Math.min(9, diameter * 0.13), color: "rgba(255,255,255,0.7)", fontFamily: "SpaceGrotesk_500Medium", marginTop: 1 }}
                    numberOfLines={1}
                  >
                    {noteNameFromFreq(item.freq)}
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const make_styles = (C: typeof Colors) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "center",
    alignItems: "center",
  },
  keyboardAvoiding: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    backgroundColor: C.surface,
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
    borderWidth: 1,
    borderColor: C.border,
    gap: 18,
    maxHeight: "85%",
    flexShrink: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    width: "100%",
  },
  title: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
    color: C.text,
    flex: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.surfaceLight,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    height: 1,
    backgroundColor: C.border,
    opacity: 0.5,
    width: "100%",
  },
  knobContainer: {
    alignItems: "center",
  },
  knobOuter: {
    width: DEFAULT_KNOB_SIZE,
    height: DEFAULT_KNOB_SIZE,
  },
  knobBg: {
    width: DEFAULT_KNOB_SIZE,
    height: DEFAULT_KNOB_SIZE,
    borderRadius: DEFAULT_KNOB_SIZE / 2,
    borderWidth: KNOB_STROKE,
    backgroundColor: C.surfaceLight,
  },
  knobIndicatorDot: {
    position: "absolute",
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  knobCenter: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  knobValue: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 28,
    lineHeight: 32,
    color: C.text,
  },
  knobUnit: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: 14,
    color: C.textTertiary,
    lineHeight: 18,
  },
  knobNoteLabel: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.caption,
    color: C.text,
    opacity: 0.7,
    marginTop: Spacing.xxs,
    lineHeight: 14,
  },
  freqEditRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: C.surfaceLight,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: Spacing.sm,
  },
  freqEditInput: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: 20,
    color: C.text,
    borderBottomWidth: 2,
    paddingVertical: Spacing.xs,
    minWidth: 100,
    textAlign: "center",
  },
  freqEditUnit: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: 16,
    color: C.textTertiary,
  },
  freqTapBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.surfaceLight,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  freqTapText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: 14,
    color: C.text,
  },
  sectionLabel: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: 9,
    color: C.textTertiary,
    letterSpacing: 2,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  notePickerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xxs,
    backgroundColor: C.surfaceLight,
    borderRadius: 12,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    alignSelf: "center",
  },
  pickerHzHint: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.micro,
    color: C.textTertiary,
    opacity: 0.6,
    marginLeft: 6,
  },
  waveSection: {
    width: "100%",
    alignItems: "center",
  },
  waveRow: {
    flexDirection: "row",
    gap: 6,
  },
  waveBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingVertical: Spacing.sm,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
  },
  waveBtnText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: 9,
    color: C.textTertiary,
    letterSpacing: 0.5,
  },
  knobMicContainer: {
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
  },
  knobWrap: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  analysisPanel: {
    minHeight: 0,
    width: "100%",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surfaceLight,
    padding: 16,
  },
  analysisHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  analysisTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  analysisTitle: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 17,
  },
  analysisReady: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 12,
  },
  analysisHeadline: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
    color: C.text,
    textAlign: "center",
  },
  analysisDescription: {
    maxWidth: 300,
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.caption,
    lineHeight: 18,
    color: C.textTertiary,
    textAlign: "center",
  },
  analysisPrimaryButton: {
    minWidth: 150,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
    marginTop: Spacing.sm,
  },
  analysisButtonText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.small,
  },
  analysisRecording: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  analysisTimer: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 38,
    fontVariant: ["tabular-nums"],
  },
  analysisTimerMuted: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: 16,
    color: C.textTertiary,
  },
  analysisProgressTrack: {
    width: "90%",
    maxWidth: 360,
    height: 8,
    borderRadius: Radius.xs,
    overflow: "hidden",
    backgroundColor: C.border,
  },
  analysisProgressFill: {
    height: "100%",
    borderRadius: Radius.xs,
  },
  analysisResultsScroll: {
    flex: 1,
    minHeight: 0,
  },
  analysisResultsContent: {
    gap: 12,
    paddingBottom: Spacing.sm,
  },
  analysisResultSummary: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  analysisEyebrow: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.caption,
    color: C.textSecondary,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  analysisResultDuration: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
  },
  analysisTimeline: {
    height: 84,
    justifyContent: "center",
    position: "relative",
  },
  analysisWaveform: {
    height: 84,
    flexDirection: "row",
    alignItems: "stretch",
    gap: Spacing.xxs,
    position: "relative",
    overflow: "hidden",
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surfaceLight,
  },
  analysisWaveformCenterLine: {
    position: "absolute",
    left: 0,
    right: 0,
    top: "50%",
    height: 1,
    backgroundColor: C.border,
    zIndex: 1,
  },
  analysisWaveformColumn: {
    flex: 1,
    alignSelf: "stretch",
    minWidth: 2,
    position: "relative",
  },
  analysisWaveformHalf: {
    position: "absolute",
    left: 0,
    right: 0,
    minHeight: 2,
    borderRadius: Radius.xs,
  },
  analysisScrubber: {
    position: "absolute",
    top: 2,
    bottom: 2,
    width: 3,
    marginLeft: -1.5,
    zIndex: 5,
    borderRadius: Radius.xs,
  },
  analysisTimelineLabels: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  analysisSmallText: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.micro,
    color: C.textTertiary,
  },
  analysisPlaybackRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  analysisPlayButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: Spacing.sm,
  },
  analysisSectionTitle: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.caption,
    color: C.textSecondary,
    marginTop: Spacing.xs,
  },
  analysisChartHeading: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  analysisChart: {
    gap: Spacing.sm,
  },
  analysisChartRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  analysisChartLabel: {
    width: 36,
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.caption,
    color: C.text,
  },
  analysisChartTrack: {
    flex: 1,
    height: 10,
    borderRadius: 5,
    overflow: "hidden",
    backgroundColor: C.border,
  },
  analysisChartFill: {
    height: "100%",
    borderRadius: 5,
    minWidth: 2,
  },
  analysisChartValue: {
    width: 34,
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.micro,
    color: C.textTertiary,
    textAlign: "right",
  },
  analysisBucketList: {
    gap: Spacing.xxs,
  },
  analysisBucketRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 5,
    paddingHorizontal: Spacing.sm,
    borderRadius: 7,
    backgroundColor: C.surface,
  },
  analysisBucketTime: {
    width: 42,
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.micro,
    color: C.textTertiary,
  },
  analysisBucketNotes: {
    flex: 1,
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.caption,
  },
  analysisSecondaryButton: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: Spacing.sm,
    marginTop: Spacing.xs,
  },
  analysisSecondaryButtonText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.caption,
  },
  micSection: {
    alignItems: "center",
    gap: 6,
    width: "100%",
  },
  micRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    flexWrap: "wrap",
  },
  targetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: C.accent + "60",
    backgroundColor: C.accentDim,
  },
  targetChipText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.micro,
    color: C.accent,
  },
  micEmoji: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.surfaceLight,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: C.border,
  },
  micEmojiActive: {
    borderColor: C.danger,
    backgroundColor: "rgba(255,59,48,0.15)",
  },
  micDetectedWrap: {
    alignItems: "center",
    gap: Spacing.xs,
    maxWidth: "100%",
  },
  micDetectedHint: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.caption,
    color: C.textTertiary,
    textAlign: "center",
  },
  pitchIndicator: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.md,
    borderWidth: 1,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  pitchIndicatorText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.micro,
    color: C.text,
    flexShrink: 1,
  },
  playBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 12,
  },
  playBtnText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: 15,
    color: C.white,
  },
  tuningGuideToggle: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: C.border,
    marginTop: -8,
    marginBottom: -8,
  },
  tuningGuideToggleText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.caption,
    color: C.textTertiary,
  },
});
