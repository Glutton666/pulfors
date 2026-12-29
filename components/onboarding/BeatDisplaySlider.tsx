import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { withAlpha } from "@/lib/color-contrast";
import type { OnboardingLayout } from "@/lib/onboarding-layout";
import { RingPreview, StaffPreview, useDemoBeat } from "./BeatPreview";

const SWIPE_PX = 30;

/** Ring or staff: the picture in the middle is the one that is chosen. */
export function BeatDisplaySlider({ staff, onChange, layout }: {
  staff: boolean; onChange: (staff: boolean) => void; layout: OnboardingLayout;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  const beat = useDemoBeat(true);
  const { z } = layout;
  const height = z(layout.beatHeight);
  const [width, setWidth] = useState(0);
  const distance = Math.min(width * 0.44, height * 1.35) || height;
  const position = useRef(new Animated.Value(staff ? 1 : 0)).current;
  const live = useRef({ staff, distance, reduced, onChange });
  live.current = { staff, distance, reduced, onChange };

  const settle = useRef((to: number) => {
    Animated.timing(position, {
      toValue: to, duration: live.current.reduced ? 0 : 280,
      easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: false,
    }).start();
  }).current;
  useEffect(() => { settle(staff ? 1 : 0); }, [settle, staff]);

  // A browser still sends a click to the picture where a drag ended.
  const draggedAt = useRef(0);
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_event, move) => Math.abs(move.dx) > 6 && Math.abs(move.dx) > Math.abs(move.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_event, move) => {
      const from = live.current.staff ? 1 : 0;
      // Pulling past the last picture gives only a little.
      const outward = from ? move.dx < 0 : move.dx > 0;
      position.setValue(from - (outward ? move.dx * 0.25 : move.dx) / live.current.distance);
    },
    onPanResponderRelease: (_event, move) => {
      draggedAt.current = Date.now();
      const next = Math.abs(move.dx) > SWIPE_PX ? move.dx < 0 : live.current.staff;
      if (next !== live.current.staff) live.current.onChange(next);
      else settle(next ? 1 : 0);
    },
    onPanResponderTerminate: () => settle(live.current.staff ? 1 : 0),
  })).current;

  return <View style={styles.root}>
    <View testID="onboarding-beat-slider" style={[styles.view, { height }]} {...pan.panHandlers}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {[false, true].map((isStaff) => {
        const at = isStaff ? 1 : 0;
        const inputRange = [at - 1, at, at + 1];
        return <Animated.View key={at} style={{
          position: "absolute",
          opacity: position.interpolate({ inputRange, outputRange: [0.4, 1, 0.4], extrapolate: "clamp" }),
          transform: [
            { translateX: position.interpolate({ inputRange, outputRange: [distance, 0, -distance] }) },
            { scale: position.interpolate({ inputRange, outputRange: [0.62, 1, 0.62], extrapolate: "clamp" }) },
          ],
        }}>
          <Pressable accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden tabIndex={-1}
            onPress={() => { if (Date.now() - draggedAt.current > 100) onChange(isStaff); }} style={[styles.slide, { height, width: height * 1.4 }]}>
            {isStaff ? <StaffPreview width={height * 1.3} beat={beat} /> : <RingPreview size={height} beat={beat} />}
          </Pressable>
        </Animated.View>;
      })}
      <LinearGradient pointerEvents="none" start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
        colors={[C.background, withAlpha(C.background, 0)]} style={[styles.fade, { left: 0 }]} />
      <LinearGradient pointerEvents="none" start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
        colors={[withAlpha(C.background, 0), C.background]} style={[styles.fade, { right: 0 }]} />
    </View>
    <View accessibilityRole="radiogroup" accessibilityLabel={t("settings", "beatIndicatorChoose")} style={[styles.tabs, { gap: z(4) }]}>
      {[false, true].map((isStaff) => {
        const chosen = isStaff === staff;
        return <Pressable key={String(isStaff)} testID={`onboarding-beat-style-${isStaff ? "staff" : "ring"}`}
          accessibilityRole="radio" accessibilityState={{ checked: chosen }} aria-checked={chosen}
          onPress={() => onChange(isStaff)} style={[styles.tab, { minHeight: z(44), paddingHorizontal: z(16) }]}>
          <Text style={[styles.tabText, { fontSize: z(layout.tablet ? 16 : 14), color: chosen ? C.accent : C.textSecondary }]}>
            {t("settings", isStaff ? "beatIndicatorStaff" : "beatIndicatorRing")}
          </Text>
          <View style={[styles.dot, { backgroundColor: chosen ? C.accent : C.textTertiary }]} />
        </Pressable>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { alignSelf: "stretch" },
  view: { alignSelf: "stretch", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  slide: { alignItems: "center", justifyContent: "center" },
  fade: { position: "absolute", top: 0, bottom: 0, width: "10%" },
  tabs: { flexDirection: "row", justifyContent: "center" },
  tab: { alignItems: "center", justifyContent: "center" },
  tabText: { fontFamily: "SpaceGrotesk_600SemiBold" },
  dot: { position: "absolute", bottom: 5, width: 5, height: 5, borderRadius: 3 },
});
