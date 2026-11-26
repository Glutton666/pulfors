import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { StaffNotebook } from "@/lib/staff-notebook";

export function NotebookEntryCard({ notebook, grid, onOpen }: {
  notebook: StaffNotebook; grid: boolean; onOpen: (notebook: StaffNotebook) => void;
}) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const ko = language === "ko";
  return (
    <Pressable
      testID={`practice-notebook-${notebook.id}`}
      accessibilityRole="button"
      accessibilityLabel={ko ? `${notebook.title} 열기` : `Open ${notebook.title}`}
      onPress={() => onOpen(notebook)}
      style={({ pressed }) => [s.card, { backgroundColor: C.surface, borderColor: C.border },
        grid && s.grid, pressed && { opacity: 0.7 }]}
    >
      <View style={s.heading}>
        <Ionicons name="musical-notes-outline" size={18} color={C.accent} />
        <Text numberOfLines={1} style={[s.title, { color: C.text }]}>{notebook.title}</Text>
      </View>
      <View style={s.details}>
        <Text style={[s.badge, { color: C.accent }]}>{ko ? "오선" : "Staff"}</Text>
        <Text style={{ color: C.textSecondary, fontSize: 12 }}>
          {notebook.pages.length} {ko ? "페이지" : "pages"}
        </Text>
      </View>
      <Text style={{ color: C.textTertiary, fontSize: 11 }}>
        {new Date(notebook.updatedAt).toLocaleDateString(ko ? "ko-KR" : "en-US")}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { padding: 16, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, marginBottom: 10, gap: 8 },
  grid: { flex: 1, marginHorizontal: 5, maxWidth: "48%" },
  heading: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: "600" },
  details: { flexDirection: "row", alignItems: "center", gap: 10 },
  badge: { fontSize: 12, fontWeight: "700" },
});
