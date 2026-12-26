import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type Colors from "@/constants/colors";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useScale, type ScaleValues } from "@/lib/scale";

/** Opens the fade-out screen from the stopwatch and timer panel. */
export function FadeOutEntryRow({ disabled, onPress }: { disabled: boolean; onPress: () => void }) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const S = useScale();
  const styles = useMemo(() => makeStyles(C, S), [C, S]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={t("fadeOut", "title")}
      accessibilityHint={t("fadeOut", "menuHint")}
      disabled={disabled}
      onPress={onPress}
      testID="fade-out-entry"
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.dimmed]}
    >
      <View style={styles.copy}>
        <Text style={styles.title}>{t("fadeOut", "title")}</Text>
        <Text style={styles.subtitle}>{t("fadeOut", "menuHint")}</Text>
      </View>
      <Ionicons name="chevron-forward" size={S.ms(16, 0.3)} color={C.textSecondary} />
    </Pressable>
  );
}

const makeStyles = (C: typeof Colors, S: ScaleValues) =>
  StyleSheet.create({
    row: {
      width: "100%",
      minHeight: S.ms(34, 0.3),
      marginTop: S.ms(8, 0.3),
      paddingTop: S.ms(8, 0.3),
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: C.border,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: S.ms(8, 0.3),
    },
    copy: { flex: 1, gap: 2 },
    title: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: S.ms(12, 0.3), color: C.text },
    subtitle: { fontFamily: "SpaceGrotesk_400Regular", fontSize: S.ms(10, 0.3), color: C.textTertiary },
    pressed: { opacity: 0.72 },
    dimmed: { opacity: 0.45 },
  });
