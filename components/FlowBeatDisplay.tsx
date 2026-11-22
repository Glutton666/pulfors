import React, { useLayoutEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { flowBeatPosition, flowDotSize, flowReturnDuration, flowTrackRadius, flowTravelPoint } from "@/lib/beat-indicator-style";
import type { BeatType } from "@/lib/metronome-engine";
import type { PlaybackVisual } from "@/lib/playback-visual";
import { onAccentColor } from "@/lib/color-contrast";

export function FlowBeatTrack({ size }: { size: number }) {
  const { colors: C } = useTheme();
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFillObject}>
      <Svg width={size} height={size} testID="flow-beat-track">
        <Circle cx={size / 2} cy={size / 2} r={flowTrackRadius(size)} fill="none" stroke={C.accentMuted} strokeOpacity={0.62} strokeWidth={1} />
      </Svg>
    </View>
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

/** Both markers follow the same visual clock as the scheduled click. */
export function FlowBeatDisplay({ size, types, current, subBeat, subdivisions, playing, visual }: FlowProps) {
  const { colors: C } = useTheme();
  const total = types.length;
  const active = current >= 0 && current < total ? current : 0;
  const next = (active + 1) % total;
  const last = (active + total - 1) % total;
  const slot = useSharedValue(0);
  const lastDisplayedBeat = useRef<number | null>(null);
  const [returnForBeat, setReturnForBeat] = useState<number | null>(null);
  const reduced = useReducedMotion();
  const displayingBeat = !!playing && current >= 0 && visual?.beat === active;
  const moving = displayingBeat && !reduced && total > 1 && !!visual?.beatIntervalMs;
  const dotSize = flowDotSize(total, size);
  const pulse = visual?.pulseId;
  const duration = visual?.beatIntervalMs;
  const returnPhase = duration ? flowReturnDuration(duration) / duration : 1;
  useLayoutEffect(() => {
    if (!displayingBeat) return;
    const previous = lastDisplayedBeat.current;
    if (previous !== active) {
      lastDisplayedBeat.current = active;
      setReturnForBeat(total > 1 && previous === last ? active : null);
    }
  }, [active, displayingBeat, last, total]);
  const returning = moving && returnForBeat === active;
  const hasSharedQueueSlot = total === 2;
  useLayoutEffect(() => {
    cancelAnimation(slot);
    if (!moving || !duration || !visual) { slot.value = 0; return; }
    const processingMs = visual.sampledAtMs == null ? 0 : Math.max(0, performance.now() - visual.sampledAtMs);
    const elapsed = Math.min(duration, (visual.elapsedBeforeSlotMs ?? 0) + visual.ageMs + processingMs);
    // Keep the traveling marker just short of the occupied bottom until the click.
    slot.value = elapsed / duration;
    if (elapsed < duration) slot.value = withTiming(1, { duration: duration - elapsed, easing: Easing.linear });
    return () => cancelAnimation(slot);
  }, [moving, pulse, duration, active, size, slot]);
  const travel = useAnimatedStyle(() => {
    // With two beats it is the same dot on both sides, not a second copy.
    const p = hasSharedQueueSlot && returning && slot.value < returnPhase
      ? flowTravelPoint(total, size, slot.value / returnPhase, "out")
      : flowTravelPoint(total, size, 0.965 * (hasSharedQueueSlot && returning
        ? (slot.value - returnPhase) / (1 - returnPhase)
        : slot.value), "in");
    return { transform: [{ translateX: p.x - dotSize / 2 }, { translateY: p.y - dotSize / 2 }] };
  }, [total, size, dotSize, returnPhase, returning, hasSharedQueueSlot]);
  const returnTravel = useAnimatedStyle(() => {
    const p = flowTravelPoint(total, size, slot.value / returnPhase, "out");
    return { transform: [{ translateX: p.x - dotSize / 2 }, { translateY: p.y - dotSize / 2 }] };
  }, [total, size, dotSize, returnPhase]);

  const pattern = playing && current >= 0 && subdivisions && subdivisions.length > 1 ? subdivisions : undefined;
  const subSize = pattern ? Math.min(size * 0.032, size * 0.54 / (pattern.length * 1.6)) : 0;
  return <View pointerEvents="none" testID="flow-beat-display" dataSet={{ current: active, playing: !!playing }} style={StyleSheet.absoluteFillObject}>
    <FlowBeatTrack size={size} />
    {types.map((type, index) => {
      if ((moving && index === next) || (returning && index === last)) return null;
      const p = flowBeatPosition(index, active, total, size);
      const isActive = !!playing && current === index;
      const renderedSize = flowDotSize(total, size, index === active);
      return <View key={index} testID={`flow-beat-${index}`} dataSet={{ active: isActive }}
        style={[styles.marker, { left: p.x - renderedSize / 2, top: p.y - renderedSize / 2 }]}>
        {isActive && <View style={[styles.halo, { borderColor: C.accent, borderRadius: renderedSize }]} />}
        <RoleDot type={type} size={renderedSize} active={isActive} />
      </View>;
    })}
    {moving && <Animated.View key={next} testID="flow-beat-incoming" style={[styles.marker, travel]}>
      <RoleDot type={types[next] ?? "normal"} size={dotSize} active={false} />
    </Animated.View>}
    {returning && !hasSharedQueueSlot && <Animated.View key={last} testID="flow-beat-returning" style={[styles.marker, returnTravel]}>
      <RoleDot type={types[last] ?? "normal"} size={dotSize} active={false} />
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
  marker: { position: "absolute", top: 0, left: 0 },
  halo: { position: "absolute", top: -5, left: -5, right: -5, bottom: -5, borderWidth: 1.5 },
  dot: { alignItems: "center", justifyContent: "center" },
  subdivisions: { position: "absolute", left: 0, right: 0, flexDirection: "row", justifyContent: "center" },
});
