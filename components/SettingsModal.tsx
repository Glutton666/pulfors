import React, { useRef, useCallback, useState, useEffect } from "react";
import {
  View,
  Text,
  Pressable,
  Platform,
  ScrollView,
  Animated,
  useWindowDimensions,
} from "react-native";
import { AnimatedModal } from "@/components/AnimatedModal";
import { make_styles } from "./SettingsModal.styles";
import { useScale } from "@/lib/scale";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import type { FlashMode, HapticMode, SoundSet, BuiltinSoundSet, SoundRole, CustomSoundSetConfig } from "@/lib/storage";
import type { BarRandomConfig } from "@/lib/bar-random-session";
import type { TonePosition } from "@/lib/metronome-tone-dsp";
import type { PrepareTonePreview } from "@/hooks/useTonePreview";
import { SoundPreviewPlayers, type SoundPreviewHandle } from "./settings/SoundPreviewPlayers";
import { SettingsThemeTab } from "./settings/SettingsThemeTab";
import { SettingsSoundTab } from "./settings/SettingsSoundTab";
import { CustomSoundSetEditor } from "@/components/CustomSoundSetEditor";
import { SampleExtractionModal } from "@/components/sample-extraction/SampleExtractionModal";
import { copyExtractedResult } from "@/lib/extracted-samples";
import { loadCustomSoundSets, saveCustomSoundSets } from "@/lib/storage";
import { cleanupPromotedSetupDraftFile } from "@/lib/setup-draft-files";
import { SettingsKeyboardTab } from "./settings/SettingsKeyboardTab";

type SettingsTab = "theme" | "sound" | "keyboard" | "practice" | "profile";
export type SettingsScope = "global" | "beat" | "bar" | "note" | "stage";

interface SettingsModalProps {
  visible: boolean;
  onClose: () => void;
  /** The screen from which settings were opened. Global settings retain the profile tab. */
  scope?: SettingsScope;
  volume: number;
  onVolumeChange: (volume: number) => void;
  sampleVolume: number;
  onSampleVolumeChange: (volume: number) => void;
  backgroundPlay: boolean;
  onBackgroundPlayChange: (value: boolean) => void;
  playbackNotifications: boolean;
  onPlaybackNotificationsChange: (value: boolean) => void;
  autoResumeAfterInterruption: boolean;
  onAutoResumeAfterInterruptionChange: (value: boolean) => void;
  soundSet: SoundSet;
  onSoundSetChange: (value: SoundSet) => void;
  tonePosition: TonePosition;
  labUnlocked?: boolean;
  voiceCountLanguage?: import("@/lib/voice-count").VoiceCountLanguage;
  voiceCountOutput?: import("@/lib/voice-count").VoiceCountOutput;
  voiceCountSpeaker?: import("@/lib/voice-count").VoiceCountSpeaker;
  onVoiceCountOutputChange?: (value: import("@/lib/voice-count").VoiceCountOutput) => void;
  onVoiceCountSpeakerChange?: (value: import("@/lib/voice-count").VoiceCountSpeaker) => void;
  onVoiceCountLanguageChange?: (value: import("@/lib/voice-count").VoiceCountLanguage) => void;
  soundSetOverlays?: import("@/lib/sound-overlays").SoundSetOverlays;
  onSoundSetOverlaysChange?: (value: import("@/lib/sound-overlays").SoundSetOverlays) => void;
  onTonePositionChange: (value: TonePosition) => void;
  prepareTonePreview: PrepareTonePreview;
  layerSoundSets: Record<number, SoundSet>;
  onLayerSoundSetsChange: (value: Record<number, SoundSet>) => void;
  flashMode: FlashMode;
  onFlashModeChange: (value: FlashMode) => void;
  hapticMode: HapticMode;
  onHapticModeChange: (value: HapticMode) => void;
  audioOffsetMs: number;
  onAudioOffsetChange: (value: number) => void;
  timerStopMode: "immediate" | "end-of-cycle";
  onTimerStopModeChange: (value: "immediate" | "end-of-cycle") => void;
  loggingEnabled: boolean;
  onLoggingEnabledChange: (val: boolean) => void;
  username: string;
  onUsernameChange: (val: string) => void;
  roomTrackingActive: boolean;
  trackingRoomName: string | null;
  onStartRoomTracking: (room: { id: string; name: string }) => void;
  onStopRoomTracking: () => void;
  onResetApp?: () => void;
  customSoundSets: Record<string, CustomSoundSetConfig>;
  onCustomSoundSetsChange: (configs: Record<string, CustomSoundSetConfig>) => void;
  landscapeReversed: boolean;
  onLandscapeReversedChange: (val: boolean) => void;
  showLandscapeImage: boolean;
  onShowLandscapeImageChange: (val: boolean) => void;
  beatDirection: "cw" | "ccw";
  onBeatDirectionChange: (val: "cw" | "ccw") => void;
  barMetronomeChannel: import("@/lib/stereo-channel").SampleChannel;
  onBarMetronomeChannelChange: (val: import("@/lib/stereo-channel").SampleChannel) => void;
  barCellOpacity: number;
  onBarCellOpacityChange: (val: number) => void;
  barRowHeight: number;
  onBarRowHeightChange: (val: number) => void;
  barStaffNotation: boolean;
  onBarStaffNotationChange: (val: boolean) => void;
  beatStaffNotation: boolean;
  onBeatStaffNotationChange: (val: boolean) => void;
  randomBarConfig: BarRandomConfig;
  onRandomBarConfigChange: (config: BarRandomConfig) => void;
  onShowOnboarding?: () => void;
  onEnterNoteMode?: () => void;
  keyBindings?: import("@/lib/keyboard-bindings").KeyBindingsMap;
  onKeyBindingsChange?: (kb: import("@/lib/keyboard-bindings").KeyBindingsMap) => void;
  stageSettings?: import("@/lib/storage").StageSettings;
  stagePracticeBook?: import("@/lib/storage").PracticeEntry[];
  onStageSettingsChange?: (patch: Partial<import("@/lib/storage").StageSettings>) => void;
  practiceBookContent?: React.ReactNode;
  profileContent?: React.ReactNode;
}

