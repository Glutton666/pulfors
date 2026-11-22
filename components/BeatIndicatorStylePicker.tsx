import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { FlowBeatDisplay } from "./FlowBeatDisplay";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { FontSize, Radius, Spacing } from "@/constants/tokens";
import type { BeatIndicatorStyle } from "@/lib/beat-indicator-style";
import type { BeatType } from "@/lib/metronome-engine";

const BEATS: readonly BeatType[] = ["strong", "normal", "accent", "normal"];
const DEMO_SUBDIVISIONS: readonly BeatType[] = ["strong", "normal", "normal"];
const DEMO_BEAT_MS = 780;
const SIZE = 92;

export function BeatIndicatorStylePicker({ value, onChange, animate = false, prefix }: {
  value: BeatIndicatorStyle;
  onChange: (value: BeatIndicatorStyle) => void;
  animate?: boolean;
  prefix: "onboarding" | "settings";
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!animate || reduced) return;
    const id = setInterval(() => setFrame((old) => old + 1), DEMO_BEAT_MS / 3);
    return () => clearInterval(id);
  }, [animate, reduced]);
  const beat = Math.floor(frame / 3) % BEATS.length;
  const sub = frame % 3;

  return <View style={styles.row} testID={`${prefix}-beat-style-choices`}>
    {(["ring", "flow"] as const).map((style) => {
      const selected = style === value;
      const flow = style === "flow";
      return <Pressable key={style} testID={`${prefix}-beat-style-${style}`}
        accessibilityRole="radio" accessibilityState={{ checked: selected }} aria-checked={selected}
        onPress={() => onChange(style)}
        style={({ pressed }) => [styles.card, {
          backgroundColor: selected ? C.accentDim : C.surfaceLight,
          borderColor: selected ? C.accent : C.border, opacity: pressed ? 0.84 : 1,
        }]}>
        <Ionicons name={selected ? "checkmark-circle" : "ellipse-outline"} size={17}
          color={selected ? C.accent : C.textSecondary} style={styles.check} />
        <View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none" style={styles.preview}>
          {flow ? <FlowBeatDisplay size={SIZE} types={BEATS} current={beat} subBeat={sub}
            playing subdivisions={beat % 2 === 0 ? DEMO_SUBDIVISIONS : undefined}
            visual={animate && !reduced ? { beat, subBeat: sub, type: BEATS[beat], pulseId: String(frame),
              ageMs: 0, intervalMs: DEMO_BEAT_MS / 3, beatIntervalMs: DEMO_BEAT_MS, elapsedBeforeSlotMs: sub * DEMO_BEAT_MS / 3 } : null} /> :
            BEATS.map((_type, index) => <View key={index} style={[styles.previewDot, {
              left: SIZE / 2 - 4 + 34 * Math.sin(index * Math.PI / 2),
              top: SIZE / 2 - 4 - 34 * Math.cos(index * Math.PI / 2),
              backgroundColor: index === beat ? C.accent : C.textTertiary,
            }]} />)}
          <Text style={[styles.meter, { color: C.textSecondary }]}>4/4</Text>
        </View>
        <Text style={[styles.title, { color: selected ? C.accent : C.text }]}>
          {t("settings", flow ? "beatIndicatorFlow" : "beatIndicatorRing")}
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
  previewDot: { position: "absolute", width: 8, height: 8, borderRadius: Radius.xs },
  meter: { fontSize: 16, fontFamily: "SpaceGrotesk_700Bold" },
  title: { textAlign: "center", fontSize: FontSize.small, fontWeight: "700", marginBottom: Spacing.xs },
});
