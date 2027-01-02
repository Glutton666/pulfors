import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { RUDIMENT_BPM, RUDIMENT_SEED_MAX, randomRudimentSeed, rudimentPlainShare, type RudimentLevel, type RudimentOptions } from "@/lib/rudiment-generator";
import { listRudimentSources, meterText, mixWithRudiments, type RudimentSource, type SourceMixOptions } from "@/lib/rudiment-sources";
import type { StaffNotebook } from "@/lib/staff-notebook";
import { NotebookSourceManager, type PickedPhoto } from "./NotebookSourceManager";
import { themeNotebookStyles } from "./notebook-theme";

const clampBpm = (bpm: number) => Math.min(RUDIMENT_BPM.max, Math.max(RUDIMENT_BPM.min, bpm));

/** 오선노트 이스터에그: 랜덤 루디먼트의 조건을 고르는 창. */
export function NotebookRudimentDialog({ ko, initial, initialCustom, initialSound, notebooks, onPickPhoto, onClose, onCreate, onCreateCustom }: {
  ko: boolean; initial: RudimentOptions; onClose: () => void; onCreate: (options: RudimentOptions, sound: boolean) => void;
  initialCustom: boolean; initialSound: boolean; /** 소스를 떼어 올 노트. 지금 열려 있는 노트가 맨 앞이다. */ notebooks: StaffNotebook[];
  onPickPhoto: () => Promise<PickedPhoto>; onCreateCustom: (mix: RudimentSource[], options: SourceMixOptions, levels: RudimentLevel[], sound: boolean) => void;
}) {
  const { colors: C } = useTheme();
  const styles = useMemo(() => themeNotebookStyles(baseStyles, C), [C]);
  const [options, setOptions] = useState(initial);
  const [seedText, setSeedText] = useState(String(initial.seed));
  const [custom, setCustom] = useState(initialCustom);
  const [sound, setSound] = useState(initialSound);
  const [managing, setManaging] = useState(false);
  const [sources, setSources] = useState<RudimentSource[] | null>(null);
  const [customMeter, setCustomMeter] = useState<string | null>(null);
  const refresh = useCallback(async () => { setSources(await listRudimentSources().catch(() => [])); }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const change = (patch: Partial<RudimentOptions>) => setOptions((old) => ({ ...old, ...patch }));
  const seed = Number(seedText);
  const validSeed = Number.isInteger(seed) && seed >= 1 && seed <= RUDIMENT_SEED_MAX;
  const crowded = useMemo(() => options.levels.length > 0 && validSeed && rudimentPlainShare({ ...options, seed }) > 0.4, [options, seed, validSeed]);
  const sourceMeters = useMemo(() => [...new Set((sources ?? []).map((s) => meterText(s.meter)))].sort(), [sources]);
  const meter = customMeter && sourceMeters.includes(customMeter) ? customMeter : sourceMeters[0] ?? "";
  const mixOptions = useMemo<SourceMixOptions>(() => ({ seed, measures: options.measures, bpm: options.bpm, meter }), [seed, options.measures, options.bpm, meter]);
  const mix = useMemo(() => custom && validSeed && sources ? mixWithRudiments(sources, mixOptions, options.levels) : [], [custom, validSeed, sources, mixOptions, options.levels]);
  const filled = mix.reduce((sum, s) => sum + s.measures, 0);
  const ready = validSeed && (!custom || filled > 0);

  const radio = (testID: string, label: string, text: string, selected: boolean, onPress: () => void) => (
    <Pressable key={testID} testID={testID} accessibilityRole="radio" accessibilityLabel={`${label} ${text}`} accessibilityState={{ checked: selected }} aria-checked={selected}
      onPress={onPress} style={[styles.choice, selected && styles.choiceSelected]}>
      <Text style={selected ? styles.choiceTextSelected : styles.choiceText}>{text}</Text>
    </Pressable>
  );
  const check = (testID: string, text: string, selected: boolean, onPress: () => void) => (
    <Pressable key={testID} testID={testID} accessibilityRole="checkbox" accessibilityLabel={text} accessibilityState={{ checked: selected }} aria-checked={selected}
      onPress={onPress} style={[styles.choice, selected && styles.choiceSelected]}>
      {selected ? <Ionicons name="checkmark" size={12} color={C.accent} style={styles.checkMark} /> : null}
      <Text numberOfLines={1} style={selected ? styles.choiceTextSelected : styles.choiceText}>{text}</Text>
    </Pressable>
  );
  // 하나는 늘 골라져 있어야 하므로 마지막 하나는 꺼지지 않는다.
  const toggleLevel = (level: RudimentLevel) => {
    const levels = options.levels.includes(level) ? options.levels.filter((l) => l !== level) : [...options.levels, level].sort();
    if (levels.length || custom) change({ levels });
  };
  const choices = <K extends "meter" | "measures">(key: K, label: string, items: [RudimentOptions[K], string][]) => (
    <View style={styles.section}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.choices}>
        {items.map(([value, text]) => radio(`rudiment-${key}-${String(value).replace("/", "-")}`, label, text, options[key] === value,
          () => change({ [key]: value } as Partial<RudimentOptions>)))}
      </View>
    </View>
  );

  if (managing) return <Modal visible transparent animationType="none" onRequestClose={() => setManaging(false)}>
    <View style={styles.overlay}>
      <View testID="notebook-source-manager" accessibilityViewIsModal style={styles.card}>
        <NotebookSourceManager ko={ko} sources={sources ?? []} notebooks={notebooks} onPickPhoto={onPickPhoto} onChanged={refresh} onBack={() => setManaging(false)} />
      </View>
    </View>
  </Modal>;
  return <Modal visible transparent animationType="none" onRequestClose={onClose}>
    <View style={styles.overlay}>
      <View testID="notebook-rudiment-dialog" accessibilityViewIsModal style={styles.card}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.title}>{ko ? "랜덤 루디먼트" : "Random rudiments"}</Text>
          <View style={styles.section}>
            <Text style={styles.label}>{ko ? "난이도 (여러 개 고를 수 있어요)" : "Level (choose any)"}</Text>
            <View style={styles.choices}>
              {([[1, ko ? "쉬움" : "Easy"], [2, ko ? "보통" : "Medium"], [3, ko ? "어려움" : "Hard"]] as const).map(([level, text]) =>
                check(`rudiment-level-${level}`, text, options.levels.includes(level), () => toggleLevel(level)))}
              {check("rudiment-level-custom", ko ? "커스텀" : "Custom", custom, () => { if (!custom || options.levels.length) setCustom(!custom); })}
            </View>
          </View>
          {custom ? <View style={styles.section}>
            <Text testID="rudiment-source-count" style={styles.label}>{!sources ? (ko ? "내 소스를 읽는 중이에요." : "Loading your sources.")
              : sources.length ? (ko ? options.levels.length ? `고른 난이도에 내 소스 ${sources.length}개를 섞어서 내요.` : `내 소스 ${sources.length}개를 섞어서 내요.` : `Mixes your ${sources.length} sources.`)
              : (ko ? "내 오선노트나 사진에서 소스를 모으면 섞어서 내요." : "Collect sources from your notebooks or photos to mix them.")}</Text>
            <Pressable testID="rudiment-sources" accessibilityRole="button" onPress={() => setManaging(true)} style={[styles.choice, { flex: 0 }]}>
              <Text style={styles.choiceText}>{ko ? "내 소스 모으기·보기" : "Collect or view sources"}</Text>
            </Pressable>
          </View> : null}
          {!custom || !sourceMeters.length && options.levels.length ? choices("meter", ko ? "박자" : "Meter", [["2/4", "2/4"], ["4/4", "4/4"], ["6/8", "6/8"]]) : sourceMeters.length ? <View style={styles.section}>
            <Text style={styles.label}>{ko ? "박자" : "Meter"}</Text>
            <View style={[styles.choices, { flexWrap: "wrap" }]}>{sourceMeters.map((value) => radio(`rudiment-custom-meter-${value.replace("/", "-")}`, ko ? "박자" : "Meter", value, meter === value, () => setCustomMeter(value)))}</View>
          </View> : null}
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
            <Text style={styles.label}>{custom ? (ko ? "문제 번호 (소스까지 같으면 같은 문제)" : "Exercise number (same sources and number, same exercise)") : ko ? "문제 번호 (같은 조건과 번호면 같은 문제)" : "Exercise number (same settings and number, same exercise)"}</Text>
            <View style={styles.choices}>
              <TextInput testID="rudiment-seed" accessibilityLabel={ko ? "문제 번호" : "Exercise number"} value={seedText} onChangeText={(text) => setSeedText(text.replace(/\D/g, ""))}
                keyboardType="number-pad" maxLength={String(RUDIMENT_SEED_MAX).length} style={styles.numberInput} />
              <Pressable testID="rudiment-shuffle" accessibilityRole="button" accessibilityLabel={ko ? "번호 새로 뽑기" : "Pick a new number"} onPress={() => setSeedText(String(randomRudimentSeed()))} style={styles.choice}>
                <Ionicons name="shuffle-outline" size={18} color={C.textSecondary} />
              </Pressable>
            </View>
          </View>
          <View style={styles.section}>{check("rudiment-sound", ko ? "재생할 때 문제 소리 내기" : "Play the exercise aloud", sound, () => setSound(!sound))}</View>
        </ScrollView>
        {!validSeed ? <Text accessibilityRole="alert" style={styles.error}>{ko ? `1부터 ${RUDIMENT_SEED_MAX}까지 넣어 주세요.` : `Enter 1 to ${RUDIMENT_SEED_MAX}.`}</Text> : null}
        {crowded ? <Text testID="rudiment-crowded" style={styles.hint}>{ko ? "이 난이도에는 빨라서 루디먼트가 적게 나와요. BPM을 낮추거나 난이도를 올려 보세요." : "This is fast for the level, so few rudiments fit. Lower the BPM or raise the level."}</Text> : null}
        {custom && filled > 0 && filled < options.measures ? <Text testID="rudiment-filled" style={styles.hint}>{ko ? `이 박자의 소스로는 ${filled}마디까지 채울 수 있어요.` : `Sources in this meter fill ${filled} measures.`}</Text> : null}
        {custom && sources?.length && !filled ? <Text testID="rudiment-unfilled" style={styles.hint}>{ko ? "이 박자의 소스는 모두 고른 마디 수보다 길어요. 마디 수를 늘려 주세요." : "Every source in this meter is longer than the exercise. Choose more measures."}</Text> : null}
        <View style={styles.actions}>
          <Pressable testID="rudiment-cancel" accessibilityRole="button" onPress={onClose} style={styles.choice}><Text style={styles.choiceText}>{ko ? "취소" : "Cancel"}</Text></Pressable>
          <Pressable testID="rudiment-create" accessibilityRole="button" disabled={!ready} accessibilityState={{ disabled: !ready }}
            onPress={() => custom ? onCreateCustom(mix, mixOptions, options.levels, sound) : onCreate({ ...options, seed }, sound)} style={[styles.choice, styles.choiceSelected, !ready && { opacity: 0.4 }]}>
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
  checkMark: { position: "absolute", top: 3, right: 4 },
  choiceSelected: { borderColor: "#765d3e", backgroundColor: "#eadfce" },
  choiceText: { fontSize: 14, color: "#4d453a" },
  choiceTextSelected: { fontSize: 14, fontWeight: "700", color: "#765d3e" },
  meterValue: { flex: 1.2, textAlign: "center", fontSize: 20, fontWeight: "700", color: "#302b25" },
  numberInput: { flex: 3, minWidth: 0, minHeight: 44, borderWidth: 1, borderColor: "#e1d9cd", borderRadius: 9, paddingHorizontal: 12, fontSize: 16, color: "#302b25", backgroundColor: "#fffdf8" },
  error: { marginTop: 10, fontSize: 12, color: "#a5523e" },
  hint: { marginTop: 10, fontSize: 12, lineHeight: 18, color: "#5b5145" },
  actions: { flexDirection: "row", gap: 8, marginTop: 16 },
});
