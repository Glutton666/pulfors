import React from "react";
import { View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { GradientLetter } from "@/components/GradientLetter";
import { useTheme } from "@/contexts/ThemeContext";
import { accentGradientEdge, onAccentColor, onAccentShadow, withAlpha } from "@/lib/color-contrast";
import type { BeatType } from "@/lib/metronome-engine";

export function getCellColor(type: BeatType, active: boolean, accentColor: string, accentMutedColor: string, textColor: string, textTertiaryColor: string): string {
  if (type === "strong") return accentColor;
  if (type === "accent") return active ? accentColor : accentMutedColor;
  if (type === "normal") return active ? textColor : textTertiaryColor;
  return "transparent";
}

export function getCellBorder(type: BeatType, textTertiaryColor: string, whiteColor: string): string {
  if (type === "mute") return textTertiaryColor;
  if (type === "strong") return whiteColor;
  return "transparent";
}

/** One split of a beat, as Beat mode's subdivision bar draws it. */
export function SubdivisionCell({ type, size, radius, opacity }: { type: BeatType; size: number; radius: number; opacity: number }) {
  const { colors: C } = useTheme();
  if (type === "strong") {
    return (
      <View key="strong" style={{ width: size, height: size, borderRadius: radius, overflow: "hidden", opacity }}>
        <LinearGradient
          key={C.accent}
          colors={[accentGradientEdge(C.accent), C.accent, C.accent]}
          locations={[0, 0.4, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ width: size, height: size }}
        />
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
          <GradientLetter
            letter="S"
            width={size}
            height={size}
            fontSize={size * 0.44}
            lineHeight={size * 0.52}
            colors={[onAccentColor(C.accent), withAlpha(onAccentColor(C.accent), 0.55)]}
            textShadowColor={onAccentShadow(C.accent)}
          />
        </View>
      </View>
    );
  }
  return (
    <View
      key="plain"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: getCellColor(type, true, C.accent, C.accentMuted, C.text, C.textTertiary),
        borderColor: getCellBorder(type, C.textTertiary, C.white),
        borderWidth: type === "mute" ? 2 : 0,
        opacity,
      }}
    />
  );
}
