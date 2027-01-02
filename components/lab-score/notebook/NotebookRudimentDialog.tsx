import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { METERS, RUDIMENT_BPM, RUDIMENT_MEASURES_MAX, RUDIMENT_SEED_MAX, randomRudimentSeed, rudimentPlainShare, type RudimentOptions } from "@/lib/rudiment-generator";
import { listRudimentSources, meterFromText, meterText, mixRudimentSources, type RudimentSource, type SourceMixOptions } from "@/lib/rudiment-sources";
import { meterLength } from "@/lib/notebook-sections";
import type { NotebookSettings, StaffNotebook } from "@/lib/staff-notebook";
import { NotebookSourceManager, type PickedPhoto } from "./NotebookSourceManager";
import { themeNotebookStyles } from "./notebook-theme";

/** 문제를 재생할 때의 선택. 노트의 재생 설정에 그대로 들어간다. */
export type RudimentPlay = Required<Pick<NotebookSettings, "exerciseSound" | "countIn" | "follow">>;
/** 이 마디 수부터는 만드는 동안 알림을 먼저 그린다. */
const SLOW_MEASURES = 64;
/** 브라우저를 4배 느리게 해서 잰 값. 재생 준비는 악보가 아니라 연주 길이에 비례한다. 기기마다 다르다. */
const waitSeconds = (measures: number, playSeconds: number) => Math.round(measures * 0.007 + playSeconds * 0.055);
/** 이만큼 걸릴 것 같으면 미리 알린다. */
const SLOW_SECONDS = 5;
/** 오선노트가 한 번에 재생할 수 있는 길이. */
const PLAY_LIMIT_SECONDS = 600;

const clampBpm = (bpm: number) => Math.min(RUDIMENT_BPM.max, Math.max(RUDIMENT_BPM.min, bpm));

