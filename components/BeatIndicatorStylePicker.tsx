import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BeatNotebookStaff } from "./BeatNotebookStaff";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { FontSize, Radius, Spacing } from "@/constants/tokens";
import type { BeatType } from "@/lib/metronome-engine";

const BEATS: readonly BeatType[] = ["strong", "normal", "accent", "normal"];
const DEMO_STAFF: readonly (readonly BeatType[])[] = [["strong"], ["normal"], ["normal"], ["mute"]];
const DEMO_BEAT_MS = 780;
const SIZE = 92;

export function BeatIndicatorStylePicker({ staff, onChange, animate = false }: {
  staff: boolean;
  onChange: (staff: boolean) => void;
  animate?: boolean;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!animate || reduced) return;
    const id = setInterval(() => setFrame((old) => (old + 1) % BEATS.length), DEMO_BEAT_MS);
    return () => clearInterval(id);
  }, [animate, reduced]);
  const beat = frame;

  return <View style={styles.row} testID="onboarding-beat-style-choices">
    {(["ring", "staff"] as const).map((style) => {
      const isStaff = style === "staff";
      const selected = isStaff === staff;
      return <Pressable key={style} testID={`onboarding-beat-style-${style}`}
        accessibilityRole="radio" accessibilityState={{ checked: selected }} aria-checked={selected}
        onPress={() => onChange(isStaff)}
        style={({ pressed }) => [styles.card, {
          backgroundColor: selected ? C.accentDim : C.surfaceLight,
          borderColor: selected ? C.accent : C.border, opacity: pressed ? 0.84 : 1,
        }]}>
        <Ionicons name={selected ? "checkmark-circle" : "ellipse-outline"} size={17}
          color={selected ? C.accent : C.textSecondary} style={styles.check} />
        <View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none" style={styles.preview}>
          {isStaff ? <View style={styles.paper}>
            <BeatNotebookStaff width={SIZE} height={52} groups={DEMO_STAFF} denominator={4} activeBeat={beat} compact />
          </View> : <>
            {BEATS.map((_type, index) => <View key={index} style={[styles.previewDot, {
              left: SIZE / 2 - 4 + 34 * Math.sin(index * Math.PI / 2),
              top: SIZE / 2 - 4 - 34 * Math.cos(index * Math.PI / 2),
              backgroundColor: index === beat ? C.accent : C.textTertiary,
            }]} />)}
            <Text style={[styles.meter, { color: C.textSecondary }]}>4/4</Text>
          </>}
        </View>
        <Text style={[styles.title, { color: selected ? C.accent : C.text }]}>
          {t("settings", isStaff ? "beatIndicatorStaff" : "beatIndicatorRing")}
        </Text>
      </Pressable>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: Spacing.sm, alignSelf: "stretch" },
  card: { flex: 1, minWidth: 0, alignItems: "center", borderWidth: 1, borderRadius: Radius.lg, padding: Spacing.sm },
  check: { position: "absolute", top: Spacing.sm, right: Spacing.sm },
  preview: { width: SIZE, height: SIZE, justifyContent: "center", alignItems: "center" },
  paper: { backgroundColor: "#fffcf5", borderRadius: Radius.xs, overflow: "hidden" },
  previewDot: { position: "absolute", width: 8, height: 8, borderRadius: Radius.xs },
  meter: { fontSize: 16, fontFamily: "SpaceGrotesk_700Bold" },
  title: { textAlign: "center", fontSize: FontSize.small, fontWeight: "700", marginBottom: Spacing.xs },
});
