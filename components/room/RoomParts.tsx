import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { onAccentColor } from "@/lib/color-contrast";

export function RoomButton({ label, onPress, testID, primary, disabled, busy }: {
  label: string; onPress: () => void; testID: string; primary?: boolean; disabled?: boolean; busy?: boolean;
}) {
  const { colors: C } = useTheme();
  return (
    <Pressable
      onPress={onPress} disabled={disabled} testID={testID}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      style={({ pressed }) => [styles.button, {
        borderColor: primary ? C.accent : C.border, backgroundColor: primary ? C.accent : "transparent",
        opacity: disabled && !busy ? 0.4 : pressed ? 0.7 : 1,
      }]}
    >
      {busy && <ActivityIndicator size="small" color={primary ? onAccentColor(C.accent) : C.text} />}
      <Text style={[styles.buttonText, { color: primary ? onAccentColor(C.accent) : C.text }]}>{label}</Text>
    </Pressable>
  );
}

export function RoomIcon({ name, label, onPress, disabled, testID }: {
  name: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void; disabled?: boolean; testID?: string;
}) {
  const { colors: C } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} testID={testID} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [styles.icon, { opacity: disabled ? 0.25 : pressed ? 0.6 : 1 }]}>
      <Ionicons name={name} size={20} color={C.textSecondary} />
    </Pressable>
  );
}

export function RoomSection({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  const { colors: C } = useTheme();
  return (
    <View style={[styles.section, { borderTopColor: C.border }]}>
      <View style={styles.sectionHead}>
        <Text style={[styles.sectionTitle, { color: C.text }]} accessibilityRole="header">{title}</Text>
        {aside}
      </View>
      {children}
    </View>
  );
}

export function RoomRow({ title, detail, detailColor, marked, children, onPress, testID }: {
  title: string; detail?: string; detailColor?: string; marked?: boolean; children?: React.ReactNode;
  onPress?: () => void; testID?: string;
}) {
  const { colors: C } = useTheme();
  return (
    <View style={[styles.row, marked && { backgroundColor: C.surface }]}>
      <Pressable style={styles.rowText} onPress={onPress} disabled={!onPress} testID={testID}
        accessibilityRole={onPress ? "button" : undefined}>
        <Text style={[styles.rowTitle, { color: marked ? C.accent : C.text }]} numberOfLines={1}>{title}</Text>
        {!!detail && <Text style={[styles.note, { color: detailColor ?? C.textSecondary }]} numberOfLines={2}>{detail}</Text>}
      </Pressable>
      {children}
    </View>
  );
}

export const roomStyles = StyleSheet.create({
  note: { fontSize: 13, lineHeight: 18 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16 },
  line: { flexDirection: "row", gap: 8, alignItems: "center" },
});

const styles = StyleSheet.create({
  button: {
    flexGrow: 1, flexShrink: 1, minHeight: 48, flexDirection: "row", gap: 8, borderRadius: 10, borderWidth: 1,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 12, paddingVertical: 8,
  },
  buttonText: { fontSize: 15, fontWeight: "600", textAlign: "center" },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 14, gap: 8 },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 28 },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", minHeight: 52, borderRadius: 10, paddingHorizontal: 8 },
  rowText: { flex: 1, paddingVertical: 6, minHeight: 44, justifyContent: "center" },
  rowTitle: { fontSize: 15, fontWeight: "600" },
  note: { fontSize: 13, lineHeight: 18 },
});
