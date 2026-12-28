import React from "react";
import { Text, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";

export function SettingsGroup({ title, summary, children, testID, paper = false, bare = false }: {
  title: string; summary?: string; children: React.ReactNode; testID?: string; paper?: boolean;
  /** Rows carry their own titles, so the group heading would repeat them. */
  bare?: boolean;
}) {
  const { colors: C } = useTheme();
  if (bare) return <View testID={testID}>{children}</View>;
  return <View testID={testID} style={{ gap: 10, marginVertical: 5 }}>
    <View testID={testID ? `${testID}-heading` : undefined}
      style={{ minHeight: 48, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border,
        flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text accessibilityRole="header" style={{ color: paper ? "#302b25" : C.text, fontWeight: "700" }}>{title}</Text>
        {!!summary && <Text numberOfLines={2} style={{ color: paper ? "#776b5c" : C.textSecondary, fontSize: 12 }}>{summary}</Text>}
      </View>
    </View>
    {children}
  </View>;
}
