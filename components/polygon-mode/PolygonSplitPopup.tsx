import React from "react";
import { View, Text, Pressable, Modal, StyleSheet } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useScale } from "@/lib/scale";
import { maxSidePieces } from "@/lib/polygon-vertices";

interface PolygonSplitPopupProps {
  side: number;
  sides: number;
  pieces: number;
  /** Time the whole side takes. */
  sideMs: number;
  onSelect: (pieces: number) => void;
  onClose: () => void;
}

const COLUMNS = 4;

/** Chooses how many equal pieces one side has. A choice applies at once. */
export function PolygonSplitPopup({ side, sides, pieces, sideMs, onSelect, onClose }: PolygonSplitPopupProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const S = useScale();
  const choices = Array.from({ length: maxSidePieces(sides) }, (_, i) => i + 1);
  const rows = Array.from({ length: Math.ceil(choices.length / COLUMNS) }, (_, i) =>
    choices.slice(i * COLUMNS, (i + 1) * COLUMNS));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", alignItems: "center" }}>
        <Pressable style={StyleSheet.absoluteFillObject} onPress={onClose} accessible={false} />
        <View testID="polygon-split-popup" accessibilityViewIsModal style={{
          backgroundColor: C.surface, borderRadius: 16, padding: S.ms(20, 0.4),
          width: "82%", maxWidth: 340, gap: S.ms(12, 0.4),
        }}>
          <Text style={{ fontFamily: "SpaceGrotesk_700Bold", fontSize: S.ms(16, 0.4), color: C.text, textAlign: "center" }}>
            {t("polygon", "splitTitle").replace("{{n}}", String(side + 1))}
          </Text>
          <Text style={{ fontSize: S.ms(11, 0.3), color: C.textSecondary, textAlign: "center" }}>
            {t("polygon", "splitHint").replace("{{total}}", String(Math.round(sideMs)))}
          </Text>
          {rows.map((row) => (
            <View key={row[0]} style={{ flexDirection: "row", gap: 8 }}>
              {row.map((count) => {
                const selected = count === pieces;
                return (
                  <Pressable
                    key={count}
                    testID={`polygon-split-${count}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={count === 1 ? t("polygon", "splitWhole") : t("polygon", "splitPieces").replace("{{n}}", String(count))}
                    onPress={() => { onSelect(count); onClose(); }}
                    style={({ pressed }) => ({
                      flex: 1, minHeight: 52, borderRadius: 8, alignItems: "center", justifyContent: "center",
                      backgroundColor: selected || pressed ? C.accent + "33" : C.background,
                      borderWidth: 1, borderColor: selected ? C.accent : C.border,
                    })}
                  >
                    <Text style={{ fontFamily: "SpaceGrotesk_700Bold", fontSize: S.ms(count === 1 ? 12 : 17, 0.4), color: selected ? C.accent : C.text }}>
                      {count === 1 ? t("polygon", "splitWhole") : count}
                    </Text>
                    {count > 1 && (
                      <Text style={{ fontSize: S.ms(10, 0.3), color: C.textSecondary }}>{Math.round(sideMs / count)} ms</Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          ))}
          <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => ({
            minHeight: 44, borderRadius: 8, justifyContent: "center", alignItems: "center",
            backgroundColor: pressed ? C.border : C.background, borderWidth: 1, borderColor: C.border,
          })}>
            <Text style={{ color: C.textSecondary }}>{t("polygon", "splitCancel")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
