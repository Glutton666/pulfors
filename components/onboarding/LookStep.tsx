import React from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { PRESET_COLORS } from "@/constants/color-presets";
import { Spacing } from "@/constants/tokens";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { onAccentColor } from "@/lib/color-contrast";
import type { OnboardingLayout } from "@/lib/onboarding-layout";
import { HueBar } from "./HueBar";
import { SectionLabel } from "./SectionLabel";

const COLUMNS = 8;
const tick = () => { if (Platform.OS !== "web") void Haptics.selectionAsync(); };

/** Day or night and the accent color, applied to the app as they are chosen. */
export function LookStep({ layout }: { layout: OnboardingLayout }) {
  const { colors: C, themeColor, customHex, themeMode, setThemeColor, setCustomHex, setThemeMode } = useTheme();
  const { t } = useLanguage();
  const { z } = layout;
  const size = z(36);
  const custom = themeColor === "custom";
  const chips: ("custom" | (typeof PRESET_COLORS)[number])[] = [...PRESET_COLORS, "custom"];
  return <>
    <View style={layout.inlineRows ? [styles.inline, { gap: Spacing.sm }] : { gap: z(8) }}>
      <SectionLabel layout={layout} icon={themeMode === "day" ? "sunny" : "moon"} text={t("settings", "themeMode")}
        style={layout.inlineRows && styles.fill} />
      <View accessibilityRole="radiogroup" accessibilityLabel={t("settings", "themeMode")}
        style={[styles.modes, { gap: z(8) }, layout.inlineRows && { flex: layout.inlineControlFlex }]}>
        {(["night", "day"] as const).map((mode) => {
          const on = themeMode === mode;
          return <Pressable key={mode} testID={`onboarding-mode-${mode}`} accessibilityRole="radio"
            accessibilityState={{ checked: on }} aria-checked={on}
            onPress={() => { setThemeMode(mode); tick(); }}
            style={[styles.mode, { minHeight: z(44), borderRadius: z(10), gap: z(4), borderColor: on ? C.accent : C.border, backgroundColor: on ? C.accentDim : C.surface }]}>
            <Ionicons name={mode === "day" ? "sunny" : "moon"} size={z(14)} color={on ? C.accent : C.textSecondary} />
            <Text style={[styles.medium, { fontSize: z(13), color: on ? C.accent : C.textSecondary }]}>{t("settings", mode === "day" ? "dayMode" : "nightMode")}</Text>
          </Pressable>;
        })}
      </View>
    </View>
    <View style={{ gap: z(8) }}>
      <SectionLabel layout={layout} icon="color-palette-outline" text={t("settings", "themeColor")} />
      <View accessibilityRole="radiogroup" accessibilityLabel={t("settings", "themeColor")} style={{ gap: z(layout.chipRowGap) }}>
        {[0, COLUMNS].map((from) => <View key={from} style={styles.chipRow}>
          {chips.slice(from, from + COLUMNS).map((chip) => {
            const isCustom = chip === "custom";
            const on = isCustom ? custom : themeColor === chip.value;
            const color = isCustom ? customHex : chip.color;
            return <Pressable key={isCustom ? chip : chip.value} testID={`onboarding-color-${isCustom ? chip : chip.value}`}
              accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on}
              accessibilityLabel={isCustom ? t("onboarding", "customColor") : t("settings", chip.labelKey)}
              hitSlop={4} onPress={() => { setThemeColor(isCustom ? "custom" : chip.value); tick(); }}
              style={[styles.chip, { width: size, height: size, borderRadius: size / 2, borderColor: on ? color : C.border }, isCustom && styles.dashed]}>
              {isCustom && !on ? <Ionicons name="color-wand-outline" size={z(18)} color={C.textSecondary} />
                : <View style={[styles.chip, styles.fillColor, { width: z(24), height: z(24), borderRadius: z(12), backgroundColor: color }]}>
                  {on && <Ionicons name="checkmark" size={z(12)} color={onAccentColor(color)} />}
                </View>}
            </Pressable>;
          })}
          {Array.from({ length: Math.max(0, from + COLUMNS - chips.length) }, (_, gap) => <View key={gap} style={{ width: size }} />)}
        </View>)}
      </View>
      {custom && <HueBar hex={customHex} onChange={setCustomHex} label={t("onboarding", "customColor")} zoom={layout.zoom}
        height={z(layout.chipRowGap < 10 ? 24 : 32)} />}
    </View>
  </>;
}

const styles = StyleSheet.create({
  inline: { flexDirection: "row", alignItems: "center" },
  fill: { flex: 1 },
  modes: { flexDirection: "row" },
  mode: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", borderWidth: 1 },
  medium: { fontFamily: "SpaceGrotesk_500Medium" },
  chipRow: { flexDirection: "row", justifyContent: "space-between" },
  chip: { alignItems: "center", justifyContent: "center", borderWidth: 2 },
  fillColor: { borderWidth: 0 },
  dashed: { borderStyle: "dashed" },
});
