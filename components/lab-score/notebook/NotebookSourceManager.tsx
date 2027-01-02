import React, { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { MAX_SOURCE_MEASURES, cutNotebookSources, deleteRudimentSource, meterFromText, meterText, notebookHasMeter, photoSource, saveRudimentSources, type RudimentSource } from "@/lib/rudiment-sources";
import type { StaffNotebook } from "@/lib/staff-notebook";
import { PAPER_WIDTH, ROW_HEIGHT } from "@/lib/staff-notebook-layout";
import { NotebookPaper } from "./NotebookPaper";
import { themeNotebookStyles } from "./notebook-theme";

export type PickedPhoto = { imageUri: string; aspectRatio: number } | "large" | "failed" | null;
type Step = { kind: "list" } | { kind: "notebooks" } | { kind: "cut"; note: StaffNotebook } | { kind: "photo"; photo: { imageUri: string; aspectRatio: number } };
const METER_CHOICES = ["2/4", "3/4", "4/4", "6/8"];
const PAGE_SIZE = 20;

function SourcePreview({ source, width }: { source: RudimentSource; width: number }) {
  const rows = source.page.staffCount ?? 1, scale = width / PAPER_WIDTH;
  return <View pointerEvents="none"><NotebookPaper page={source.page} width={width} height={rows * ROW_HEIGHT * scale * (source.page.layoutScale ?? 1)} paperScale={scale} zoom={1}
    offset={{ x: 0, y: 0 }} tool="move" lineWidth={1} drawing={[]} pendingGlyph={null} preview={null} settings={{ showBarlines: true, measuresPerRow: 1 }} /></View>;
}

/** 커스텀 난이도에 쓸 소스를 모으고 지우는 화면. 출제 창 안에서 바뀌어 나온다. */
export function NotebookSourceManager({ ko, sources, notebooks, onPickPhoto, onChanged, onBack }: {
  ko: boolean; sources: RudimentSource[]; notebooks: StaffNotebook[];
  onPickPhoto: () => Promise<PickedPhoto>; onChanged: () => Promise<void>; onBack: () => void;
}) {
  const { colors: C } = useTheme();
  const styles = useMemo(() => themeNotebookStyles(baseStyles, C), [C]);
  const [step, setStep] = useState<Step>({ kind: "list" });
  const [count, setCount] = useState(1);
  const [meter, setMeter] = useState("4/4");
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(new Set());
  const [shown, setShown] = useState(PAGE_SIZE);
  const [message, setMessage] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [width, setWidth] = useState(300);
  const busy = useRef(false);
  const cut = useMemo(() => step.kind === "cut" ? cutNotebookSources(step.note, count, meterFromText(meter)) : null, [step, count, meter]);
  const chosen = cut?.sources.filter((_, i) => !skipped.has(i)) ?? [];
  const go = (next: Step) => { setStep(next); setMessage(""); setShown(PAGE_SIZE); setSkipped(new Set()); setDeleting(null); };
  const run = async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setMessage("");
    try { await action(); }
    catch { await onChanged(); setMessage(ko ? "저장하지 못했어요. 저장 공간을 확인하고 다시 해 주세요." : "Could not save. Check the storage and try again."); }
    finally { busy.current = false; }
  };
  const store = (items: RudimentSource[]) => run(async () => {
    await saveRudimentSources(items);
    await onChanged();
    go({ kind: "list" });
    setMessage(ko ? `소스 ${items.length}개를 저장했어요.` : `Saved ${items.length} sources.`);
  });
  const pick = () => run(async () => {
    const photo = await onPickPhoto();
    if (photo === null) return;
    if (photo === "large") setMessage(ko ? "사진 용량이 커요. 필요한 마디만 더 작게 잘라 주세요." : "The photo is too large. Crop it down to the measures you need.");
    else if (photo === "failed") setMessage(ko ? "사진을 열지 못했어요. 다른 사진을 선택해 주세요." : "Could not open the photo. Choose another one.");
    else go({ kind: "photo", photo });
  });
  const button = (testID: string, text: string, onPress: () => void, options: { strong?: boolean; disabled?: boolean; narrow?: boolean } = {}) => (
    <Pressable testID={testID} accessibilityRole="button" disabled={options.disabled} accessibilityState={{ disabled: !!options.disabled }} onPress={onPress}
      style={[styles.button, options.strong && styles.buttonSelected, options.narrow && { flexGrow: 0 }, options.disabled && { opacity: 0.4 }]}>
      <Text style={options.strong ? styles.buttonTextSelected : styles.buttonText}>{text}</Text>
    </Pressable>
  );
  const measurePicker = <View style={styles.row}>
    <Text style={styles.label}>{step.kind === "photo" ? (ko ? "사진에 든 마디 수" : "Measures in the photo") : (ko ? "한 소스의 마디 수" : "Measures per source")}</Text>
    {button("source-measures-less", "−", () => { setCount((n) => Math.max(1, n - 1)); setSkipped(new Set()); }, { narrow: true })}
    <Text testID="source-measures" accessibilityLiveRegion="polite" style={styles.countValue}>{count}</Text>
    {button("source-measures-more", "+", () => { setCount((n) => Math.min(MAX_SOURCE_MEASURES, n + 1)); setSkipped(new Set()); }, { narrow: true })}
  </View>;
  const meterPicker = <View style={styles.row}>
    <Text style={styles.label}>{ko ? "박자" : "Meter"}</Text>
    {METER_CHOICES.map((value) => <Pressable key={value} testID={`source-meter-${value.replace("/", "-")}`} accessibilityRole="radio" accessibilityLabel={value} aria-checked={meter === value}
      accessibilityState={{ checked: meter === value }} onPress={() => setMeter(value)} style={[styles.button, meter === value && styles.buttonSelected]}>
      <Text style={meter === value ? styles.buttonTextSelected : styles.buttonText}>{value}</Text></Pressable>)}
  </View>;
  const more = (total: number) => total > shown ? button("source-more", ko ? `${total - shown}개 더 보기` : `Show ${total - shown} more`, () => setShown((n) => n + PAGE_SIZE)) : null;
  const title = step.kind === "list" ? (ko ? "내 소스" : "My sources") : step.kind === "notebooks" ? (ko ? "어느 노트에서 가져올까요?" : "Which notebook?")
    : step.kind === "photo" ? (ko ? "사진 소스" : "Photo source") : step.note.title;

  return <>
    <View style={styles.header}>
      <Pressable testID="source-back" accessibilityRole="button" accessibilityLabel={ko ? "뒤로" : "Back"} hitSlop={10}
        onPress={() => step.kind === "list" ? onBack() : go({ kind: step.kind === "cut" ? "notebooks" : "list" })} style={styles.back}>
        <Ionicons name="chevron-back" size={20} color={C.text} />
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{title}</Text>
    </View>
    <ScrollView onLayout={(event) => setWidth(Math.max(120, event.nativeEvent.layout.width))} contentContainerStyle={styles.content}>
      {step.kind === "list" ? <>
        <View style={styles.row}>
          {button("source-from-notebook", ko ? "오선노트에서" : "From a notebook", () => go({ kind: "notebooks" }))}
          {button("source-from-photo", ko ? "사진 잘라서" : "Crop a photo", () => void pick())}
        </View>
        {!sources.length ? <Text style={styles.hint}>{ko ? "오선노트에 적거나 펜으로 그린 마디, 잘라 온 사진을 소스로 모을 수 있어요." : "Collect measures you wrote or drew in a notebook, or cropped photos."}</Text> : null}
        {sources.slice(0, shown).map((source) => <View key={source.id} testID={`source-item-${source.id}`} style={styles.item}>
          <SourcePreview source={source} width={width - 2} />
          <View style={[styles.row, { paddingLeft: 8 }]}>
            <Text numberOfLines={1} style={styles.label}>{`${source.label} · ${meterText(source.meter)} · ${source.measures}${ko ? "마디" : " m."}`}</Text>
            <Pressable testID={`source-delete-${source.id}`} accessibilityRole="button" accessibilityLabel={ko ? `${source.label} 삭제` : `Delete ${source.label}`} style={styles.back}
              onPress={() => deleting === source.id ? void run(async () => { await deleteRudimentSource(source.id); setDeleting(null); await onChanged(); }) : setDeleting(source.id)}>
              {deleting === source.id ? <Text style={styles.error}>{ko ? "한 번 더 누르면 삭제" : "Press again to delete"}</Text> : <Ionicons name="trash-outline" size={17} color={C.textSecondary} />}
            </Pressable>
          </View>
        </View>)}
        {more(sources.length)}
      </> : null}
      {step.kind === "notebooks" ? notebooks.slice(0, shown).map((note, i) => <Pressable key={note.id} testID={`source-notebook-${i}`} accessibilityRole="button" style={styles.button}
        onPress={() => go({ kind: "cut", note })}><Text numberOfLines={1} style={styles.buttonText}>{i ? note.title : `${note.title} (${ko ? "지금 노트" : "open now"})`}</Text></Pressable>) : null}
      {step.kind === "notebooks" ? more(notebooks.length) : null}
      {step.kind === "cut" && cut ? <>
        {measurePicker}
        {notebookHasMeter(step.note) ? null : meterPicker}
        <Text testID="source-cut-summary" style={styles.hint}>{[
          cut.sources.length ? (ko ? "넣지 않을 것은 눌러서 빼 주세요." : "Press the ones you want to leave out.") : (ko ? "떼어 낼 수 있는 마디가 없어요." : "There are no measures to take."),
          cut.linked ? (ko ? `이음줄이나 잇단음표가 끝에 걸친 ${cut.linked}곳은 뺐어요.` : `${cut.linked} left out: a tie or tuplet crosses the edge.`) : "",
          cut.uneven ? (ko ? `마디가 모자라거나 박자가 바뀌는 ${cut.uneven}곳은 뺐어요.` : `${cut.uneven} left out: too short, or the meter changes.`) : "",
        ].filter(Boolean).join(" ")}</Text>
        {cut.sources.slice(0, shown).map((source, i) => {
          const selected = !skipped.has(i);
          return <Pressable key={i} testID={`source-cut-${i}`} accessibilityRole="checkbox" accessibilityLabel={source.label} accessibilityState={{ checked: selected }} aria-checked={selected}
            onPress={() => setSkipped((old) => { const next = new Set(old); if (!next.delete(i)) next.add(i); return next; })}
            style={[styles.item, selected ? styles.itemSelected : { opacity: 0.45 }]}>
            <SourcePreview source={source} width={width - 2} />
            <Text style={selected ? styles.itemTextSelected : styles.itemText}>{`${selected ? "✓ " : ""}${source.label} · ${meterText(source.meter)}`}</Text>
          </Pressable>;
        })}
        {more(cut.sources.length)}
      </> : null}
      {step.kind === "photo" ? <>
        <SourcePreview source={photoSource(step.photo, 1, meterFromText(meter), "")} width={width} />
        {measurePicker}
        {meterPicker}
      </> : null}
    </ScrollView>
    {message ? <Text testID="source-message" accessibilityRole="alert" style={styles.hint}>{message}</Text> : null}
    {step.kind === "cut" ? <View style={styles.footer}>{button("source-save", ko ? `소스 ${chosen.length}개 저장` : `Save ${chosen.length} sources`, () => void store(chosen), { strong: true, disabled: !chosen.length })}</View> : null}
    {step.kind === "photo" ? <View style={styles.footer}>{button("source-save", ko ? "소스로 저장" : "Save as a source",
      () => void store([photoSource(step.photo, count, meterFromText(meter), ko ? "사진" : "Photo")]), { strong: true })}</View> : null}
  </>;
}

