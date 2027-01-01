import React, { useState } from "react";
import { HubMotionEditor } from "@/components/settings/HubMotionEditor";
import {
  View,
  Text,
  Pressable,
  Platform,
  ScrollView,
  Switch,
  TextInput,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SettingsPageHeader } from "@/components/settings/SettingsPageHeader";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { useScale } from "@/lib/scale";
import { Radius, FontSize, Spacing } from "@/constants/tokens";
import { supportsThemedAppIcon } from "@/lib/app-icon";
import { PRESET_COLORS, HUE_COLORS } from "@/constants/color-presets";
import { useTheme } from "@/contexts/ThemeContext";
import { SettingsGroup } from "@/components/setup/SettingsGroup";
import { onAccentColor } from "@/lib/color-contrast";
import { useLanguage } from "@/contexts/LanguageContext";
import { LANGUAGE_OPTIONS } from "@/lib/i18n";
import type { FlashMode, HapticMode } from "@/lib/storage";
import {
  DEFAULT_PRACTICE_CAMERA_SETTINGS,
  TIMELAPSE_MAX_INTERVAL_SEC,
  TIMELAPSE_MIN_INTERVAL_SEC,
  PRACTICE_CAMERA_RESOLUTIONS,
  TIMELAPSE_MEMORY_WARN_BYTES,
  type PracticeCameraSettings,
} from "@/lib/practice-camera-types";
import { estimateTimelapseMemoryMB } from "@/lib/practice-camera-state";
import type { SampleChannel } from "@/lib/stereo-channel";
import type { BarRandomConfig } from "@/lib/bar-random-session";
import { make_styles } from "@/components/SettingsModal.styles";
import { getTripleOptions, TripleSelector } from "@/components/SettingsModal.helpers";
import { HelpIcon } from "@/components/HelpIcon";
import { AnimatedModal } from "@/components/AnimatedModal";
import type { SettingsScope } from "@/components/SettingsModal";
import { BeatIndicatorStylePicker } from "@/components/BeatIndicatorStylePicker";
import { SettingsBarDisplayPicker } from "@/components/settings/SettingsBarDisplayPicker";

interface SettingsThemeTabProps {
  scope: SettingsScope;
  loggingEnabled: boolean;
  onLoggingEnabledChange: (val: boolean) => void;
  noteNextSwapped?: boolean;
  onNoteNextSwappedChange?: (val: boolean) => void;
  landscapeReversed: boolean;
  onLandscapeReversedChange: (val: boolean) => void;
  barLandscapeReversed?: boolean;
  onBarLandscapeReversedChange?: (val: boolean) => void;
  beatDirection: "cw" | "ccw";
  onBeatDirectionChange: (val: "cw" | "ccw") => void;
  barMetronomeChannel: SampleChannel;
  onBarMetronomeChannelChange: (val: SampleChannel) => void;
  barCellOpacity: number;
  onBarCellOpacityChange: (val: number) => void;
  barRowHeight: number;
  onBarRowHeightChange: (val: number) => void;
  barStaffNotation: boolean;
  onBarStaffNotationChange: (val: boolean) => void;
  beatStaffNotation?: boolean;
  onBeatStaffNotationChange?: (val: boolean) => void;
  randomBarConfig: BarRandomConfig;
  onRandomBarConfigChange: (config: BarRandomConfig) => void;
  flashMode: FlashMode;
  onFlashModeChange: (value: FlashMode) => void;
  hapticMode: HapticMode;
  onHapticModeChange: (value: HapticMode) => void;
  practiceCameraSettings?: PracticeCameraSettings;
  onPracticeCameraSettingsChange?: (patch: Partial<PracticeCameraSettings>) => void;
}

