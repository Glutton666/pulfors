import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";

export function SettingsGroup({ title, summary, children, initiallyOpen = false, testID, paper = false }: {
  title: string; summary?: string; children: React.ReactNode; initiallyOpen?: boolean; testID?: string; paper?: boolean;
}) {
  const { colors: C } = useTheme();
  const [open, setOpen] = useState(initiallyOpen);
  return <View testID={testID} style={{ gap: open ? 10 : 0, marginVertical: 5 }}>
    <Pressable testID={testID ? `${testID}-toggle` : undefined} accessibilityRole="button"
      accessibilityState={{ expanded: open }} onPress={() => setOpen(v => !v)}
      style={{ minHeight: 48, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border,
        flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: paper ? "#302b25" : C.text, fontWeight: "700" }}>{title}</Text>
        {!!summary && <Text numberOfLines={2} style={{ color: paper ? "#776b5c" : C.textSecondary, fontSize: 12 }}>{summary}</Text>}
      </View>
      <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={paper ? "#776b5c" : C.textSecondary} />
    </Pressable>
    {open && children}
  </View>;
}
