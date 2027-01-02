import React, { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { RUDIMENT_BPM, RUDIMENT_SEED_MAX, randomRudimentSeed, rudimentPlainShare, type RudimentOptions } from "@/lib/rudiment-generator";
import { themeNotebookStyles } from "./notebook-theme";

const clampBpm = (bpm: number) => Math.min(RUDIMENT_BPM.max, Math.max(RUDIMENT_BPM.min, bpm));

/** 오선노트 이스터에그: 랜덤 루디먼트의 조건을 고르는 창. */
export function NotebookRudimentDialog({ ko, initial, onClose, onCreate }: {
  ko: boolean; initial: RudimentOptions; onClose: () => void; onCreate: (options: RudimentOptions) => void;
}) {
  const { colors: C } = useTheme();
  const styles = useMemo(() => themeNotebookStyles(baseStyles, C), [C]);
  const [options, setOptions] = useState(initial);
  const [seedText, setSeedText] = useState(String(initial.seed));
  const change = (patch: Partial<RudimentOptions>) => setOptions((old) => ({ ...old, ...patch }));
  const seed = Number(seedText);
  const validSeed = Number.isInteger(seed) && seed >= 1 && seed <= RUDIMENT_SEED_MAX;
  const crowded = useMemo(() => validSeed && rudimentPlainShare({ ...options, seed }) > 0.4, [options, seed, validSeed]);

  const choices = <K extends "level" | "meter" | "measures">(key: K, label: string, items: [RudimentOptions[K], string][]) => (
    <View style={styles.section}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.choices}>
        {items.map(([value, text]) => {
          const selected = options[key] === value;
          return <Pressable key={String(value)} testID={`rudiment-${key}-${String(value).replace("/", "-")}`} accessibilityRole="radio"
            accessibilityLabel={`${label} ${text}`} accessibilityState={{ checked: selected }} aria-checked={selected}
            onPress={() => change({ [key]: value } as Partial<RudimentOptions>)} style={[styles.choice, selected && styles.choiceSelected]}>
            <Text style={selected ? styles.choiceTextSelected : styles.choiceText}>{text}</Text>
          </Pressable>;
        })}
      </View>
    </View>
  );

  return <Modal visible transparent animationType="none" onRequestClose={onClose}>
    <View style={styles.overlay}>
      <View testID="notebook-rudiment-dialog" accessibilityViewIsModal style={styles.card}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.title}>{ko ? "랜덤 루디먼트" : "Random rudiments"}</Text>
          {choices("level", ko ? "난이도" : "Level", [[1, ko ? "쉬움" : "Easy"], [2, ko ? "보통" : "Medium"], [3, ko ? "어려움" : "Hard"]])}
          {choices("meter", ko ? "박자" : "Meter", [["2/4", "2/4"], ["4/4", "4/4"], ["6/8", "6/8"]])}
          {choices("measures", ko ? "마디 수" : "Measures", [[4, "4"], [8, "8"], [16, "16"]])}
          <View style={styles.section}>
            <Text style={styles.label}>BPM</Text>
            <View style={styles.choices}>
              {[-10, -1].map((step) => <Pressable key={step} testID={`rudiment-bpm${step}`} accessibilityRole="button" accessibilityLabel={`BPM ${step}`} onPress={() => change({ bpm: clampBpm(options.bpm + step) })} style={styles.choice}><Text style={styles.choiceText}>{`−${-step}`}</Text></Pressable>)}
              <Text testID="rudiment-bpm" accessibilityLiveRegion="polite" style={styles.meterValue}>{options.bpm}</Text>
              {[1, 10].map((step) => <Pressable key={step} testID={`rudiment-bpm+${step}`} accessibilityRole="button" accessibilityLabel={`BPM +${step}`} onPress={() => change({ bpm: clampBpm(options.bpm + step) })} style={styles.choice}><Text style={styles.choiceText}>{`+${step}`}</Text></Pressable>)}
            </View>
          </View>
          <View style={styles.section}>
            <Text style={styles.label}>{ko ? "문제 번호 (같은 조건과 번호면 같은 문제)" : "Exercise number (same settings and number, same exercise)"}</Text>
            <View style={styles.choices}>
              <TextInput testID="rudiment-seed" accessibilityLabel={ko ? "문제 번호" : "Exercise number"} value={seedText} onChangeText={(text) => setSeedText(text.replace(/\D/g, ""))}
                keyboardType="number-pad" maxLength={String(RUDIMENT_SEED_MAX).length} style={styles.numberInput} />
              <Pressable testID="rudiment-shuffle" accessibilityRole="button" accessibilityLabel={ko ? "번호 새로 뽑기" : "Pick a new number"} onPress={() => setSeedText(String(randomRudimentSeed()))} style={styles.choice}>
                <Ionicons name="shuffle-outline" size={18} color={C.textSecondary} />
              </Pressable>
            </View>
          </View>
        </ScrollView>
        {!validSeed ? <Text accessibilityRole="alert" style={styles.error}>{ko ? `1부터 ${RUDIMENT_SEED_MAX}까지 넣어 주세요.` : `Enter 1 to ${RUDIMENT_SEED_MAX}.`}</Text> : null}
        {crowded ? <Text testID="rudiment-crowded" style={styles.hint}>{ko ? "이 난이도에는 빨라서 루디먼트가 적게 나와요. BPM을 낮추거나 난이도를 올려 보세요." : "This is fast for the level, so few rudiments fit. Lower the BPM or raise the level."}</Text> : null}
        <View style={styles.actions}>
          <Pressable testID="rudiment-cancel" accessibilityRole="button" onPress={onClose} style={styles.choice}><Text style={styles.choiceText}>{ko ? "취소" : "Cancel"}</Text></Pressable>
          <Pressable testID="rudiment-create" accessibilityRole="button" disabled={!validSeed} accessibilityState={{ disabled: !validSeed }}
            onPress={() => onCreate({ ...options, seed })} style={[styles.choice, styles.choiceSelected, !validSeed && { opacity: 0.4 }]}>
            <Text style={styles.choiceTextSelected}>{ko ? "문제 내기" : "Create"}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>;
}

