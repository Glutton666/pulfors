import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { SettingsGroup } from "@/components/setup/SettingsGroup";
import type { NotebookSettings, StaffNotebook } from "@/lib/staff-notebook";
import type { PracticeEntry } from "@/lib/storage";
import type { NoteHeadType } from "@/lib/score-types";
import { NOTE_HEAD_TYPES, noteheadStepLabel } from "@/lib/notebook-notehead-rules";
import { NotebookGlyphPreview } from "./NotebookGlyph";
import { NotebookLibraryContent } from "./NotebookLibraryContent";
import { themeNotebookStyles } from "./notebook-theme";
import { isRudimentNotebook } from "@/lib/rudiment-generator";

type Props = {
  ko: boolean;
  t: Record<string, string>;
  note: StaffNotebook;
  settings: NotebookSettings;
  patterns: PracticeEntry[];
  patternLoading: boolean;
  patternError: string;
  notebooks: StaffNotebook[];
  error: string;
  onSettings: (patch: Partial<NotebookSettings>) => void;
  onReshuffle?: () => void;
  onPattern: (entry: PracticeEntry) => void;
  onRefresh: () => void;
  onNew: () => void;
  onSave: () => void;
  onLoad: (note: StaffNotebook) => void;
  onDelete: (note: StaffNotebook) => void;
  onTitle: (title: string) => void;
  onTitleFocus?: () => void;
  onRudiment?: () => void;
  pageIndex: number;
  onPage: (index: number) => void;
  onAddPage: () => void;
  onRows: (count: number) => void;
  onZoom: (scale: number) => void;
  scale: number;
  portraitLayout?: boolean;
  onKeyboardGuide?: () => void;
  onKeyboardEdit?: () => void;
};

