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
import { Spacing } from "@/constants/tokens";
import { useTheme } from "@/contexts/ThemeContext";
import { LogoBanner } from "@/components/brand/LogoBanner";
import { logoBannerHeight } from "@/components/brand/logo-banner-layout";
import { applyAppIcon } from "@/lib/app-icon";
import { baseAccent, logoColors } from "@/lib/brand-theme";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import type { FlashMode, HapticMode, SoundSet, BuiltinSoundSet, SoundRole, CustomSoundSetConfig } from "@/lib/storage";
import type { BarRandomConfig } from "@/lib/bar-random-session";
import type { TonePosition } from "@/lib/metronome-tone-dsp";
import type { PrepareTonePreview } from "@/hooks/useTonePreview";
import { SoundPreviewPlayers, type SoundPreviewHandle } from "./settings/SoundPreviewPlayers";
import { SettingsPageHeader } from "./settings/SettingsPageHeader";
import { SettingsThemeTab } from "./settings/SettingsThemeTab";
import { SettingsSoundTab } from "./settings/SettingsSoundTab";
import { CustomSoundSetEditor } from "@/components/CustomSoundSetEditor";
import { SettingsKeyboardTab } from "./settings/SettingsKeyboardTab";

type SettingsTab = "theme" | "sound" | "keyboard" | "practice" | "profile";
export type SettingsScope = "global" | "beat" | "bar" | "note";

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
  hapticOffsetMs: number;
  onHapticOffsetChange: (value: number) => void;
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
  noteNextSwapped?: boolean;
  onNoteNextSwappedChange?: (val: boolean) => void;
  landscapeReversed: boolean;
  onLandscapeReversedChange: (val: boolean) => void;
  barLandscapeReversed?: boolean;
  onBarLandscapeReversedChange?: (val: boolean) => void;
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
  practiceCameraSettings?: import("@/lib/practice-camera-types").PracticeCameraSettings;
  onPracticeCameraSettingsChange?: (patch: Partial<import("@/lib/practice-camera-types").PracticeCameraSettings>) => void;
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
  hapticOffsetMs,
  onHapticOffsetChange,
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
  noteNextSwapped,
  onNoteNextSwappedChange,
  landscapeReversed,
  onLandscapeReversedChange,
  barLandscapeReversed = false,
  onBarLandscapeReversedChange,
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
  practiceCameraSettings,
  onPracticeCameraSettingsChange,
  practiceBookContent,
  profileContent,
}: SettingsModalProps) {
  const { colors: C, themeColor, customHex, themeMode } = useTheme();
  const S = useScale();
  const styles = make_styles(C);
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState<SettingsTab>("theme");
  // Keep the editor above the responsive tab branches so rotating cannot
  // unmount a draft or unexpectedly dismiss the child modal.
  const [editingCustomSlot, setEditingCustomSlot] = useState<string | null>(null);
  useEffect(() => { if (!visible) setEditingCustomSlot(null); }, [visible]);
  // Runs when the screen closes, whether it is hidden or unmounted.
  useEffect(() => visible ? () => { void applyAppIcon("finished-choosing"); } : undefined, [visible]);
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
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    const practiceAvailable = !!practiceBookContent
      && (scope === "beat" || scope === "bar" || scope === "note");
    if (
      (activeTab === "practice" && !practiceAvailable)
      || (activeTab === "profile" && (scope !== "global" || !profileContent))
    ) {
      setActiveTab("theme");
    }
  }, [scope, activeTab, practiceBookContent, profileContent]);

  const playSoundPreview = useCallback((set: SoundSet) => {
    soundPreviewRef.current?.playSoundPreview(set);
  }, []);

  const playTonePreview = useCallback((set: SoundSet) => {
    soundPreviewRef.current?.playTonePreview(set);
  }, []);

  const previewCustomSample = useCallback((sourceSet: BuiltinSoundSet, sourceRole: SoundRole) => {
    soundPreviewRef.current?.previewCustomSample(sourceSet, sourceRole);
  }, []);

  const playCustomSampleUri = useCallback((uri: string, duration: number): Promise<void> => {
    return soundPreviewRef.current?.playCustomSampleUri(uri, duration) ?? Promise.resolve();
  }, []);

  const { width: winW } = useWindowDimensions();
  const isLandscape = S.isLandscape;

  const switchTab = useCallback((tab: SettingsTab) => {
    if (activeTab === tab) return;
    if (Platform.OS !== "web") Haptics.selectionAsync();
    const tabs: SettingsTab[] = ["theme", "sound", "profile", "practice", "keyboard"];
    const currentIdx = tabs.indexOf(activeTab);
    const nextIdx = tabs.indexOf(tab);
    const slideDir = nextIdx > currentIdx ? 1 : -1;
    const nativeDriver = Platform.OS !== "web";
    setActiveTab(tab);
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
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
    ...(Platform.OS === "web" ? [{ key: "keyboard" as SettingsTab, icon: "keypad-outline", label: t("keyboard", "tabLabel") }] : []),
  ];

  const renderTabContent = () => {
    switch (activeTab) {
      case "theme":
        return (
          <SettingsThemeTab
            scope={scope}
            loggingEnabled={loggingEnabled}
            onLoggingEnabledChange={onLoggingEnabledChange}
            noteNextSwapped={noteNextSwapped}
            onNoteNextSwappedChange={onNoteNextSwappedChange}
            landscapeReversed={landscapeReversed}
            onLandscapeReversedChange={onLandscapeReversedChange}
            barLandscapeReversed={barLandscapeReversed}
            onBarLandscapeReversedChange={onBarLandscapeReversedChange}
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
            practiceCameraSettings={practiceCameraSettings}
            onPracticeCameraSettingsChange={onPracticeCameraSettingsChange}
          />
        );
      case "sound":
        return (
          <SettingsSoundTab
            onEditCustomSoundSet={setEditingCustomSlot}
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
            hapticOffsetMs={hapticOffsetMs}
            onHapticOffsetChange={onHapticOffsetChange}
            timerStopMode={timerStopMode}
            onTimerStopModeChange={onTimerStopModeChange}
            backgroundPlay={backgroundPlay}
            onBackgroundPlayChange={onBackgroundPlayChange}
            playbackNotifications={playbackNotifications}
            onPlaybackNotificationsChange={onPlaybackNotificationsChange}
            autoResumeAfterInterruption={autoResumeAfterInterruption}
            onAutoResumeAfterInterruptionChange={onAutoResumeAfterInterruptionChange}
            playSoundPreview={playSoundPreview}
            playTonePreview={playTonePreview}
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

  const pageTitle = scope === "global" ? t("settings", "title") : t("settings", scope === "beat" ? "beatTitle" : scope === "bar" ? "barTitle" : "noteTitle");
  const wide = isLandscape || winW >= 700;
  const header = (
    <SettingsPageHeader title={pageTitle} onBack={onClose} backLabel={t("a11y", "closeModal")} backTestID="settings-close" />
  );
  const tabs = TAB_ITEMS.map((tab) => {
    const active = activeTab === tab.key;
    return (
      <Pressable
        key={tab.key}
        style={wide
          ? [styles.sidebarTab, { minHeight: 44, borderColor: active ? C.accent : C.border, backgroundColor: active ? C.accentDim : C.surfaceLight }]
          : [styles.tabBtn, winW < 420 && TAB_ITEMS.length > 3 && { flexDirection: "column", gap: Spacing.xxs }, active && [styles.tabBtnActive, { borderColor: C.accent }]]}
        onPress={() => switchTab(tab.key)}
        accessibilityRole="button"
        accessibilityLabel={tab.label}
        accessibilityState={{ selected: active }}
      >
        <Ionicons name={tab.icon as any} size={S.ms(16, 0.4)} color={active ? C.accent : C.textSecondary} />
        <Text numberOfLines={1} style={[styles.tabBtnText, { color: active ? C.accent : C.textSecondary }]}>{tab.label}</Text>
      </Pressable>
    );
  });
  const body = activeTab === "practice" ? (
    <Animated.View style={{ flex: 1, minHeight: 0, paddingHorizontal: 16, opacity: tabFadeAnim, transform: [{ translateX: tabSlideAnim }] }}>
      {renderTabContent()}
    </Animated.View>
  ) : (
    <ScrollView
      ref={scrollRef}
      testID="settings-scroll"
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingTop: wide ? Spacing.sm : Spacing.md, paddingBottom: Spacing.xxl, flexGrow: 1 }}
      showsVerticalScrollIndicator={false}
      bounces={false}
      nestedScrollEnabled
    >
      <Animated.View style={{ width: "100%", maxWidth: 640, opacity: tabFadeAnim, transform: [{ translateX: tabSlideAnim }] }}>
        {renderTabContent()}
      </Animated.View>
      <View style={[{ marginTop: "auto", paddingTop: Spacing.xxl, width: "100%", maxWidth: 640 }, !wide && { width: winW - insets.left - insets.right, marginHorizontal: -Spacing.lg }]}>
        <LogoBanner
          testID="settings-logo-banner"
          colors={logoColors(baseAccent(themeColor, customHex), themeMode)}
          height={wide ? 120 : logoBannerHeight(winW, 160)}
          style={wide && { borderRadius: 14 }}
        />
      </View>
    </ScrollView>
  );

  return (
    <AnimatedModal visible={visible} onRequestClose={onClose} statusBarTranslucent>
      <View testID="settings-screen" style={{ flex: 1, backgroundColor: C.background, paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }}>
        {wide ? (
          <View style={{ flex: 1, minHeight: 0, flexDirection: "row", width: "100%", maxWidth: 900, alignSelf: "center" }}>
            <ScrollView
              style={{ width: 156, flexGrow: 0, flexShrink: 0 }}
              contentContainerStyle={{ paddingBottom: 12 }}
              showsVerticalScrollIndicator={false}
              bounces={false}
            >
              {header}
              <View style={{ paddingLeft: 12, paddingTop: Spacing.xs }}>{tabs}</View>
            </ScrollView>
            <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>{body}</View>
          </View>
        ) : (
          <>
            {header}
            <View style={[styles.tabBar, { paddingHorizontal: 16, paddingBottom: 10, gap: Spacing.sm, borderBottomWidth: 1, borderBottomColor: C.border }]}>{tabs}</View>
            {body}
          </>
        )}
      </View>

      {visible && (
        <SoundPreviewPlayers
          ref={soundPreviewRef}
          customSoundSets={customSoundSets}
          prepareTonePreview={prepareTonePreview}
          toneIdentity={JSON.stringify([soundSet, tonePosition, soundSetOverlays, volume, customSoundSets])}
        />
      )}
        <CustomSoundSetEditor visible={visible && editingCustomSlot !== null}
          slot={editingCustomSlot} customSoundSets={customSoundSets}
          onCustomSoundSetsChange={handleCustomSoundSetsChange}
          currentSoundSet={soundSet} onSoundSetChange={value => onSoundSetChange(value as SoundSet)}
          onClose={() => setEditingCustomSlot(null)} />
      </AnimatedModal>
  );
}