const baseStyles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 },
  back: { minWidth: 32, minHeight: 36, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 17, fontWeight: "700", color: "#332a20" },
  content: { gap: 10, paddingBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 7 },
  label: { flex: 1, fontSize: 12, color: "#5b5145" },
  countValue: { minWidth: 30, textAlign: "center", fontSize: 18, fontWeight: "700", color: "#302b25" },
  button: { flexGrow: 1, minWidth: 44, minHeight: 44, paddingHorizontal: 8, borderRadius: 9, borderWidth: 1, borderColor: "#ded6c9", alignItems: "center", justifyContent: "center", backgroundColor: "#f4f0e8" },
  buttonSelected: { borderColor: "#765d3e", backgroundColor: "#eadfce" },
  buttonText: { fontSize: 14, color: "#4d453a" },
  buttonTextSelected: { fontSize: 14, fontWeight: "700", color: "#765d3e" },
  item: { borderWidth: 1, borderColor: "#ded6c9", borderRadius: 9, overflow: "hidden", backgroundColor: "#f4f0e8" },
  itemSelected: { borderColor: "#765d3e", backgroundColor: "#eadfce" },
  itemText: { padding: 8, fontSize: 12, color: "#4d453a" },
  itemTextSelected: { padding: 8, fontSize: 12, fontWeight: "700", color: "#765d3e" },
  hint: { fontSize: 12, lineHeight: 18, color: "#5b5145" },
  error: { fontSize: 12, color: "#a5523e" },
  footer: { marginTop: 12, flexDirection: "row" },
});