/** 오선노트 이스터에그: 랜덤 루디먼트의 조건을 고르는 창. */
export function NotebookRudimentDialog({ ko, initial, initialCustom, initialPlay, notebooks, onPickPhoto, onClose, onCreate, onCreateCustom }: {
  ko: boolean; initial: RudimentOptions; onClose: () => void; onCreate: (options: RudimentOptions, play: RudimentPlay) => void;
  initialCustom: boolean; initialPlay: RudimentPlay; /** 소스를 떼어 올 노트. 지금 열려 있는 노트가 맨 앞이다. */ notebooks: StaffNotebook[];
  onPickPhoto: () => Promise<PickedPhoto>; onCreateCustom: (mix: RudimentSource[], options: SourceMixOptions, play: RudimentPlay) => void;
}) {
  const { colors: C } = useTheme();
  const styles = useMemo(() => themeNotebookStyles(baseStyles, C), [C]);
  const [options, setOptions] = useState(initial);
  const [seedText, setSeedText] = useState(String(initial.seed));
  const [custom, setCustom] = useState(initialCustom);
  const [play, setPlay] = useState(initialPlay);
  const [measuresText, setMeasuresText] = useState(String(initial.measures));
  const [making, setMaking] = useState(false);
  const [managing, setManaging] = useState(false);
  const [sources, setSources] = useState<RudimentSource[] | null>(null);
  const [customMeter, setCustomMeter] = useState<string | null>(null);
  const refresh = useCallback(async () => { setSources(await listRudimentSources().catch(() => [])); }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const change = (patch: Partial<RudimentOptions>) => setOptions((old) => ({ ...old, ...patch }));
  const seed = Number(seedText);
  const validSeed = Number.isInteger(seed) && seed >= 1 && seed <= RUDIMENT_SEED_MAX;
  const measures = Number(measuresText);
  const validMeasures = Number.isInteger(measures) && measures >= 1 && measures <= RUDIMENT_MEASURES_MAX;
  const crowded = useMemo(() => !custom && validSeed && validMeasures && rudimentPlainShare({ ...options, seed }) > 0.4, [custom, options, seed, validSeed, validMeasures]);
  const sourceMeters = useMemo(() => [...new Set((sources ?? []).map((s) => meterText(s.meter)))].sort(), [sources]);
  const meter = customMeter && sourceMeters.includes(customMeter) ? customMeter : sourceMeters[0] ?? "";
  const mixOptions = useMemo<SourceMixOptions>(() => ({ seed, measures, bpm: options.bpm, meter }), [seed, measures, options.bpm, meter]);
  const mix = useMemo(() => custom && validSeed && validMeasures && sources ? mixRudimentSources(sources, mixOptions) : [], [custom, validSeed, validMeasures, sources, mixOptions]);
  const filled = mix.reduce((sum, s) => sum + s.measures, 0);
  const ready = !making && validSeed && validMeasures && (!custom || filled > 0);

  const beats = custom ? (meter ? meterLength(meterFromText(meter)) : 0) : METERS[options.meter].length;
  const playSeconds = validMeasures ? Math.round(measures * beats * 60 / options.bpm) : 0;
  const wait = waitSeconds(measures, playSeconds);
  const clock = `${Math.floor(playSeconds / 60)}:${String(playSeconds % 60).padStart(2, "0")}`;
  const make = () => {
    const run = () => custom ? onCreateCustom(mix, mixOptions, play) : onCreate({ ...options, measures, seed }, play);
    if (measures < SLOW_MEASURES) { run(); return; }
    // 오래 걸리는 동안 화면이 멈춘 듯 보이지 않게 알림을 먼저 그린다.
    setMaking(true);
    setTimeout(run, 60);
  };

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
  const choices = <K extends "meter">(key: K, label: string, items: [RudimentOptions[K], string][]) => (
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
            <Text style={styles.label}>{ko ? "난이도" : "Level"}</Text>
            <View style={styles.choices}>
              {([["basic", ko ? "쉬움~보통" : "Easy to medium"], ["hard", ko ? "어려움" : "Hard"]] as const).map(([level, text]) =>
                radio(`rudiment-level-${level}`, ko ? "난이도" : "Level", text, !custom && options.level === level, () => { setCustom(false); change({ level }); }))}
              {radio("rudiment-level-custom", ko ? "난이도" : "Level", ko ? "커스텀" : "Custom", custom, () => setCustom(true))}
            </View>
          </View>
          {custom ? <View style={styles.section}>
            <Text testID="rudiment-source-count" style={styles.label}>{!sources ? (ko ? "내 소스를 읽는 중이에요." : "Loading your sources.")
              : sources.length ? (ko ? `내 소스 ${sources.length}개를 섞어서 내요.` : `Mixes your ${sources.length} sources.`)
              : (ko ? "내 오선노트나 사진에서 소스를 모으면 그것만 섞어서 내요." : "Collect sources from your notebooks or photos to mix them.")}</Text>
            <Pressable testID="rudiment-sources" accessibilityRole="button" onPress={() => setManaging(true)} style={[styles.choice, { flex: 0 }]}>
              <Text style={styles.choiceText}>{ko ? "내 소스 모으기·보기" : "Collect or view sources"}</Text>
            </Pressable>
          </View> : null}
          {!custom ? choices("meter", ko ? "박자" : "Meter", [["2/4", "2/4"], ["4/4", "4/4"], ["6/8", "6/8"]]) : sourceMeters.length ? <View style={styles.section}>
            <Text style={styles.label}>{ko ? "박자" : "Meter"}</Text>
            <View style={[styles.choices, { flexWrap: "wrap" }]}>{sourceMeters.map((value) => radio(`rudiment-custom-meter-${value.replace("/", "-")}`, ko ? "박자" : "Meter", value, meter === value, () => setCustomMeter(value)))}</View>
          </View> : null}
          <View style={styles.section}>
            <Text style={styles.label}>{ko ? `마디 수 (1~${RUDIMENT_MEASURES_MAX})` : `Measures (1-${RUDIMENT_MEASURES_MAX})`}{playSeconds ? ` · ${ko ? "연주" : "plays"} ${clock}` : ""}</Text>
            <View style={styles.choices}>
              {[4, 8, 16, 32].map((n) => radio(`rudiment-measures-${n}`, ko ? "마디 수" : "Measures", String(n), measuresText === String(n), () => setMeasuresText(String(n))))}
              <TextInput testID="rudiment-measures" accessibilityLabel={ko ? "마디 수 직접 입력" : "Number of measures"} value={measuresText} onChangeText={(text) => setMeasuresText(text.replace(/\D/g, ""))}
                keyboardType="number-pad" maxLength={3} selectTextOnFocus style={[styles.numberInput, { flex: 1.6, textAlign: "center" }]} />
            </View>
          </View>
          <View style={styles.section}>
            <Text style={styles.label}>BPM</Text>
            <View style={styles.choices}>
              {[-10, -1].map((step) => <Pressable key={step} testID={`rudiment-bpm${step}`} accessibilityRole="button" accessibilityLabel={`BPM ${step}`} onPress={() => change({ bpm: clampBpm(options.bpm + step) })} style={styles.choice}><Text style={styles.choiceText}>{`−${-step}`}</Text></Pressable>)}
              <Text testID="rudiment-bpm" accessibilityLiveRegion="polite" style={styles.meterValue}>{options.bpm}</Text>
              {[1, 10].map((step) => <Pressable key={step} testID={`rudiment-bpm+${step}`} accessibilityRole="button" accessibilityLabel={`BPM +${step}`} onPress={() => change({ bpm: clampBpm(options.bpm + step) })} style={styles.choice}><Text style={styles.choiceText}>{`+${step}`}</Text></Pressable>)}
            </View>
          </View>
          <View style={styles.section}>
            <Text style={styles.label}>{custom ? (ko ? `문제 번호 (1~${RUDIMENT_SEED_MAX}) · 소스까지 같으면 같은 문제` : `Exercise number (1-${RUDIMENT_SEED_MAX}) · same sources, same exercise`) : ko ? `문제 번호 (1~${RUDIMENT_SEED_MAX}) · 조건까지 같으면 같은 문제` : `Exercise number (1-${RUDIMENT_SEED_MAX}) · same settings, same exercise`}</Text>
            <View style={styles.choices}>
              <TextInput testID="rudiment-seed" accessibilityLabel={ko ? "문제 번호" : "Exercise number"} value={seedText} onChangeText={(text) => setSeedText(text.replace(/\D/g, ""))}
                keyboardType="number-pad" maxLength={String(RUDIMENT_SEED_MAX).length} style={styles.numberInput} />
              <Pressable testID="rudiment-shuffle" accessibilityRole="button" accessibilityLabel={ko ? "번호 새로 뽑기" : "Pick a new number"} onPress={() => setSeedText(String(randomRudimentSeed()))} style={styles.choice}>
                <Ionicons name="shuffle-outline" size={18} color={C.textSecondary} />
              </Pressable>
            </View>
          </View>
          <View style={styles.section}>
            <Text style={styles.label}>{ko ? "재생할 때" : "When playing"}</Text>
            <View style={styles.choices}>
              {([["exerciseSound", "rudiment-sound", ko ? "문제 소리" : "Sound"], ["countIn", "rudiment-count-in", ko ? "예비박" : "Count-in"], ["follow", "rudiment-follow", ko ? "줄 따라가기" : "Follow"]] as const)
                .map(([key, id, text]) => check(id, text, play[key], () => setPlay((old) => ({ ...old, [key]: !old[key] }))))}
            </View>
          </View>
        </ScrollView>
        {!validMeasures ? <Text accessibilityRole="alert" style={styles.error}>{ko ? `마디 수는 1부터 ${RUDIMENT_MEASURES_MAX}까지 넣어 주세요.` : `Enter 1 to ${RUDIMENT_MEASURES_MAX} measures.`}</Text> : null}
        {playSeconds > PLAY_LIMIT_SECONDS ? <Text testID="rudiment-too-long" style={styles.hint}>{ko ? "연주가 10분을 넘으면 만들 수는 있지만 재생은 안 돼요. 마디 수를 줄이거나 BPM을 올려 주세요." : "Longer than 10 minutes: it can be made but not played. Use fewer measures or a faster BPM."}</Text>
          : wait >= SLOW_SECONDS ? <Text testID="rudiment-slow" style={styles.hint}>{ko ? `${measures}마디는 만들고 소리를 준비하는 데 ${wait}초쯤 걸릴 수 있어요.` : `${measures} measures can take about ${wait} s to make and get ready to play.`}</Text> : null}
        {!validSeed ? <Text accessibilityRole="alert" style={styles.error}>{ko ? `문제 번호는 1부터 ${RUDIMENT_SEED_MAX}까지 넣어 주세요.` : `Enter 1 to ${RUDIMENT_SEED_MAX}.`}</Text> : null}
        {crowded ? <Text testID="rudiment-crowded" style={styles.hint}>{ko ? "너무 빨라서 루디먼트가 적게 나와요. BPM을 낮춰 보세요." : "Few rudiments fit this tempo. Lower the BPM."}</Text> : null}
        {custom && filled > 0 && filled < measures ? <Text testID="rudiment-filled" style={styles.hint}>{ko ? `이 박자의 소스로는 ${filled}마디까지 채울 수 있어요.` : `Sources in this meter fill ${filled} measures.`}</Text> : null}
        {custom && sources?.length && !filled ? <Text testID="rudiment-unfilled" style={styles.hint}>{ko ? "이 박자의 소스는 모두 고른 마디 수보다 길어요. 마디 수를 늘려 주세요." : "Every source in this meter is longer than the exercise. Choose more measures."}</Text> : null}
        <View style={styles.actions}>
          <Pressable testID="rudiment-cancel" accessibilityRole="button" onPress={onClose} style={styles.choice}><Text style={styles.choiceText}>{ko ? "취소" : "Cancel"}</Text></Pressable>
          <Pressable testID="rudiment-create" accessibilityRole="button" disabled={!ready} accessibilityState={{ disabled: !ready }}
            onPress={make} style={[styles.choice, styles.choiceSelected, !ready && { opacity: 0.4 }]}>
            <Text style={styles.choiceTextSelected}>{making ? (ko ? "만드는 중" : "Making") : ko ? "문제 내기" : "Create"}</Text>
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
