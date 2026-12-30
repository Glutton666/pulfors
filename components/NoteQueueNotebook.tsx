import React, { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, Switch, Text, useWindowDimensions, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useVideoText } from "./NoteVideoControls";
import { listStaffNotebooks, type StaffNotebook } from "@/lib/staff-notebook";
import { NOTE_QUEUE_MEASURES, NOTE_QUEUE_ROWS, notebookQueueMargins, notebookQueueRecommendation, type NoteQueueNotebook } from "@/lib/note-queue-notebook";
import { NotebookPaper } from "./lab-score/notebook/NotebookPaper";
import { projectNotebookPortrait } from "@/lib/notebook-portrait-layout";
import { notebookSections } from "@/lib/notebook-sections";
import { PAPER_WIDTH, ROW_HEIGHT } from "@/lib/staff-notebook-layout";

export function NoteQueueNotebookPicker({ current, close, save, attaching = false, hasMedia = false, hasPlayableMedia = false, detach, editMedia }: {
  current?: NoteQueueNotebook; close: () => void; save: (item: NoteQueueNotebook) => boolean;
  attaching?: boolean; hasMedia?: boolean; hasPlayableMedia?: boolean;
  detach?: () => void;
  editMedia?: () => void;
}) {
  const { colors: C } = useTheme();
  const tr = useVideoText();
  const [docs, setDocs] = useState<StaffNotebook[]>([]);
  const [document, setDocument] = useState(current?.document);
  const [rows, setRows] = useState(current?.rows ?? 2);
  const [measures, setMeasures] = useState(current?.measures ?? 2);
  const [showBarlines, setShowBarlines] = useState(current?.showBarlines ?? current?.document.settings?.showBarlines ?? true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playbackSource, setPlaybackSource] = useState<NoteQueueNotebook["playbackSource"]>(
    current?.playbackSource ?? (current && hasPlayableMedia ? "media" : undefined));
  const win = useWindowDimensions();
  const landscape = win.width > win.height;
  const recommendation = notebookQueueRecommendation(
    (win.width - 32) / (hasMedia && landscape ? 2 : 1),
    Math.max(80, (win.height - 160) / (hasMedia && !landscape ? 2 : 1)));
  useEffect(() => {
    let alive = true;
    void listStaffNotebooks().then((items) => { if (alive) setDocs(current && !items.some((doc) => doc.id === current.document.id)
      ? [current.document, ...items] : items); })
      .catch(() => { if (alive) setError(tr("오선노트를 불러오지 못했어요.", "Could not load notebooks.")); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [current, tr]);
  function choice(key: string, text: string, onPress: () => void, selected?: boolean, disabled?: boolean) {
    return <Pressable key={key} testID={key} accessibilityRole="button" aria-pressed={selected} accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} style={{ padding: 10, borderWidth: 1, borderColor: selected ? C.accent : C.border,
        opacity: disabled ? .5 : 1, borderRadius: 8 }}>
      <Text style={{ color: selected ? C.accent : C.text }}>{text}</Text>
    </Pressable>;
  }
  return <Modal transparent visible animationType="fade" onRequestClose={close}>
    <View style={{ flex: 1, backgroundColor: "#0009", justifyContent: "center", alignItems: "center", padding: 12 }}>
      <View testID="note-notebook-picker" style={{ width: "100%", maxWidth: 490, maxHeight: "90%", minHeight: 0,
        padding: 15, gap: 12, borderRadius: 14, backgroundColor: C.surface }}>
        <Text style={{ color: C.text, fontWeight: "700", fontSize: 18 }}>{current
          ? tr("오선노트 표시 설정", "Notebook display settings") : tr("오선노트 추가", "Add staff notebook")}</Text>
        <ScrollView style={{ flexShrink: 1, minHeight: 0 }} contentContainerStyle={{ gap: 9 }}>
          {(loading ? <Text style={{ color: C.textSecondary }}>{tr("불러오는 중…", "Loading…")}</Text> :
            docs.length ? docs.map((doc) => choice(`note-notebook-doc-${doc.id}`, doc.title, () => setDocument(doc), document?.id === doc.id)) :
              !error && <Text style={{ color: C.textSecondary }}>{tr("저장된 오선노트가 없어요. 오선노트에서 먼저 저장하세요.", "No saved notebooks. Save one in Staff notebook first.")}</Text>)}
          <Text style={{ color: C.textSecondary }}>{tr("한 화면에 보여줄 줄 수", "Rows per screen")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {NOTE_QUEUE_ROWS.map((n) => choice(`note-notebook-rows-${n}`, String(n), () => setRows(n), rows === n))}
          </View>
          <Text style={{ color: C.textSecondary }}>{tr("한 줄에 보여줄 마디 수", "Measures per row")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {NOTE_QUEUE_MEASURES.map((n) => choice(`note-notebook-measures-${n}`, String(n), () => setMeasures(n), measures === n))}
          </View>
          <Text testID="note-notebook-fit-hint" style={{ color: C.textSecondary }}>
            {tr(`현재 화면 기준 권장: ${recommendation.rows}줄 · 줄당 ${recommendation.measures}마디. 미디어와 화면 방향에 따라 실제 여유가 달라져요. 권장치를 넘겨도 화면에 맞춰 축소해요. 음표가 작아지거나 눌려 보일 수 있어요.`,
              `Recommended for this screen: ${recommendation.rows} rows · ${recommendation.measures} measures per row. Media and orientation change available space. Larger choices still fit by scaling down; notes may look small or compressed.`)}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ color: C.text }}>{tr("마디 구분 표시", "Show barlines")}</Text>
            <Switch testID="note-notebook-barlines" accessibilityLabel={tr("마디 구분 표시", "Show barlines")}
              value={showBarlines} onValueChange={setShowBarlines} />
          </View>
          {hasPlayableMedia && <>
            <Text style={{ color: C.text }}>{tr("재생 방식 선택", "Choose playback source")}</Text>
            {choice("note-notebook-play-media", tr("영상·음원 재생 + 악보 따라가기", "Play media · follow score"),
              () => setPlaybackSource("media"), playbackSource === "media")}
            {choice("note-notebook-play-score", tr("오선노트 소스로 재생", "Play notebook source"),
              () => setPlaybackSource("notebook"), playbackSource === "notebook")}
            <Text style={{ color: C.textSecondary }}>{tr("선택한 소스만 재생해요. 기존 미디어와 악보는 삭제하지 않아요.",
              "Only the selected source plays. Existing media and score are kept.")}</Text>
          </>}
          {editMedia && choice("note-notebook-edit-media", hasPlayableMedia
            ? tr("영상·음원 설정", "Media settings") : tr("영상·음원 추가", "Add media"), editMedia)}
          {!!error && <Text accessibilityRole="alert" style={{ color: C.danger }}>{error}</Text>}
          {detach && choice("note-notebook-detach", tr("오선노트 첨부 해제", "Detach staff notebook"), detach)}
        </ScrollView>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
          {choice("note-notebook-cancel", tr("취소", "Cancel"), close)}
          {choice("note-notebook-apply", current ? tr("적용", "Apply") : attaching ? tr("첨부", "Attach") : tr("큐에 추가", "Add to queue"), () => {
            if (!document || (hasPlayableMedia && !playbackSource)) return;
            if (save({ rows, measures, document, showBarlines, ...(playbackSource ? { playbackSource } : {}) })) close();
            else setError(tr("오선노트를 추가하지 못했어요. 노트 크기나 저장 내용을 확인하세요.", "Could not add this notebook. Check its size and saved content."));
          }, true, !document || (hasPlayableMedia && !playbackSource))}
        </View>
      </View>
    </View>
  </Modal>;
}

export function NoteQueueNotebookPaper({ item, row, measure }: { item: NoteQueueNotebook; row: number; measure: number }) {
  const count = item.measures;
  const { document } = item;
  const sections = useMemo(() => notebookSections(document), [document]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  let sourceRow = row;
  let pageIndex = 0;
  while (pageIndex < document.pages.length - 1 && sourceRow >= (document.pages[pageIndex].staffCount ?? 7)) {
    sourceRow -= document.pages[pageIndex].staffCount ?? 7;
    pageIndex++;
  }
  const page = document.pages[pageIndex];
  const projected = useMemo(() => projectNotebookPortrait(page, document.settings ?? {}, count, 1, 1, sections[pageIndex]),
    [page, document.settings, count, sections, pageIndex]);
  const sourceIndex = sections[pageIndex].findIndex((r) => r.row === sourceRow && r.index === measure);
  const displayRow = projected.regions[Math.max(sourceIndex, 0)]?.row ?? 0;
  const first = Math.floor(displayRow / item.rows) * item.rows;
  const visible = Math.min(item.rows, (projected.page.staffCount ?? 1) - first);
  // Crop the projected paper instead of cutting or repartitioning saved ink.
  const viewHeight = visible * ROW_HEIGHT;
  const scale = Math.min(size.width / PAPER_WIDTH, size.height / viewHeight);
  const { above, below } = notebookQueueMargins(first, visible, projected.page.staffCount ?? 1, scale > 0 ? size.height / scale : 0);
  return <View testID="note-notebook-paper" dataSet={{ page: pageIndex + 1, row: first + 1, rows: visible, measures: count }}
    style={{ flex: 1, minHeight: 0, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff" }}
    onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}>
    {scale > 0 && <NotebookPaper page={projected.page} width={PAPER_WIDTH * scale} height={(viewHeight + above + below) * scale}
      paperScale={scale} zoom={1} layoutScaleOverride={1} offset={{ x: 0, y: above - first * ROW_HEIGHT }}
      tool="move" lineWidth={1} drawing={[]} pendingGlyph={null} preview={null}
       displayRegions={projected.regions} inheritedClefs={projected.inheritedClefs}
       settings={{ ...document.settings, showBarlines: item.showBarlines ?? document.settings?.showBarlines ?? true }} />}
  </View>;
}
