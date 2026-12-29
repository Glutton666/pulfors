import React, { useEffect, useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Text as SvgText } from "react-native-svg";
import { BeatNotebookStaff } from "@/components/BeatNotebookStaff";
import { Radius } from "@/constants/tokens";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import type { BeatType } from "@/lib/metronome-engine";

const DEMO_BEAT_MS = 780;
const DEMO_STAFF: readonly (readonly BeatType[])[] = [["strong"], ["normal"], ["normal"], ["normal"]];

/** A silent beat counter for the pictures; holds still when motion is reduced. */
export function useDemoBeat(active: boolean): number {
  const reduced = useReducedMotion();
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (!active || reduced) return;
    const id = setInterval(() => setBeat((old) => (old + 1) % 4), DEMO_BEAT_MS);
    return () => clearInterval(id);
  }, [active, reduced]);
  return beat;
}

export function RingPreview({ size, beat, dot = 4.5, label = true, core }: {
  size: number; beat: number; dot?: number; label?: boolean; core?: string;
}) {
  const { colors: C } = useTheme();
  return <Svg width={size} height={size} viewBox="0 0 92 92">
    {[0, 1, 2, 3].map((index) => <Circle key={index} r={dot}
      cx={46 + 34 * Math.sin(index * Math.PI / 2)} cy={46 - 34 * Math.cos(index * Math.PI / 2)}
      fill={index === beat ? C.accent : C.textTertiary} />)}
    {core && <Circle cx={46} cy={46} r={17} fill={core} />}
    {label && <SvgText x={46} y={51.5} textAnchor="middle" fontSize={16} fontFamily="SpaceGrotesk_700Bold" fill={C.textSecondary}>4/4</SvgText>}
  </Svg>;
}

export function StaffPreview({ width, beat }: { width: number; beat: number }) {
  const { colors: C } = useTheme();
  const height = width * 0.565;
  return <View style={{ width, height, backgroundColor: "#fffcf5", borderRadius: Radius.xs, overflow: "hidden" }}>
    <BeatNotebookStaff width={width} height={height} groups={DEMO_STAFF} denominator={4} activeBeat={beat}
      testID="onboarding-staff-preview" testIDPrefix="onboarding-staff" highlightBeatBackground={false} activeColor={C.accent} />
  </View>;
}
