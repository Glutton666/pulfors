import React from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { OnboardingLayout } from "@/lib/onboarding-layout";

export function SectionLabel({ layout, icon, text, style, children }: {
  layout: OnboardingLayout; icon: React.ComponentProps<typeof Ionicons>["name"]; text: string;
  style?: StyleProp<ViewStyle>; children?: React.ReactNode;
}) {
  const { colors: C } = useTheme();
  const { z } = layout;
  return <View style={[styles.row, { gap: z(8), minHeight: z(28) }, style]}>
    <Ionicons name={icon} size={z(18)} color={C.accent} />
    <Text numberOfLines={1} style={[styles.text, { fontSize: z(14), color: C.text }]}>{text}</Text>
    {children}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  text: { flexShrink: 0, fontFamily: "SpaceGrotesk_500Medium" },
});
