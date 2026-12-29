import React from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";

/** Back button and title of a full-screen settings page. */
export function SettingsPageHeader({ title, onBack, backLabel, backTestID }: {
  title: string; onBack: () => void; backLabel: string; backTestID?: string;
}) {
  const { colors: C } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48 }}>
      <Pressable
        testID={backTestID}
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        onPress={onBack}
        style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
      >
        <Ionicons name="chevron-back" size={24} color={C.textSecondary} />
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, color: C.text, fontFamily: "SpaceGrotesk_700Bold", fontSize: 20 }}>
        {title}
      </Text>
    </View>
  );
}