export function NotebookSettingsPanel(props: Props) {
  const { colors: C } = useTheme();
  const styles = useMemo(() => themeNotebookStyles(baseStyles, C), [C]);
  const { ko, t, note, settings, patterns, notebooks } = props;
  const currentRows = settings.rowsPerPage ?? note.pages[props.pageIndex]?.staffCount ?? 7;
  const meter = settings.notationMeter ?? { beats: 4, unit: 4 as const };
  const [rowsDraft, setRowsDraft] = useState(String(currentRows));
  const [zoomDraft, setZoomDraft] = useState(String(Math.round(props.scale * 100)));
  const zoomSubmitted = useRef(false);
  const [beatsDraft, setBeatsDraft] = useState(String(meter.beats));
  const [noteheadStep, setNoteheadStep] = useState(4);
  const [bpmDraft, setBpmDraft] = useState(String(settings.bpm));
  const [randomGroupDraft, setRandomGroupDraft] = useState(String(settings.randomGroupSize ?? 1));
  const [randomDuplicateDraft, setRandomDuplicateDraft] = useState(String(settings.randomDuplicateGroups ?? 0));
  const [tab, setTab] = useState<"theme" | "sound" | "practice" | "keyboard">("theme");

  useEffect(() => setRowsDraft(String(currentRows)), [currentRows, note.id]);
  useEffect(() => setZoomDraft(String(Math.round(props.scale * 100))), [props.scale]);
  useEffect(() => setBeatsDraft(String(meter.beats)), [meter.beats]);
  useEffect(() => setBpmDraft(String(settings.bpm)), [settings.bpm]);
  useEffect(() => setRandomGroupDraft(String(settings.randomGroupSize ?? 1)), [settings.randomGroupSize]);
  useEffect(() => setRandomDuplicateDraft(String(settings.randomDuplicateGroups ?? 0)), [settings.randomDuplicateGroups]);

  const eligible = patterns.filter((entry) => !entry.scoreId && (!entry.mode || entry.mode === "beat" || entry.mode === "bar"));
  const unsupported = patterns.filter((entry) => !entry.scoreId && (entry.mode === "note" || entry.mode === "rhythm"));
  const toggle = (label: string, value: boolean, onChange: (next: boolean) => void, testID?: string) => (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      aria-checked={value}
      onPress={() => onChange(!value)}
      style={styles.switchRow}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={[styles.switch, value && styles.switchOn]}><View style={[styles.switchDot, value && styles.switchDotOn]} /></View>
    </Pressable>
  );

  const commitRows = (text = rowsDraft) => {
    const parsed = Number(text);
    const value = Number.isFinite(parsed) ? Math.max(1, Math.min(200, Math.round(parsed))) : settings.rowsPerPage ?? 7;
    setRowsDraft(String(value));
    if (value !== settings.rowsPerPage) props.onRows(value);
  };
  const commitZoom = (text = zoomDraft) => {
    const parsed = Number(text);
    const value = Number.isFinite(parsed) ? Math.max(props.portraitLayout ? 50 : 35, Math.min(250, Math.round(parsed))) : Math.round(props.scale * 100);
    // A cross-barline warning may cancel the requested zoom.
    setZoomDraft(String(Math.round(props.scale * 100)));
    props.onZoom(value / 100);
  };
  const commitMeterBeats = (text = beatsDraft) => {
    const parsed = Number(text);
    const beats = Number.isFinite(parsed) ? Math.max(1, Math.min(12, Math.round(parsed))) : meter.beats;
    setBeatsDraft(String(beats));
    if (beats !== meter.beats) props.onSettings({ notationMeter: { beats, unit: meter.unit } });
  };
  const commitRandomGroupSize = (text = randomGroupDraft) => {
    const parsed = Number(text);
    const value = text.trim() && Number.isFinite(parsed)
      ? Math.max(1, Math.min(32, Math.round(parsed))) : settings.randomGroupSize ?? 1;
    setRandomGroupDraft(String(value));
    if (value !== settings.randomGroupSize) props.onSettings({ randomGroupSize: value });
  };
  const commitRandomDuplicates = (text = randomDuplicateDraft) => {
    const parsed = Number(text);
    const value = text.trim() && Number.isFinite(parsed)
      ? Math.max(0, Math.min(64, Math.round(parsed))) : settings.randomDuplicateGroups ?? 0;
    setRandomDuplicateDraft(String(value));
    if (value !== settings.randomDuplicateGroups) props.onSettings({ randomDuplicateGroups: value });
  };
  const noteheadOptions: { value: NoteHeadType; ko: string; en: string }[] = [
    { value: "normal", ko: "기본", en: "Normal" },
    { value: "cross", ko: "X형", en: "Cross" },
    { value: "cross_open", ko: "오픈 X", en: "Open cross" },
    { value: "open_circle", ko: "빈 원", en: "Open circle" },
    { value: "diamond", ko: "마름모", en: "Diamond" },
    { value: "triangle", ko: "삼각형", en: "Triangle" },
    { value: "slash", ko: "사선", en: "Slash" },
  ];
  const setNotehead = (value: NoteHeadType) => props.onSettings({
    noteheadByStaffStep: { ...(settings.noteheadByStaffStep ?? {}), [noteheadStep]: value },
  });
  const positionNoteheadsEnabled = settings.noteheadByStaffPositionEnabled ?? false;
  const selectedNotehead = settings.noteheadByStaffStep?.[noteheadStep] ?? "normal";

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
    <View accessibilityRole="tablist" style={{ flexDirection: "row", borderBottomWidth: 1, borderColor: C.border }}>
      {([
        ["theme", ko ? "테마" : "Theme"],
        ["sound", ko ? "사운드" : "Sound"],
        ["practice", ko ? "연습장" : "Practice"],
        ["keyboard", ko ? "키보드" : "Keyboard"],
      ] as const).map(([id, label]) => <Pressable key={id} testID={`notebook-settings-tab-${id}`}
        accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)}
        style={{ flex: 1, paddingVertical: 13, alignItems: "center", backgroundColor: tab === id ? C.accentDim : C.surface }}>
        <Text style={{ color: tab === id ? C.accent : C.textSecondary, fontWeight: tab === id ? "700" : "400" }}>{label}</Text>
      </Pressable>)}
    </View>
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {tab === "keyboard" && <SettingsGroup title={ko ? "단축키" : "Keyboard shortcuts"} testID="notebook-settings-shortcuts">
      {!props.onKeyboardGuide && !props.onKeyboardEdit && <Text style={styles.meta}>
        {ko ? "키보드 단축키 설정은 웹에서 지원해요." : "Keyboard shortcut settings are available on the web."}
      </Text>}
      {props.onKeyboardGuide && <Pressable testID="notebook-keyboard-guide" accessibilityRole="button" onPress={props.onKeyboardGuide} style={styles.outlineButton}><Text style={styles.buttonText}>{ko ? "단축키 안내" : "Shortcut guide"}</Text></Pressable>}
      {props.onKeyboardEdit && <Pressable testID="notebook-keyboard-edit" accessibilityRole="button" onPress={props.onKeyboardEdit} style={[styles.outlineButton, { marginTop: 5, marginBottom: 12 }]}><Text style={styles.buttonText}>{ko ? "단축키 변경·기본값 복원" : "Customize or reset shortcuts"}</Text></Pressable>}
      </SettingsGroup>}
      {tab === "sound" && <SettingsGroup title={ko ? "연습 소스" : "Practice source"}
        summary={settings.source?.label ?? `${settings.bpm} BPM`} testID="notebook-settings-source">
      <Text style={styles.eyebrow}>{ko ? "연습 소스" : "PRACTICE SOURCE"}</Text>
      <Text style={styles.sectionTitle}>{t.source}</Text>
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>BPM</Text>
        <TextInput testID="notebook-settings-bpm" accessibilityLabel="BPM" keyboardType="numeric"
          value={bpmDraft} onChangeText={setBpmDraft} style={styles.numberInput}
          onBlur={() => {
            const parsed = Number(bpmDraft);
            const bpm = bpmDraft.trim() && Number.isFinite(parsed) ? Math.max(20, Math.min(300, Math.round(parsed))) : settings.bpm;
            setBpmDraft(String(bpm)); props.onSettings({ bpm });
          }}
          onSubmitEditing={({ nativeEvent }) => {
            const parsed = Number(nativeEvent.text);
            const bpm = nativeEvent.text.trim() && Number.isFinite(parsed) ? Math.max(20, Math.min(300, Math.round(parsed))) : settings.bpm;
            setBpmDraft(String(bpm)); props.onSettings({ bpm });
          }} />
      </View>
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>{ko ? "기준 클릭 박자" : "Reference click meter"}</Text>
        <View style={styles.segment}>
          <Pressable testID="notebook-settings-click-down" accessibilityRole="button" accessibilityLabel={ko ? "클릭 박자 줄이기" : "Decrease click meter"}
            onPress={() => props.onSettings({ beatsPerMeasure: Math.max(1, (settings.beatsPerMeasure ?? 1) - 1) })} style={styles.segmentButton}><Text>−</Text></Pressable>
          <Text style={styles.value}>{settings.beatsPerMeasure ?? 1}/4</Text>
          <Pressable testID="notebook-settings-click-up" accessibilityRole="button" accessibilityLabel={ko ? "클릭 박자 늘리기" : "Increase click meter"}
            onPress={() => props.onSettings({ beatsPerMeasure: Math.min(12, (settings.beatsPerMeasure ?? 1) + 1) })} style={styles.segmentButton}><Text>+</Text></Pressable>
        </View>
        <Text style={styles.meta}>{ko ? "불러온 패턴이 있으면 패턴의 박자를 사용해요. 기보 박자와는 별개예요." : "A loaded pattern keeps its own meter. This is separate from notation meter."}</Text>
      </View>
      <View style={styles.sourceCard}>
        <View style={styles.sourceIcon}><Ionicons name={settings.source ? "musical-notes" : "pulse"} size={17} color={C.accent} /></View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={styles.sourceName}>{settings.source?.label ?? t.click}</Text>
          <Text style={styles.meta}>{settings.source ? `${settings.bpm} BPM · ${settings.source.beatsPerMeasure}/4` : `${settings.bpm} BPM · ${settings.beatsPerMeasure ?? 1}/4`}</Text>
        </View>
        {settings.source ? (
          <Pressable accessibilityRole="button" accessibilityLabel={ko ? "소스 해제" : "Clear source"} onPress={() => props.onSettings({ source: undefined })} style={styles.clearSource}>
            <Ionicons name="close-circle-outline" size={21} color={C.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.outlineButton}>
        <Ionicons name="folder-open-outline" size={17} color={C.textSecondary} />
        <Text style={styles.buttonText}>{t.patterns}</Text>
      </View>
        <View style={styles.patternList}>
          {props.patternLoading ? (
            <View style={styles.skeleton}><View style={styles.skeletonBar} /><View style={styles.skeletonBarShort} /></View>
          ) : props.patternError ? (
            <View style={styles.patternError}><Text style={styles.error}>{props.patternError}</Text><Pressable accessibilityRole="button" onPress={props.onRefresh} style={styles.retryButton}><Ionicons name="refresh" size={14} color={C.accent} /><Text style={styles.retryText}>{ko ? "다시 불러오기" : "Retry"}</Text></Pressable></View>
          ) : eligible.length === 0 && unsupported.length === 0 ? (
            <Text style={styles.muted}>{t.noPatterns}</Text>
          ) : (
            eligible.map((entry) => (
              <Pressable key={entry.id} accessibilityRole="button" onPress={() => props.onPattern(entry)} style={styles.patternRow}>
                <View style={styles.patternMeter}><Text style={styles.patternMeterText}>{entry.beatsPerMeasure}/4</Text></View>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.rowLabel}>{entry.label}</Text>
                  <Text style={styles.meta}>{entry.mode === "bar" ? (ko ? "마디 패턴" : "Bar pattern") : (ko ? "비트 패턴" : "Beat pattern")} · {entry.bpm} BPM</Text>
                </View>
                <Ionicons name="arrow-down-circle-outline" size={18} color={C.accent} />
              </Pressable>
            ))
          )}
          {unsupported.map((entry) => (
            <View key={entry.id} style={[styles.patternRow, styles.unsupported]}>
              <Ionicons name="information-circle-outline" size={17} color={C.textSecondary} />
              <View style={{ flex: 1 }}><Text style={styles.rowLabel}>{entry.label}</Text><Text style={styles.error}>{t.unsupported}</Text></View>
            </View>
          ))}
        </View>
      </SettingsGroup>}
      {tab === "theme" && <>
      <SettingsGroup title={ko ? "기보 박자·간격" : "Notation meter and spacing"} summary={`${meter.beats}/${meter.unit}`} testID="notebook-settings-notation">
      <Text style={styles.eyebrow}>{ko ? "페이지 · 종이" : "PAGE & PAPER"}</Text>
      <Text style={styles.sectionTitle}>{ko ? "페이지 구성" : "Page layout"}</Text>
      <View style={styles.meterSection}>
        <View style={styles.fieldLabelRow}>
          <Text style={styles.fieldLabel}>{ko ? "기본 기보 박자" : "Default notation meter"}</Text>
          <Text style={styles.value}>{ko ? "악보 배치" : "Musical layout"}</Text>
        </View>
        <View style={styles.meterFraction}>
          <TextInput
            testID="notebook-notation-beats"
            accessibilityLabel={ko ? "기보 박자 분자 (1–12)" : "Notation meter numerator (1–12)"}
            value={beatsDraft}
            onChangeText={setBeatsDraft}
            onBlur={() => commitMeterBeats()}
            onSubmitEditing={(event) => commitMeterBeats(event.nativeEvent.text)}
            keyboardType="number-pad"
            returnKeyType="done"
            style={styles.beatsInput}
          />
          <View style={styles.meterDivider} />
          <View style={styles.meterUnits}>
            {([2, 4, 8, 16] as const).map((unit) => (
              <Pressable
                key={unit}
                testID={`notebook-notation-unit-${unit}`}
                accessibilityRole="button"
                accessibilityLabel={`${ko ? "기보 박자 분모" : "Notation meter denominator"} ${unit}`}
                accessibilityState={{ selected: meter.unit === unit }}
                onPress={() => {
                  const parsed = Number(beatsDraft);
                  const beats = Number.isFinite(parsed) ? Math.max(1, Math.min(12, Math.round(parsed))) : meter.beats;
                  setBeatsDraft(String(beats));
                  props.onSettings({ notationMeter: { beats, unit } });
                }}
                style={[styles.unitChoice, meter.unit === unit && styles.meterChoiceSelected]}
              >
                <Text style={[styles.meterChoiceText, meter.unit === unit && styles.meterChoiceTextSelected]}>{unit}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <Text style={styles.meta}>{ko ? "첫 박자표를 넣기 전까지 적용돼요. 클릭 소리의 박자는 바뀌지 않아요." : "Applies until the first placed time signature. It does not change the click meter."}</Text>
      </View>
      {toggle(ko ? "자동 간격" : "Automatic spacing", settings.autoSpacing ?? false, (autoSpacing) => props.onSettings({ autoSpacing }), "notebook-auto-spacing")}
      {toggle(ko ? "자동 크기 조정" : "Automatic scaling", settings.autoScale ?? false, (autoScale) => props.onSettings({ autoScale }), "notebook-auto-scale")}
      {toggle(ko ? "마디선 표시" : "Show barlines", settings.showBarlines ?? false, (showBarlines) => props.onSettings({ showBarlines }), "notebook-show-barlines")}
      <Text style={styles.meta}>{ko ? "마디선을 숨겨도 마디 계산은 계속돼요." : "Hiding barlines leaves measure calculations intact."}</Text>
      </SettingsGroup>
      <SettingsGroup title={ko ? "위치별 음표머리" : "Noteheads by staff position"} summary={positionNoteheadsEnabled ? (ko ? "사용" : "On") : (ko ? "사용 안 함" : "Off")} testID="notebook-settings-noteheads">
      <Text style={styles.eyebrow}>{ko ? "타악기 기보" : "PERCUSSION NOTATION"}</Text>
      <Text style={styles.sectionTitle}>{ko ? "위치별 음표머리" : "Noteheads by staff position"}</Text>
      {toggle(ko ? "오선 위치에 맞춰 음표머리 적용" : "Apply noteheads by staff position",
        positionNoteheadsEnabled,
        (noteheadByStaffPositionEnabled) => props.onSettings({ noteheadByStaffPositionEnabled }),
        "notebook-notehead-position-enabled")}
      <Text style={styles.meta}>{ko
        ? "켜면 기존·새 음표 모두 각 오선 줄의 같은 높이에 지정한 머리로 표시해요. 끄면 일반 음표머리로 돌아가요."
        : "When on, existing and new notes use the selected head at that position on every staff. Turn it off to show normal heads."}</Text>
      {positionNoteheadsEnabled ? (
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{ko ? "음표머리를 지정할 오선 위치" : "Choose a staff position"}</Text>
          <Pressable testID="notebook-notehead-staff-picker" accessibilityRole="button"
            accessibilityLabel={ko ? `${noteheadStepLabel(noteheadStep, true)} 위치 선택` : `Select ${noteheadStepLabel(noteheadStep, false)}`}
            accessibilityHint={ko ? "오선의 선이나 칸을 눌러 위치를 골라요." : "Tap a line or space on the staff."}
            onPress={(event) => {
              const y = event.nativeEvent.locationY;
              if (Number.isFinite(y)) setNoteheadStep(Math.max(0, Math.min(8, Math.round((y - 30) / 6))));
            }}
            style={styles.staffPositionPicker}>
            {[0, 1, 2, 3, 4].map((line) => <View key={line} pointerEvents="none"
              style={[styles.staffPositionLine, { top: 30 + line * 12 }]} />)}
            <View pointerEvents="none" testID="notebook-notehead-position-marker"
              style={[styles.staffPositionMarker, { top: 30 + noteheadStep * 6 - 8 }]} />
          </Pressable>
          <View style={styles.noteheadPositionLabel}>
            <Pressable testID="notebook-notehead-step-down" accessibilityRole="button"
              accessibilityLabel={ko ? "음표 위치 아래로" : "Move note position down"} disabled={noteheadStep >= 8}
              onPress={() => setNoteheadStep((step) => Math.min(8, step + 1))} style={[styles.positionArrow, noteheadStep >= 8 && styles.disabled]}>
              <Ionicons name="chevron-down" size={16} color={C.textSecondary} />
            </Pressable>
            <Text testID="notebook-notehead-position-label" style={styles.positionName}>{noteheadStepLabel(noteheadStep, ko)}</Text>
            <Pressable testID="notebook-notehead-step-up" accessibilityRole="button"
              accessibilityLabel={ko ? "음표 위치 위로" : "Move note position up"} disabled={noteheadStep <= 0}
              onPress={() => setNoteheadStep((step) => Math.max(0, step - 1))} style={[styles.positionArrow, noteheadStep <= 0 && styles.disabled]}>
              <Ionicons name="chevron-up" size={16} color={C.textSecondary} />
            </Pressable>
          </View>
          <Text style={[styles.fieldLabel, { marginTop: 10, marginBottom: 6 }]}>{ko ? "이 위치의 음표머리" : "Notehead for this position"}</Text>
          <View style={styles.noteheadOptions}>
            {noteheadOptions.filter((option) => NOTE_HEAD_TYPES.includes(option.value)).map((option) => (
              <Pressable key={option.value} testID={`notebook-notehead-style-${option.value}`}
                accessibilityRole="button" accessibilityState={{ selected: selectedNotehead === option.value }}
                onPress={() => setNotehead(option.value)}
                style={[styles.noteheadOption, selectedNotehead === option.value && styles.noteheadOptionSelected,
                  { backgroundColor: C.white, borderColor: selectedNotehead === option.value ? C.accent : C.border }]}>
                <NotebookGlyphPreview glyph="quarter" size={15} noteHead={option.value} />
                <Text numberOfLines={1} style={styles.noteheadOptionText}>{ko ? option.ko : option.en}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
      </SettingsGroup>
      <SettingsGroup title={ko ? "페이지·줄 수·배율" : "Pages, rows and zoom"} summary={`${note.pages.length} ${ko ? "페이지" : "pages"} · ${Math.round(props.scale * 100)}%`} testID="notebook-settings-paper">
      <View style={styles.pageControls}>
        <Pressable accessibilityRole="button" accessibilityLabel={ko ? "이전 페이지" : "Previous page"} onPress={() => props.onPage(Math.max(0, props.pageIndex - 1))} disabled={props.pageIndex <= 0} style={[styles.pageArrow, props.pageIndex <= 0 && styles.disabled]}><Ionicons name="chevron-back" size={18} color={C.textSecondary} /></Pressable>
        <Text style={styles.pageCounter}>{t.page} {props.pageIndex + 1} / {Math.max(1, note.pages.length)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={ko ? "다음 페이지" : "Next page"} onPress={() => props.onPage(Math.min(note.pages.length - 1, props.pageIndex + 1))} disabled={props.pageIndex >= note.pages.length - 1} style={[styles.pageArrow, props.pageIndex >= note.pages.length - 1 && styles.disabled]}><Ionicons name="chevron-forward" size={18} color={C.textSecondary} /></Pressable>
      </View>
      <Pressable accessibilityRole="button" onPress={props.onAddPage} style={styles.pageAdd}><Ionicons name="duplicate-outline" size={16} color={C.accent} /><Text style={styles.buttonText}>{t.addPage}</Text></Pressable>
      <View style={styles.fieldGroup}>
        <View style={styles.fieldLabelRow}><Text style={styles.fieldLabel}>{ko ? "페이지당 오선 줄" : "Staff rows per page"}</Text><Text style={styles.value}>1–200</Text></View>
        <TextInput
          testID="notebook-rows"
          accessibilityLabel={ko ? "페이지당 오선 줄 수" : "Staff rows per page"}
          value={rowsDraft}
          onChangeText={setRowsDraft}
          onBlur={() => commitRows()}
          onSubmitEditing={(event) => commitRows(event.nativeEvent.text)}
          keyboardType="number-pad"
          returnKeyType="done"
          style={styles.numberInput}
        />
        <Text style={styles.meta}>{ko ? "줄 수를 바꾸면 페이지 전체에서 줄 단위로 다시 나눠요. 예: 6줄에서 4줄로 바꾸면 5–6번째 줄과 그 위의 잉크가 다음 페이지로 이동해요." : "Changing this repartitions complete rows across pages. For example, 6 → 4 moves rows 5–6 and their ink to the next page."}</Text>
      </View>
      <View style={styles.fieldGroup}>
        <View style={styles.fieldLabelRow}><Text style={styles.fieldLabel}>{ko ? "최소 음표 크기" : "Minimum note scale"}</Text><Text style={styles.value}>{Math.round((settings.minScale ?? 0.65) * 100)}%</Text></View>
        <View style={styles.segment}>
          {[0.2, 0.4, 0.65, 0.8, 1].map((value) => (
            <Pressable key={value} accessibilityRole="button" accessibilityLabel={`${ko ? "최소 크기" : "Minimum scale"} ${Math.round(value * 100)}%`} accessibilityState={{ selected: (settings.minScale ?? 0.65) === value }} onPress={() => props.onSettings({ minScale: value })} style={[styles.segmentButton, (settings.minScale ?? 0.65) === value && styles.segmentSelected]}>
              <Text style={[styles.segmentText, (settings.minScale ?? 0.65) === value && styles.segmentTextSelected]}>{Math.round(value * 100)}%</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.fieldGroup}>
        <View style={styles.fieldLabelRow}><Text style={styles.fieldLabel}>{ko ? "종이 확대" : "Paper zoom"}</Text><Text style={styles.value}>{Math.round(props.scale * 100)}%</Text></View>
        <View style={styles.zoomControls}>
          <Pressable accessibilityRole="button" accessibilityLabel={ko ? "축소" : "Zoom out"} onPress={() => props.onZoom(Math.max(0.35, +(props.scale - 0.1).toFixed(2)))} style={styles.zoomButton}><Ionicons name="remove" size={17} color={C.textSecondary} /></Pressable>
          <TextInput testID="notebook-paper-zoom" value={zoomDraft}
            onChangeText={(text) => { zoomSubmitted.current = false; setZoomDraft(text); }}
            onBlur={() => { if (!zoomSubmitted.current) commitZoom(); zoomSubmitted.current = false; }}
            onSubmitEditing={(e) => { zoomSubmitted.current = true; commitZoom(e.nativeEvent.text); }}
            keyboardType="number-pad" returnKeyType="done" style={styles.zoomInput} accessibilityLabel={ko ? "확대 비율" : "Zoom percentage"} />
          <Text style={styles.value}>%</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={ko ? "확대" : "Zoom in"} onPress={() => props.onZoom(Math.min(2.5, +(props.scale + 0.1).toFixed(2)))} style={styles.zoomButton}><Ionicons name="add" size={17} color={C.textSecondary} /></Pressable>
        </View>
        <Text style={styles.meta}>{props.portraitLayout
          ? (ko ? "100%에서 한 마디, 50%에서 한 줄에 최대 두 마디까지 보예요." : "See one measure per row at 100% and up to two at 50%.")
          : (ko ? "축소하면 한 줄에 더 많은 마디가 보예요. 악보의 음가와 마디 경계는 그대로예요." : "Zoom out to see more measures per row. Written durations and boundaries stay the same.")}</Text>
      </View>

      </SettingsGroup>
      <SettingsGroup title={ko ? "재생·진행" : "Playback and tracking"} summary={`${settings.playbackZoom.toFixed(2)}×`} testID="notebook-settings-playback">
      <Text style={styles.eyebrow}>{ko ? "재생 따라가기" : "PLAYBACK TRACKING"}</Text>
      <Text style={styles.sectionTitle}>{ko ? "진행 방식" : "Follow the page"}</Text>
      {toggle(t.follow, settings.follow, (follow) => props.onSettings({ follow }), "notebook-follow")}
      {isRudimentNotebook(note) ? toggle(ko ? "문제 소리 내기" : "Play the exercise aloud", settings.exerciseSound !== false, (exerciseSound) => props.onSettings({ exerciseSound }), "notebook-exercise-sound") : null}
      {isRudimentNotebook(note) ? toggle(ko ? "예비박" : "Count-in", !!settings.countIn, (countIn) => props.onSettings({ countIn }), "notebook-count-in") : null}
      {toggle(ko ? "반복 · 이동 기호 따라가기" : "Follow repeat & navigation marks", settings.followSymbols ?? false, (followSymbols) => props.onSettings({ followSymbols }), "notebook-follow-symbols")}
       <Text style={styles.meta}>{ko ? "놓은 부호만 해석해요. 도돌이표는 2회, D.C./D.S. 뒤에는 반복하지 않아요. 코다는 앞의 이동 지점과 뒤의 도착 지점, 두 곳에 놓아 주세요." : "Reads placed marks only. Repeats play twice, without repeats after D.C./D.S. Place two Coda marks: the earlier trigger and later destination."}</Text>
      <View style={styles.fieldGroup}>
        <View style={styles.fieldLabelRow}><Text style={styles.fieldLabel}>{t.zoom}</Text><Text style={styles.value}>{settings.playbackZoom.toFixed(2)}×</Text></View>
        <View style={styles.zoomControls}>
          <Pressable accessibilityRole="button" accessibilityLabel={ko ? "재생 확대 축소" : "Decrease playback zoom"} onPress={() => props.onSettings({ playbackZoom: Math.max(0.25, +(settings.playbackZoom - 0.25).toFixed(2)) })} style={styles.zoomButton}><Ionicons name="remove" size={17} color={C.textSecondary} /></Pressable>
          <View style={styles.zoomTrack}><View style={[styles.zoomFill, { width: `${Math.max(6, Math.min(100, (settings.playbackZoom / 4) * 100))}%` }]} /></View>
          <Pressable accessibilityRole="button" accessibilityLabel={ko ? "재생 확대" : "Increase playback zoom"} onPress={() => props.onSettings({ playbackZoom: Math.min(4, +(settings.playbackZoom + 0.25).toFixed(2)) })} style={styles.zoomButton}><Ionicons name="add" size={17} color={C.textSecondary} /></Pressable>
        </View>
      </View>
      </SettingsGroup>
      <SettingsGroup title={ko ? "배치·스냅" : "Placement and snap"} summary={settings.snap ? (ko ? "오선에 맞춤" : "Snapping on") : (ko ? "자유 배치" : "Free placement")} testID="notebook-settings-placement">
        {toggle(ko ? "오선 줄 · 칸에 맞추기" : "Snap notes to staff lines & spaces", settings.snap, (snap) => props.onSettings({ snap }), "notebook-snap")}
      </SettingsGroup>
      <SettingsGroup title={ko ? "랜덤 재생" : "Random playback"}
        summary={settings.random ? (ko ? "무작위 켜짐" : "Shuffle on") : (ko ? "무작위 꺼짐" : "Shuffle off")}
        testID="notebook-settings-random">
        {toggle(t.random, settings.random, (random) => props.onSettings({ random }), "notebook-random")}
        <Text style={styles.meta}>{ko ? "악보 원본은 유지해요. 먼저 모든 묶음을 한 번씩 포함하고, 설정한 수만큼 추가 묶음을 넣어요." : "The original score stays unchanged. Every group appears once, then the selected number of extra groups is added."}</Text>
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{ko ? "섞을 단위" : "Shuffle unit"}</Text>
          <View style={styles.segment}>
            <Pressable testID="notebook-random-unit-measure" accessibilityRole="button" accessibilityState={{ selected: (settings.randomUnit ?? "row") === "measure" }} onPress={() => props.onSettings({ randomUnit: "measure" })} style={[styles.segmentButton, (settings.randomUnit ?? "row") === "measure" && styles.segmentSelected]}><Text style={[styles.segmentText, (settings.randomUnit ?? "row") === "measure" && styles.segmentTextSelected]}>{ko ? "마디" : "Measure"}</Text></Pressable>
            <Pressable testID="notebook-random-unit-row" accessibilityRole="button" accessibilityState={{ selected: (settings.randomUnit ?? "row") === "row" }} onPress={() => props.onSettings({ randomUnit: "row" })} style={[styles.segmentButton, (settings.randomUnit ?? "row") === "row" && styles.segmentSelected]}><Text style={[styles.segmentText, (settings.randomUnit ?? "row") === "row" && styles.segmentTextSelected]}>{ko ? "줄" : "Row"}</Text></Pressable>
          </View>
        </View>
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{ko ? "한 묶음에 포함할 줄·마디 수" : "Rows or measures per group"}</Text>
          <TextInput testID="notebook-random-group-size" accessibilityLabel={ko ? "한 묶음의 줄 또는 마디 수" : "Rows or measures per group"}
            value={randomGroupDraft} onChangeText={setRandomGroupDraft} onBlur={() => commitRandomGroupSize()}
            onSubmitEditing={(event) => commitRandomGroupSize(event.nativeEvent.text)} keyboardType="number-pad"
            returnKeyType="done" style={styles.numberInput} />
          <Text style={styles.meta}>{ko ? "악보의 첫 줄·마디부터 묶고, 마지막에 남는 단위는 작은 묶음으로 둬요. 붙임줄·잇단음표 같은 보호 구간은 나누지 않아요." : "Groups start at the first row or measure; a shorter final group stays intact. Protected ties and tuplets are never split."}</Text>
        </View>
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{ko ? "추가할 중복 묶음 수" : "Extra groups to repeat"}</Text>
          <TextInput testID="notebook-random-duplicates" accessibilityLabel={ko ? "추가 중복 묶음 수" : "Number of extra groups"}
            value={randomDuplicateDraft} onChangeText={setRandomDuplicateDraft} onBlur={() => commitRandomDuplicates()}
            onSubmitEditing={(event) => commitRandomDuplicates(event.nativeEvent.text)} keyboardType="number-pad"
            returnKeyType="done" style={styles.numberInput} />
          <Text style={styles.meta}>{ko ? "같은 묶음 연속 출현을 끄면, 연속 없이 배치할 수 없는 중복 수는 재생할 수 없어요." : "With consecutive repeats off, a duplicate count that cannot be interleaved will not play."}</Text>
        </View>
        {toggle(ko ? "같은 묶음이 연속으로 나와도 허용" : "Allow the same group consecutively",
          settings.randomAllowConsecutive ?? false, (randomAllowConsecutive) => props.onSettings({ randomAllowConsecutive }), "notebook-random-consecutive")}
        {toggle(ko ? "기호도 무작위화" : "Randomize signs", settings.randomSigns ?? false, (randomSigns) => props.onSettings({ randomSigns }), "notebook-random-signs")}
        {!settings.randomSigns ? toggle(ko ? "보호 구간 안에서만 섞기" : "Shuffle only inside protected sections", settings.randomInside ?? false, (randomInside) => props.onSettings({ randomInside }), "notebook-random-inside") : null}
        <Text style={styles.meta}>{ko ? "반복·이동 기호, 붙임줄과 잇단음표는 한 덩어리로 보호해요. 기호를 무작위화하지 않으면 기호와 그 안의 음표를 함께 옮겨요." : "Repeat/navigation marks, ties and tuplets stay protected as a unit. With sign randomization off, signs move together with their notes."}</Text>
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{ko ? "재생 버튼 길게 눌러 선택할 방식" : "Long-press Play to choose"}</Text>
          <View style={[styles.segment, { flexWrap: "wrap" }]}>
            {([
              ["once", ko ? "한 번" : "Once"],
              ["repeat", ko ? "현재 순서 반복" : "Repeat order"],
              ["reshuffle", ko ? "매회 다시 섞기" : "Reshuffle each pass"],
            ] as const).map(([playbackMode, label]) => (
              <Pressable key={playbackMode} testID={`notebook-playback-setting-${playbackMode}`}
                accessibilityRole="button" accessibilityState={{ selected: (settings.playbackMode ?? "once") === playbackMode }}
                onPress={() => props.onSettings({ playbackMode })} style={[styles.segmentButton, (settings.playbackMode ?? "once") === playbackMode && styles.segmentSelected]}>
                <Text style={[styles.segmentText, (settings.playbackMode ?? "once") === playbackMode && styles.segmentTextSelected]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        {props.onReshuffle ? <Pressable testID="notebook-reshuffle" accessibilityRole="button" onPress={props.onReshuffle} style={styles.outlineButton}><Ionicons name="shuffle-outline" size={16} color={C.textSecondary} /><Text style={styles.buttonText}>{ko ? "다시 섞기" : "Reshuffle"}</Text></Pressable> : null}
      </SettingsGroup>
      </>}
      {tab === "practice" && <SettingsGroup title={ko ? "보관함" : "Library"} summary={note.title} testID="notebook-settings-library">
      <View style={styles.sectionHeader}>
        <View><Text style={styles.eyebrow}>{ko ? "보관함" : "LIBRARY"}</Text><Text style={styles.sectionTitle}>{t.notes}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel={ko ? "보관함 새로고침" : "Refresh library"} onPress={props.onRefresh} style={styles.refresh}><Ionicons name="refresh" size={17} color={C.accent} /></Pressable>
      </View>
      <NotebookLibraryContent
        ko={ko} t={t} note={note} notebooks={notebooks} error={props.error}
        onNew={props.onNew} onSave={props.onSave} onLoad={props.onLoad}
        onDelete={props.onDelete} onTitle={props.onTitle}
        onTitleFocus={props.onTitleFocus} onRudiment={props.onRudiment}
      />
      </SettingsGroup>}
    </ScrollView>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 15, paddingBottom: 28 },
  eyebrow: { color: "#947d5d", fontSize: 9, letterSpacing: 1.35, fontWeight: "800", marginBottom: 5 },
  sectionTitle: { color: "#302b25", fontSize: 16, fontWeight: "700", marginTop: 2, marginBottom: 9 },
  sourceCard: { padding: 11, borderRadius: 12, backgroundColor: "#f4f0e8", flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  sourceIcon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: "#e8decf" },
  sourceName: { color: "#332d25", fontSize: 12, fontWeight: "700" },
  meta: { color: "#887e70", fontSize: 10, lineHeight: 14, marginTop: 3 },
  clearSource: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  outlineButton: { minHeight: 41, borderWidth: 1, borderColor: "#ded6c9", borderRadius: 10, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#fffdf8" },
  buttonText: { flex: 1, color: "#4d453a", fontSize: 11, fontWeight: "600" },
  patternList: { marginTop: 5, marginBottom: 7, borderRadius: 11, borderWidth: 1, borderColor: "#e6dfd4", overflow: "hidden" },
  patternRow: { flexDirection: "row", gap: 9, alignItems: "center", padding: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#e7e0d6", backgroundColor: "#fffdf9" },
  patternMeter: { width: 37, height: 37, backgroundColor: "#f1ede5", borderRadius: 9, justifyContent: "center", alignItems: "center" },
  patternMeterText: { color: "#655743", fontWeight: "700", fontSize: 10 },
  unsupported: { backgroundColor: "#faf5f1" },
  patternError: { padding: 10, gap: 8 },
  retryButton: { minHeight: 32, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, borderRadius: 8, backgroundColor: "#f2ece2" },
  retryText: { color: "#6c573a", fontSize: 10, fontWeight: "700" },
  error: { color: "#a5523e", fontSize: 10, lineHeight: 15 },
  muted: { color: "#8b8173", fontSize: 11, paddingVertical: 9 },
  skeleton: { padding: 14, gap: 8 },
  skeletonBar: { height: 10, width: "78%", borderRadius: 5, backgroundColor: "#ece6dc" },
  skeletonBarShort: { height: 8, width: "48%", borderRadius: 4, backgroundColor: "#f0ebe3" },
  rule: { height: 1, backgroundColor: "#e9e3d9", marginVertical: 15 },
  pageControls: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 7 },
  pageArrow: { width: 34, height: 34, borderRadius: 8, backgroundColor: "#f1ede6", alignItems: "center", justifyContent: "center" },
  pageCounter: { flex: 1, textAlign: "center", color: "#5e5549", fontSize: 11, fontWeight: "700" },
  disabled: { opacity: 0.38 },
  pageAdd: { minHeight: 37, borderRadius: 8, backgroundColor: "#f4f0e8", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, paddingHorizontal: 9 },
  fieldGroup: { paddingVertical: 11 },
  staffPositionPicker: { height: 108, marginTop: 8, borderRadius: 10, borderWidth: 1, borderColor: "#ded6c9", backgroundColor: "#fffdf8", overflow: "hidden" },
  staffPositionLine: { position: "absolute", left: 13, right: 13, height: 1, backgroundColor: "#655f57" },
  staffPositionMarker: { position: "absolute", left: "50%", marginLeft: -20, width: 40, height: 16, borderRadius: 10, borderWidth: 2, borderColor: "#a57839", backgroundColor: "rgba(231, 202, 146, 0.55)" },
  noteheadPositionLabel: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, marginTop: 6 },
  positionArrow: { width: 30, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: "#f1ede6" },
  positionName: { minWidth: 125, textAlign: "center", color: "#574a38", fontSize: 11, fontWeight: "700" },
  noteheadOptions: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  noteheadOption: { width: "30%", minHeight: 49, borderRadius: 8, borderWidth: 1, borderColor: "#e1d9cd", backgroundColor: "#fffdf8", alignItems: "center", justifyContent: "center", paddingHorizontal: 4, paddingVertical: 2 },
  noteheadOptionSelected: { borderColor: "#8f7756", backgroundColor: "#f2ece2" },
  noteheadOptionText: { color: "#5b5144", fontSize: 9, fontWeight: "600" },
  meterSection: { paddingVertical: 9, paddingHorizontal: 10, marginBottom: 8, borderRadius: 10, backgroundColor: "#f5f1e9" },
  meterFraction: { marginTop: 8, flexDirection: "row", alignItems: "center", gap: 8 },
  beatsInput: { width: 54, height: 31, borderRadius: 7, borderWidth: 1, borderColor: "#dfd5c6", backgroundColor: "#fffdf8", textAlign: "center", padding: 0, color: "#51412e", fontSize: 12, fontWeight: "800" },
  meterDivider: { width: 1, alignSelf: "stretch", backgroundColor: "#dcd2c2" },
  meterUnits: { flexDirection: "row", flexWrap: "wrap", width: 80, justifyContent: "center", gap: 4 },
  meterChoice: { width: 25, height: 25, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: "#fffdf8" },
  unitChoice: { width: 32, height: 27, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: "#fffdf8" },
  meterChoiceSelected: { backgroundColor: "#e7ddce", borderWidth: 1, borderColor: "#9a805d" },
  meterChoiceText: { color: "#796d5c", fontSize: 10, fontWeight: "600" },
  meterChoiceTextSelected: { color: "#51412e", fontWeight: "800" },
  fieldLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  fieldLabel: { color: "#4a4339", fontSize: 11, fontWeight: "700" },
  value: { color: "#79684e", fontSize: 10, fontWeight: "700" },
  numberInput: { width: 94, height: 37, marginTop: 7, borderWidth: 1, borderColor: "#e1d9cd", borderRadius: 8, paddingHorizontal: 10, color: "#4d4333", fontSize: 13, fontWeight: "700", backgroundColor: "#fffdf8" },
  zoomControls: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  zoomButton: { width: 30, height: 30, borderRadius: 8, backgroundColor: "#f0ece5", alignItems: "center", justifyContent: "center" },
  zoomInput: { width: 51, height: 31, borderWidth: 1, borderColor: "#e3dbcf", borderRadius: 7, textAlign: "center", color: "#66563f", fontSize: 11, fontWeight: "700", padding: 0 },
  switchRow: { minHeight: 43, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "rgba(100,90,70,0.14)" },
  rowLabel: { color: "#3c362e", fontSize: 11, fontWeight: "600" },
  switch: { width: 36, height: 21, borderRadius: 11, backgroundColor: "#d6d0c7", padding: 2, justifyContent: "center" },
  switchOn: { backgroundColor: "#8d7655" },
  switchDot: { width: 17, height: 17, borderRadius: 9, backgroundColor: "#fffdf8" },
  switchDotOn: { alignSelf: "flex-end" },
  segment: { flexDirection: "row", gap: 5, marginTop: 8 },
  segmentButton: { flex: 1, minHeight: 36, borderWidth: 1, borderColor: "#e1d9cd", borderRadius: 8, justifyContent: "center", alignItems: "center", paddingHorizontal: 5 },
  segmentSelected: { borderColor: "#8f7756", backgroundColor: "#f2ece2" },
  segmentText: { color: "#817768", fontSize: 10, textAlign: "center" },
  segmentTextSelected: { color: "#5d4b34", fontWeight: "700" },
  zoomTrack: { height: 4, backgroundColor: "#e8e2d8", borderRadius: 5, flex: 1 },
  zoomFill: { height: 4, backgroundColor: "#967b56", borderRadius: 5 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  refresh: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#f4f0e8" },
});
