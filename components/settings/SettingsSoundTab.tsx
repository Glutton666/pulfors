import React, { useState, useRef, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  PanResponder,
  LayoutChangeEvent,
  Switch,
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
import { BUILTIN_SOUND_SETS } from "@/lib/storage";
import { make_styles } from "@/components/SettingsModal.styles";
import { HelpIcon } from "@/components/HelpIcon";
import type { SettingsScope } from "@/components/SettingsModal";
import { XYTonePad } from "@/components/settings/XYTonePad";
import {
  SoundSetOverlayPicker,
  VoiceCountControl,
  type VoiceCountLanguage,
  type VoiceCountOutput,
  type VoiceCountSpeaker,
} from "@/components/settings/SoundSetExtras";
import type { TonePosition } from "@/lib/metronome-tone-dsp";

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
  timerStopMode: "immediate" | "end-of-cycle";
  onTimerStopModeChange: (value: "immediate" | "end-of-cycle") => void;
  backgroundPlay: boolean;
  onBackgroundPlayChange: (value: boolean) => void;
  playbackNotifications: boolean;
  onPlaybackNotificationsChange: (value: boolean) => void;
  autoResumeAfterInterruption: boolean;
  onAutoResumeAfterInterruptionChange: (value: boolean) => void;
  playSoundPreview: (set: SoundSet) => void;
  previewCustomSample: (sourceSet: BuiltinSoundSet, sourceRole: SoundRole) => void;
  playCustomSampleUri: (uri: string, duration: number) => Promise<void>;
}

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
  timerStopMode,
  onTimerStopModeChange,
  backgroundPlay,
  onBackgroundPlayChange,
  playbackNotifications,
  onPlaybackNotificationsChange,
  autoResumeAfterInterruption,
  onAutoResumeAfterInterruptionChange,
  playSoundPreview,
}: SettingsSoundTabProps) {
  const { colors: C } = useTheme();
  const S = useScale();
  const styles = make_styles(C);
  const { t, language } = useLanguage();
  const isGlobal = scope === "global";
  const showsBarControls = scope === "bar";
  const handleTonePositionChange = useCallback((position: TonePosition) => {
    onTonePositionChange?.(position);
  }, [onTonePositionChange]);

  // Volume slider state
  const trackRef = useRef<View>(null);
  const trackWidthRef = useRef(0);
  const trackLeftRef = useRef(0);
  const lastHapticRef = useRef(volume);
  const normalizedVolume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0;

  // Sample volume slider state
  const sampleTrackRef = useRef<View>(null);
  const sampleTrackWidthRef = useRef(0);
  const sampleTrackLeftRef = useRef(0);
  const lastSampleHapticRef = useRef(0);

  const [overlayBase, setOverlayBase] = useState<SoundSet | null>(null);
  const suppressSoundRowPressRef = useRef(false);

  // Volume slider callbacks
  const onVolumeChangeRef = useRef(onVolumeChange);
  onVolumeChangeRef.current = onVolumeChange;

  const onTrackLayout = useCallback((e: LayoutChangeEvent) => {
    trackWidthRef.current = e.nativeEvent.layout.width;
  }, []);

  const updateVolumeFromX = useCallback((pageX: number) => {
    const w = trackWidthRef.current;
    if (w <= 0) return;
    const relX = pageX - trackLeftRef.current;
    const newVol = Math.max(0, Math.min(1, relX / w));
    const rounded = Math.round(newVol * 100) / 100;
    const step = Math.round(rounded * 10);
    const lastStep = Math.round(lastHapticRef.current * 10);
    if (step !== lastStep) {
      lastHapticRef.current = rounded;
      if (Platform.OS !== "web") {
        if (rounded === 0 || rounded === 1) {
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
            trackLeftRef.current = x + 8;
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
    trackLeftRef.current = rect.left;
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

  // Sample volume slider callbacks
  const onSampleVolumeChangeRef = useRef(onSampleVolumeChange);
  onSampleVolumeChangeRef.current = onSampleVolumeChange;

  const onSampleTrackLayout = useCallback((e: LayoutChangeEvent) => {
    sampleTrackWidthRef.current = e.nativeEvent.layout.width;
  }, []);

  const updateSampleVolumeFromX = useCallback((pageX: number) => {
    const w = sampleTrackWidthRef.current;
    if (w <= 0) return;
    const relX = pageX - sampleTrackLeftRef.current;
    const newVol = Math.max(0, Math.min(1, relX / w));
    const rounded = Math.round(newVol * 100) / 100;
    const step = Math.round(rounded * 20);
    const lastStep = Math.round(lastSampleHapticRef.current * 20);
    if (step !== lastStep) {
      lastSampleHapticRef.current = rounded;
      if (Platform.OS !== "web") {
        if (rounded === 0 || rounded === 1) {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        } else {
          Haptics.selectionAsync();
        }
      }
    }
    onSampleVolumeChangeRef.current(rounded);
  }, []);

  const updateSampleVolumeRef = useRef(updateSampleVolumeFromX);
  updateSampleVolumeRef.current = updateSampleVolumeFromX;

  const samplePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        if (sampleTrackRef.current) {
          (sampleTrackRef.current as any).measureInWindow?.((x: number) => {
            sampleTrackLeftRef.current = x + 8;
            updateSampleVolumeRef.current(e.nativeEvent.pageX);
          });
        } else {
          updateSampleVolumeRef.current(e.nativeEvent.pageX);
        }
      },
      onPanResponderMove: (e) => { updateSampleVolumeRef.current(e.nativeEvent.pageX); },
      onPanResponderRelease: () => {},
    })
  ).current;

  const sampleNativePanHandlers = Platform.OS !== "web" ? samplePanResponder.panHandlers : {};

  const handleSampleWebMouse = useCallback((e: any) => {
    if (Platform.OS !== "web") return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    sampleTrackLeftRef.current = rect.left;
    const startUpdate = (me: MouseEvent) => { updateSampleVolumeFromX(me.clientX); };
    startUpdate(e.nativeEvent);
    const handleMove = (me: MouseEvent) => { startUpdate(me); };
    const handleUp = () => {
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
    };
    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);
  }, [updateSampleVolumeFromX]);

  const volumeIcon = normalizedVolume === 0 ? "volume-off" : normalizedVolume < 0.15 ? "volume-low" : normalizedVolume < 0.5 ? "volume-medium" : "volume-high";
  const pct = Math.round(normalizedVolume * 100);
  const sampleVolPct = Math.round(sampleVolume * 100);
  const sampleVolumeIcon = sampleVolume === 0 ? "volume-off" : sampleVolume < 0.3 ? "volume-low" : sampleVolume < 0.7 ? "volume-medium" : "volume-high";

  const openCustomEditor = onEditCustomSoundSet;

  const soundOptions = [
    ...BUILTIN_SOUND_SETS.map(key => ({ key, label: t("soundSets", key as keyof typeof import("@/lib/i18n.data").translations.soundSets), isCustom: false })),
    ...Object.entries(customSoundSets).map(([key, config]) => ({ key: key as SoundSet, label: config.name, isCustom: true })),
  ];
  const overlayPickerOptions = [
    ...BUILTIN_SOUND_SETS.map(value => ({ value, label: t("soundSets", value as keyof typeof import("@/lib/i18n.data").translations.soundSets) })),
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
      <SettingsGroup title={t("settings", "volume")} summary={`${pct}%`} testID="settings-sound-volume">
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
                { width: `${normalizedVolume * 100}%` as any, backgroundColor: normalizedVolume >= 0.8 ? "#FF6B35" : C.accent },
              ]}
            />
          </View>
          <View
            style={[
              styles.sliderThumb,
              { left: `${normalizedVolume * 100}%` as any, backgroundColor: normalizedVolume >= 0.8 ? "#FF6B35" : C.accent },
            ]}
          />
        </View>
        {normalizedVolume >= 0.8 && (
          <Text style={[styles.volumeWarning]}>{t("settings", "volumeWarning")}</Text>
        )}
      </View>

      </SettingsGroup>
      <SettingsGroup title={t("settings", "soundFaderTitle")} testID="settings-sound-tone">
       {/* XY tone pad */}
       <View style={styles.section}>
         <XYTonePad
           tonePosition={tonePosition ?? { x: 0, y: 0 }}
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
       </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      </SettingsGroup>
      {showsBarControls && <SettingsGroup title={language === "ko" ? "샘플 볼륨" : "Sample volume"} testID="settings-sound-samples">
      {/* Sample Volume */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name={sampleVolumeIcon as any} size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "sampleVolume")}</Text>
          <Text style={[styles.sectionValue, { color: C.accent }]}>{sampleVolPct}%</Text>
        </View>
        <View
          ref={sampleTrackRef}
          style={styles.sliderContainer}
          onLayout={onSampleTrackLayout}
          {...sampleNativePanHandlers}
          {...(Platform.OS === "web" ? { onMouseDown: handleSampleWebMouse } as any : {})}
        >
          <View style={styles.sliderTrack}>
            <View
              style={[styles.sliderFill, { width: `${sampleVolume * 100}%` as any, backgroundColor: sampleVolume >= 0.8 ? "#FF6B35" : C.accent }]}
            />
          </View>
          <View
            style={[styles.sliderThumb, { left: `${sampleVolume * 100}%` as any, backgroundColor: sampleVolume >= 0.8 ? "#FF6B35" : C.accent }]}
          />
        </View>
        {sampleVolume >= 0.8 && (
          <Text style={[styles.volumeWarning]}>{t("settings", "sampleVolumeWarning")}</Text>
        )}
      </View>
      </SettingsGroup>}

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      {/* Voice count */}
      <SettingsGroup title={language === "ko" ? "음성 카운트" : "Voice count"} testID="settings-sound-voice">
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="chatbubble-ellipses-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text, flex: 1 }]}>
            {language === "ko" ? "음성 카운트" : "Voice count"}
          </Text>
        </View>
        <View style={{ marginTop: Spacing.sm }}>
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

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      {/* Sound Set */}
      </SettingsGroup>
      <SettingsGroup title={language === "ko" ? "메트로놈 소리" : "Metronome sound"} summary={String(soundSet)} testID="settings-sound-set">
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <MaterialCommunityIcons name="music-note-eighth" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "soundSet")}</Text>
        </View>

        <View style={{ marginTop: Spacing.sm, gap: Spacing.xxs }}>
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
        </View>
        <SoundSetOverlayPicker
          visible={overlayBase !== null}
          base={overlayBase}
          selected={overlayBase ? soundSetOverlays[overlayBase] : undefined}
          options={selectableOverlayOptions}
          onSelect={(value) => { if (overlayBase) updateOverlay(overlayBase, value); }}
          onClose={() => setOverlayBase(null)}
        />
      </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      {/* Audio offset */}
      </SettingsGroup>
      <SettingsGroup title={t("settings", "audioOffset")} summary={`${audioOffsetMs} ms`} testID="settings-sound-offset">
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="timer-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "audioOffset")}</Text>
          <HelpIcon title={t("settings", "audioOffset")} message={t("settings", "audioOffsetHelp")} />
          <Text style={[styles.sectionValue, { color: C.accent }]}>
            {audioOffsetMs > 0 ? "+" : ""}{audioOffsetMs}ms
          </Text>
        </View>
        <View style={styles.offsetRow}>
          <Pressable style={styles.offsetBtn} onPress={() => { onAudioOffsetChange(Math.max(-200, audioOffsetMs - 5)); if (Platform.OS !== "web") Haptics.selectionAsync(); }}>
            <Ionicons name="remove" size={S.ms(18, 0.4)} color={C.text} />
          </Pressable>
          <Pressable style={styles.offsetBtn} onPress={() => { onAudioOffsetChange(Math.max(-200, audioOffsetMs - 1)); if (Platform.OS !== "web") Haptics.selectionAsync(); }}>
            <Text style={styles.offsetBtnText}>-1</Text>
          </Pressable>
          <Pressable style={[styles.offsetBtn, styles.offsetResetBtn]} onPress={() => { onAudioOffsetChange(0); if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
            <Text style={styles.offsetResetText}>0</Text>
          </Pressable>
          <Pressable style={styles.offsetBtn} onPress={() => { onAudioOffsetChange(Math.min(200, audioOffsetMs + 1)); if (Platform.OS !== "web") Haptics.selectionAsync(); }}>
            <Text style={styles.offsetBtnText}>+1</Text>
          </Pressable>
          <Pressable style={styles.offsetBtn} onPress={() => { onAudioOffsetChange(Math.min(200, audioOffsetMs + 5)); if (Platform.OS !== "web") Haptics.selectionAsync(); }}>
            <Ionicons name="add" size={S.ms(18, 0.4)} color={C.text} />
          </Pressable>
        </View>
        <Text style={[styles.offsetHint, { color: C.textTertiary }]}>{t("settings", "audioOffsetHint")}</Text>
      </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      {/* Timer stop mode */}
      </SettingsGroup>
      <SettingsGroup title={t("settings", "timerStop")} testID="settings-sound-timer">
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="stop-circle-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "timerStop")}</Text>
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
        <Text style={[styles.offsetHint, { color: C.textTertiary }]}>
          {timerStopMode === "end-of-cycle" ? t("settings", "timerStopHintEndCycle") : t("settings", "timerStopHintImmediate")}
        </Text>
      </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      </SettingsGroup>
      {isGlobal && <SettingsGroup title={language === "ko" ? "백그라운드·중단 복구" : "Background and recovery"} testID="settings-sound-background">
      {/* Background play */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="play-circle-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "backgroundPlay")}</Text>
          <Switch
            value={backgroundPlay}
            disabled={Platform.OS === "web"}
            onValueChange={onBackgroundPlayChange}
            trackColor={{ false: C.surfaceLight, true: C.accentMuted }}
            thumbColor={backgroundPlay ? C.accent : C.textSecondary}
            style={{ transform: [{ scale: 0.85 }] }}
          />
        </View>
        {Platform.OS === "web" && <Text style={[styles.offsetHint, { color: C.textTertiary }]}>{t("settings", "webBackgroundHint")}</Text>}
      </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      {/* Playback notification popup */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="notifications-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "playbackNotifications")}</Text>
          <Switch
            value={playbackNotifications}
            disabled={Platform.OS === "web"}
            onValueChange={onPlaybackNotificationsChange}
            trackColor={{ false: C.surfaceLight, true: C.accentMuted }}
            thumbColor={playbackNotifications ? C.accent : C.textSecondary}
            style={{ transform: [{ scale: 0.85 }] }}
          />
        </View>
        <Text style={[styles.offsetHint, { color: C.textTertiary }]}>{t("settings", Platform.OS === "web" ? "webNativeOnly" : "playbackNotificationsHint")}</Text>
      </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      {/* Auto resume */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="call-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "autoResumeAfterInterruption")}</Text>
          <Switch
            value={autoResumeAfterInterruption}
            onValueChange={onAutoResumeAfterInterruptionChange}
            trackColor={{ false: C.surfaceLight, true: C.accentMuted }}
            thumbColor={autoResumeAfterInterruption ? C.accent : C.textSecondary}
            style={{ transform: [{ scale: 0.85 }] }}
          />
        </View>
        <Text style={[styles.offsetHint, { color: C.textTertiary }]}>{t("settings", "autoResumeAfterInterruptionHint")}</Text>
      </View>
      </SettingsGroup>}
    </>
  );
}
