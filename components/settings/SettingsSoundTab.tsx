import React, { useState, useRef, useCallback, useEffect, useSyncExternalStore } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  PanResponder,
  LayoutChangeEvent,
  Switch,
  ScrollView,
} from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { SettingsGroup } from "@/components/setup/SettingsGroup";
import * as Haptics from "expo-haptics";
import { useScale } from "@/lib/scale";
import { Radius, FontSize, Spacing } from "@/constants/tokens";
import { useTheme } from "@/contexts/ThemeContext";
import { onAccentColor } from "@/lib/color-contrast";
import { useLanguage } from "@/contexts/LanguageContext";
import type { SoundSet, BuiltinSoundSet, SoundRole, CustomSoundSetConfig } from "@/lib/storage";
import { SELECTABLE_SOUND_SETS } from "@/lib/storage";
import { make_styles } from "@/components/SettingsModal.styles";
import { HelpIcon } from "@/components/HelpIcon";
import type { SettingsScope } from "@/components/SettingsModal";
import { outputDelay } from "@/lib/output-delay";
import { OffsetButtons } from "@/components/settings/OffsetButtons";
import { XYTonePad } from "@/components/settings/XYTonePad";
import {
  SoundSetOverlayPicker,
  VoiceCountControl,
  type VoiceCountLanguage,
  type VoiceCountOutput,
  type VoiceCountSpeaker,
} from "@/components/settings/SoundSetExtras";
import type { TonePosition } from "@/lib/metronome-tone-dsp";
import { clampMetronomeVolume, MAX_METRONOME_VOLUME } from "@/lib/metronome-volume";

/** Side padding of the volume track inside its touch area. */
const TRACK_INSET = 8;

interface SettingsSoundTabProps {
  onEditCustomSoundSet: (slot: string) => void;
  scope: SettingsScope;
  labUnlocked?: boolean;
  tonePosition?: TonePosition;
  onTonePositionChange?: (position: TonePosition) => void;
  volume: number;
  onVolumeChange: (volume: number) => void;
  sampleVolume: number;
  onSampleVolumeChange: (volume: number) => void;
  soundSet: SoundSet;
  onSoundSetChange: (value: SoundSet) => void;
  soundSetOverlays?: Partial<Record<SoundSet, SoundSet>>;
  onSoundSetOverlaysChange?: (value: Partial<Record<SoundSet, SoundSet>>) => void;
  voiceCountLanguage?: VoiceCountLanguage;
  onVoiceCountLanguageChange?: (value: VoiceCountLanguage) => void;
  voiceCountOutput?: VoiceCountOutput;
  onVoiceCountOutputChange?: (value: VoiceCountOutput) => void;
  voiceCountSpeaker?: VoiceCountSpeaker;
  onVoiceCountSpeakerChange?: (value: VoiceCountSpeaker) => void;
  layerSoundSets: Record<number, SoundSet>;
  onLayerSoundSetsChange: (value: Record<number, SoundSet>) => void;
  customSoundSets: Record<string, CustomSoundSetConfig>;
  onCustomSoundSetsChange: (configs: Record<string, CustomSoundSetConfig>) => void;
  audioOffsetMs: number;
  onAudioOffsetChange: (value: number) => void;
  hapticOffsetMs: number;
  onHapticOffsetChange: (value: number) => void;
  timerStopMode: "immediate" | "end-of-cycle";
  onTimerStopModeChange: (value: "immediate" | "end-of-cycle") => void;
  backgroundPlay: boolean;
  onBackgroundPlayChange: (value: boolean) => void;
  playbackNotifications: boolean;
  onPlaybackNotificationsChange: (value: boolean) => void;
  autoResumeAfterInterruption: boolean;
  onAutoResumeAfterInterruptionChange: (value: boolean) => void;
  playSoundPreview: (set: SoundSet) => void;
  playTonePreview?: (set: SoundSet) => void;
  previewCustomSample: (sourceSet: BuiltinSoundSet, sourceRole: SoundRole) => void;
  playCustomSampleUri: (uri: string, duration: number) => Promise<void>;
}

