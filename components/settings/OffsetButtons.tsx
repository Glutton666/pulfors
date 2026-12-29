import React from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useTheme } from "@/contexts/ThemeContext";
import { make_styles } from "@/components/SettingsModal.styles";
import { useScale } from "@/lib/scale";

/** Both offsets share this range. */
const LIMIT_MS = 200;

/** −5 / −1 / 0 / +1 / +5 ms, shared by the sound and vibration offsets. */
export function OffsetButtons({ value, onChange, label, testID }: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  testID: string;
}) {
  const { colors: C } = useTheme();
  const S = useScale();
  const styles = make_styles(C);
  const step = (delta: number) => {
    onChange(Math.max(-LIMIT_MS, Math.min(LIMIT_MS, value + delta)));
    if (Platform.OS !== "web") Haptics.selectionAsync();
  };
  const button = (delta: number, content: React.ReactNode) => (
    <Pressable
      testID={`${testID}${delta > 0 ? "+" : ""}${delta}`}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${delta > 0 ? "+" : ""}${delta} ms`}
      style={styles.offsetBtn}
      onPress={() => step(delta)}
    >
      {content}
    </Pressable>
  );
  return (
    <View style={styles.offsetRow}>
      {button(-5, <Ionicons name="remove" size={S.ms(18, 0.4)} color={C.text} />)}
      {button(-1, <Text style={styles.offsetBtnText}>-1</Text>)}
      <Pressable
        testID={`${testID}-reset`}
        accessibilityRole="button"
        accessibilityLabel={`${label} 0 ms`}
        style={[styles.offsetBtn, styles.offsetResetBtn]}
        onPress={() => {
          onChange(0);
          if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }}
      >
        <Text style={styles.offsetResetText}>0</Text>
      </Pressable>
      {button(1, <Text style={styles.offsetBtnText}>+1</Text>)}
      {button(5, <Ionicons name="add" size={S.ms(18, 0.4)} color={C.text} />)}
    </View>
  );
}
