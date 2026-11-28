import React, { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { themeNotebookStyles } from "./notebook-theme";

export type NotebookMode = "ink" | "notes" | "select" | "settings";

type Props = {
  ko: boolean;
  mode: NotebookMode;
  onMode: (mode: NotebookMode) => void;
  onLibrary: () => void;
};

const options: { id: NotebookMode; icon: keyof typeof Ionicons.glyphMap; ko: string; en: string }[] = [
  { id: "ink", icon: "pencil-outline", ko: "필기모드", en: "Ink" },
  { id: "notes", icon: "musical-note-outline", ko: "음표모드", en: "Notes" },
  { id: "select", icon: "scan-outline", ko: "선택모드", en: "Select" },
  { id: "settings", icon: "options-outline", ko: "설정", en: "Settings" },
];

export function NotebookModeMenu({ ko, mode, onMode, onLibrary }: Props) {
  const { colors: C } = useTheme();
  const styles = useMemo(() => themeNotebookStyles(baseStyles, C), [C]);
  return (
    <ScrollView
      testID="notebook-mode-menu"
      style={styles.menu}
      contentContainerStyle={styles.items}
      accessibilityRole="menu"
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {options.map((option) => {
        const selected = mode === option.id && option.id !== "settings";
        return (
          <Pressable
            key={option.id}
            testID={`notebook-mode-${option.id}`}
            accessibilityRole="menuitem"
            accessibilityLabel={ko ? option.ko : option.en}
            accessibilityState={{ selected }}
            onPress={() => onMode(option.id)}
            style={[styles.option, selected && styles.optionActive]}
          >
            <Ionicons name={option.icon} size={20} color={selected ? C.accent : C.textSecondary} />
            {selected ? <View style={styles.selectedMark} /> : null}
          </Pressable>
        );
      })}
      <Pressable
        testID="notebook-mode-library"
        accessibilityRole="menuitem"
        accessibilityLabel={ko ? "오선노트 보관함" : "Staff notebook library"}
        onPress={onLibrary}
        style={styles.libraryOption}
      >
        <Ionicons name="book-outline" size={19} color={C.textSecondary} />
      </Pressable>
    </ScrollView>
  );
}

const baseStyles = StyleSheet.create({
  menu: {
    maxHeight: "100%",
    flexGrow: 0,
    flexShrink: 1,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#ded6c9",
    backgroundColor: "#fffdf8",
    elevation: 8,
    shadowColor: "#201e1a",
    shadowOpacity: 0.17,
    shadowRadius: 12,
  },
  items: { flexDirection: "column", alignItems: "center", gap: 2, padding: 4 },
  option: { width: 46, height: 46, borderRadius: 11, alignItems: "center", justifyContent: "center", position: "relative" },
  optionActive: { backgroundColor: "#eee5d7" },
  selectedMark: { position: "absolute", bottom: 5, width: 4, height: 4, borderRadius: 2, backgroundColor: "#8c7049" },
  libraryOption: { width: 46, height: 46, borderRadius: 11, alignItems: "center", justifyContent: "center" },
});
