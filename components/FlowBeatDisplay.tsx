import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { flowBeatPosition, flowDotSize, flowTravelPoint } from "@/lib/beat-indicator-style";
import type { BeatType } from "@/lib/metronome-engine";
import type { PlaybackVisual } from "@/lib/playback-visual";
import { onAccentColor } from "@/lib/color-contrast";

export function FlowBeatTrack({ size }: { size: number }) {
  const { colors: C } = useTheme();
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={[
      styles.track,
      { left: size * 0.115, top: size * 0.18, width: size * 0.77, height: size * 0.60, borderRadius: size * 0.31,
        borderRightColor: C.border, borderLeftColor: C.accentMuted },
    ]} />
  );
}

type FlowProps = {
  size: number;
  types: readonly BeatType[];
  current: number;
  subBeat: number;
  subdivisions?: readonly BeatType[];
  playing?: boolean;
  visual?: PlaybackVisual | null;
};

function RoleDot({ type, size, active }: { type: BeatType; size: number; active: boolean }) {
  const { colors: C } = useTheme();
  const accent = type === "strong" || type === "accent";
  const color = type === "mute" ? C.surface : accent ? active || type === "strong" ? C.accent : C.accentMuted : active ? C.text : C.textTertiary;
  return <View style={[styles.dot, {
    width: size, height: size, borderRadius: size / 2, backgroundColor: color,
    borderColor: type === "mute" ? active ? C.text : C.textSecondary : "transparent", borderWidth: type === "mute" ? 2 : 0,
  }]}>
    {type === "strong" && size >= 13 && <Text style={{ color: onAccentColor(color), fontWeight: "700", fontSize: size * 0.53 }}>S</Text>}
  </View>;
}

/** Driven by time already sampled for the screen; only the incoming marker is animated. */
export function FlowBeatDisplay({ size, types, current, subBeat, subdivisions, playing, visual }: FlowProps) {
  const { colors: C } = useTheme();
  const total = types.length;
  const active = current >= 0 && current < total ? current : 0;
  const next = (active + 1) % total;
  const slot = useSharedValue(0);
  const reduced = useReducedMotion();
  const moving = !!playing && current >= 0 && !reduced && total > 1 && !!visual?.beatIntervalMs;
  const dotSize = flowDotSize(total, size);
  const nextX = flowBeatPosition(next, active, total, size).x;
  const pulse = visual?.pulseId;
  const duration = visual?.beatIntervalMs;
  useEffect(() => {
    cancelAnimation(slot);
    if (!moving || !duration || !visual) { slot.value = 0; return; }
    const processingMs = visual.sampledAtMs == null ? 0 : Math.max(0, performance.now() - visual.sampledAtMs);
    const elapsed = Math.min(duration, (visual.elapsedBeforeSlotMs ?? 0) + visual.ageMs + processingMs);
    // The new dot only takes the bottom slot when the published beat changes.
    slot.value = (elapsed / duration) * 0.96;
    if (elapsed < duration) slot.value = withTiming(0.96, { duration: duration - elapsed, easing: Easing.linear });
    return () => cancelAnimation(slot);
  }, [moving, pulse, duration, active, size, slot]);
  const travel = useAnimatedStyle(() => {
    const p = flowTravelPoint(nextX, size, slot.value);
    return { transform: [{ translateX: p.x - dotSize / 2 }, { translateY: p.y - dotSize / 2 }] };
  }, [nextX, size, dotSize]);

  const pattern = playing && current >= 0 && subdivisions && subdivisions.length > 1 ? subdivisions : undefined;
  const subSize = pattern ? Math.min(size * 0.032, size * 0.54 / (pattern.length * 1.6)) : 0;
  return <View pointerEvents="none" testID="flow-beat-display" dataSet={{ current: active, playing: !!playing }} style={StyleSheet.absoluteFillObject}>
    <FlowBeatTrack size={size} />
    {types.map((type, index) => {
      if (moving && index === next) return null;
      const p = flowBeatPosition(index, active, total, size);
      const isActive = !!playing && current === index;
      const renderedSize = index === active ? Math.max(dotSize, size * 0.085) : dotSize;
      return <View key={index} testID={`flow-beat-${index}`} dataSet={{ active: isActive }}
        style={[styles.marker, { left: p.x - renderedSize / 2, top: p.y - renderedSize / 2 }]}>
        {isActive && <View style={[styles.halo, { borderColor: C.accent, borderRadius: renderedSize }]} />}
        <RoleDot type={type} size={renderedSize} active={isActive} />
      </View>;
    })}
    {moving && <Animated.View key={next} testID="flow-beat-incoming" style={[styles.marker, travel]}>
      <RoleDot type={types[next] ?? "normal"} size={dotSize} active={false} />
    </Animated.View>}
    {pattern && <View testID="flow-subdivisions" style={[styles.subdivisions, { top: size * 0.88, gap: subSize * 0.6 }]}>
      {pattern.map((type, index) => <View key={index} testID={`flow-subdivision-${index}`} dataSet={{ active: subBeat === index }} style={{
        borderRadius: subSize, padding: subSize * 0.23, borderWidth: 1,
        borderColor: subBeat === index ? C.accent : "transparent",
      }}><RoleDot type={type} size={subSize} active={subBeat === index} /></View>)}
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  track: { position: "absolute", borderLeftWidth: 1, borderRightWidth: 1 },
  marker: { position: "absolute", top: 0, left: 0 },
  halo: { position: "absolute", top: -5, left: -5, right: -5, bottom: -5, borderWidth: 1.5 },
  dot: { alignItems: "center", justifyContent: "center" },
  subdivisions: { position: "absolute", left: 0, right: 0, flexDirection: "row", justifyContent: "center" },
});
