import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { StaffNotebook } from "@/lib/staff-notebook";
import { notebookAccentContrast, themeNotebookStyles } from "./notebook-theme";

export type NotebookLibraryContentProps = {
  ko: boolean;
  t: Record<string, string>;
  note: StaffNotebook;
  notebooks: StaffNotebook[];
  error: string;
  onNew: () => void;
  onSave: () => void;
  onLoad: (note: StaffNotebook) => void;
  onDelete: (note: StaffNotebook) => void;
  onTitle: (title: string) => void;
  onTitleFocus?: () => void;
  /** 랜덤 루디먼트 노트를 열어 둔 때에만 있다. */
  onRudiment?: () => void;
};

export function NotebookLibraryContent({
  ko, t, note, notebooks, error, onNew, onSave, onLoad, onDelete, onTitle, onTitleFocus, onRudiment,
}: NotebookLibraryContentProps) {
  const { colors: C } = useTheme();
  const styles = useMemo(() => themeNotebookStyles(baseStyles, C), [C]);
  return (
    <View testID="notebook-library-content">
      <View style={styles.actions}>
        <Pressable testID="notebook-new" accessibilityRole="button" onPress={onNew} style={styles.newButton}>
          <Ionicons name="add" size={17} color={C.textSecondary} />
          <Text style={styles.buttonText}>{t.fresh}</Text>
        </Pressable>
        <Pressable testID="notebook-save" accessibilityRole="button" onPress={onSave} style={styles.saveButton}>
          <Ionicons name="save-outline" size={15} color={notebookAccentContrast(C)} />
          <Text style={styles.saveText}>{t.save}</Text>
        </Pressable>
      </View>
      <TextInput
        testID="notebook-title-input"
        value={note.title}
        onChangeText={onTitle}
        onFocus={onTitleFocus}
        placeholder={t.title}
        placeholderTextColor={C.textTertiary}
        accessibilityLabel={t.title}
        style={styles.titleInput}
      />
      {onRudiment ? (
        <Pressable testID="notebook-rudiment-again" accessibilityRole="button" onPress={onRudiment} style={[styles.newButton, { flex: 0, marginTop: 8 }]}>
          <Ionicons name="shuffle-outline" size={17} color={C.textSecondary} />
          <Text style={styles.buttonText}>{ko ? "다른 루디먼트 문제 내기" : "Another rudiment exercise"}</Text>
        </Pressable>
      ) : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {!notebooks.length ? (
        <View style={styles.emptyLibrary}>
          <Ionicons name="book-outline" size={19} color={C.textTertiary} />
          <Text style={styles.muted}>{t.nothing}</Text>
        </View>
      ) : notebooks.map((saved) => (
        <View key={saved.id} testID={`notebook-saved-row-${saved.id}`} style={styles.savedRow}>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.rowLabel}>{saved.title}</Text>
            <Text style={styles.meta}>{saved.pages.length} {ko ? "페이지" : "pages"}</Text>
          </View>
          <Pressable
            testID={`notebook-open-${saved.id}`}
            accessibilityRole="button"
            accessibilityLabel={ko ? `${saved.title} 열기` : `Open ${saved.title}`}
            onPress={() => onLoad(saved)}
            style={styles.rowIcon}
          >
            <Ionicons name="folder-open-outline" size={18} color={C.accent} />
          </Pressable>
          <Pressable
            testID={`notebook-delete-${saved.id}`}
            accessibilityRole="button"
            accessibilityLabel={ko ? `${saved.title} 삭제` : `Delete ${saved.title}`}
            onPress={() => onDelete(saved)}
            style={styles.rowIcon}
          >
            <Ionicons name="trash-outline" size={17} color={C.textSecondary} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  actions: { flexDirection: "row", gap: 7 },
  newButton: { flex: 1, minHeight: 39, borderWidth: 1, borderColor: "#ded6c9", borderRadius: 9, alignItems: "center", flexDirection: "row", gap: 5, paddingHorizontal: 9 },
  saveButton: { minWidth: 87, minHeight: 39, paddingHorizontal: 10, borderRadius: 9, backgroundColor: "#765d3e", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 5 },
  buttonText: { flex: 1, color: "#4d453a", fontSize: 11, fontWeight: "600" },
  saveText: { color: "#fffaf2", fontSize: 10, fontWeight: "700" },
  titleInput: { minHeight: 39, borderWidth: 1, borderColor: "#e1d9cd", borderRadius: 8, marginTop: 8, paddingHorizontal: 10, paddingVertical: 7, color: "#302b25", fontSize: 12, backgroundColor: "#fffdf8" },
  error: { color: "#a5523e", fontSize: 10, lineHeight: 15, marginTop: 6 },
  savedRow: { flexDirection: "row", alignItems: "center", paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#e6dfd5", gap: 8 },
  rowLabel: { color: "#3c362e", fontSize: 11, fontWeight: "600" },
  meta: { color: "#887e70", fontSize: 10, lineHeight: 14, marginTop: 3 },
  rowIcon: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  emptyLibrary: { flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 9 },
  muted: { color: "#8b8173", fontSize: 11 },
});