export function SettingsModal({
  visible,
  onClose,
  scope = "global",
  volume,
  onVolumeChange,
  sampleVolume,
  onSampleVolumeChange,
  backgroundPlay,
  onBackgroundPlayChange,
  playbackNotifications,
  onPlaybackNotificationsChange,
  autoResumeAfterInterruption,
  onAutoResumeAfterInterruptionChange,
  soundSet,
  onSoundSetChange,
  tonePosition,
  labUnlocked = false,
  voiceCountLanguage, onVoiceCountLanguageChange, soundSetOverlays, onSoundSetOverlaysChange,
  voiceCountOutput, onVoiceCountOutputChange, voiceCountSpeaker, onVoiceCountSpeakerChange,
  prepareTonePreview,
  onTonePositionChange,
  layerSoundSets,
  onLayerSoundSetsChange,
  flashMode,
  onFlashModeChange,
  hapticMode,
  onHapticModeChange,
  audioOffsetMs,
  onAudioOffsetChange,
  timerStopMode,
  onTimerStopModeChange,
  loggingEnabled,
  onLoggingEnabledChange,
  username,
  onUsernameChange,
  roomTrackingActive,
  trackingRoomName,
  onStartRoomTracking,
  onStopRoomTracking,
  onResetApp,
  customSoundSets,
  onCustomSoundSetsChange,
  landscapeReversed,
  onLandscapeReversedChange,
  beatDirection,
  onBeatDirectionChange,
  barMetronomeChannel,
  onBarMetronomeChannelChange,
  barCellOpacity,
  onBarCellOpacityChange,
  barRowHeight,
  onBarRowHeightChange,
  barStaffNotation,
  onBarStaffNotationChange,
  beatStaffNotation,
  onBeatStaffNotationChange,
  randomBarConfig,
  onRandomBarConfigChange,
  onShowOnboarding,
  keyBindings: keyBindingsProp,
  onKeyBindingsChange,
  stageSettings,
  stagePracticeBook,
  onStageSettingsChange,
  practiceBookContent,
  profileContent,
}: SettingsModalProps) {
  const { colors: C } = useTheme();
  const S = useScale();
  const styles = make_styles(C);
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState<SettingsTab>("theme");
  // Keep the editor above the responsive tab branches so rotating cannot
  // unmount a draft or unexpectedly dismiss the child modal.
  const [editingCustomSlot, setEditingCustomSlot] = useState<string | null>(null);
  const [extractingSample, setExtractingSample] = useState(false);
  useEffect(() => { if (!labUnlocked) setExtractingSample(false); }, [labUnlocked]);
  useEffect(() => { if (!visible) setEditingCustomSlot(null); }, [visible]);
  const handleCustomSoundSetsChange = useCallback((configs: Record<string, CustomSoundSetConfig>) => {
    const removed = new Set(Object.keys(customSoundSets).filter(slot => !(slot in configs)));
    if (removed.size) {
      onSoundSetOverlaysChange?.(Object.fromEntries(
        Object.entries(soundSetOverlays ?? {}).filter(([base, overlay]) => !removed.has(base) && !removed.has(overlay ?? "")),
      ) as Partial<Record<SoundSet, SoundSet>>);
    }
    onCustomSoundSetsChange(configs);
  }, [customSoundSets, soundSetOverlays, onSoundSetOverlaysChange, onCustomSoundSetsChange]);
  const tabFadeAnim = useRef(new Animated.Value(1)).current;
  const tabSlideAnim = useRef(new Animated.Value(0)).current;
  const soundPreviewRef = useRef<SoundPreviewHandle>(null);

  useEffect(() => {
    const practiceAvailable = !!practiceBookContent
      && (scope === "beat" || scope === "bar" || scope === "note");
    if (
      (scope === "stage" && activeTab === "keyboard")
      || (activeTab === "practice" && !practiceAvailable)
      || (activeTab === "profile" && (scope !== "global" || !profileContent))
    ) {
      setActiveTab("theme");
    }
  }, [scope, activeTab, practiceBookContent, profileContent]);

  const playSoundPreview = useCallback((set: SoundSet) => {
    soundPreviewRef.current?.playSoundPreview(set);
  }, []);

  const previewCustomSample = useCallback((sourceSet: BuiltinSoundSet, sourceRole: SoundRole) => {
    soundPreviewRef.current?.previewCustomSample(sourceSet, sourceRole);
  }, []);

  const playCustomSampleUri = useCallback((uri: string, duration: number): Promise<void> => {
    return soundPreviewRef.current?.playCustomSampleUri(uri, duration) ?? Promise.resolve();
  }, []);

  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const { width: winW, height: winH } = useWindowDimensions();
  const isLandscape = S.isLandscape;
  const isTablet = S.isTablet;
  const cardMaxWidth = isTablet ? 600 : (isLandscape ? Math.min(winW * 0.92, 900) : 540);
  const sheetTopMargin = (insets.top || webTopInset) + 16;
  const maxSheetHeight = isLandscape
    ? Math.min(winH * 0.96, Math.max(160, winH - sheetTopMargin - 16))
    : winH * 0.9;

  const switchTab = useCallback((tab: SettingsTab) => {
    if (activeTab === tab) return;
    if (Platform.OS !== "web") Haptics.selectionAsync();
    const tabs: SettingsTab[] = ["theme", "sound", "profile", "practice", "keyboard"];
    const currentIdx = tabs.indexOf(activeTab);
    const nextIdx = tabs.indexOf(tab);
    const slideDir = nextIdx > currentIdx ? 1 : -1;
    const nativeDriver = Platform.OS !== "web";
    setActiveTab(tab);
    // Practice uses a different scroll container. Unmounting its animated view
    // can stop a shared fade at zero, leaving the next tab invisible.
    if (activeTab === "practice" || tab === "practice") {
      tabFadeAnim.stopAnimation();
      tabSlideAnim.stopAnimation();
      tabFadeAnim.setValue(1);
      tabSlideAnim.setValue(0);
      return;
    }
    if (
      typeof tabFadeAnim.setValue !== "function"
      || typeof tabSlideAnim.setValue !== "function"
      || typeof Animated.parallel !== "function"
      || typeof Animated.timing !== "function"
    ) {
      return;
    }
    tabFadeAnim.setValue(0);
    tabSlideAnim.setValue(slideDir * 30);
    Animated.parallel([
      Animated.timing(tabFadeAnim, { toValue: 1, duration: 180, useNativeDriver: nativeDriver }),
      Animated.timing(tabSlideAnim, { toValue: 0, duration: 180, useNativeDriver: nativeDriver }),
    ]).start();
  }, [activeTab, tabFadeAnim, tabSlideAnim]);

  const TAB_ITEMS: { key: SettingsTab; icon: string; label: string }[] = [
    { key: "theme", icon: "color-palette-outline", label: t("settings", "themeTab") },
    { key: "sound", icon: "musical-notes-outline", label: t("settings", "soundTab") },
    ...(scope === "global" && profileContent
      ? [{ key: "profile" as SettingsTab, icon: "construct-outline", label: t("settings", "appManagement") }]
      : []),
    ...(practiceBookContent && (scope === "beat" || scope === "bar" || scope === "note")
      ? [{ key: "practice" as SettingsTab, icon: "book-outline", label: t("settings", "practiceTab") }]
      : []),
    ...(Platform.OS === "web" && scope !== "stage" ? [{ key: "keyboard" as SettingsTab, icon: "keypad-outline", label: t("keyboard", "tabLabel") }] : []),
  ];

  const renderTabContent = () => {
    switch (activeTab) {
      case "theme":
        return (
          <SettingsThemeTab
            scope={scope}
            loggingEnabled={loggingEnabled}
            onLoggingEnabledChange={onLoggingEnabledChange}
            landscapeReversed={landscapeReversed}
            onLandscapeReversedChange={onLandscapeReversedChange}
            beatDirection={beatDirection}
            onBeatDirectionChange={onBeatDirectionChange}
            barMetronomeChannel={barMetronomeChannel}
            onBarMetronomeChannelChange={onBarMetronomeChannelChange}
            barCellOpacity={barCellOpacity}
            onBarCellOpacityChange={onBarCellOpacityChange}
            barRowHeight={barRowHeight}
            onBarRowHeightChange={onBarRowHeightChange}
            barStaffNotation={barStaffNotation}
            onBarStaffNotationChange={onBarStaffNotationChange}
            beatStaffNotation={beatStaffNotation}
            onBeatStaffNotationChange={onBeatStaffNotationChange}
            randomBarConfig={randomBarConfig}
            onRandomBarConfigChange={onRandomBarConfigChange}
            flashMode={flashMode}
            onFlashModeChange={onFlashModeChange}
            hapticMode={hapticMode}
            onHapticModeChange={onHapticModeChange}
            stageSettings={stageSettings}
            stagePracticeBook={stagePracticeBook}
            onStageSettingsChange={onStageSettingsChange}
          />
        );
      case "sound":
        return (
          <SettingsSoundTab
            onEditCustomSoundSet={setEditingCustomSlot}
            onExtractSample={() => { if (labUnlocked) setExtractingSample(true); }}
            scope={scope}
            volume={volume}
            onVolumeChange={onVolumeChange}
            sampleVolume={sampleVolume}
            onSampleVolumeChange={onSampleVolumeChange}
            soundSet={soundSet}
            onSoundSetChange={onSoundSetChange}
            tonePosition={tonePosition}
            labUnlocked={labUnlocked}
            voiceCountLanguage={voiceCountLanguage}
            voiceCountOutput={voiceCountOutput}
            voiceCountSpeaker={voiceCountSpeaker}
            onVoiceCountOutputChange={onVoiceCountOutputChange}
            onVoiceCountSpeakerChange={onVoiceCountSpeakerChange}
            onVoiceCountLanguageChange={onVoiceCountLanguageChange}
            soundSetOverlays={soundSetOverlays}
            onSoundSetOverlaysChange={onSoundSetOverlaysChange}
            onTonePositionChange={onTonePositionChange}
            layerSoundSets={layerSoundSets}
            onLayerSoundSetsChange={onLayerSoundSetsChange}
            customSoundSets={customSoundSets}
            onCustomSoundSetsChange={onCustomSoundSetsChange}
            audioOffsetMs={audioOffsetMs}
            onAudioOffsetChange={onAudioOffsetChange}
            timerStopMode={timerStopMode}
            onTimerStopModeChange={onTimerStopModeChange}
            backgroundPlay={backgroundPlay}
            onBackgroundPlayChange={onBackgroundPlayChange}
            playbackNotifications={playbackNotifications}
            onPlaybackNotificationsChange={onPlaybackNotificationsChange}
            autoResumeAfterInterruption={autoResumeAfterInterruption}
            onAutoResumeAfterInterruptionChange={onAutoResumeAfterInterruptionChange}
            playSoundPreview={playSoundPreview}
            previewCustomSample={previewCustomSample}
            playCustomSampleUri={playCustomSampleUri}
          />
        );
      case "keyboard":
        return (
          <SettingsKeyboardTab
            keyBindings={keyBindingsProp}
            onKeyBindingsChange={onKeyBindingsChange}
            scope={scope}
          />
        );
      case "practice":
        return practiceBookContent ?? null;
      case "profile":
        return scope === "global" ? profileContent ?? null : null;
    }
  };

  return (
    <AnimatedModal
      visible={visible}
      transparent
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable style={styles.overlay} onPress={onClose}>
        <ScrollView
          style={{ marginTop: sheetTopMargin }}
          contentContainerStyle={[
            styles.scrollContent,
            {
              maxWidth: cardMaxWidth,
              alignSelf: "center" as const,
              width: "100%",
              paddingBottom: isLandscape ? 16 : 80,
            },
          ]}
          showsVerticalScrollIndicator={false}
          bounces={false}
          scrollEnabled={activeTab !== "practice"}
          onStartShouldSetResponder={() => true}
        >
          <Pressable
            style={[
              styles.sheet,
              { backgroundColor: C.surface, borderColor: C.border },
              isLandscape && { height: maxSheetHeight, maxHeight: maxSheetHeight },
              activeTab === "practice" && { height: maxSheetHeight, maxHeight: maxSheetHeight },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            {isLandscape ? (
              <View style={{ flexDirection: "row", flex: 1, minHeight: 0 }}>
                <ScrollView
                  style={{ width: 120, flexGrow: 0, flexShrink: 0 }}
                  contentContainerStyle={{ paddingBottom: 12 }}
                  showsVerticalScrollIndicator={false}
                  bounces={false}
                >
                  <View style={[styles.header, { marginBottom: 12 }]}>
                    <Text style={[styles.title, { color: C.text }]}>{t("settings", "title")}</Text>
                    <Pressable onPress={onClose} hitSlop={12} testID="settings-close" accessibilityRole="button" accessibilityLabel={t("a11y", "closeModal")}>
                      <Ionicons name="close" size={S.ms(22, 0.4)} color={C.textSecondary} />
                    </Pressable>
                  </View>
                  <View>
                    {TAB_ITEMS.map((tab) => (
                      <Pressable
                        key={tab.key}
                        style={[styles.sidebarTab, { borderColor: activeTab === tab.key ? C.accent : C.border, backgroundColor: activeTab === tab.key ? C.accentDim : C.surfaceLight }]}
                        onPress={() => switchTab(tab.key)}
                        accessibilityRole="button"
                        accessibilityLabel={tab.label}
                        accessibilityState={{ selected: activeTab === tab.key }}
                      >
                        <Ionicons name={tab.icon as any} size={S.ms(16, 0.4)} color={activeTab === tab.key ? C.accent : C.textSecondary} />
                        <Text style={[styles.tabBtnText, { color: activeTab === tab.key ? C.accent : C.textSecondary }]}>{tab.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
                <View style={[styles.verticalDivider, { backgroundColor: C.border }]} />
                {activeTab === "practice" ? (
                  <View style={{ flex: 1, minHeight: 0 }}>
                    <Animated.View style={{ flex: 1, minHeight: 0, paddingLeft: 16, paddingBottom: 16, opacity: tabFadeAnim, transform: [{ translateY: tabSlideAnim }] }}>
                      {renderTabContent()}
                    </Animated.View>
                  </View>
                ) : (
                  <ScrollView
                    style={{ flex: 1 }}
                    contentContainerStyle={{ paddingLeft: 16, paddingBottom: 16 }}
                    showsVerticalScrollIndicator={false}
                    bounces={false}
                  >
                    <Animated.View style={{ opacity: tabFadeAnim, transform: [{ translateY: tabSlideAnim }] }}>
                      {renderTabContent()}
                    </Animated.View>
                  </ScrollView>
                )}
              </View>
            ) : (
              <>
                <View style={styles.header}>
                  <Text style={[styles.title, { color: C.text }]}>{t("settings", "title")}</Text>
                  <Pressable onPress={onClose} hitSlop={12} testID="settings-close" accessibilityRole="button" accessibilityLabel={t("a11y", "closeModal")}>
                    <Ionicons name="close" size={S.ms(22, 0.4)} color={C.textSecondary} />
                  </Pressable>
                </View>
                <View style={styles.tabBar}>
                  {TAB_ITEMS.map((tab) => (
                    <Pressable
                      key={tab.key}
                      style={[styles.tabBtn, winW < 420 && TAB_ITEMS.length > 3 && { flexDirection: "column" }, activeTab === tab.key && [styles.tabBtnActive, { borderColor: C.accent }]]}
                      onPress={() => switchTab(tab.key)}
                      accessibilityRole="button"
                      accessibilityLabel={tab.label}
                      accessibilityState={{ selected: activeTab === tab.key }}
                    >
                      <Ionicons
                        name={tab.icon as any}
                        size={S.ms(16, 0.4)}
                        color={activeTab === tab.key ? C.accent : C.textSecondary}
                      />
                      <Text style={[styles.tabBtnText, { color: C.textSecondary }, activeTab === tab.key && { color: C.accent }]}>{tab.label}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={[styles.divider, { backgroundColor: C.border }]} />
                <Animated.View style={[
                  activeTab === "practice" && { flex: 1, minHeight: 0 },
                  { opacity: tabFadeAnim, transform: [{ translateX: tabSlideAnim }] },
                ]}>
                  {renderTabContent()}
                </Animated.View>
              </>
            )}
          </Pressable>
        </ScrollView>
      </Pressable>

      {visible && (
        <SoundPreviewPlayers
          ref={soundPreviewRef}
          customSoundSets={customSoundSets}
          prepareTonePreview={prepareTonePreview}
          toneIdentity={JSON.stringify([soundSet, tonePosition, soundSetOverlays, volume, customSoundSets])}
        />
      )}
        {visible && labUnlocked && extractingSample && <SampleExtractionModal
          onClose={() => setExtractingSample(false)}
          initialSet={["custom1", "custom2", "custom3"].includes(soundSet) ? soundSet : "custom1"}
          setNames={Object.fromEntries(Object.entries(customSoundSets).map(([key, value]) => [key, value.name]))}
          onApply={async (sample, role, target) => {
            if (!["custom1", "custom2", "custom3"].includes(target)) throw new Error("Invalid sound target");
            const current = await loadCustomSoundSets();
            const config: CustomSoundSetConfig = current[target] ?? {
              name: sample.name,
              strong: { type: "builtin", sourceSet: "classic", sourceRole: "strong", duration: 0.5 },
              accent: { type: "builtin", sourceSet: "classic", sourceRole: "high", duration: 0.5 },
              normal: { type: "builtin", sourceSet: "classic", sourceRole: "low", duration: 0.5 },
            };
            const uri = await copyExtractedResult(sample);
            const updated = { ...current, [target]: { ...config, [role]: {
              type: "custom" as const, sampleUri: uri, sampleName: sample.name, duration: sample.duration,
            } } };
            await saveCustomSoundSets(updated);
            const verified = await loadCustomSoundSets();
            if (verified[target]?.[role].sampleUri !== uri) {
              await cleanupPromotedSetupDraftFile(uri).catch(() => {});
              throw new Error("Could not save the applied sound");
            }
            handleCustomSoundSetsChange(updated);
            onSoundSetChange(target as SoundSet);
          }} />}
        <CustomSoundSetEditor visible={visible && editingCustomSlot !== null}
          slot={editingCustomSlot} customSoundSets={customSoundSets}
          onCustomSoundSetsChange={handleCustomSoundSetsChange}
          currentSoundSet={soundSet} onSoundSetChange={value => onSoundSetChange(value as SoundSet)}
          onClose={() => setEditingCustomSlot(null)} />
      </AnimatedModal>
  );
}
