import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Spacing } from "@/constants/tokens";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSoundPhrasePreview } from "@/hooks/useSoundPhrasePreview";
import type { PrepareTonePreview } from "@/hooks/useTonePreview";
import type { OnboardingLayout } from "@/lib/onboarding-layout";
import { translations } from "@/lib/i18n";
import { SELECTABLE_SOUND_SETS, type SoundSet } from "@/lib/storage";

export function SoundStep({ layout, soundSet, onChange, prepareTonePreview }: {
  layout: OnboardingLayout; soundSet: SoundSet; onChange: (set: SoundSet) => void; prepareTonePreview: PrepareTonePreview;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const { preview } = useSoundPhrasePreview(prepareTonePreview, soundSet);
  const { z, soundColumns: columns, soundPlain: plain } = layout;
  const rows = Array.from({ length: Math.ceil(SELECTABLE_SOUND_SETS.length / columns) }, (_, row) =>
    SELECTABLE_SOUND_SETS.slice(row * columns, (row + 1) * columns));
  return <>
    <View accessibilityRole="radiogroup" accessibilityLabel={t("onboarding", "soundSetTitle")} style={{ gap: z(6) }}>
      {rows.map((row) => <View key={row[0]} style={[styles.row, { gap: z(6) }]}>
        {row.map((set) => {
          const on = set === soundSet;
          return <Pressable key={set} testID={`onboarding-sound-${set}`} accessibilityRole="radio"
            accessibilityState={{ checked: on }} aria-checked={on} accessibilityHint={t("onboarding", "soundSetHint")}
            onPress={() => { onChange(set); preview(set); }}
            style={[styles.chip, plain && styles.plain, {
              minHeight: z(layout.soundHeight), borderRadius: z(8), gap: z(8),
              paddingHorizontal: plain ? Spacing.xxs : z(12), backgroundColor: on ? C.accentDim : C.overlay08,
            }]}>
            {!plain && <Ionicons name={on ? "checkmark-circle" : "ellipse-outline"} size={z(17)} color={on ? C.accent : C.textTertiary} />}
            <Text numberOfLines={2} style={[styles.name, plain && styles.center, { fontSize: z(layout.soundFont), color: on ? C.accent : C.text }]}>
              {t("soundSets", set as keyof typeof translations.soundSets)}
            </Text>
          </Pressable>;
        })}
        {Array.from({ length: columns - row.length }, (_, index) => <View key={index} style={[styles.space, { paddingHorizontal: plain ? Spacing.xxs : z(12) }]} />)}
      </View>)}
    </View>
    <Text style={[styles.hint, { fontSize: z(12), lineHeight: z(17), color: C.textSecondary }]}>{t("onboarding", "soundMuteHint")}</Text>
  </>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  chip: { flex: 1, flexDirection: "row", alignItems: "center" },
  plain: { justifyContent: "center" },
  space: { flex: 1 },
  name: { flexShrink: 1, fontFamily: "SpaceGrotesk_600SemiBold" },
  center: { textAlign: "center" },
  hint: { textAlign: "center", fontFamily: "SpaceGrotesk_400Regular" },
});