export function SettingsThemeTab({
  scope,
  loggingEnabled,
  onLoggingEnabledChange,
  noteNextSwapped = false,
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
  beatStaffNotation = false,
  onBeatStaffNotationChange = () => {},
  randomBarConfig,
  onRandomBarConfigChange,
  flashMode,
  onFlashModeChange,
  hapticMode,
  onHapticModeChange,
  practiceCameraSettings = DEFAULT_PRACTICE_CAMERA_SETTINGS,
  onPracticeCameraSettingsChange,
}: SettingsThemeTabProps) {
  const { themeColor, customHex, themeMode, setThemeColor, setCustomHex, setThemeMode, colors: C, addHubImage, iconFollowsTheme, setIconFollowsTheme } = useTheme();
  const S = useScale();
  const insets = useSafeAreaInsets();
  const styles = make_styles(C);
  const { language, setLanguage, t } = useLanguage();
  const [showCustomPicker, setShowCustomPicker] = useState(themeColor === "custom");
  const [hexInput, setHexInput] = useState(customHex);
  const [showLoggingInfo, setShowLoggingInfo] = useState(false);
  const isGlobal = scope === "global";
  const showsBeatControls = scope === "beat";
  const showsBarControls = scope === "bar";

  const hueTrackRef = React.useRef<View>(null);
  const hueTrackWidthRef = React.useRef(0);

  const hueFromPosition = React.useCallback((ratio: number): string => {
    const r = Math.max(0, Math.min(1, ratio));
    const segment = r * (HUE_COLORS.length - 1);
    const idx = Math.floor(segment);
    const t2 = segment - idx;
    const c1 = HUE_COLORS[Math.min(idx, HUE_COLORS.length - 1)];
    const c2 = HUE_COLORS[Math.min(idx + 1, HUE_COLORS.length - 1)];
    const r1 = parseInt(c1.slice(1, 3), 16), g1 = parseInt(c1.slice(3, 5), 16), b1 = parseInt(c1.slice(5, 7), 16);
    const r2 = parseInt(c2.slice(1, 3), 16), g2 = parseInt(c2.slice(3, 5), 16), b2 = parseInt(c2.slice(5, 7), 16);
    const rr = Math.round(r1 + (r2 - r1) * t2);
    const gg = Math.round(g1 + (g2 - g1) * t2);
    const bb = Math.round(b1 + (b2 - b1) * t2);
    return `#${rr.toString(16).padStart(2, "0")}${gg.toString(16).padStart(2, "0")}${bb.toString(16).padStart(2, "0")}`.toUpperCase();
  }, []);

  const updateHueFromX = React.useCallback((pageX: number) => {
    const w = hueTrackWidthRef.current;
    if (w <= 0) return;
    if (hueTrackRef.current) {
      (hueTrackRef.current as any).measureInWindow?.((x: number) => {
        const relX = pageX - x;
        const ratio = Math.max(0, Math.min(1, relX / w));
        const hex = hueFromPosition(ratio);
        setCustomHex(hex);
        setHexInput(hex);
        setThemeColor("custom");
        setShowCustomPicker(true);
      });
    }
  }, [hueFromPosition, setCustomHex, setThemeColor]);

  const huePanResponder = React.useRef(
    require("react-native").PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e: any) => { updateHueFromX(e.nativeEvent.pageX); },
      onPanResponderMove: (e: any) => { updateHueFromX(e.nativeEvent.pageX); },
      onPanResponderRelease: () => {},
    })
  ).current;

  const handleHueWebMouse = React.useCallback((e: any) => {
    if (Platform.OS !== "web") return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const w = rect.width;
    const doUpdate = (pageX: number) => {
      const relX = pageX - rect.left;
      const ratio = Math.max(0, Math.min(1, relX / w));
      const hex = hueFromPosition(ratio);
      setCustomHex(hex);
      setHexInput(hex);
      setThemeColor("custom");
      setShowCustomPicker(true);
    };
    doUpdate(e.nativeEvent.clientX);
    const handleMove = (me: MouseEvent) => { doUpdate(me.clientX); };
    const handleUp = () => {
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
    };
    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);
  }, [hueFromPosition, setCustomHex, setThemeColor]);

  const handleHexSubmit = React.useCallback(() => {
    let h = hexInput.trim();
    if (!h.startsWith("#")) h = "#" + h;
    if (/^#[0-9A-Fa-f]{6}$/.test(h)) {
      setCustomHex(h.toUpperCase());
      setThemeColor("custom");
      setShowCustomPicker(true);
    } else {
      setHexInput(customHex);
    }
  }, [hexInput, customHex, setCustomHex, setThemeColor]);

  const pickHubImage = React.useCallback(async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled && result.assets?.[0]) {
      addHubImage(result.assets[0].uri);
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    }
  }, [addHubImage]);

  const TRIPLE_OPTS = getTripleOptions(t);
  const renderPracticeCameraControls = () =>
    onPracticeCameraSettingsChange ? (
      <>
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        <View testID="settings-practice-camera" style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="videocam-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("practiceCamera", "settingsTitle")}</Text>
          </View>
          <Text style={[styles.toggleLabel, { color: C.textSecondary }]}>{t("practiceCamera", "facingLabel")}</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(["front", "back"] as const).map((dir) => {
              const selected = practiceCameraSettings.facing === dir;
              return (
                <Pressable
                  key={dir}
                  testID={`settings-camera-facing-${dir}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => onPracticeCameraSettingsChange({ facing: dir })}
                  style={[
                    styles.toggleRow,
                    {
                      flex: 1,
                      justifyContent: "center",
                      borderColor: selected ? C.accent : C.border,
                      backgroundColor: selected ? C.accentDim : C.surface,
                    },
                  ]}
                >
                  <Text style={[styles.toggleLabel, { color: selected ? C.accent : C.textSecondary }]}>
                    {t("practiceCamera", dir === "front" ? "facingFront" : "facingBack")}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.sectionHeader}>
            <Text style={[styles.toggleLabel, { flex: 1, color: C.textSecondary }]}>{t("practiceCamera", "micLabel")}</Text>
            <HelpIcon title={t("practiceCamera", "micLabel")} message={t("practiceCamera", "micDesc")} />
            <Switch testID="settings-camera-mic-toggle" accessibilityLabel={t("practiceCamera", "micLabel")} value={practiceCameraSettings.micEnabled}
              onValueChange={(micEnabled) => onPracticeCameraSettingsChange({ micEnabled })}
              trackColor={{ false: C.surfaceLight, true: C.accentMuted }} thumbColor={practiceCameraSettings.micEnabled ? C.accent : C.textSecondary}
              style={{ transform: [{ scale: 0.85 }] }} />
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text style={[styles.toggleLabel, { flex: 1, color: C.textSecondary }]}>{language === "ko" ? "타임랩스 간격" : "Timelapse interval"}</Text>
            <HelpIcon title={language === "ko" ? "타임랩스 간격" : "Timelapse interval"} message={t("practiceCamera", "timelapseIntervalDesc")} />
            <Pressable
              testID="settings-timelapse-interval-minus"
              onPress={() =>
                onPracticeCameraSettingsChange({
                  timelapseIntervalSec: Math.max(
                    TIMELAPSE_MIN_INTERVAL_SEC,
                    practiceCameraSettings.timelapseIntervalSec - 1,
                  ),
                })
              }
              style={[styles.toggleRow, { paddingHorizontal: 14, borderColor: C.border, backgroundColor: C.surface }]}
            >
              <Text style={[styles.toggleLabel, { color: C.text }]}>−</Text>
            </Pressable>
            <Text
              testID="settings-timelapse-interval-value"
              style={[styles.toggleLabel, { color: C.accent, minWidth: 54, textAlign: "center" }]}
            >
              {practiceCameraSettings.timelapseIntervalSec}s
            </Text>
            <Pressable
              testID="settings-timelapse-interval-plus"
              onPress={() =>
                onPracticeCameraSettingsChange({
                  timelapseIntervalSec: Math.min(
                    TIMELAPSE_MAX_INTERVAL_SEC,
                    practiceCameraSettings.timelapseIntervalSec + 1,
                  ),
                })
              }
              style={[styles.toggleRow, { paddingHorizontal: 14, borderColor: C.border, backgroundColor: C.surface }]}
            >
              <Text style={[styles.toggleLabel, { color: C.text }]}>+</Text>
            </Pressable>
          </View>

          {(() => {
            const memoryMB = estimateTimelapseMemoryMB(practiceCameraSettings.resolution, practiceCameraSettings.timelapseIntervalSec);
            const heavy = memoryMB * 1024 * 1024 >= TIMELAPSE_MEMORY_WARN_BYTES;
            return (
              <>
                <Text style={[styles.toggleLabel, { color: C.textSecondary }]}>{t("practiceCamera", "resolutionLabel")}</Text>
                <View style={{ flexDirection: "row", gap: Spacing.sm }}>
                  {PRACTICE_CAMERA_RESOLUTIONS.map((resolution) => {
                    const selected = practiceCameraSettings.resolution === resolution;
                    return (
                      <Pressable
                        key={resolution}
                        testID={`settings-camera-resolution-${resolution}`}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        onPress={() => onPracticeCameraSettingsChange({ resolution })}
                        style={[styles.toggleRow, { flex: 1, justifyContent: "center", borderColor: selected ? C.accent : C.border, backgroundColor: selected ? C.accentDim : C.surface }]}
                      >
                        <Text style={[styles.toggleLabel, { color: selected ? C.accent : C.textSecondary }]}>{resolution}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text testID="settings-camera-resolution-estimate" style={[styles.offsetHint, { color: C.textTertiary }]}>
                  {t("practiceCamera", "resolutionDesc").replace("{mb}", String(memoryMB))}
                </Text>
                {heavy ? (
                  <Text testID="settings-camera-resolution-warning" style={[styles.offsetHint, { color: C.danger }]}>
                    {t("practiceCamera", "resolutionWarning")}
                  </Text>
                ) : null}
              </>
            );
          })()}
        </View>
      </>
    ) : null;

  const renderFeedbackControls = () => (
    <>
      <View testID="settings-theme-flash" style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="flash-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "screenFlash")}</Text>
          <HelpIcon title={t("settings", "screenFlash")} message={t("settings", "screenFlashHelp")} />
        </View>
        <TripleSelector
          value={flashMode as import("@/components/SettingsModal.helpers").TripleValue}
          onChange={onFlashModeChange as (v: import("@/components/SettingsModal.helpers").TripleValue) => void}
          accentColor={C.accent}
          accentDimColor={C.accentDim}
          options={TRIPLE_OPTS}
        />
      </View>
      <View style={[styles.divider, { backgroundColor: C.border }]} />
      <View testID="settings-theme-haptics" style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="phone-portrait-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "hapticFeedback")}</Text>
          <HelpIcon title={t("settings", "hapticFeedback")} message={t("settings", "hapticFeedbackHelp")} />
        </View>
        {Platform.OS === "web"
          ? <Text style={[styles.offsetHint, { color: C.textTertiary }]}>{t("settings", "webNativeOnly")}</Text>
          : <TripleSelector value={hapticMode} onChange={onHapticModeChange} accentColor={C.accent} accentDimColor={C.accentDim} options={TRIPLE_OPTS} />}
      </View>
    </>
  );

  return (
    <>
      {scope === "note" && onNoteNextSwappedChange && <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="play-skip-forward" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("noteMode", "nextButtonSetting")}</Text>
        </View>
        <View style={styles.tripleRow}>
          {[false, true].map((swapped) => {
            const active = noteNextSwapped === swapped;
            return (
              <Pressable
                key={String(swapped)}
                testID={swapped ? "note-next-tap-immediate" : "note-next-tap-scheduled"}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                aria-checked={active}
                style={[styles.tripleBtn, active && [styles.tripleBtnActive, { borderColor: C.accent, backgroundColor: C.accentDim }]]}
                onPress={() => {
                  onNoteNextSwappedChange(swapped);
                  if (Platform.OS !== "web") Haptics.selectionAsync();
                }}
              >
                <Text style={[styles.tripleBtnText, { textAlign: "center" }, active && [styles.tripleBtnTextActive, { color: C.accent }]]}>
                  {t("noteMode", swapped ? "nextTapImmediate" : "nextTapScheduled")}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {Platform.OS === "web" && <Text style={{ color: C.textTertiary, fontSize: S.ms(11, 0.3) }}>{t("noteMode", "nextButtonKeyHint")}</Text>}
      </View>}
      {scope === "note" && onNoteNextSwappedChange && <View style={[styles.divider, { backgroundColor: C.border }]} />}
      {isGlobal && <SettingsGroup bare title={language === "ko" ? "테마·언어·색상" : "Theme, language and color"} summary={`${themeMode} · ${language}`} testID="settings-theme-general">
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name={themeMode === "day" ? "sunny" : "moon"} size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "themeMode")}</Text>
        </View>
        <View style={styles.tripleRow}>
          {([
            { value: "night" as const, icon: "moon" as const, labelKey: "nightMode" as const },
            { value: "day" as const, icon: "sunny" as const, labelKey: "dayMode" as const },
          ]).map((opt) => {
            const active = themeMode === opt.value;
            return (
              <Pressable
                key={opt.value}
                style={[styles.tripleBtn, { borderColor: C.border, backgroundColor: C.surface }, active && [styles.tripleBtnActive, { borderColor: C.accent, backgroundColor: C.accentDim }]]}
                onPress={() => {
                  setThemeMode(opt.value);
                  if (Platform.OS !== "web") Haptics.selectionAsync();
                }}
              >
                <Ionicons name={opt.icon} size={S.ms(14, 0.4)} color={active ? C.accent : C.textSecondary} style={{ marginRight: Spacing.xs }} />
                <Text style={[styles.tripleBtnText, { color: C.textSecondary }, active && [styles.tripleBtnTextActive, { color: C.accent }]]}>
                  {t("settings", opt.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="language-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "language")}</Text>
        </View>
        <View style={styles.tripleRow}>
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = language === opt.value;
            return (
              <Pressable
                key={opt.value}
                style={[styles.tripleBtn, active && [styles.tripleBtnActive, { borderColor: C.accent, backgroundColor: C.accentDim }]]}
                onPress={() => {
                  setLanguage(opt.value);
                  if (Platform.OS !== "web") Haptics.selectionAsync();
                }}
              >
                <Text style={[styles.tripleBtnText, active && [styles.tripleBtnTextActive, { color: C.accent }]]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: C.border }]} />

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="color-palette-outline" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "themeColor")}</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.themeScroll}>
          {PRESET_COLORS.map((opt) => {
            const active = themeColor === opt.value;
            return (
              <Pressable
                key={opt.value}
                testID={`theme-${opt.value}`}
                onPress={() => {
                  setThemeColor(opt.value);
                  setShowCustomPicker(false);
                  if (Platform.OS !== "web") Haptics.selectionAsync();
                }}
                style={[styles.themeChip, active && { borderColor: opt.color }]}
              >
                <View style={[styles.themeDot, { backgroundColor: opt.color }]} />
                {active && <Ionicons name="checkmark" size={S.ms(10, 0.4)} color={onAccentColor(opt.color)} style={styles.themeCheck} />}
              </Pressable>
            );
          })}
          <Pressable
            testID="theme-custom"
            onPress={() => {
              setShowCustomPicker(true);
              setThemeColor("custom");
              if (Platform.OS !== "web") Haptics.selectionAsync();
            }}
            style={[styles.themeChip, styles.customChip, themeColor === "custom" && { borderColor: customHex }]}
          >
            {themeColor === "custom" ? (
              <>
                <View style={[styles.themeDot, { backgroundColor: customHex }]} />
                <Ionicons name="checkmark" size={S.ms(10, 0.4)} color={onAccentColor(customHex)} style={styles.themeCheck} />
              </>
            ) : (
              <Ionicons name="color-wand-outline" size={S.ms(18, 0.4)} color={C.textSecondary} />
            )}
          </Pressable>
        </ScrollView>
        {showCustomPicker && (
          <View style={styles.customPickerContainer}>
            <View
              ref={hueTrackRef}
              style={styles.hueTrackWrapper}
              onLayout={(e) => { hueTrackWidthRef.current = e.nativeEvent.layout.width; }}
              {...(Platform.OS !== "web" ? huePanResponder.panHandlers : {})}
              {...(Platform.OS === "web" ? { onMouseDown: handleHueWebMouse } as any : {})}
            >
              <LinearGradient
                colors={HUE_COLORS as any}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.hueTrack}
              />
              <View style={[styles.hueThumb, { backgroundColor: customHex, borderColor: C.white }]} />
            </View>
            <View style={styles.hexRow}>
              <View style={[styles.hexPreview, { backgroundColor: customHex }]} />
              <TextInput
                style={[styles.hexInput, { borderColor: C.accent }]}
                value={hexInput}
                onChangeText={setHexInput}
                onBlur={handleHexSubmit}
                onSubmitEditing={handleHexSubmit}
                placeholder="#FFFFFF"
                placeholderTextColor={C.textTertiary}
                maxLength={7}
                autoCapitalize="characters"
              />
            </View>
          </View>
        )}
        {supportsThemedAppIcon && (
          <View style={[styles.sectionHeader, { marginTop: Spacing.md, marginBottom: 0 }]}>
            <Ionicons name="apps-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "appIconFollowsTheme")}</Text>
            <HelpIcon title={t("settings", "appIconFollowsTheme")} message={t("settings", "appIconFollowsThemeHint")} />
            <Switch testID="settings-app-icon-follows-theme" accessibilityLabel={t("settings", "appIconFollowsTheme")} value={iconFollowsTheme}
              onValueChange={(value) => { setIconFollowsTheme(value); void Haptics.selectionAsync(); }}
              trackColor={{ false: C.surfaceLight, true: C.accentMuted }} thumbColor={iconFollowsTheme ? C.accent : C.textSecondary}
              style={{ transform: [{ scale: 0.85 }] }} />
          </View>
        )}
      </View>

      </SettingsGroup>}

      {showsBeatControls && <SettingsGroup bare title={language === "ko" ? "비트 표시·이미지" : "Beat display and images"}
        summary={beatStaffNotation ? t("settings", "beatStaff") : (language === "ko" ? "원형 비트 표시" : "Circular beat display")} testID="settings-theme-beat">
        <View testID="settings-beat-display" style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="musical-notes-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "beatStaff")}</Text>
          </View>
          <BeatIndicatorStylePicker staff={beatStaffNotation} onChange={onBeatStaffNotationChange} />
        </View>
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        <View testID="settings-beat-direction" style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="refresh-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "beatDirection")}</Text>
          </View>
          <View style={styles.tripleRow}>
            {([
              { value: "cw" as const, label: t("settings", "clockwise"), icon: "arrow-redo-outline" as const },
              { value: "ccw" as const, label: t("settings", "counterclockwise"), icon: "arrow-undo-outline" as const },
            ]).map((opt) => {
              const active = beatDirection === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  testID={`beat-direction-${opt.value}`}
                  accessibilityRole="button"
                  accessibilityLabel={opt.label}
                  disabled={beatStaffNotation}
                  accessibilityState={{ selected: active, disabled: beatStaffNotation }}
                  style={[styles.tripleBtn, active && [styles.tripleBtnActive, { borderColor: C.accent, backgroundColor: C.accentDim }], beatStaffNotation && { opacity: 0.45 }]}
                  onPress={() => {
                    if (beatStaffNotation) return;
                    onBeatDirectionChange(opt.value);
                    if (Platform.OS !== "web") Haptics.selectionAsync();
                  }}
                >
                  <Ionicons name={opt.icon} size={S.ms(14, 0.4)} color={active ? C.accent : C.textTertiary} style={{ marginRight: Spacing.xs }} />
                  <Text style={[styles.tripleBtnText, active && [styles.tripleBtnTextActive, { color: C.accent }]]}>{opt.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        {renderFeedbackControls()}
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        <View testID="settings-beat-landscape-reversed" style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="swap-horizontal-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "landscapeReversed")}</Text>
            <HelpIcon title={t("settings", "landscapeReversed")} message={t("settings", "landscapeReversedHint")} />
            <Switch testID="settings-landscape-media-swap" accessibilityLabel={t("settings", "landscapeReversed")} value={landscapeReversed}
              onValueChange={(value) => { onLandscapeReversedChange(value); if (Platform.OS !== "web") Haptics.selectionAsync(); }}
              trackColor={{ false: C.surfaceLight, true: C.accentMuted }} thumbColor={landscapeReversed ? C.accent : C.textSecondary}
              style={{ transform: [{ scale: 0.85 }] }} />
          </View>
        </View>
        {renderPracticeCameraControls()}
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        <View testID="settings-beat-hub-images" style={styles.section}>
          <HubMotionEditor onPickHubImage={pickHubImage} />
        </View>
      </SettingsGroup>}

      {showsBarControls && <SettingsGroup bare title={language === "ko" ? "바 표시·배치" : "Bar display and layout"}
        summary={barStaffNotation ? t("settings", "barStaffNotation") : (language === "ko" ? "기본 표시" : "Default display")} testID="settings-theme-bar">
        <View testID="settings-bar-display" style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="musical-notes-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "barStaffNotation")}</Text>
          </View>
          <SettingsBarDisplayPicker
            staff={barStaffNotation}
            onChange={(value) => {
              onBarStaffNotationChange(value);
              if (Platform.OS !== "web") Haptics.selectionAsync();
            }}
          />
        </View>
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        <View testID="settings-bar-opacity" style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="layers-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "barCellOpacity")}</Text>
            <Text style={[styles.sectionValue, { color: C.accent }]}>{Math.round(barCellOpacity * 100)}%</Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: Spacing.sm }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease cell opacity"
              onPress={() => { const v = Math.max(0, Math.round((barCellOpacity - 0.05) * 100) / 100); onBarCellOpacityChange(v); if (Platform.OS !== "web") Haptics.selectionAsync(); }}
              style={{ width: 36, height: 36, borderRadius: Radius.md, backgroundColor: C.backgroundSecondary, alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ color: C.text, fontSize: 20, fontFamily: "SpaceGrotesk_600SemiBold" }}>−</Text>
            </Pressable>
            <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: C.overlay06 }}>
              <View style={{ width: `${barCellOpacity * 100}%` as any, height: 4, borderRadius: 2, backgroundColor: C.accent }} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase cell opacity"
              onPress={() => { const v = Math.min(1, Math.round((barCellOpacity + 0.05) * 100) / 100); onBarCellOpacityChange(v); if (Platform.OS !== "web") Haptics.selectionAsync(); }}
              style={{ width: 36, height: 36, borderRadius: Radius.md, backgroundColor: C.backgroundSecondary, alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ color: C.text, fontSize: 20, fontFamily: "SpaceGrotesk_600SemiBold" }}>+</Text>
            </Pressable>
          </View>
        </View>
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        <View testID="settings-bar-row-height" style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="resize-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "barRowHeight")}</Text>
            <Text style={[styles.sectionValue, { color: C.accent }]}>{barRowHeight}px</Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: Spacing.sm }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease row height"
              onPress={() => { const v = Math.max(32, barRowHeight - 4); onBarRowHeightChange(v); if (Platform.OS !== "web") Haptics.selectionAsync(); }}
              style={{ width: 36, height: 36, borderRadius: Radius.md, backgroundColor: C.backgroundSecondary, alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ color: C.text, fontSize: 20, fontFamily: "SpaceGrotesk_600SemiBold" }}>−</Text>
            </Pressable>
            <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: C.overlay06 }}>
              <View style={{ width: `${((barRowHeight - 32) / 40) * 100}%` as any, height: 4, borderRadius: 2, backgroundColor: C.accent }} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase row height"
              onPress={() => { const v = Math.min(72, barRowHeight + 4); onBarRowHeightChange(v); if (Platform.OS !== "web") Haptics.selectionAsync(); }}
              style={{ width: 36, height: 36, borderRadius: Radius.md, backgroundColor: C.backgroundSecondary, alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ color: C.text, fontSize: 20, fontFamily: "SpaceGrotesk_600SemiBold" }}>+</Text>
            </Pressable>
          </View>
        </View>
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        {renderFeedbackControls()}
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        <View testID="settings-bar-channel" style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="headset-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "barMetronomeChannel")}</Text>
            <HelpIcon title={t("settings", "barMetronomeChannel")} message={t("settings", "barMetronomeChannelHint")} />
          </View>
          <View style={styles.tripleRow}>
            {(["both", "left", "right"] as const).map((opt) => {
              const active = barMetronomeChannel === opt;
              return (
                <Pressable key={opt}
                  style={[styles.tripleBtn, active && [styles.tripleBtnActive, { borderColor: C.accent, backgroundColor: C.accentDim }]]}
                  onPress={() => { onBarMetronomeChannelChange(opt); if (Platform.OS !== "web") Haptics.selectionAsync(); }}
                >
                  <Text style={[styles.tripleBtnText, active && [styles.tripleBtnTextActive, { color: C.accent }]]}>
                    {opt === "left" ? t("noteRecorder", "channel_left") : opt === "right" ? t("noteRecorder", "channel_right") : t("noteRecorder", "channel_both")}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={[styles.divider, { backgroundColor: C.border }]} />
        <View testID="settings-bar-random" style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="shuffle-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "barRandomStrategy")}</Text>
          </View>
          <View style={styles.tripleRow}>
            {(["independent", "no-consecutive", "shuffle-bag"] as const).map((strategy) => {
              const active = randomBarConfig.strategy === strategy;
              const label = strategy === "independent"
                ? t("barModeView", "randomIndependent")
                : strategy === "no-consecutive"
                  ? t("barModeView", "randomNoRepeat")
                  : t("barModeView", "randomShuffleBag");
              return (
                <Pressable key={strategy}
                  style={[styles.tripleBtn, active && [styles.tripleBtnActive, { borderColor: C.accent, backgroundColor: C.accentDim }]]}
                  onPress={() => { onRandomBarConfigChange({ ...randomBarConfig, strategy }); if (Platform.OS !== "web") Haptics.selectionAsync(); }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={label}
                >
                  <Text style={[styles.tripleBtnText, active && [styles.tripleBtnTextActive, { color: C.accent }]]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {onBarLandscapeReversedChange && (
          <>
            <View style={[styles.divider, { backgroundColor: C.border }]} />
            <View testID="settings-bar-landscape-reversed" style={styles.section}>
              <View style={styles.sectionHeader}>
                <Ionicons name="swap-horizontal-outline" size={S.ms(18, 0.4)} color={C.accent} />
                <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "landscapeReversed")}</Text>
                <HelpIcon title={t("settings", "landscapeReversed")} message={t("settings", "landscapeReversedHint")} />
              <Switch testID="settings-bar-landscape-swap" accessibilityLabel={t("settings", "landscapeReversed")} value={barLandscapeReversed}
                onValueChange={(value) => { onBarLandscapeReversedChange(value); if (Platform.OS !== "web") Haptics.selectionAsync(); }}
                trackColor={{ false: C.surfaceLight, true: C.accentMuted }} thumbColor={barLandscapeReversed ? C.accent : C.textSecondary}
                style={{ transform: [{ scale: 0.85 }] }} />
            </View>
            </View>
          </>
        )}
        {renderPracticeCameraControls()}
      </SettingsGroup>}

      {isGlobal && <View style={[styles.divider, { backgroundColor: C.border }]} />}
      {!(showsBeatControls || showsBarControls) && renderFeedbackControls()}

      {isGlobal && <>
      <View style={[styles.divider, { backgroundColor: C.border }]} />

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <MaterialCommunityIcons name="chart-line" size={S.ms(18, 0.4)} color={C.accent} />
          <Text style={[styles.sectionLabel, { color: C.text }]}>{t("settings", "activityLogging")}</Text>
          <Pressable onPress={() => setShowLoggingInfo(true)} hitSlop={8}>
            <Ionicons name="information-circle-outline" size={S.ms(18, 0.4)} color={C.textTertiary} />
          </Pressable>
          <Switch
            value={loggingEnabled}
            onValueChange={(val) => {
              if (val && !loggingEnabled) setShowLoggingInfo(true);
              onLoggingEnabledChange(val);
            }}
            trackColor={{ false: C.surfaceLight, true: C.accentMuted }}
            thumbColor={loggingEnabled ? C.accent : C.textSecondary}
            style={{ transform: [{ scale: 0.85 }] }}
          />
        </View>
      </View>
      </>}

      {/* Logging info page */}
      <AnimatedModal
        visible={showLoggingInfo}
        onRequestClose={() => setShowLoggingInfo(false)}
        statusBarTranslucent
      >
        <View style={{ flex: 1, backgroundColor: C.background, paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <SettingsPageHeader title={t("loggingInfo", "title")} onBack={() => setShowLoggingInfo(false)} backLabel={t("a11y", "closeModal")} />
          <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: "center" }} bounces={false}>
            <View style={styles.loggingInfoSheet}>
              <Text style={[styles.loggingInfoSubtitle, { color: C.textSecondary }]}>{t("loggingInfo", "subtitle")}</Text>
              <View style={[styles.loggingInfoCard, { backgroundColor: C.surfaceLight }]}>
                {(["row1", "row2", "row3", "row4", "row5", "row6"] as const).map((row, i) => (
                  <View key={row} style={styles.loggingInfoRow}>
                    <Ionicons
                      name={(["time-outline", "musical-notes-outline", "location-outline", "bar-chart-outline", "trophy-outline", "share-social-outline"] as const)[i]}
                      size={S.ms(16, 0.4)}
                      color={C.accent}
                    />
                    <Text style={[styles.loggingInfoText, { color: C.textSecondary }]}>{t("loggingInfo", row)}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.loggingInfoFooter}>
                <Ionicons name="shield-checkmark-outline" size={S.ms(14, 0.4)} color={C.textTertiary} />
                <Text style={[styles.loggingInfoFooterText, { color: C.textTertiary }]}>{t("loggingInfo", "footer")}</Text>
              </View>
              <Pressable
                style={[styles.loggingInfoCloseBtn, { backgroundColor: C.accent }]}
                onPress={() => setShowLoggingInfo(false)}
              >
                <Text style={[styles.loggingInfoCloseBtnText, { color: onAccentColor(C.accent) }]}>{t("loggingInfo", "close")}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </AnimatedModal>
    </>
  );
}
