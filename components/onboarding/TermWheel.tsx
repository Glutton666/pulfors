import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { translations } from "@/lib/i18n";
import { withAlpha } from "@/lib/color-contrast";
import type { OnboardingLayout } from "@/lib/onboarding-layout";

type TermKey = keyof typeof translations.onboardingTerms;
/** Each term is followed by its one-line meaning. */
const TERMS: readonly (readonly [TermKey, TermKey])[] = [
  ["beatMode", "beatModeMeaning"], ["subdivision", "subdivisionMeaning"], ["tapTempo", "tapTempoMeaning"],
  ["accent", "accentMeaning"], ["barMode", "barModeMeaning"], ["timer", "timerMeaning"],
  ["noteMode", "noteModeMeaning"], ["practiceBook", "practiceBookMeaning"], ["countIn", "countInMeaning"],
  ["staffNotebook", "staffNotebookMeaning"], ["ensembleRoom", "ensembleRoomMeaning"], ["workUp", "workUpMeaning"],
];
const TERM_MS = 1800;

function Term({ offset, name, meaning, layout, still }: {
  offset: number; name: string; meaning: string; layout: OnboardingLayout; still: boolean;
}) {
  const { colors: C } = useTheme();
  const { z } = layout;
  const away = Math.abs(offset);
  const y = z(layout.wordStep) * offset + (offset > 0 ? z(14) : 0);
  const shift = useSharedValue(y);
  const scale = useSharedValue(offset ? 0.68 : 1);
  const opacity = useSharedValue(away > 2 ? 0 : away === 2 ? 0.3 : away ? 0.5 : 1);
  useEffect(() => {
    const move = { duration: still ? 0 : 500, easing: Easing.bezier(0.3, 0.8, 0.3, 1) };
    shift.value = withTiming(y, move);
    scale.value = withTiming(offset ? 0.68 : 1, move);
    opacity.value = withTiming(away > 2 ? 0 : away === 2 ? 0.3 : away ? 0.5 : 1, move);
  }, [away, offset, opacity, scale, shift, still, y]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: shift.value }, { scale: scale.value }],
  }));
  const nameHeight = z(layout.wordSize * 1.18);
  return <Animated.View style={[styles.term, { top: (z(layout.wordsHeight) - nameHeight - z(18)) / 2 }, style]}>
    <Text numberOfLines={1} style={[styles.name, { fontSize: z(layout.wordSize), lineHeight: nameHeight, color: offset ? C.text : C.accent }]}>{name}</Text>
    <Text numberOfLines={1} style={[styles.meaning, { fontSize: z(13), lineHeight: z(18), color: C.textSecondary, opacity: offset ? 0 : 1 }]}>{meaning}</Text>
  </Animated.View>;
}

/** The words people will meet in the app, in the language they just picked. */
export function TermWheel({ layout }: { layout: OnboardingLayout }) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const still = useReducedMotion();
  const [center, setCenter] = useState(0);
  useEffect(() => {
    if (still) return;
    const id = setInterval(() => setCenter((old) => (old + 1) % TERMS.length), TERM_MS);
    return () => clearInterval(id);
  }, [still]);
  const count = TERMS.length;
  return <View testID="onboarding-terms" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
    pointerEvents="none" style={[styles.wheel, { height: layout.z(layout.wordsHeight) }]}>
    {TERMS.map(([name, meaning], index) => <Term key={name} still={still} layout={layout}
      offset={((index - center + count * 1.5) % count) - count / 2}
      name={t("onboardingTerms", name)} meaning={t("onboardingTerms", meaning)} />)}
    <LinearGradient colors={[C.background, withAlpha(C.background, 0)]} style={[styles.fade, { top: 0 }]} />
    <LinearGradient colors={[withAlpha(C.background, 0), C.background]} style={[styles.fade, { bottom: 0 }]} />
  </View>;
}

const styles = StyleSheet.create({
  wheel: { alignSelf: "stretch", overflow: "hidden" },
  term: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  name: { fontFamily: "SpaceGrotesk_700Bold", textAlign: "center" },
  meaning: { fontFamily: "SpaceGrotesk_400Regular", textAlign: "center" },
  fade: { position: "absolute", left: 0, right: 0, height: "28%" },
});
