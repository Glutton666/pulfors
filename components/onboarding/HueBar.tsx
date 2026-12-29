import React, { useRef, useState } from "react";
import { PanResponder, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { HUE_COLORS } from "@/constants/color-presets";
import { hueRatioOf, hueToHex } from "@/lib/hue";

/** Picks a pure hue, the same range as the settings' custom color bar. */
export function HueBar({ hex, onChange, label, zoom, height }: {
  hex: string; onChange: (hex: string) => void; label: string; zoom: number; height: number;
}) {
  const [ratio, setRatio] = useState(() => hueRatioOf(hex));
  const track = useRef<View>(null);
  const box = useRef({ x: 0, width: 1 });
  const pick = (next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    setRatio(clamped);
    onChange(hueToHex(clamped));
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event) => {
      const { pageX } = event.nativeEvent;
      track.current?.measureInWindow((x, _y, width) => {
        box.current = { x, width: Math.max(1, width) };
        pickRef.current((pageX - x) / box.current.width);
      });
    },
    onPanResponderMove: (event) => pickRef.current((event.nativeEvent.pageX - box.current.x) / box.current.width),
  })).current;
  const thumb = 24 * zoom;
  return <View ref={track} testID="onboarding-hue" accessible accessibilityRole="adjustable" accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: 360, now: Math.round(ratio * 360) }}
    accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
    onAccessibilityAction={(event) => pick(ratio + (event.nativeEvent.actionName === "increment" ? 1 : -1) / 24)}
    style={[styles.hit, { height }]} {...pan.panHandlers}>
    <LinearGradient colors={HUE_COLORS as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
      style={{ height: 14 * zoom, borderRadius: 7 * zoom }} />
    <View pointerEvents="none" style={[styles.thumb, {
      width: thumb, height: thumb, borderRadius: thumb / 2, marginLeft: -thumb / 2,
      left: `${ratio * 100}%`, top: (height - thumb) / 2, backgroundColor: hex,
    }]} />
  </View>;
}

const styles = StyleSheet.create({
  hit: { alignSelf: "stretch", justifyContent: "center" },
  thumb: { position: "absolute", borderWidth: 3, borderColor: "#FFFFFF" },
});