export const SOUND_SET_LIST_MAX_HEIGHT = 204; // ~4 rows (46px each + 2px gap + subtle peek of 5th row)

export function SettingsSoundTab({
  scope,
  labUnlocked = false,
  tonePosition,
  onTonePositionChange,
  volume,
  onVolumeChange,
  sampleVolume,
  onSampleVolumeChange,
  soundSet,
  onSoundSetChange,
  soundSetOverlays = {},
  onSoundSetOverlaysChange = () => {},
  voiceCountLanguage = "off",
  onVoiceCountLanguageChange = () => {},
  voiceCountOutput = "mixed",
  onVoiceCountOutputChange = () => {},
  voiceCountSpeaker = "female",
  onVoiceCountSpeakerChange = () => {},
  layerSoundSets,
  customSoundSets,
  onEditCustomSoundSet,
  audioOffsetMs,
  onAudioOffsetChange,
  hapticOffsetMs,
  onHapticOffsetChange,
  timerStopMode,
  onTimerStopModeChange,
  backgroundPlay,
  onBackgroundPlayChange,
  playbackNotifications,
  onPlaybackNotificationsChange,
  autoResumeAfterInterruption,
  onAutoResumeAfterInterruptionChange,
  playSoundPreview,
  playTonePreview,
}: SettingsSoundTabProps) {
  const { colors: C } = useTheme();
  const S = useScale();
  const styles = make_styles(C);
  const { t, language } = useLanguage();
  const isGlobal = scope === "global";
  const measuredDelay = useSyncExternalStore(outputDelay.subscribe, outputDelay.getRemembered, outputDelay.getRemembered);
  // The dot moves freely; the sound changes only when Apply is pressed. A
  // position left unapplied belongs to its own sound and is dropped with it.
  const [toneDraft, setToneDraft] = useState<{ set: SoundSet; position: TonePosition } | null>(null);
  const savedTone = tonePosition ?? { x: 0, y: 0 };
  const shownTone = toneDraft?.set === soundSet ? toneDraft.position : savedTone;
  const tonePending = shownTone.x !== savedTone.x || shownTone.y !== savedTone.y;
  const handleTonePositionChange = useCallback((position: TonePosition) => {
    setToneDraft({ set: soundSet, position });
  }, [soundSet]);
  const applyTone = () => {
    if (tonePending) onTonePositionChange?.(shownTone);
    setToneDraft(null);
    playTonePreview?.(soundSet);
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  // Volume slider state
  const trackRef = useRef<View>(null);
  const trackWidthRef = useRef(0);
  const trackLeftRef = useRef(0);
  const lastHapticRef = useRef(volume);
  const normalizedVolume = clampMetronomeVolume(volume);
  const volumeFraction = normalizedVolume / MAX_METRONOME_VOLUME;


  const [overlayBase, setOverlayBase] = useState<SoundSet | null>(null);
  const suppressSoundRowPressRef = useRef(false);

  // Volume slider callbacks
  const onVolumeChangeRef = useRef(onVolumeChange);
  onVolumeChangeRef.current = onVolumeChange;

  const onTrackLayout = useCallback((e: LayoutChangeEvent) => {
    trackWidthRef.current = e.nativeEvent.layout.width - 2 * TRACK_INSET;
  }, []);

  const updateVolumeFromX = useCallback((pageX: number) => {
    const w = trackWidthRef.current;
    if (w <= 0) return;
    const relX = pageX - trackLeftRef.current;
    const newVol = clampMetronomeVolume((relX / w) * MAX_METRONOME_VOLUME);
    // 100% is where boosting starts, so make it easy to land on.
    const rounded = Math.abs(newVol - 1) < 0.03 ? 1 : Math.round(newVol * 100) / 100;
    const step = Math.round(rounded * 10);
    const lastStep = Math.round(lastHapticRef.current * 10);
    if (step !== lastStep) {
      lastHapticRef.current = rounded;
      if (Platform.OS !== "web") {
        if (rounded === 0 || rounded === 1 || rounded === MAX_METRONOME_VOLUME) {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        } else {
          Haptics.selectionAsync();
        }
      }
    }
    onVolumeChangeRef.current(rounded);
  }, []);

  const updateVolumeRef = useRef(updateVolumeFromX);
  updateVolumeRef.current = updateVolumeFromX;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        if (trackRef.current) {
          (trackRef.current as any).measureInWindow?.((x: number) => {
            trackLeftRef.current = x + TRACK_INSET;
            updateVolumeRef.current(e.nativeEvent.pageX);
          });
        } else {
          updateVolumeRef.current(e.nativeEvent.pageX);
        }
      },
      onPanResponderMove: (e) => { updateVolumeRef.current(e.nativeEvent.pageX); },
      onPanResponderRelease: () => {},
    })
  ).current;

  const nativePanHandlers = Platform.OS !== "web" ? panResponder.panHandlers : {};

  const handleWebMouse = useCallback((e: any) => {
    if (Platform.OS !== "web") return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    trackLeftRef.current = rect.left + TRACK_INSET;
    const startUpdate = (me: MouseEvent) => { updateVolumeFromX(me.clientX); };
    startUpdate(e.nativeEvent);
    const handleMove = (me: MouseEvent) => { startUpdate(me); };
    const handleUp = () => {
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
    };
    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);
  }, [updateVolumeFromX]);

  const volumeIcon = normalizedVolume === 0 ? "volume-off" : normalizedVolume < 0.15 ? "volume-low" : normalizedVolume < 0.5 ? "volume-medium" : "volume-high";
  const pct = Math.round(normalizedVolume * 100);

  const openCustomEditor = onEditCustomSoundSet;

  const soundOptions = [
    ...SELECTABLE_SOUND_SETS.map(key => ({ key, label: t("soundSets", key as keyof typeof import("@/lib/i18n.data").translations.soundSets), isCustom: false })),
    ...Object.entries(customSoundSets).map(([key, config]) => ({ key: key as SoundSet, label: config.name, isCustom: true })),
  ];
  const overlayPickerOptions = [
    ...SELECTABLE_SOUND_SETS.map(value => ({ value, label: t("soundSets", value as keyof typeof import("@/lib/i18n.data").translations.soundSets) })),
    ...soundOptions.filter(option => option.isCustom).map(option => ({ value: option.key, label: option.label })),
  ];
  // Other bases may own their own links; the audio resolver reads only this
  // direct edge and never recursively follows the selected extra's link.
  const selectableOverlayOptions = overlayPickerOptions;
  const updateOverlay = (base: SoundSet, overlay?: SoundSet) => {
    const next = { ...soundSetOverlays };
    if (overlay && overlay !== base) next[base] = overlay;
    else delete next[base];
    onSoundSetOverlaysChange(next);
    setOverlayBase(null);
  };
  const overlayLabel = (key?: SoundSet) => key ? overlayPickerOptions.find(option => option.value === key)?.label ?? key : undefined;

  const getNextCustomSlot = useCallback((): string | null => {
    const slots = ["custom1", "custom2", "custom3"];
    for (const s of slots) {
      if (!customSoundSets[s]) return s;
    }
    return null;
  }, [customSoundSets]);

  return (
    <>
      {/* Volume */}
      <SettingsGroup bare title={t("settings", "volume")} summary={`${pct}%`} testID="settings-sound-volume">
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name={volumeIcon as any} size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "volume")}</Text>
          <Text style={[styles.sectionValue, { color: C.accent }]}>{pct}%</Text>
        </View>
        <View
          ref={trackRef}
          style={styles.sliderContainer}
          onLayout={onTrackLayout}
          {...nativePanHandlers}
          {...(Platform.OS === "web" ? { onMouseDown: handleWebMouse } as any : {})}
        >
          <View style={styles.sliderTrack}>
            <View
              style={[
                styles.sliderFill,
                { width: `${volumeFraction * 100}%` as any, backgroundColor: normalizedVolume >= 0.8 ? "#FF6B35" : C.accent },
              ]}
            />
            <View
              testID="volume-100-mark"
              style={{ position: "absolute", left: `${100 / MAX_METRONOME_VOLUME}%`, top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: C.text, opacity: 0.5 }}
            />
          </View>
          <View
            style={[
              styles.sliderThumb,
              { left: `${volumeFraction * 100}%` as any, marginLeft: -5 - 2 * TRACK_INSET * volumeFraction, backgroundColor: normalizedVolume >= 0.8 ? "#FF6B35" : C.accent },
            ]}
          />
        </View>
        {normalizedVolume >= 0.8 && (
          <Text style={[styles.volumeWarning]}>{t("settings", "volumeWarning")}</Text>
        )}
        {normalizedVolume > 1 && (
          <Text testID="volume-boost-hint" style={[styles.volumeWarning, { color: C.textSecondary }]}>{t("settings", "volumeBoostHint")}</Text>
        )}
      </View>

      </SettingsGroup>
      <View style={[styles.divider, { backgroundColor: C.border }]} />
      <SettingsGroup bare title={t("settings", "audioOffset")} summary={`${audioOffsetMs} ms`} testID="settings-sound-offset">
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="timer-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "audioOffset")}</Text>
            <HelpIcon title={t("settings", "audioOffset")} message={t("settings", "audioOffsetHelp")} />
            <Text style={[styles.sectionValue, { color: C.accent }]}>
              {audioOffsetMs > 0 ? "+" : ""}{audioOffsetMs}ms
            </Text>
          </View>
          <OffsetButtons value={audioOffsetMs} onChange={onAudioOffsetChange} label={t("settings", "audioOffset")} testID="audio-offset" />
          <Text style={[styles.offsetHint, { color: C.textTertiary }]}>{t("settings", "audioOffsetHint")}</Text>
          {Platform.OS === "android" && <Text testID="settings-output-delay" style={[styles.offsetHint, { color: C.textTertiary }]}>
            {measuredDelay === null ? t("settings", "outputDelayUnknown") : t("settings", "outputDelayMeasured").replace("%s", String(measuredDelay))}
          </Text>}
        </View>
      </SettingsGroup>
      {Platform.OS !== "web" && <>
      <View style={[styles.divider, { backgroundColor: C.border }]} />
      <SettingsGroup bare title={t("settings", "hapticOffset")} summary={`${hapticOffsetMs} ms`} testID="settings-haptic-offset">
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="phone-portrait-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "hapticOffset")}</Text>
            <HelpIcon title={t("settings", "hapticOffset")} message={t("settings", "hapticOffsetHelp")} />
            <Text style={[styles.sectionValue, { color: C.accent }]}>
              {hapticOffsetMs > 0 ? "+" : ""}{hapticOffsetMs}ms
            </Text>
          </View>
          <OffsetButtons value={hapticOffsetMs} onChange={onHapticOffsetChange} label={t("settings", "hapticOffset")} testID="haptic-offset" />
          <Text style={[styles.offsetHint, { color: C.textTertiary }]}>{t("settings", "hapticOffsetHint")}</Text>
        </View>
      </SettingsGroup>
      </>}
      <View style={[styles.divider, { backgroundColor: C.border }]} />
      <SettingsGroup bare title={t("settings", "soundFaderTitle")} testID="settings-sound-tone">
       {/* XY tone pad */}
       <View style={styles.section}>
         <XYTonePad
           tonePosition={shownTone}
           onTonePositionChange={handleTonePositionChange}
           labels={{
              title: t("settings", "soundFaderTitle" as Parameters<typeof t>[1]),
             attack: t("settings", "toneAttack" as Parameters<typeof t>[1]),
             high: t("settings", "toneHigh" as Parameters<typeof t>[1]),
             resonance: t("settings", "toneResonance" as Parameters<typeof t>[1]),
             low: t("settings", "toneLow" as Parameters<typeof t>[1]),
             neutral: t("settings", "toneNeutral" as Parameters<typeof t>[1]),
             reset: t("settings", "toneReset" as Parameters<typeof t>[1]),
              accessibilityLabel: t("settings", "soundFaderAccessibility" as Parameters<typeof t>[1]),
           }}
         />
         {tonePending && <Text style={[styles.offsetHint, { color: C.accent }]}>{t("settings", "soundFaderPending")}</Text>}
         <View style={styles.toneActionRow}>
           {tonePending && (
             <Pressable
               testID="sound-fader-revert"
               accessibilityRole="button"
               onPress={() => setToneDraft(null)}
               style={[styles.toneActionBtn, { borderColor: C.border, backgroundColor: C.surfaceLight }]}
             >
               <Text style={[styles.toneActionText, { color: C.text }]}>{t("settings", "soundFaderRevert")}</Text>
             </Pressable>
           )}
           <Pressable
             testID="sound-fader-apply"
             accessibilityRole="button"
             onPress={applyTone}
             style={[styles.toneActionBtn, styles.toneApplyBtn, tonePending
               ? { borderColor: C.accent, backgroundColor: C.accent }
               : { borderColor: C.border, backgroundColor: C.surfaceLight }]}
           >
             <Text style={[styles.toneActionText, { color: tonePending ? onAccentColor(C.accent) : C.textSecondary }]}>
               {t("settings", tonePending ? "soundFaderApply" : "soundFaderApplied")}
             </Text>
           </Pressable>
         </View>
       </View>


      </SettingsGroup>
      <View style={[styles.divider, { backgroundColor: C.border }]} />
      <SettingsGroup bare title={language === "ko" ? "메트로놈 소리" : "Metronome sound"} summary={String(soundSet)} testID="settings-sound-set">
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <MaterialCommunityIcons name="music-note-eighth" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "soundSet")}</Text>
        </View>

        <ScrollView
          testID="sound-set-scroll-list"
          nestedScrollEnabled
          showsVerticalScrollIndicator
          persistentScrollbar
          style={{ maxHeight: SOUND_SET_LIST_MAX_HEIGHT }}
          contentContainerStyle={{ gap: Spacing.xxs, paddingRight: 4 }}
        >
            {soundOptions.map((opt) => {
              const isMain = soundSet === opt.key;
              const overlay = soundSetOverlays[opt.key];
              const usedInLayers = Object.entries(layerSoundSets)
                .filter(([, v]) => v === opt.key)
                .map(([k]) => Number(k))
                .sort((a, b) => a - b);
              return (
                <View
                  key={opt.key}
                  style={{ borderRadius: Radius.md, backgroundColor: isMain ? C.accentDim : C.overlay08, overflow: "hidden" }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", minHeight: 46, paddingLeft: 12, paddingRight: 4, gap: Spacing.xs }}>
                    <Pressable
                      testID={`sound-set-row-${opt.key}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isMain }}
                      aria-pressed={isMain}
                      onPressIn={() => { suppressSoundRowPressRef.current = false; }}
                      onLongPress={() => {
                        suppressSoundRowPressRef.current = true;
                        setOverlayBase(opt.key);
                      }}
                      delayLongPress={450}
                      onPress={() => {
                        if (suppressSoundRowPressRef.current) {
                          suppressSoundRowPressRef.current = false;
                          return;
                        }
                        onSoundSetChange(opt.key);
                        playSoundPreview(opt.key);
                        if (Platform.OS !== "web") Haptics.selectionAsync();
                      }}
                      style={{ flex: 1, minHeight: 42, flexDirection: "row", alignItems: "center", gap: Spacing.sm }}
                    >
                      <Ionicons name={isMain ? "checkmark-circle" : "ellipse-outline"} size={S.ms(16, 0.4)} color={isMain ? C.accent : C.textTertiary} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ color: isMain ? C.accent : C.text, fontSize: FontSize.small, fontFamily: "SpaceGrotesk_600SemiBold" }}>
                          {opt.label}
                        </Text>
                        {overlay ? (
                          <Text numberOfLines={1} style={{ color: C.textSecondary, fontSize: 10, marginTop: 2 }}>
                            + {overlayLabel(overlay)}
                          </Text>
                        ) : null}
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: Spacing.xs }}>
                    {isMain && (
                      <View style={{ backgroundColor: C.accent, borderRadius: Radius.xs, paddingHorizontal: 6, paddingVertical: Spacing.xxs }}>
                        <Text style={{ color: onAccentColor(C.accent), fontSize: 9, fontFamily: "SpaceGrotesk_600SemiBold" }}>{t("settings", "soundSetMain")}</Text>
                      </View>
                    )}
                    {usedInLayers.map((ln) => (
                      <View key={ln} style={{ backgroundColor: C.overlay08, borderRadius: Radius.xs, paddingHorizontal: 6, paddingVertical: Spacing.xxs, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border }}>
                        <Text style={{ color: C.textSecondary, fontSize: 9 }}>{t("settings", "soundSetLayerBadge").replace("%s", String(ln))}</Text>
                      </View>
                    ))}
                      </View>
                    </Pressable>
                    {overlay ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Preview ${opt.label} with ${overlayLabel(overlay)}`}
                        testID={`sound-overlay-preview-${opt.key}`}
                        onPress={() => playSoundPreview(opt.key)}
                        style={{ padding: 7 }}
                      >
                        <Ionicons name="play-circle-outline" size={S.ms(18, 0.4)} color={C.accent} />
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Edit extra click for ${opt.label}`}
                      testID={`sound-overlay-open-${opt.key}`}
                      onPress={() => setOverlayBase(opt.key)}
                      style={{ padding: 7 }}
                    >
                      <Ionicons name="layers-outline" size={S.ms(16, 0.4)} color={overlay ? C.accent : C.textSecondary} />
                    </Pressable>
                    {isGlobal && opt.isCustom && (
                      <Pressable hitSlop={8} onPress={() => openCustomEditor(opt.key)} style={{ padding: Spacing.xs }}>
                        <Ionicons name="pencil-outline" size={S.ms(14, 0.4)} color={C.textSecondary} />
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            })}
        </ScrollView>

        {isGlobal && Object.keys(customSoundSets).length < 3 && (
          <Pressable
            testID="settings-custom-sound-add"
            accessibilityRole="button"
            style={{ flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingVertical: 10, paddingHorizontal: 12, borderRadius: Radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, borderStyle: "dashed", marginTop: Spacing.xs }}
            onPress={() => { const slot = getNextCustomSlot(); if (slot) openCustomEditor(slot); }}
          >
            <Ionicons name="add-circle-outline" size={S.ms(16, 0.4)} color={C.textSecondary} />
            <Text style={{ color: C.textSecondary, fontSize: FontSize.small }}>{t("settings", "soundSetAddNew")}</Text>
          </Pressable>
        )}
        <SoundSetOverlayPicker
          visible={overlayBase !== null}
          base={overlayBase}
          selected={overlayBase ? soundSetOverlays[overlayBase] : undefined}
          options={selectableOverlayOptions}
          onSelect={(value) => { 
            if (!overlayBase) return;
            updateOverlay(overlayBase, value);
            if (value) playSoundPreview(overlayBase);
          }}
          onClose={() => setOverlayBase(null)}
        />
      </View>


      </SettingsGroup>

      {labUnlocked && (
        <>
          <View style={[styles.divider, { backgroundColor: C.border }]} />
          <SettingsGroup bare title={language === "ko" ? "음성 카운트" : "Voice count"} testID="settings-sound-voice">
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Ionicons name="chatbubble-ellipses-outline" size={S.ms(18, 0.4)} color={C.accent} />
                <Text style={[styles.sectionLabel, { color: C.text, flex: 1 }]}>
                  {language === "ko" ? "음성 카운트" : "Voice count"}
                </Text>
                <HelpIcon title={language === "ko" ? "음성 카운트" : "Voice count"} message={language === "ko"
                  ? "첫 분할은 박 번호, 그 뒤는 분할 번호로 세요. 10은 공, 12는 둘처럼 끝자리만 읽어요. 무음 칸은 건너뛰어도 번호가 밀리지 않아요. 짧은 분할에서는 말소리가 겹칠 수 있어요."
                  : "The first subdivision says the beat number, later ones the subdivision number. Muted slots never renumber later counts. Speech can overlap in short slots."} />
              </View>
              <View>
                <VoiceCountControl
                  labUnlocked={labUnlocked}
                  value={voiceCountLanguage}
                  onChange={onVoiceCountLanguageChange}
                  language={language}
                  output={voiceCountOutput}
                  onOutputChange={onVoiceCountOutputChange}
                  speaker={voiceCountSpeaker}
                  onSpeakerChange={onVoiceCountSpeakerChange}
                />
              </View>
            </View>
          </SettingsGroup>
        </>
      )}

      {/* Timer stop mode */}
      <View style={[styles.divider, { backgroundColor: C.border }]} />
      <SettingsGroup bare title={t("settings", "timerStop")} testID="settings-sound-timer">
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="stop-circle-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "timerStop")}</Text>
          <HelpIcon title={t("settings", "timerStop")} message={`${t("settings", "timerStopHintEndCycle")}\n\n${t("settings", "timerStopHintImmediate")}`} />
        </View>
        <View style={styles.tripleRow}>
          {([
            { value: "end-of-cycle" as const, label: t("settings", "timerStopEndCycle") },
            { value: "immediate" as const, label: t("settings", "timerStopImmediate") },
          ]).map((opt) => {
            const active = timerStopMode === opt.value;
            return (
              <Pressable
                key={opt.value}
                style={[styles.tripleBtn, active && [styles.tripleBtnActive, { borderColor: C.accent, backgroundColor: C.accentDim }]]}
                onPress={() => { onTimerStopModeChange(opt.value); if (Platform.OS !== "web") Haptics.selectionAsync(); }}
              >
                <Text style={[styles.tripleBtnText, active && [styles.tripleBtnTextActive, { color: C.accent }]]}>{opt.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>


      </SettingsGroup>
      {isGlobal && <View style={[styles.divider, { backgroundColor: C.border }]} />}
      {isGlobal && <SettingsGroup bare title={language === "ko" ? "백그라운드·중단 복구" : "Background and recovery"} testID="settings-sound-background">
      {/* Background play */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="play-circle-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "backgroundPlay")}</Text>
          {Platform.OS === "web" && <HelpIcon title={t("settings", "backgroundPlay")} message={t("settings", "webBackgroundHint")} />}
          <Switch
            value={backgroundPlay}
            disabled={Platform.OS === "web"}
            onValueChange={onBackgroundPlayChange}
            trackColor={{ false: C.surfaceLight, true: C.accentMuted }}
            thumbColor={backgroundPlay ? C.accent : C.textSecondary}
            style={{ transform: [{ scale: 0.85 }] }}
          />
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      {/* Playback notification popup */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="notifications-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "playbackNotifications")}</Text>
          <HelpIcon title={t("settings", "playbackNotifications")} message={t("settings", Platform.OS === "web" ? "webNativeOnly" : "playbackNotificationsHint")} />
          <Switch
            value={playbackNotifications}
            disabled={Platform.OS === "web"}
            onValueChange={onPlaybackNotificationsChange}
            trackColor={{ false: C.surfaceLight, true: C.accentMuted }}
            thumbColor={playbackNotifications ? C.accent : C.textSecondary}
            style={{ transform: [{ scale: 0.85 }] }}
          />
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      {/* Auto resume */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="call-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "autoResumeAfterInterruption")}</Text>
          <HelpIcon title={t("settings", "autoResumeAfterInterruption")} message={t("settings", "autoResumeAfterInterruptionHint")} />
          <Switch
            value={autoResumeAfterInterruption}
            onValueChange={onAutoResumeAfterInterruptionChange}
            trackColor={{ false: C.surfaceLight, true: C.accentMuted }}
            thumbColor={autoResumeAfterInterruption ? C.accent : C.textSecondary}
            style={{ transform: [{ scale: 0.85 }] }}
          />
        </View>
      </View>
      </SettingsGroup>}
    </>
  );
}