const baseStyles = StyleSheet.create({
  overlay: { flex: 1, padding: 16, justifyContent: "center", alignItems: "center", backgroundColor: "#0008" },
  card: { width: "100%", maxWidth: 380, maxHeight: "94%", borderRadius: 16, padding: 18, backgroundColor: "#fffdf8" },
  title: { fontSize: 17, fontWeight: "700", color: "#332a20" },
  section: { marginTop: 14, gap: 7 },
  label: { fontSize: 12, color: "#5b5145" },
  choices: { flexDirection: "row", gap: 7, alignItems: "center" },
  choice: { flex: 1, minHeight: 44, borderRadius: 9, borderWidth: 1, borderColor: "#ded6c9", alignItems: "center", justifyContent: "center", backgroundColor: "#f4f0e8" },
  choiceSelected: { borderColor: "#765d3e", backgroundColor: "#eadfce" },
  choiceText: { fontSize: 14, color: "#4d453a" },
  choiceTextSelected: { fontSize: 14, fontWeight: "700", color: "#765d3e" },
  meterValue: { flex: 1.2, textAlign: "center", fontSize: 20, fontWeight: "700", color: "#302b25" },
  numberInput: { flex: 3, minWidth: 0, minHeight: 44, borderWidth: 1, borderColor: "#e1d9cd", borderRadius: 9, paddingHorizontal: 12, fontSize: 16, color: "#302b25", backgroundColor: "#fffdf8" },
  error: { marginTop: 10, fontSize: 12, color: "#a5523e" },
  hint: { marginTop: 10, fontSize: 12, lineHeight: 18, color: "#5b5145" },
  actions: { flexDirection: "row", gap: 8, marginTop: 16 },
});
