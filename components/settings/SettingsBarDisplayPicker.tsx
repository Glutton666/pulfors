import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BeatNotebookStaff } from "@/components/BeatNotebookStaff";
import type { BeatType } from "@/lib/metronome-engine";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { FontSize, Radius, Spacing } from "@/constants/tokens";

const STAFF_DEMO: readonly (readonly BeatType[])[] = [
  ["strong"], ["normal"], ["accent"], ["normal"],
];

export function SettingsBarDisplayPicker({
  staff,
  onChange,
}: {
  staff: boolean;
  onChange: (staff: boolean) => void;
}) {
  const { colors: C } = useTheme();
  const { language, t } = useLanguage();
  const labels = [
    language === "ko" ? "기본 표시" : "Standard",
    t("settings", "barStaffNotation"),
  ];

  return (
    <View testID="settings-bar-display-choices" style={styles.row}>
      {[false, true].map((isStaff, index) => {
        const selected = staff === isStaff;
        return (
          <Pressable
            key={String(isStaff)}
            testID={`settings-bar-display-${isStaff ? "staff" : "standard"}`}
            accessibilityRole="radio"
            accessibilityLabel={labels[index]}
            accessibilityState={{ checked: selected }}
            aria-checked={selected}
            onPress={() => onChange(isStaff)}
            style={({ pressed }) => [
              styles.choice,
              {
                backgroundColor: selected ? C.accentDim : C.surfaceLight,
                borderColor: selected ? C.accent : C.border,
                opacity: pressed ? 0.84 : 1,
              },
            ]}
          >
            <Ionicons
              name={selected ? "checkmark-circle" : "ellipse-outline"}
              size={17}
              color={selected ? C.accent : C.textSecondary}
              style={styles.check}
            />
            <View
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              pointerEvents="none"
              style={styles.preview}
            >
              {isStaff ? (
                <View style={styles.paper}>
                  <BeatNotebookStaff
                    width={96}
                    height={50}
                    groups={STAFF_DEMO}
                    denominator={4}
                    activeBeat={1}
                    compact
                  />
                </View>
              ) : (
                <View style={styles.standardPreview}>
                  {[0, 1, 2, 3].map((beat) => (
                    <View
                      key={beat}
                      style={[
                        styles.cell,
                        {
                          backgroundColor: beat === 0 ? C.accentDim : C.surface,
                          borderColor: beat === 0 ? C.accent : C.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.dot,
                          { backgroundColor: beat === 0 ? C.accent : C.textTertiary },
                        ]}
                      />
                    </View>
                  ))}
                </View>
              )}
            </View>
            <Text style={[styles.label, { color: selected ? C.accent : C.text }]}>
              {labels[index]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: Spacing.sm, alignSelf: "stretch" },
  choice: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.sm,
  },
  check: { position: "absolute", top: Spacing.sm, right: Spacing.sm },
  preview: { width: 100, height: 60, alignItems: "center", justifyContent: "center" },
  paper: { backgroundColor: "#fffcf5", borderRadius: Radius.xs, overflow: "hidden" },
  standardPreview: { flexDirection: "row", gap: 4 },
  cell: {
    width: 20,
    height: 42,
    borderWidth: 1,
    borderRadius: Radius.xs,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  label: { textAlign: "center", fontSize: FontSize.small, fontWeight: "700", marginTop: 2 },
});
