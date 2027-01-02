import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { Alert, getWebAlert } from "@/lib/alert";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useLabScoreNotebook } from "@/hooks/useLabScoreNotebook";
import { useNotebookDraft } from "@/hooks/useNotebookDraft";
import { useNotebookPlayback } from "@/hooks/useNotebookPlayback";
import { DEFAULT_NOTEBOOK_SETTINGS, type NotebookSettings, type StaffNotebook, type StaffPage, type StaffPoint, type StaffStamp } from "@/lib/staff-notebook";
import { loadPracticeBook, type PracticeEntry } from "@/lib/storage";
import { constrainStaffPoint, fitNotebookPage, materializeRows, stampPosition, screenToPaper, PAPER_WIDTH, ROW_HEIGHT, STAFF_TOP, STAFF_GAP, rowAt } from "@/lib/staff-notebook-layout";
import { NotebookModeMenu, type NotebookMode } from "@/components/lab-score/notebook/NotebookModeMenu";
import { NotebookBottomTools, type NotebookToolsKeyboard } from "@/components/lab-score/notebook/NotebookBottomTools";
import { NotebookPlaybackBar } from "@/components/lab-score/notebook/NotebookPlaybackBar";
import { NotebookFloatingDock } from "@/components/lab-score/notebook/NotebookFloatingDock";
import { NotebookSettingsPanel } from "@/components/lab-score/notebook/NotebookSettingsPanel";
import { NotebookLibraryContent } from "@/components/lab-score/notebook/NotebookLibraryContent";
import { NotebookPaper } from "@/components/lab-score/notebook/NotebookPaper";
import { attachedPosition, captureSelection, emptySelection, hitObject, includeAttached, isAttachedMark, isNotebookNote, isNotebookRest, isTupletMember, paginateNotebook, rectangle, removeSelection, reorderNotebookRows, selectRectangle, selectNotebookUnits, selectionBounds, selectionCount, selectionDelta, transformSelection, type NotebookClipboard, type NotebookSelection, type NotebookBounds, type NotebookSelectionUnit } from "@/lib/notebook-editing";
import { eraseNotebookGesture, type NotebookEraserMode } from "@/lib/notebook-erasing";
import { clearNotebookPage, scoreStrokes } from "@/lib/notebook-handwriting";
import { layoutNotebookMusic, measuresInRow, naturalPaperWidth, notebookMeasureRegions, standardTupletRatio, isManualBar, isMusic, measureDuration, musicalDuration } from "@/lib/notebook-music-layout";
import { prepareNotebookMeasureEdit } from "@/lib/notebook-measure-edit";
import { deleteNotebookBar, insertNotebookBarline, notebookInkCrossesBoundary, notebookInkWraps } from "@/lib/notebook-measure-actions";
import { randomizeNotebook } from "@/lib/notebook-random";
import { insertSelectionBeforeFollowing, notebookWritingTail, selectedNotebookStamps } from "@/lib/notebook-editing";
import { identifyLegacyNotebookSplits, notebookSourceId, restoreNotebookStamp } from "@/lib/notebook-splits";
import { NotebookObjectEditor } from "@/components/lab-score/notebook/NotebookObjectEditor";
import { notebookDisplayColumns, notebookPortraitPolicy, projectNotebookPortrait } from "@/lib/notebook-portrait-layout";
import { hasNotebookSections, materializedNotebookSections, measureAtPoint, meterLength, notebookSections, placeSectionStamp, sectionKind } from "@/lib/notebook-sections";
import { isEditableTarget } from "@/lib/keyboard-bindings";
import { defaultNotebookBindings, loadNotebookBindings, notebookKeyAction, saveNotebookBindings, type NotebookBindings, type NotebookSymbolCategory } from "@/lib/notebook-keyboard";
import { NotebookKeyboardDialog } from "@/components/lab-score/notebook/NotebookKeyboardDialog";
import { MAX_SOURCE_PHOTO, sourceMixNotebook, type RudimentSource, type SourceMixOptions } from "@/lib/rudiment-sources";
import type { PickedPhoto } from "@/components/lab-score/notebook/NotebookSourceManager";
import { NotebookRudimentDialog, type RudimentPlay } from "@/components/lab-score/notebook/NotebookRudimentDialog";
import { isChordEasterEggTitle } from "@/lib/pitch-quiz";
import { isRudimentEasterEggTitle, isRudimentNotebook, RUDIMENT_BPM, randomRudimentSeed, rudimentNotebook, type RudimentOptions } from "@/lib/rudiment-generator";
import { NotebookFlamTools, NotebookStickingTools } from "@/components/lab-score/notebook/NotebookPercussionTools";
import { useNotebookFlamGesture } from "@/hooks/useNotebookFlamGesture";
import { useNotebookNoteHold } from "@/hooks/useNotebookNoteHold";
import { NotebookNoteHoldOverlay } from "@/components/lab-score/notebook/NotebookNoteHoldOverlay";
import { defaultFlam, flamPositions, notebookPercussionOrder, samePercussionTarget, updateSticking, type NotebookFlam, type NotebookSticking, type PercussionTarget } from "@/lib/notebook-percussion";
import { resolveNotebookPlacementTarget, sequentialNotebookPosition } from "@/lib/notebook-placement";
import { staffStepAt, staffStepY } from "@/lib/notebook-swipe-entry";
import { notebookPhotoBounds, notebookPhotoHandles, resizeNotebookPhoto, type PhotoResizeHandle } from "@/lib/notebook-photo-geometry";
import { measureInTouchSpace } from "@/lib/measure-in-touch-space";

/** Space above the paper in its scroll view, when it is not following playback. */
const PAPER_TOP = 16;

type Tool = "pen" | "erase" | "move" | "select";
const keyboardTools: Tool[] = ["pen", "erase", "move", "select"];
type KeyboardCursor = { pageId: string; point: StaffPoint; id?: string };
const id = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
async function prepareNotebookPhoto(asset: ImagePicker.ImagePickerAsset) {
  if (Platform.OS !== "web") {
    if (!asset.base64) throw new Error("Could not read the selected image");
    const mime = asset.mimeType === "image/png" || asset.mimeType === "image/webp" ? asset.mimeType : "image/jpeg";
    return { imageUri: `data:${mime};base64,${asset.base64}`, aspectRatio: asset.width / asset.height };
  }
  const source = asset.base64 ? `data:${asset.mimeType ?? "image/jpeg"};base64,${asset.base64}` : asset.uri;
  const { imageUri, aspectRatio } = await new Promise<{ imageUri: string; aspectRatio: number }>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => {
      const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) { reject(new Error("Could not prepare the selected image")); return; }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve({ imageUri: canvas.toDataURL("image/jpeg", 0.72), aspectRatio: canvas.width / canvas.height });
    };
    image.onerror = () => reject(new Error("Could not open the selected image"));
    image.src = source;
  });
  return { imageUri, aspectRatio };
}
const withDefaults = (note: StaffNotebook): StaffNotebook => ({
  ...note,
  settings: { ...DEFAULT_NOTEBOOK_SETTINGS, ...(note.settings ?? {}), offsetX: 0, offsetY: 0 },
  pages: identifyLegacyNotebookSplits(note).pages.map((page) => ({ ...page, stamps: page.stamps ?? [] })),
});

type Props = {
  active?: boolean;
  initialNotebook?: StaffNotebook;
  keyboardObscured?: boolean;
  onRegisterExit?: (handler: ((next: () => void) => void) | null) => void;
  onChordQuiz?: () => void;
};

export function StaffNotebookWorkspace({ active = true, initialNotebook, keyboardObscured, onRegisterExit, onChordQuiz }: Props) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const ko = language === "ko";
  const t = useMemo(() => ko ? {
    fresh: "새 노트", saved: "저장했어요", failed: "저장하지 못했어요", title: "노트 제목", savedNotes: "저장된 노트",
    page: "페이지", addPage: "페이지 추가", addStaff: "오선 추가", save: "저장", undo: "실행 취소", redo: "다시 실행",
    close: "패널 닫기", left: "노트와 재생", right: "필기 도구", confirm: "이 노트의 저장하지 않은 변경을 버릴까요?",
    draftTitle: "저장하지 않은 노트가 있어요", draftMessage: "지난번에 저장하지 않고 닫힌 노트예요. 이어서 쓸까요?", draftContinue: "이어서 쓰기",
    discard: "버리기", cancel: "취소", loading: "불러오는 중", error: "연습장을 불러오지 못했어요.",
    start: "재생", stop: "정지", bpm: "BPM", source: "재생 소스", click: "기본 4분음표 클릭", loaded: "불러온 패턴",
    follow: "재생 따라가기", measure: "한 마디", phrase: "네 마디", zoom: "재생 확대", random: "줄 순서 섞기",
    unsupported: "이 항목은 이 화면에서 재생할 수 없어요.", selectPattern: "연습장 패턴", noPatterns: "저장된 패턴이 없어요.",
    settings: "노트 설정", patterns: "패턴 불러오기", notes: "내 노트", nothing: "아직 저장된 노트가 없어요.",
    playbackError: "재생을 시작할 수 없어요.", pageCount: "오선 수",
  } : {
    fresh: "New notebook", saved: "Notebook saved", failed: "Could not save notebook", title: "Notebook title", savedNotes: "Saved notebooks",
    page: "Page", addPage: "Add page", addStaff: "Add staff", save: "Save", undo: "Undo", redo: "Redo",
    close: "Close panel", left: "Notebook & playback", right: "Writing tools", confirm: "Discard unsaved changes to this notebook?",
    draftTitle: "Unsaved notebook found", draftMessage: "It closed last time before it was saved. Continue writing?", draftContinue: "Continue",
    discard: "Discard", cancel: "Cancel", loading: "Loading", error: "Could not load the practice book.",
    start: "Play", stop: "Stop", bpm: "BPM", source: "Playback source", click: "Simple quarter-note click", loaded: "Loaded pattern",
    follow: "Follow playback", measure: "One measure", phrase: "One phrase (4 measures)", zoom: "Playback zoom", random: "Shuffle staff order",
    unsupported: "This item cannot be played in this workspace.", selectPattern: "Practice-book patterns", noPatterns: "No saved patterns yet.",
    settings: "Notebook settings", patterns: "Load pattern", notes: "My notebooks", nothing: "No saved notebooks yet.",
    playbackError: "Playback could not start.", pageCount: "Staves",
  }, [ko]);
  const { notebooks, error, refresh, save: saveNotebook, remove, create } = useLabScoreNotebook();
  const [note, setNote] = useState<StaffNotebook>(() => withDefaults(initialNotebook ?? create(ko ? "제목 없는 노트" : "Untitled notebook")));
  const [tool, setTool] = useState<Tool>("pen");
  const [keyboardCursor, setKeyboardCursor] = useState<KeyboardCursor | null>(null);
  const [keyboardDialog, setKeyboardDialog] = useState<"guide" | "edit" | null>(null);
  const [keyboardBindings, setKeyboardBindings] = useState(defaultNotebookBindings);
  const [bindingsLoaded, setBindingsLoaded] = useState(false);
  const keyboardHandler = useRef<(event: KeyboardEvent) => void>(() => {});
  const toolsKeyboard = useRef<NotebookToolsKeyboard | null>(null);
  const playbackKeyboard = useRef<((event: KeyboardEvent) => boolean) | null>(null);
  const keyboardRole = useRef<"strong" | "ghost" | "normal" | "rest">("normal");
  const keyboardCategory = useRef<NotebookSymbolCategory>("clef");
  const [symbolRequest, setSymbolRequest] = useState<{ group: NotebookSymbolCategory }>();
  useEffect(() => {
    if (!active || Platform.OS !== "web") return;
    let alive = true;
    void loadNotebookBindings().then((next) => { if (alive) { setKeyboardBindings(next); setBindingsLoaded(true); } })
      .catch(() => { if (alive) setBindingsLoaded(true); });
    let ownEscape = false;
    const keyDown = (event: KeyboardEvent) => {
      keyboardHandler.current(event);
      if (event.key === "Escape" && event.defaultPrevented) ownEscape = true;
    };
    // RN Web TextInput stops keydown propagation. Capture only Escape there;
    // composition, typing, and system editing keys must stay with the field.
    const inputEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isEditableTarget(event)) keyDown(event);
    };
    // RN Web modals also handle keyup. Do not let a handled Escape fall
    // through to the next layer once our popup is removed on keydown.
    const keyUp = (event: KeyboardEvent) => {
      if (!ownEscape || event.key !== "Escape") return;
      ownEscape = false; event.stopImmediatePropagation();
    };
    const blur = () => { ownEscape = false; };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keydown", inputEscape, true);
    window.addEventListener("keyup", keyUp, true);
    window.addEventListener("blur", blur);
    return () => {
      alive = false;
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keydown", inputEscape, true);
      window.removeEventListener("keyup", keyUp, true);
      window.removeEventListener("blur", blur);
    };
  }, [active]);
  const persistNotebookKeys = useCallback(async (bindings: NotebookBindings) => {
    await saveNotebookBindings(bindings);
    setKeyboardBindings(bindings);
  }, []);
  const [lineWidth, setLineWidth] = useState(2.5);
  const [lineColor, setLineColor] = useState("#111111");
  const [eraserMode, setEraserMode] = useState<NotebookEraserMode>("object");
  const [handwriting, setHandwriting] = useState(false);
  const [toolPopup, setToolPopup] = useState<"pen" | "erase" | null>(null);
  const [eraseDraft, setEraseDraft] = useState<StaffPage | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [sectionTarget, setSectionTarget] = useState<{ pageId: string; point: StaffPoint } | null>(null);
  const [panel, setPanel] = useState<"menu" | "settings" | "library" | null>(null);
  const [mode, setMode] = useState<NotebookMode>("ink");
  const [patterns, setPatterns] = useState<PracticeEntry[]>([]);
  const [patternLoading, setPatternLoading] = useState(false);
  const [patternError, setPatternError] = useState("");
  const [scale, setScale] = useState(1);
  const windowSize = useWindowDimensions();
  const portraitPolicy = notebookPortraitPolicy(windowSize.width, windowSize.height, scale);
  const displayScale = portraitPolicy.zoom;
  useEffect(() => { if (scale !== portraitPolicy.zoom) setScale(portraitPolicy.zoom); }, [scale, portraitPolicy.zoom]);
  const [offset, setOffset] = useState<StaffPoint>({ x: 0, y: 0 });
  const [selection, setSelection] = useState<NotebookSelection>(emptySelection);
  const [selectionUnit, setSelectionUnit] = useState<NotebookSelectionUnit>("object");
  const [unitRows, setUnitRows] = useState<{ first: number; last: number } | null>(null);
  const [objectEditor, setObjectEditor] = useState(false);
  const flam = useNotebookFlamGesture();
  const noteHold = useNotebookNoteHold(change => {
    if (!active || playback.running || playback.preparing) return;
    if ("flam" in change.patch) commitPercussion(change.id, stamp => ({ ...stamp, flam: change.patch.flam }), () => {});
    else editObject(change.id, change.patch);
  });
  const [sticking, setSticking] = useState<{ target: PercussionTarget | null } | null>(null);
  const percussionFocus = useRef<PercussionTarget | null>(null);
  const [rudimentOpen, setRudimentOpen] = useState(false);
  const rudimentOptions = useRef<RudimentOptions>({ seed: 1, level: "basic", meter: "2/4", measures: 8, bpm: 80 });
  const rudimentCustom = useRef(false);
  const rudimentPlay = useRef<RudimentPlay>({ exerciseSound: true, countIn: true, follow: true });
  const titleBeforeEdit = useRef<string | null>(null);
  const [decision, setDecision] = useState<{ title: string; message: string; options: { label: string; action: () => void }[] } | null>(null);
  const [feedback, setFeedback] = useState("");
  const [mergedNoteIds, setMergedNoteIds] = useState<string[]>([]);
  useEffect(() => {
    if (!mergedNoteIds.length) return;
    const timer = setTimeout(() => setMergedNoteIds([]), 900);
    return () => clearTimeout(timer);
  }, [mergedNoteIds]);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (feedbackTimer.current) clearTimeout(feedbackTimer.current); }, []);
  const notify = (message: string) => {
    setFeedback(message);
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => setFeedback(""), 2200);
  };
  const [selectionBox, setSelectionBox] = useState<NotebookBounds | null>(null);
  const [photoResizeDraft, setPhotoResizeDraft] = useState<StaffPage | null>(null);
  const photoResize = useRef<{ base: StaffPage; source: StaffStamp; displayed: StaffStamp;
    start: StaffPoint; handle: PhotoResizeHandle; inverse: (point: StaffPoint) => StaffPoint } | null>(null);
  const [clipboard, setClipboard] = useState<NotebookClipboard[]>([]);
  const [tupletIds, setTupletIds] = useState<string[] | null>(null);
  const [dragDraft, setDragDraft] = useState<{ selection: NotebookSelection; delta: StaffPoint; base: StaffPage; paste: boolean; awaiting: boolean; point: StaffPoint } | null>(null);
  const [drawing, setDrawing] = useState<StaffPoint[]>([]);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [dockMoving, setDockMoving] = useState(false);
  const [dockLayoutVersion, setDockLayoutVersion] = useState(0);
  const [frontDock, setFrontDock] = useState<"playback" | "tools">("tools");
  const [inkDockWidth, setInkDockWidth] = useState(600);
  const fitInkDock = useCallback((contentWidth: number) => {
    if (Number.isFinite(contentWidth) && contentWidth > 0) setInkDockWidth(Math.ceil(contentWidth) + 46);
  }, []);
  const [paperTop, setPaperTop] = useState(128);
  const paperStageRef = useRef<View>(null);
  const paperScroll = useRef<ScrollView>(null);
  const horizontalScroll = useRef<ScrollView>(null);
  const paperScrollOffset = useRef({ x: 0, y: 0 });
  const paperContentSize = useRef({ width: 0, height: 0 });
  const panPaper = useCallback((delta: StaffPoint) => {
    const current = paperScrollOffset.current;
    const x = Math.max(0, Math.min(paperContentSize.current.width - viewport.width, current.x - delta.x));
    const y = Math.max(0, Math.min(paperContentSize.current.height - viewport.height, current.y - delta.y));
    paperScrollOffset.current = { x, y };
    horizontalScroll.current?.scrollTo({ x, animated: false });
    paperScroll.current?.scrollTo({ y, animated: false });
  }, [viewport.width, viewport.height]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => measureInTouchSpace(paperStageRef.current, (_x, y) => setPaperTop(y)));
    return () => cancelAnimationFrame(frame);
  }, [viewport.width, viewport.height]);
  const drawingRef = useRef<StaffPoint[]>([]);
  const barHold = useRef<{ timer: ReturnType<typeof setTimeout>; start: StaffPoint } | null>(null);
  const stopBarHold = () => { if (barHold.current) clearTimeout(barHold.current.timer); barHold.current = null; };
  useEffect(() => () => { if (barHold.current) clearTimeout(barHold.current.timer); }, []);
  const sectionGesture = useRef<{ id: string; screenStart: StaffPoint; target: (point: StaffPoint) => StaffPoint } | null>(null);
  const eraseGesture = useRef<{ base: StaffPage; points: StaffPoint[] } | null>(null);
  const editSnapshot = useRef<{ selection: NotebookSelection; draft: typeof dragDraft } | null>(null);
  const rightToggleRef = useRef<any>(null);
  const undoStack = useRef<{ note: StaffNotebook; pageIndex: number }[]>([]);
  const redoStack = useRef<{ note: StaffNotebook; pageIndex: number }[]>([]);
  const spacingMayJoinInput = useRef<StaffNotebook | null>(null);
  /** Note a swipe entry released in the stack zone; the next swipe note joins its chord. */
  const swipeStackTarget = useRef<string | null>(null);
  const savedSnapshot = useRef(JSON.stringify(note));
  const draft = useNotebookDraft({
    note, savedSnapshot, active,
    onFound: (found) => Alert.alert(t.draftTitle, `"${found.title}"\n${t.draftMessage}`, [
      { text: t.discard, style: "destructive", onPress: draft.resume },
      { text: t.draftContinue, onPress: () => {
        // It stays marked as unsaved, so leaving still asks.
        savedSnapshot.current = "";
        setNote(withDefaults(found)); setPageIndex(0);
        undoStack.current = []; redoStack.current = [];
        draft.resume();
      } },
    ], { cancelable: false }),
  });
  const { release: releaseDraft, sync: syncDraft } = draft;
  const save = useCallback(async (next: StaffNotebook) => {
    if (await saveNotebook(next)) return true;
    // The unsaved copy must never be what fills up the storage.
    if (!(await releaseDraft())) return false;
    const ok = await saveNotebook(next);
    if (!ok) syncDraft();
    return ok;
  }, [saveNotebook, releaseDraft, syncDraft]);
  const selectionGesture = useRef<{ kind: "box" | "drag"; start: StaffPoint; selection: NotebookSelection; base: StaffPage; hitId?: string } | null>(null);
  const panStart = useRef<{ point: StaffPoint } | null>(null);
  useEffect(() => { if (pageIndex >= note.pages.length) setPageIndex(Math.max(0, note.pages.length - 1)); }, [pageIndex, note.pages.length]);
  const settings = note.settings!;
  const paperScale = viewport.width > 0 ? viewport.width / PAPER_WIDTH : 1;
  // A phone must not squeeze a 900-unit sheet and its glyphs down to ~40%.
  // Fold its measures into readable, screen-sized rows instead.
  const portraitBoost = portraitPolicy.portrait ? Math.max(1, 1 / paperScale) : 1;
  const editingNote = useMemo(() => fitNotebookPage(note, pageIndex,
    Math.ceil(viewport.height / (ROW_HEIGHT * Math.max(1, paperScale)))), [note, pageIndex, viewport.height, paperScale]);
  const page = editingNote.pages[pageIndex] ?? editingNote.pages[0];
  const percussionOpen = sticking !== null;
  const percussionOrder = useMemo(() => percussionOpen ? notebookPercussionOrder(editingNote) : [], [editingNote, percussionOpen]);
  const percussionIndex = sticking?.target ? percussionOrder.findIndex((item) => samePercussionTarget(item, sticking.target!)) : percussionOrder.length;
  const percussionItem = percussionOrder[percussionIndex];
  const flamOwner = flam.draft && editingNote.pages.find((p) => p.stamps?.some((s) => s.id === flam.draft!.id));
  const existingFlam = flamOwner?.stamps?.some((s) => s.id === flam.draft?.id && !!s.flam) ?? false;
  const inputSections = useMemo(() => notebookSections(editingNote), [editingNote]);
  const hasSections = useMemo(() => hasNotebookSections(editingNote), [editingNote]);
  const rowBase = measuresInRow(settings);
  const inputProjection = useMemo(() => portraitPolicy.portrait || portraitPolicy.zoom !== 1 || hasSections
    ? projectNotebookPortrait(page, settings, notebookDisplayColumns(portraitPolicy.zoom, rowBase, portraitPolicy.columns), portraitPolicy.zoom, portraitBoost,
      inputSections[pageIndex], !portraitPolicy.portrait && portraitPolicy.zoom === 1) : null,
  [page, settings, portraitPolicy.portrait, portraitPolicy.columns, portraitPolicy.zoom, portraitBoost, rowBase, inputSections, pageIndex, hasSections]);
  const placementPoint = sectionTarget?.pageId === page.id ? sectionTarget.point : page.anchor ?? stampPosition(page, settings);
  const swipePitchBase = page.anchor
    ? staffStepAt(page.anchor.y, rowAt(page.anchor.y, page.staffCount ?? 7) * ROW_HEIGHT, STAFF_TOP, STAFF_GAP) : undefined;
  const currentKeyboardCursor = keyboardCursor?.pageId === page.id ? keyboardCursor : null;
  const visibleStartMeasure = inputProjection?.firstMeasureInRow(placementPoint);
  const sectionRegion = ((visibleStartMeasure ?? inputSections[pageIndex]?.find((r) => r.row === rowAt(placementPoint.y, page.staffCount ?? 7)))
    ?? inputSections[0][0]);
  const playback = useNotebookPlayback(editingNote, active);
  const randomized = useMemo(() => {
    try {
      const shuffled = randomizeNotebook(editingNote);
      const locations = (n: StaffNotebook) => n.pages.flatMap((p, pi) => [
        ...(p.stamps ?? []).map((s) => `${pi}:${s.id}:${s.x}:${s.y}`),
        ...p.strokes.map((s) => `${pi}:${s.id}:${JSON.stringify(s.points)}`),
      ]).sort().join("|");
      return { note: shuffled, error: "", unchanged: !!editingNote.settings?.random && locations(shuffled) === locations(editingNote) };
    }
    catch (e) { return { note: editingNote, error: e instanceof Error ? e.message : String(e), unchanged: false }; }
  }, [editingNote]);
  const performanceNote = randomized.note;
  const playbackPage = useMemo(() => playback.running ? materializeRows(performanceNote, playback.rows) : null, [playback.running, playback.rows, performanceNote]);
  const visiblePage = playbackPage ?? (settings.random ? performanceNote.pages[pageIndex] : page) ?? page;
  const viewPolicy = notebookPortraitPolicy(windowSize.width, windowSize.height, playback.running && settings.follow ? settings.playbackZoom : scale);
  const trackingProjection = useMemo(() => playbackPage && (viewPolicy.portrait || viewPolicy.zoom !== 1 || hasSections)
    ? projectNotebookPortrait(playbackPage, settings, notebookDisplayColumns(viewPolicy.zoom, rowBase, viewPolicy.columns), viewPolicy.zoom, portraitBoost,
      materializedNotebookSections(performanceNote, playback.rows, playbackPage), !viewPolicy.portrait && viewPolicy.zoom === 1) : null,
  [playbackPage, playback.rows, performanceNote, settings, viewPolicy.portrait, viewPolicy.columns, viewPolicy.zoom, portraitBoost, hasSections, rowBase]);
  const resetTransient = () => {
    noteHold.cancel();
    photoResize.current = null; setPhotoResizeDraft(null);
    stopBarHold();
    flam.close(); setSticking(null);
    percussionFocus.current = null;
    setSelection(emptySelection()); setSelectionBox(null); setDragDraft(null); selectionGesture.current = null; setUnitRows(null);
    setDrawing([]); drawingRef.current = []; setTupletIds(null); panStart.current = null;
    eraseGesture.current = null; setEraseDraft(null); editSnapshot.current = null; setObjectEditor(false);
    sectionGesture.current = null;
    setSectionTarget(null);
    setKeyboardCursor(null);
    setSymbolRequest(undefined);
  };
  const updateSettings = (patch: Partial<NotebookSettings>) => {
    playback.stop();
    const apply = () => {
      const next = { ...editingNote, settings: { ...DEFAULT_NOTEBOOK_SETTINGS, ...settings, ...patch } };
      if ("measuresPerRow" in patch || "lineUnit" in patch) next.pages = next.pages.map((p) => ({ ...p, measureCounts: undefined }));
      if (next.settings.autoScale && !next.settings.autoSpacing) next.pages = next.pages.map((p) => ({ ...p, layoutScale: Math.max(next.settings.minScale ?? .65,
        Math.min(1, 824 / Math.max(824, ...(p.stamps ?? []).map((s) => s.x - 38 + s.size), ...scoreStrokes(p).flatMap((s) => s.points.map((point) => point.x - 38 + s.width))))) }));
      const needsLayout = ["autoSpacing", "autoScale", "notationMeter", "measuresPerRow", "minScale"].some((key) => key in patch);
      commitDocument(next, needsLayout && !!next.settings.autoSpacing);
    };
    if (patch.random === false && settings.random && !randomized.error) {
      Alert.alert(ko ? "현재 순서를 저장할까요?" : "Save this order?", ko ? "원본은 유지하고 별도 오선노트로 저장해요." : "Your original stays unchanged. Save a separate notebook.", [
        { text: t.cancel, style: "cancel" },
        { text: ko ? "저장 안 함" : "Don't save", onPress: apply },
        { text: t.save, onPress: () => { const snapshot = { ...performanceNote, id: id("notebook"), title: `${note.title} · ${ko ? "랜덤" : "Random"}`, settings: { ...settings, random: false }, updatedAt: Date.now() };
          void save(snapshot).then((ok) => { if (ok) apply(); else Alert.alert(t.failed); }); } },
      ]); return;
    }
    apply();
  };
  const replacePage = (index: number, next: StaffPage, lastStampId?: string) => setNote((prev) => ({
    ...prev, pages: prev.pages.map((item, i) => i === index ? next : item),
    lastNote: lastStampId ? { pageId: next.id, stampId: lastStampId } : prev.lastNote?.pageId === next.id && !next.stamps?.some((stamp) => stamp.id === prev.lastNote!.stampId) ? undefined : prev.lastNote,
  }));
  const checkpoint = () => {
    undoStack.current = [...undoStack.current.slice(-39), { note: editingNote, pageIndex }];
    redoStack.current = []; spacingMayJoinInput.current = null;
  };
  const layoutError = (e: unknown) => Alert.alert(ko ? "배치를 확인해 주세요" : "Check layout",
    e instanceof Error && e.message === "TUPLET_EXCEEDS_MEASURE"
      ? (ko ? "이 잇단음표의 음악적 길이가 한 마디보다 길어요. 크기를 줄여도 길이는 바뀌지 않아요. 음가나 비율을 수정해 주세요." : "This tuplet exceeds one measure. Visual shrinking cannot change its duration. Edit its values or ratio.")
      : e instanceof Error && e.message === "NOTEBOOK_AMBIGUOUS_SPLIT"
        ? (ko ? "이전 저장본의 분할 음표 연결을 확인할 수 없어 간격을 정리하지 않았어요. 저장된 음표는 그대로 두었어요." : "This older notebook has split notes that cannot be verified. Spacing was not changed and the saved notes were left intact.")
        : e instanceof Error ? e.message : String(e));
  const commitDocument = (next: StaffNotebook, arrange = !!next.settings?.autoSpacing, after?: (next: StaffNotebook) => void, openIds?: string[], joinInput = false) => {
    const commit = (result: StaffNotebook) => {
      if (JSON.stringify(result) === JSON.stringify(editingNote)) { after?.(result); return; }
      if (joinInput && spacingMayJoinInput.current === note && undoStack.current.length) spacingMayJoinInput.current = null;
      else checkpoint();
      setNote(result);
      if (result.lastNote) { const pi = result.pages.findIndex((p) => p.id === result.lastNote!.pageId); if (pi >= 0) setPageIndex(pi); }
      after?.(result);
    };
    const run = (candidate: StaffNotebook, opts: Parameters<typeof layoutNotebookMusic>[1] = {}) => {
      try {
        const currentOpen = openIds ?? tupletIds;
        const openGroup = currentOpen && currentOpen.length >= 2 ? { id: "open-edit", stampIds: currentOpen } : undefined;
        const result = arrange ? layoutNotebookMusic(candidate, { openGroup, ...opts }) : { note: candidate, reason: "changed" as const };
        if (result.reason !== "crowded") { commit(result.note); return; }
        setDecision({ title: ko ? "한 줄에 객체가 많아요" : "This row is crowded", message: ko ? "음악적 길이는 유지하면서 배치 방법을 선택해 주세요." : "Choose a layout without changing musical durations.", options: [
          { label: ko ? "현재 줄에 맞추기·추가 축소" : "Fit here · shrink further", action: () => {
            const fitted = layoutNotebookMusic(candidate, { openGroup, allowCrowded: true });
            if (fitted.requiredScale < .2) { Alert.alert(ko ? "읽을 수 있는 크기를 넘어요" : "Too small to read", ko ? "다음 줄로 넘기거나 기보 내용을 조정해 주세요." : "Move overflow to the next row or edit the notation."); return; }
            commit(fitted.note);
          } },
          { label: ko ? "넘치는 부분 다음 줄로" : "Move overflow to next row", action: () => {
            const spilled = layoutNotebookMusic(candidate, { openGroup, spillVisual: true });
            if (spilled.reason === "crowded") { Alert.alert(ko ? "한 마디 안의 간격이 부족해요" : "A single bar is crowded", ko ? "잇단음표는 마디 경계에서 나눌 수 없어요. 더 축소하거나 기보 내용을 수정해 주세요." : "A tuplet cannot cross its bar. Shrink further or edit the notation."); return; }
            commit(spilled.note);
          } },
        ] });
      } catch (e) { layoutError(e); }
    };
    try { run(prepareNotebookMeasureEdit(editingNote, next)); } catch (e) { layoutError(e); }
  };
  const pageDocument = (index: number, next: StaffPage, lastId?: string): StaffNotebook => ({
    ...editingNote, pages: editingNote.pages.map((p, i) => i === index ? next : p),
    lastNote: lastId ? { pageId: next.id, stampId: lastId } : editingNote.lastNote && !editingNote.pages.some((p, i) => (i === index ? next : p).stamps?.some((s) => s.id === editingNote.lastNote!.stampId)) ? undefined : editingNote.lastNote,
  });
  const chooseBarToDelete = (ordinal: number) => {
    stopBarHold();
    selectionGesture.current = null; sectionGesture.current = null; editSnapshot.current = null;
    setSelectionBox(null); setDragDraft(null); setEraseDraft(null);
    const regions = inputSections[pageIndex];
    const sides = [regions[ordinal - 1], regions[ordinal]];
    setDecision({
      title: ko ? "어느 마디를 지울까요?" : "Which measure should be deleted?",
      message: ko ? "고른 마디의 음표·기호·필기가 지워져요. 경계를 걸친 붙임줄 음표는 한 음표로 처리해요. 실행 취소로 복원할 수 있어요." : "The chosen measure’s notation and handwriting are deleted. A split tied note is treated as one note. You can undo this.",
      options: sides.flatMap((region, i) => !region ? [] : [{
        label: i === 0 ? (ko ? "앞 마디 삭제" : "Delete preceding measure") : (ko ? "뒤 마디 삭제" : "Delete following measure"),
        action: () => {
          const result = deleteNotebookBar(page, settings, region);
          const apply = () => commitDocument(pageDocument(pageIndex, result.page), false, () => {
            setSelection(emptySelection()); setDragDraft(null);
          });
          if (!result.crossesInk) { apply(); return; }
          setDecision({
            title: ko ? "마디선을 가로지르는 필기가 있어요" : "Handwriting crosses this barline",
            message: ko ? "선택한 마디 안의 필기만 지우고 나머지 필기는 남겨요." : "Only the parts inside the selected measure are removed. The rest stays.",
            options: [{ label: ko ? "이 마디 삭제" : "Delete this measure", action: apply }],
          });
        },
      }]),
    });
  };
  const boundaryOrdinal = (stamp: StaffStamp) => inputSections[pageIndex].findIndex((r) =>
    r.row === rowAt(stamp.y, page.staffCount ?? 7) && Math.abs(r.left - stamp.x) <= 1);
  const closeSticking = () => setSticking(null);
  const focusPercussion = (target: typeof percussionItem | undefined) => {
    if (target && target.pageIndex !== pageIndex) { setPageIndex(target.pageIndex); setOffset({ x: 0, y: 0 }); }
    setSticking({ target: target ? { id: target.id, part: target.part } : null });
  };
  const startSticking = () => {
    noteHold.cancel();
    if (settings.random) {
      notify(ko ? "무작위 재생을 끈 뒤 연주법을 편집해 주세요." : "Turn off random play before editing sticking.");
      return;
    }
    playback.stop(); flam.close(); setDragDraft(null); setObjectEditor(false); setFrontDock("tools");
    const order = notebookPercussionOrder(editingNote);
    const selected = new Set((page.stamps ?? []).filter((s) => selection.stampIds.includes(s.id)).map(notebookSourceId));
    const aimed = currentKeyboardCursor?.id;
    const clicked = percussionFocus.current;
    const selectedNote = (aimed && order.find((p) => p.id === aimed && p.part === "note"))
      || (clicked && selected.has(clicked.id) && order.find((p) => samePercussionTarget(p, clicked)))
      || order.find((p) => p.part === "note" && selected.has(p.id));
    focusPercussion(selectedNote || order.find((p) => p.pageIndex === pageIndex) || order[0]);
  };
  const stepSticking = (delta: number) => focusPercussion(percussionOrder[percussionIndex + delta]);
  const commitPercussion = (stampId: string, update: (stamp: StaffStamp) => StaffStamp, after: () => void) => {
    const index = editingNote.pages.findIndex((p) => p.stamps?.some((s) => s.id === stampId && !s.split?.index));
    if (index < 0) return;
    const owner = editingNote.pages[index];
    commitDocument(pageDocument(index, { ...owner, stamps: owner.stamps?.map((s) => s.id === stampId ? update(s) : s) }), false, () => {
      setPageIndex(pageIndex); after();
    });
  };
  const saveFlam = (value?: NotebookFlam) => {
    if (flam.draft) commitPercussion(flam.draft.id, (s) => ({ ...s, flam: value }), flam.close);
  };
  const saveSticking = (value: NotebookSticking, advance: boolean) => {
    if (percussionItem) commitPercussion(percussionItem.id, (s) => updateSticking(s, percussionItem.part, value), () => {
      if (advance) stepSticking(1);
    });
  };
  const undo = () => {
    playback.stop();
    const previous = undoStack.current.at(-1);
    if (!previous) return;
    redoStack.current = [...redoStack.current, { note, pageIndex }];
    undoStack.current = undoStack.current.slice(0, -1);
    spacingMayJoinInput.current = null;
    resetTransient(); setNote(previous.note); setPageIndex(previous.pageIndex);
    if (sticking) {
      const item = sticking.target && notebookPercussionOrder(previous.note).find((p) => samePercussionTarget(p, sticking.target!));
      setSticking({ target: item || null });
      if (item) setPageIndex(item.pageIndex);
    }
  };
  const redo = () => {
    playback.stop();
    const next = redoStack.current.at(-1);
    if (!next) return;
    undoStack.current = [...undoStack.current, { note, pageIndex }];
    redoStack.current = redoStack.current.slice(0, -1);
    resetTransient(); setNote(next.note); setPageIndex(next.pageIndex);
    if (sticking) {
      const item = sticking.target && notebookPercussionOrder(next.note).find((p) => samePercussionTarget(p, sticking.target!));
      setSticking({ target: item || null });
      if (item) setPageIndex(item.pageIndex);
    }
  };
  const openPanel = (next: "menu" | "settings") => {
    noteHold.cancel();
    flam.close(); closeSticking();
    toolsKeyboard.current?.dismissHistory();
    setPanel((old) => old === next ? null : next);
  };
  useEffect(() => {
    if ((!flam.draft && !percussionOpen && !noteHold.state) || Platform.OS === "web") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      noteHold.cancel(); flam.close(); setSticking(null); return true;
    });
    return () => sub.remove();
  }, [flam.draft?.id, flam.close, percussionOpen, noteHold.state, noteHold.cancel]);
  const requestExit = (next: () => void) => {
    noteHold.cancel();
      const changed = savedSnapshot.current !== JSON.stringify(note);
      const continueExit = () => { playback.stop(); next(); };
      if (!changed) { continueExit(); return; }
      Alert.alert(t.fresh, t.confirm, [
        { text: t.cancel, style: "cancel" },
        { text: t.discard, style: "destructive", onPress: () => { draft.close(); continueExit(); } },
        { text: t.save, onPress: () => { void save(editingNote).then((ok) => { if (ok) { savedSnapshot.current = JSON.stringify(editingNote); draft.close(); continueExit(); } }); } },
      ]);
  };
  useEffect(() => {
    if (!active || !onRegisterExit) return;
    onRegisterExit(requestExit);
    return () => onRegisterExit(null);
  }, [onRegisterExit, active, note, editingNote, playback.stop, save, t]);
  const closePanel = useCallback(() => {
    setPanel(null);
    if (Platform.OS === "web") requestAnimationFrame(() => rightToggleRef.current?.focus?.());
  }, []);
  useEffect(() => {
    if (!panel || Platform.OS === "web") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { closePanel(); return true; });
    return () => sub.remove();
  }, [panel, closePanel]);
  useEffect(() => { if (!active) { playback.stop(); resetTransient(); setPanel(null); setToolPopup(null); setKeyboardDialog(null); setRudimentOpen(false); setSymbolRequest(undefined); } }, [active, playback.stop]);
  useEffect(() => { noteHold.cancel(); }, [windowSize.width, windowSize.height, displayScale, pageIndex, tool, noteHold.cancel]);
  useEffect(() => {
    let alive = true;
    setPatternLoading(true); setPatternError("");
    void loadPracticeBook().then((entries) => { if (alive) setPatterns(entries); })
      .catch(() => { if (alive) setPatternError(t.error); })
      .finally(() => { if (alive) setPatternLoading(false); });
    return () => { alive = false; };
  }, [t.error]);
  useEffect(() => {
    if (!playback.running || !settings.follow || !playback.position) return;
    const regions = notebookMeasureRegions(visiblePage, settings).filter((r) => r.row === playback.position.row);
    const r = regions[Math.min(regions.length - 1, playback.measure)];
    const point = { x: r ? (r.left + r.right) / 2 : 38, y: playback.position.row * ROW_HEIGHT + 102 };
    const y = trackingProjection ? trackingProjection.forward(point).y : point.y;
    const ratio = paperScale * viewPolicy.zoom * (trackingProjection ? portraitBoost : visiblePage.layoutScale ?? 1);
    paperScroll.current?.scrollTo({ y: y * ratio, animated: false });
  }, [playback.running, playback.position, playback.measure, settings, paperScale, visiblePage, viewPolicy.zoom, portraitBoost, trackingProjection]);
  const confirmReplace = (action: () => void) => {
    // 출제한 문제는 빠르기 같은 설정만 바꿨다면 묻지 않고 다음 문제로 넘어간다.
    const paper = (value: StaffNotebook) => JSON.stringify(isRudimentNotebook(value) ? [value.id, value.title, value.pages] : value);
    const changed = savedSnapshot.current !== JSON.stringify(note) && (!savedSnapshot.current || paper(JSON.parse(savedSnapshot.current)) !== paper(JSON.parse(JSON.stringify(note))));
    const replace = () => { playback.stop(); resetTransient(); setOffset({ x: 0, y: 0 }); action(); };
    if (!changed) { replace(); return; }
    Alert.alert(t.fresh, t.confirm, [
      { text: t.cancel, style: "cancel" },
      { text: t.discard, style: "destructive", onPress: replace },
      { text: t.save, onPress: () => { void save(editingNote).then((ok) => { if (ok) replace(); }); } },
    ]);
  };
  const makeFreshNotebook = (afterCreate?: () => void) => confirmReplace(() => {
    const next = withDefaults(create(ko ? "제목 없는 노트" : "Untitled notebook"));
    setNote(next);
    savedSnapshot.current = JSON.stringify(next);
    setPageIndex(0);
    undoStack.current = [];
    redoStack.current = [];
    afterCreate?.();
  });
  const fresh = () => makeFreshNotebook();
  const freshFromLibrary = () => makeFreshNotebook(() => setPanel(null));
  const loadSavedNotebook = (saved: StaffNotebook, closeLibrary = false) => confirmReplace(() => {
    const loaded = withDefaults(saved);
    savedSnapshot.current = JSON.stringify(loaded);
    setNote(loaded);
    setPageIndex(0);
    undoStack.current = [];
    redoStack.current = [];
    if (closeLibrary) closePanel();
  });
  const openRudiments = () => {
    closePanel();
    playback.stop(); resetTransient();
    // 문제에서 다시 열면 지금 쓰던 빠르기와 재생 설정을 이어받는다.
    if (isRudimentNotebook(note)) {
      rudimentOptions.current = { ...rudimentOptions.current, bpm: Math.min(RUDIMENT_BPM.max, Math.max(RUDIMENT_BPM.min, settings.bpm)) };
      rudimentPlay.current = { exerciseSound: settings.exerciseSound !== false, countIn: !!settings.countIn, follow: settings.follow };
    }
    rudimentOptions.current = { ...rudimentOptions.current, seed: randomRudimentSeed() };
    setRudimentOpen(true);
  };
  const changeTitle = (title: string) => {
    const chordQuiz = !!onChordQuiz && isChordEasterEggTitle(title);
    if (!chordQuiz && !isRudimentEasterEggTitle(title)) { setNote((previous) => ({ ...previous, title })); return; }
    // 여는 단어는 제목으로 남기지 않고, 고치기 전 제목으로 되돌린다.
    setNote((previous) => ({ ...previous, title: titleBeforeEdit.current ?? previous.title }));
    if (chordQuiz) { playback.stop(); closePanel(); onChordQuiz(); } else openRudiments();
  };
  const rememberTitle = () => { titleBeforeEdit.current = note.title; };
  const openExercise = (make: () => StaffNotebook) => {
    setRudimentOpen(false);
    confirmReplace(() => {
      const next = withDefaults(make());
      setNote(next);
      savedSnapshot.current = JSON.stringify(next);
      setPageIndex(0);
      undoStack.current = [];
      redoStack.current = [];
    });
  };
  const withPlay = (made: StaffNotebook, play: RudimentPlay): StaffNotebook => {
    rudimentPlay.current = play;
    return { ...made, settings: { ...made.settings!, ...play } };
  };
  const createRudiments = (options: RudimentOptions, play: RudimentPlay) => {
    rudimentOptions.current = options;
    rudimentCustom.current = false;
    openExercise(() => withPlay(rudimentNotebook(options, `${ko ? "랜덤 루디먼트" : "Random rudiments"} ${options.seed}`), play));
  };
  const createSourceMix = (mix: RudimentSource[], options: SourceMixOptions, play: RudimentPlay) => {
    rudimentOptions.current = { ...rudimentOptions.current, seed: options.seed, bpm: options.bpm, measures: options.measures };
    rudimentCustom.current = true;
    openExercise(() => withPlay(sourceMixNotebook(mix, options, `${ko ? "내 소스 섞기" : "My source mix"} ${options.seed}`), play));
  };
  const deleteSavedNotebook = (saved: StaffNotebook) => Alert.alert(
    t.notes,
    ko ? "이 노트를 삭제할까요?" : "Delete this notebook?",
    [
      { text: t.cancel, style: "cancel" },
      { text: ko ? "삭제" : "Delete", style: "destructive", onPress: () => void remove(saved.id) },
    ],
  );
  const clearPage = () => {
    if (playback.running || playback.preparing || settings.random) {
      playback.stop();
      if (settings.random) updateSettings({ random: false });
      return;
    }
    resetTransient();
    const cleared = clearNotebookPage(page, handwriting);
    if (cleared === page) {
      notify(handwriting ? (ko ? "이 페이지에 지울 필기가 없어요." : "No handwriting on this page.") : (ko ? "이 페이지에 지울 내용이 없어요." : "This page is already empty."));
      return;
    }
    // No spacing pass: music on later pages must not flow into the emptied one.
    commitDocument(pageDocument(pageIndex, cleared), false, () => {
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      notify(handwriting ? (ko ? "이 페이지의 필기를 모두 지웠어요. 실행 취소로 되돌릴 수 있어요." : "Handwriting cleared. Undo brings it back.")
        : (ko ? "이 페이지를 전부 지웠어요. 실행 취소로 되돌릴 수 있어요." : "Page cleared. Undo brings it back."));
    });
  };
  const addPage = () => { playback.stop(); checkpoint(); resetTransient(); const pages = [...editingNote.pages, { id: id("page"), strokes: [], staffCount: settings.rowsPerPage ?? 7, stamps: [] }]; setNote((prev) => ({ ...prev, pages })); setPageIndex(pages.length - 1); };
  const setRows = (count: number) => {
    if (!Number.isInteger(count) || count < 1 || count > 200) return;
    try {
      const next = paginateNotebook(editingNote, count, () => id("page"));
      playback.stop(); checkpoint(); resetTransient(); setNote(next); setPageIndex(0); setOffset({ x: 0, y: 0 });
    } catch (e) { Alert.alert(ko ? "줄 수를 변경하지 않았어요" : "Page layout unchanged", e instanceof Error ? e.message : String(e)); }
  };
  const saveNow = async () => {
    const ok = await save(editingNote);
    if (ok) {
      savedSnapshot.current = JSON.stringify(editingNote);
      setNote((previous) => previous === note ? editingNote : previous);
      draft.sync();
    }
    Alert.alert(ok ? t.saved : t.failed);
  };
  const loadPattern = (entry: PracticeEntry) => {
    if (entry.mode && entry.mode !== "beat" && entry.mode !== "bar") return;
    playback.stop();
    updateSettings({ source: entry, bpm: entry.bpm });
  };
  const togglePlayback = async (requestedMode?: "once" | "repeat" | "reshuffle") => {
    try {
      if (playback.running || playback.preparing) playback.stop();
      else if (tupletIds !== null || dragDraft) Alert.alert(ko ? "편집을 먼저 마쳐 주세요" : "Finish or cancel the pending edit first");
      else {
        const mode = requestedMode ?? settings.playbackMode ?? "once";
        const random = settings.random || mode === "reshuffle";
        const seed = settings.randomSeed ?? 1;
        const base = { ...editingNote, settings: { ...settings, random, randomSeed: seed, playbackMode: mode } };
        const makeOrder = (randomSeed: number) => randomizeNotebook({
          ...editingNote,
          settings: { ...settings, random: true, randomSeed, playbackMode: mode },
        });
        const first = random ? makeOrder(seed) : base;
        if (random && randomized.error && settings.random) {
          const message = randomized.error === "RANDOM_CONSECUTIVE_UNAVAILABLE"
            ? (ko ? "연속 중복을 끄려면 선택한 중복 수를 줄이거나 연속 중복을 허용해 주세요." : "Reduce extra groups or allow consecutive repeats.")
            : randomized.error;
          Alert.alert(t.playbackError, message); return;
        }
        setNote((previous) => ({ ...previous, settings: { ...previous.settings!, random, playbackMode: mode } }));
        let nextSeed = seed + 1;
        resetTransient();
        await playback.start(first, {
          mode,
          ...(mode === "reshuffle" ? { onNextCycle: () => makeOrder(nextSeed++) } : {}),
        });
      }
    } catch (error) {
      const message = error instanceof Error && error.message === "RANDOM_CONSECUTIVE_UNAVAILABLE"
        ? (ko ? "연속 중복을 끄려면 선택한 중복 수를 줄이거나 연속 중복을 허용해 주세요." : "Reduce extra groups or allow consecutive repeats.")
        : undefined;
      Alert.alert(t.playbackError, message);
    }
  };
  const onPaperTouch = (screen: StaffPoint, phase: "start" | "move" | "end" | "cancel") => {
    if (phase === "start" && (playback.running || playback.preparing || settings.random)) {
      playback.stop();
      if (settings.random) { updateSettings({ random: false }); return; }
      return;
    }
    if (phase === "cancel") {
      noteHold.cancel();
      photoResize.current = null; setPhotoResizeDraft(null);
      stopBarHold();
      flam.close();
      drawingRef.current = []; setDrawing([]); selectionGesture.current = null; setSelectionBox(null); panStart.current = null;
      eraseGesture.current = null; setEraseDraft(null);
      sectionGesture.current = null;
      if (editSnapshot.current) { setSelection(editSnapshot.current.selection); setDragDraft(editSnapshot.current.draft); }
      editSnapshot.current = null; return;
    }
    if (toolPopup || panel || decision || objectEditor) return;
    const holdPoint = { x: screen.x - paperScrollOffset.current.x,
      y: screen.y + PAPER_TOP - paperScrollOffset.current.y };
    if (phase !== "start" && noteHold.moveOrEnd(holdPoint, phase === "end")) return;
    if (noteHold.state) return;
    if (phase === "end" || phase === "move" && barHold.current &&
      Math.hypot(screen.x - barHold.current.start.x, screen.y - barHold.current.start.y) > 8) stopBarHold();
    if (phase === "start") { editSnapshot.current = { selection, draft: dragDraft }; sectionGesture.current = null; setKeyboardCursor(null); toolsKeyboard.current?.dismissHistory(); }
    const zoom = playback.running && settings.follow ? settings.playbackZoom : displayScale;
    const layoutScale = inputProjection ? portraitBoost : page.layoutScale ?? 1;
    let doc = screenToPaper({ x: screen.x / paperScale, y: screen.y / paperScale }, offset, zoom);
    doc.x /= layoutScale; doc.y /= layoutScale;
    const displayed = inputProjection?.page ?? page;
    if (phase === "start" && tool === "select" && !dragDraft && selection.stampIds.length === 1 && !selection.strokeIds.length) {
      const photo = displayed.stamps?.find((s) => s.id === selection.stampIds[0] && s.glyph === "photo");
      const source = photo && page.stamps?.find((s) => s.id === photo.id);
      const bounds = photo && notebookPhotoBounds(photo);
      // Keep a small photo's centre available for moving, not handle resizing.
      const tolerance = Math.min(18 / Math.max(.01, paperScale * zoom * layoutScale),
        bounds ? Math.min(bounds.width, bounds.height) * .35 : 0);
      const handle = photo && notebookPhotoHandles(photo).map((h) => ({ ...h, distance: Math.hypot(h.x - doc.x, h.y - doc.y) }))
        .filter((h) => h.distance <= tolerance).sort((a, b) => a.distance - b.distance)[0];
      if (photo && source && handle) {
        stopBarHold(); flam.close(); selectionGesture.current = null;
        photoResize.current = { base: page, source, displayed: photo, start: doc, handle: handle.handle,
          inverse: inputProjection?.inverse ?? ((point) => point) };
        return;
      }
    }
    if (photoResize.current && (phase === "move" || phase === "end")) {
      const drag = photoResize.current;
      const resized = resizeNotebookPhoto(drag.displayed, drag.handle, { x: doc.x - drag.start.x, y: doc.y - drag.start.y });
      const center = drag.inverse(resized);
      const stamp = { ...drag.source, x: center.x, y: center.y, size: drag.source.size * resized.size / drag.displayed.size };
      const bounds = notebookPhotoBounds(stamp);
      const paperWidth = naturalPaperWidth(drag.base), paperHeight = (drag.base.staffCount ?? 7) * ROW_HEIGHT;
      if (bounds.width <= paperWidth && bounds.height <= paperHeight) {
        stamp.x = Math.max(bounds.width / 2, Math.min(paperWidth - bounds.width / 2, stamp.x));
        stamp.y = Math.max(bounds.height / 2, Math.min(paperHeight - bounds.height / 2, stamp.y));
      } else {
        if (phase === "end") {
          if (photoResizeDraft) commitDocument(pageDocument(pageIndex, photoResizeDraft), false);
          photoResize.current = null; setPhotoResizeDraft(null); editSnapshot.current = null;
        }
        return;
      }
      const next = { ...drag.base, stamps: drag.base.stamps?.map((s) => s.id === stamp.id ? stamp : s) };
      if (phase === "end") {
        if (stamp.x !== drag.source.x || stamp.y !== drag.source.y || stamp.size !== drag.source.size)
          commitDocument(pageDocument(pageIndex, next), false);
        photoResize.current = null; setPhotoResizeDraft(null); editSnapshot.current = null;
      } else setPhotoResizeDraft(next);
      return;
    }
    const isPercussionTap = (s: StaffStamp) => !s.generated && isNotebookNote(s.glyph);
    const hitPercussion = () => {
      const width = naturalPaperWidth(displayed);
      return (displayed.stamps ?? []).filter(isPercussionTap).flatMap((stamp) => {
        const parent = notebookSourceId(stamp);
        const main = { id: parent, part: "note" as const, d: Math.hypot(doc.x - stamp.x, doc.y - stamp.y) };
        const value = flam.draft?.id === stamp.id ? flam.draft.flam : stamp.flam;
        const points = value ? flamPositions(stamp, value, width) : [];
        return [main, ...points.map(point => ({ id: parent, part: "flam" as const, d: Math.hypot(doc.x - point.x, doc.y - point.y) }))];
      }).filter((hit) => hit.d <= Math.max(12, 12 / (paperScale * zoom * layoutScale))).sort((a, b) => a.d - b.d)[0];
    };
    if (sticking) {
      if (phase === "end") {
        const hit = hitPercussion();
        const target = hit && percussionOrder.find((item) => samePercussionTarget(hit, item));
        if (target) focusPercussion(target);
      }
      return;
    }
    if (phase !== "start" && flam.moveOrEnd(screen, phase === "end")) return;
    if (flam.draft && phase !== "start") return;
    if (phase === "start" && tool === "select" && !dragDraft && !settings.random) {
      const hit = hitPercussion();
      percussionFocus.current = hit ?? null;
      const source = hit && editingNote.pages.flatMap(p => p.stamps ?? []).find((s) => s.id === hit.id && !s.split?.index);
      if (source && displayed.stamps?.some((s) => notebookSourceId(s) === source.id) && (!flam.draft || flam.draft.id === source.id)) {
        const onHold = () => {
            selectionGesture.current = null; sectionGesture.current = null; editSnapshot.current = null;
            setSelectionBox(null); setDragDraft(null); setSelection({ stampIds: [source.id], strokeIds: [] }); setFrontDock("tools");
        };
        if (hit.part === "note" && !flam.draft) {
          noteHold.begin(source, holdPoint, viewport.width, viewport.height,
            26 / (source.size * paperScale * zoom * layoutScale), onHold);
        } else flam.begin(screen, 26 / (source.size * paperScale * zoom * layoutScale),
          { id: source.id, flam: flam.draft?.flam ?? source.flam ?? defaultFlam }, hit.part === "flam", onHold, !!flam.draft);
      }
      if (flam.draft) return;
      if (!hit) {
        const regions = inputProjection?.regions ?? inputSections[pageIndex];
        const tolerance = Math.max(8, 9 / (paperScale * zoom * layoutScale));
        const row = rowAt(doc.y, displayed.staffCount ?? 7);
        const y = doc.y - row * ROW_HEIGHT;
        if (y >= STAFF_TOP - 10 && y <= STAFF_TOP + 4 * STAFF_GAP + 10) {
          const lines = regions.flatMap((r, i) => r.row === row ? [
            { x: r.left, ordinal: i },
            ...(regions[i + 1]?.row !== row ? [{ x: r.right, ordinal: i + 1 }] : []),
          ] : []);
          const line = lines.sort((a, b) => Math.abs(a.x - doc.x) - Math.abs(b.x - doc.x))[0];
          if (line && Math.abs(line.x - doc.x) <= tolerance) {
            barHold.current = { start: screen, timer: setTimeout(() => chooseBarToDelete(line.ordinal), 500) };
          }
        }
      }
    }
    if (inputProjection) {
      const sectionHit = (tool === "select" && phase === "start" || tool === "erase" && !handwriting) ? (inputProjection.page.stamps ?? [])
        .filter((s) => s.sectionStart && Math.abs(doc.x - s.x) < Math.max(10, s.size * .55) && Math.abs(doc.y - s.y) < 34)
        .sort((a, b) => Math.abs(doc.x - a.x) - Math.abs(doc.x - b.x))[0] : undefined;
      const source = sectionHit && page.stamps?.find((s) => s.id === sectionHit.id);
      if (source && sectionHit && tool === "select" && !dragDraft &&
        (mode === "notes" || selectionUnit === "object")) {
        const start = doc;
        sectionGesture.current = { id: source.id, screenStart: screen, target: (p) => inputProjection.sectionDrag(source, sectionHit, start, p) };
      }
      doc = sectionGesture.current ? sectionGesture.current.target(doc)
        : tool === "erase" && source ? source : inputProjection.inverse(doc);
    }
    if (tool === "pen" || tool === "erase") {
      doc.x = Math.max(0, Math.min(naturalPaperWidth(page), doc.x));
      doc.y = Math.max(0, Math.min((page.staffCount ?? 7) * ROW_HEIGHT - 1, doc.y));
    }
    if (dragDraft?.paste) {
      const bounds = selectionBounds(dragDraft.base, dragDraft.selection)!;
      setDragDraft({ ...dragDraft, delta: selectionDelta(dragDraft.base, dragDraft.selection, { x: doc.x - bounds.x - bounds.width / 2, y: doc.y - bounds.y - bounds.height / 2 }, settings.snap),
        awaiting: phase === "end", point: screen });
      return;
    }
    if (dragDraft?.awaiting) return;
    if (tool === "erase") {
      if (phase === "start") eraseGesture.current = { base: page, points: [] };
      const gesture = eraseGesture.current;
      if (!gesture) return;
      gesture.points.push(doc);
      const next = eraseNotebookGesture(gesture.base, gesture.points, eraserMode, 22, settings, handwriting);
      if (phase === "end") {
        if (next !== gesture.base) {
          const boundary = gesture.base.stamps?.find((s) => isManualBar(s) && !next.stamps?.some((v) => v.id === s.id));
          const apply = () => commitDocument(pageDocument(pageIndex, next), !handwriting && !!settings.autoSpacing);
          const ordinal = boundary ? boundaryOrdinal(boundary) : -1;
          if (ordinal >= 0) chooseBarToDelete(ordinal);
          else apply();
        }
        eraseGesture.current = null; setEraseDraft(null); editSnapshot.current = null;
      } else setEraseDraft(next);
      return;
    }
    if (phase === "start") {
      if (tool === "move") {
        panStart.current = { point: { x: screen.x - paperScrollOffset.current.x, y: screen.y - paperScrollOffset.current.y } };
        return;
      }
      if (tool === "pen") { drawingRef.current = [doc]; setDrawing([doc]); setSelection(emptySelection()); return; }
      if (tool === "select") {
        const hit = sectionGesture.current ? { kind: "stamp" as const, id: sectionGesture.current.id } : hitObject(page, doc);
        if (mode === "select" && selectionUnit === "row" && unitRows && rowAt(doc.y, page.staffCount ?? 7) >= unitRows.first && rowAt(doc.y, page.staffCount ?? 7) <= unitRows.last) {
          selectionGesture.current = { kind: "drag", start: doc, selection, base: page }; return;
        }
        if (mode === "select" && selectionUnit !== "object" && (!hit || !selection.stampIds.includes(hit.id) && !selection.strokeIds.includes(hit.id))) {
          const next = selectNotebookUnits(page, doc, doc, selectionUnit, settings);
          setSelection(next);
          if (selectionUnit === "row") setUnitRows({ first: rowAt(doc.y, page.staffCount ?? 7), last: rowAt(doc.y, page.staffCount ?? 7) });
          selectionGesture.current = { kind: "box", start: doc, selection: next, base: page };
          return;
        }
        if (mode === "notes") {
          const focused = hit?.kind === "stamp" ? page.stamps?.find((stamp) => stamp.id === hit.id) : undefined;
          setSectionTarget({ pageId: page.id, point: focused && isNotebookNote(focused.glyph)
            ? { x: focused.x, y: focused.y } : doc });
          const next = hit?.kind === "stamp" ? includeAttached(page, { stampIds: [hit.id], strokeIds: [] }) : emptySelection();
          setSelection(next);
          if (next.stampIds.length) {
            setSelection(next);
            selectionGesture.current = { kind: "drag", start: doc, selection: next, base: page };
          }
          return;
        }
        const focused = hit?.kind === "stamp" ? page.stamps?.find((stamp) => stamp.id === hit.id) : undefined;
        setSectionTarget(focused && isNotebookNote(focused.glyph)
          ? { pageId: page.id, point: { x: focused.x, y: focused.y } }
          : null);
        if (hit) {
          const key = hit.kind === "stamp" ? "stampIds" : "strokeIds";
          const next = includeAttached(page, selection[key].includes(hit.id) ? selection : { ...selection, [key]: [...selection[key], hit.id] });
          setSelection(next);
          selectionGesture.current = { kind: "drag", start: doc, selection: next, base: page, hitId: hit.id };
        } else {
          selectionGesture.current = { kind: "box", start: doc, selection, base: page };
          setSelectionBox(rectangle(doc, doc));
        }
      }
      return;
    }
    if (phase === "move" && tool === "pen" && drawingRef.current.length) { drawingRef.current = [...drawingRef.current, doc]; setDrawing(drawingRef.current); }
    if (phase === "move" && tool === "move" && panStart.current) {
      const point = { x: screen.x - paperScrollOffset.current.x, y: screen.y - paperScrollOffset.current.y };
      panPaper({ x: point.x - panStart.current.point.x, y: point.y - panStart.current.point.y });
      panStart.current.point = point;
    }
    const gesture = selectionGesture.current;
    if ((phase === "move" || phase === "end") && tool === "select" && gesture) {
      const section = sectionGesture.current;
      const distance = section ? Math.hypot(screen.x - section.screenStart.x, screen.y - section.screenStart.y)
        : Math.hypot(doc.x - gesture.start.x, doc.y - gesture.start.y);
      if (gesture.kind === "box") {
        const box = rectangle(gesture.start, doc);
        const rowRange = { first: Math.min(rowAt(gesture.start.y, page.staffCount ?? 7), rowAt(doc.y, page.staffCount ?? 7)),
          last: Math.max(rowAt(gesture.start.y, page.staffCount ?? 7), rowAt(doc.y, page.staffCount ?? 7)) };
        if (selectionUnit === "row" && mode === "select") {
          setUnitRows(rowRange);
          setSelectionBox({ x: 38, y: rowRange.first * ROW_HEIGHT, width: naturalPaperWidth(page) - 76, height: (rowRange.last - rowRange.first + 1) * ROW_HEIGHT });
        } else setSelectionBox(phase === "end" ? null : box);
        setSelection(selectionUnit !== "object" && mode === "select"
          ? selectNotebookUnits(gesture.base, gesture.start, doc, selectionUnit, settings)
          : distance < 4 ? emptySelection() : selectRectangle(gesture.base, box));
      } else if (distance > 4 && (!section || doc.x !== gesture.start.x || doc.y !== gesture.start.y)) {
        const delta = selectionDelta(gesture.base, gesture.selection, { x: doc.x - gesture.start.x, y: doc.y - gesture.start.y }, settings.snap);
        if (phase === "end" && mode === "notes") {
          finishMove(gesture.base, gesture.selection, delta, false);
        } else {
          setDragDraft({ base: gesture.base, selection: gesture.selection, delta,
            paste: false, awaiting: phase === "end", point: screen });
        }
      } else if (phase === "end") {
        setDragDraft(null);
      }
    }
    if (phase === "end" && tool === "pen" && drawingRef.current.length) {
      const points = [...drawingRef.current, doc];
      if (handwriting) {
        // The writing position, finished rows and spacing belong to the score.
        commitDocument(pageDocument(pageIndex, { ...page, strokes: [...page.strokes,
          { id: id("stroke"), points, width: lineWidth, color: lineColor, layer: "handwriting" }] }), false);
        drawingRef.current = []; setDrawing([]); editSnapshot.current = null;
        return;
      }
      const count = Math.min(200, Math.max(page.staffCount ?? 7, ...points.map((point) => Math.ceil((point.y + 1) / ROW_HEIGHT))));
      const previousRow = page.anchor && rowAt(page.anchor.y, count), nextRow = rowAt(doc.y, count);
      const next = { ...page, staffCount: count, anchor: doc, strokes: [...page.strokes, { id: id("stroke"), points, width: lineWidth, color: lineColor }],
        completedRows: settings.autoSpacing && previousRow !== undefined && previousRow !== nextRow ? [...new Set([...(page.completedRows ?? []), previousRow])] : page.completedRows };
      commitDocument(pageDocument(pageIndex, next), !!settings.autoSpacing);
      drawingRef.current = []; setDrawing([]);
    }
    if (phase === "end") { selectionGesture.current = null; sectionGesture.current = null; panStart.current = null; editSnapshot.current = null; }
  };
  const beginStamp = (choice: { glyph: string; role: "normal" | "ghost" | "strong"; dotted: boolean; pitches?: number[]; finish?: "advance" | "stack" }, fromKeyboard = false) => {
    playback.stop();
    // Stacking applies only while the stacked note is still the one selected right after entry.
    const stackOn = choice.finish && swipeStackTarget.current && selection.stampIds.includes(swipeStackTarget.current) ? swipeStackTarget.current : null;
    swipeStackTarget.current = null;
    const caret = fromKeyboard ? currentKeyboardCursor : null;
    setKeyboardCursor(null);
    setDragDraft(null); setSelection(emptySelection()); setSelectionBox(null);
    if (sectionKind(choice.glyph)) {
      const region = (caret && (inputProjection?.firstMeasureInRow(caret.point) ?? inputSections[pageIndex]?.find((r) => r.row === rowAt(caret.point.y, page.staffCount ?? 7)))) || sectionRegion;
      const mark = placeSectionStamp({ id: id("stamp"), glyph: choice.glyph, size: 26, x: region.left, y: region.row * ROW_HEIGHT,
        sectionStart: true }, region);
      const target = { ...page, anchor: page.anchor ?? placementPoint, stamps: [...(page.stamps ?? []), mark] };
      commitDocument(pageDocument(pageIndex, target), !!settings.autoSpacing, (result) => {
        const targetPage = result.pages.findIndex((p) => p.stamps?.some((s) => s.id === mark.id));
        if (targetPage >= 0) setPageIndex(targetPage);
        setSelection({ stampIds: [mark.id], strokeIds: [] }); setTool("select");
      });
      return;
    }
    const barPoint = /^(barline|bar_line)$/.test(choice.glyph) && (caret?.point ??
      (sectionTarget?.pageId === page.id ? sectionTarget.point : undefined));
    setSectionTarget(null);
    const targetIndex = isAttachedMark(choice.glyph) && note.lastNote ? editingNote.pages.findIndex((p) => p.id === note.lastNote!.pageId) : pageIndex;
    const targetPage = editingNote.pages[targetIndex] ?? page;
    const attached = attachedPosition(targetPage, choice.glyph, note.lastNote?.stampId);
    const selectedPoint = sectionTarget?.pageId === page.id ? sectionTarget.point : undefined;
    const selectedStamp = caret?.id
      ? page.stamps?.find((s) => s.id === caret.id && !s.attachTo && (isNotebookNote(s.glyph) || isNotebookRest(s.glyph)))
      : selectedPoint
        ? page.stamps?.filter((s) => selection.stampIds.includes(s.id) && !s.attachTo && (isNotebookNote(s.glyph) || isNotebookRest(s.glyph)))
          .sort((a, b) => Math.hypot(a.x - selectedPoint.x, a.y - selectedPoint.y) - Math.hypot(b.x - selectedPoint.x, b.y - selectedPoint.y))[0]
        : undefined;
    const placement = resolveNotebookPlacementTarget({ caret, sectionPoint: selectedPoint, selectedStamp });
    const writingTail = !placement.explicit && !caret && !attached && isTupletMember(choice.glyph)
      ? notebookWritingTail(editingNote, pageIndex) : undefined;
    const index = attached && targetIndex >= 0 ? targetIndex : writingTail?.pageIndex ?? pageIndex;
    const destination = attached ? targetPage : editingNote.pages[index] ?? page;
    // Change pages only after the edit commits so undo restores the prior cursor.
    const point = (barPoint || attached?.point) ?? placement.directPoint ??
      stampPosition(destination, { ...settings, snap: isTupletMember(choice.glyph) && settings.snap },
        caret?.point ?? placement.afterStamp ?? writingTail?.stamp);
    const anchor = constrainStaffPoint(destination, point, isTupletMember(choice.glyph) && settings.snap);
    const stamp: StaffStamp = { id: id("stamp"), glyph: choice.glyph, ...anchor, size: 26,
      role: isNotebookNote(choice.glyph) ? choice.role : undefined, dotted: isTupletMember(choice.glyph) ? choice.dotted : undefined, attachTo: attached?.attachTo };
    const nextOpen = tupletIds !== null && isTupletMember(stamp.glyph) ? [...tupletIds, stamp.id] : undefined;
    const stamps = [...(destination.stamps ?? [])];
    const previous = caret?.id ? stamps.find((s) => s.id === caret.id && !s.attachTo)
      : placement.afterStamp ?? (placement.explicit ? undefined : writingTail?.stamp ?? (destination.anchor ? stamps.find((s) => !s.attachTo && Math.abs(s.x - destination.anchor!.x) < 1 && Math.abs(s.y - destination.anchor!.y) < 1)
      : note.lastNote && stamps.find((s) => s.id === note.lastNote!.stampId)));
    let needsSpacing = false;
    const count = destination.staffCount ?? 7;
    const inOpenTuplet = nextOpen !== undefined;
    const stackIndex = stackOn && !attached && !inOpenTuplet && isNotebookNote(stamp.glyph)
      ? stamps.findIndex((s) => s.id === stackOn && !s.attachTo && isNotebookNote(s.glyph) && !s.split &&
        !(destination.tuplets ?? []).some((group) => group.stampIds.includes(s.id))) : -1;
    const chordTarget = stackIndex >= 0 ? stamps[stackIndex] : undefined;
    if (chordTarget) {
      // Same beat as the stacked note: share its x and chord.
      const chordId = chordTarget.chordId ?? id("chord");
      stamps[stackIndex] = { ...chordTarget, chordId };
      stamp.x = chordTarget.x; stamp.y = chordTarget.y; stamp.chordId = chordId;
      anchor.x = stamp.x; anchor.y = stamp.y;
    }
    if (!attached && previous && isMusic(stamp) && !chordTarget) {
      const position = sequentialNotebookPosition(destination, previous, stamp,
        index === pageIndex ? inputProjection?.horizontalScaleAt(previous) : undefined);
      stamp.x = position.x; stamp.y = position.y;
      anchor.x = stamp.x; anchor.y = stamp.y;
      needsSpacing = position.needsLayout;
    }
    if (isNotebookRest(stamp.glyph)) {
      // A rest starts at the staff's neutral position rather than inheriting
      // the previous note's pitch. It can still be moved by the user.
      stamp.y = rowAt(stamp.y, destination.staffCount ?? 7) * ROW_HEIGHT + STAFF_TOP + STAFF_GAP * 2;
    }
    // Swipe entry chooses staff steps; the row still comes from the placement above.
    const extras: StaffStamp[] = [];
    const pitches = !attached && isNotebookNote(stamp.glyph) ? choice.pitches ?? [] : [];
    if (pitches.length) {
      const rowTop = rowAt(stamp.y, count) * ROW_HEIGHT;
      stamp.y = staffStepY(rowTop, STAFF_TOP, STAFF_GAP, pitches[0]);
      if (!inOpenTuplet && pitches.length > 1) {
        stamp.chordId = stamp.chordId ?? id("chord");
        pitches.slice(1).forEach((step) => extras.push({ ...stamp, id: id("stamp"), y: staffStepY(rowTop, STAFF_TOP, STAFF_GAP, step) }));
      }
      anchor.y = stamp.y;
    }
    const apply = () => {
      const parent = attached && stamps.find((s) => s.id === attached.attachTo);
      const nextAnchor = attached ? destination.anchor ?? (parent ? { x: parent.x, y: parent.y } : undefined) : { x: stamp.x, y: stamp.y };
      const updated: StaffPage = { ...destination, anchor: nextAnchor, stamps: [...stamps, stamp, ...extras] };
      const priorRow = destination.anchor && rowAt(destination.anchor.y, destination.staffCount ?? 7), newRow = rowAt(stamp.y, destination.staffCount ?? 7);
      if (!attached && settings.autoSpacing && priorRow !== undefined && priorRow !== newRow) updated.completedRows = [...new Set([...(destination.completedRows ?? []), priorRow])];
      commitDocument(pageDocument(index, updated, isNotebookNote(stamp.glyph) ? stamp.id : undefined), !!settings.autoSpacing || needsSpacing, (result) => {
        if (nextOpen) setTupletIds(nextOpen);
        const p = result.pages.find((p) => p.stamps?.some((s) => s.id === stamp.id)) ?? updated;
        const targetIndex = result.pages.findIndex((p) => p.stamps?.some((s) => s.id === stamp.id));
        if (targetIndex >= 0) { setPageIndex(targetIndex); if (targetIndex !== pageIndex) setOffset({ x: 0, y: 0 }); }
        setSelection(includeAttached(p, { stampIds: [stamp.id], strokeIds: [] })); setTool("select");
        if (choice.finish === "stack" && isNotebookNote(stamp.glyph)) swipeStackTarget.current = stamp.id;
        if (!settings.autoSpacing && isMusic(stamp)) spacingMayJoinInput.current = result;
      }, nextOpen);
    };
    if (isManualBar(stamp)) {
      const split = insertNotebookBarline(destination, settings, { ...stamp, y: rowAt(stamp.y, destination.staffCount ?? 7) * ROW_HEIGHT + STAFF_TOP + 2 * STAFF_GAP });
      if (split.error) {
        notify(split.error === "tuplet" ? (ko ? "잇단음표 묶음 안에는 마디선을 놓을 수 없어요." : "A barline cannot split a tuplet.")
          : (ko ? "기존 경계에서 떨어진 위치에 마디선을 놓아 주세요." : "Place the barline away from an existing boundary."));
        return;
      }
      const explanation = ko ? "현재 마디만 둘로 나눠요. 두 마디 모두 기존 기보 박자를 유지해요." : "This splits only the current measure. Both measures keep the existing time signature.";
      setDecision({ title: ko ? "이 위치에 마디선을 놓을까요?" : "Place a barline here?",
        message: explanation + (split.crossesInk ? (ko ? "\n마디선을 가로지르는 필기는 줄이 바뀌면 화면에서 나뉘어요. 원본 획은 남아요." : "\nHandwriting crossing the barline may be split across rows on-screen. The original stroke is kept.") : ""),
        options: [{ label: ko ? "마디선 놓기" : "Place barline", action: () =>
          commitDocument(pageDocument(index, { ...split.page, anchor }), !!settings.autoSpacing) }] });
    } else apply();
  };
  const changeMode = (next: NotebookMode) => {
    if (next === "settings") { setPanel("settings"); return; }
    resetTransient(); setMode(next); setTool(next === "ink" ? "pen" : "select");
    closePanel();
  };
  const closeTuplet = () => {
    if (tupletIds === null) { setTupletIds([]); return; }
    const ids = tupletIds.filter((id) => page.stamps?.some((s) => s.id === id && isTupletMember(s.glyph)));
    if (ids.length < 2) { Alert.alert(ko ? "음표·쉼표를 두 개 이상 넣어 주세요" : "Add at least two notes or rests"); return; }
    const group = { id: id("tuplet"), stampIds: ids, ratio: standardTupletRatio(ids.length) };
    const capacity = tupletCapacity(pageIndex, page, ids);
    if ((page.stamps ?? []).filter((s) => ids.includes(s.id)).reduce((sum, s) => sum + musicalDuration(restoreNotebookStamp(s), [group]), 0) > capacity + 1e-7) {
      layoutError(new Error("TUPLET_EXCEEDS_MEASURE")); return;
    }
    commitDocument(pageDocument(pageIndex, { ...page, tuplets: [...(page.tuplets ?? []), group] }),
      !!settings.autoSpacing, () => setTupletIds(null), []);
  };
  const autoSpace = () => {
    if (playback.running || playback.preparing || dragDraft || drawingRef.current.length || eraseGesture.current) return;
    commitDocument(editingNote, true, undefined, undefined, true);
  };
  const withInkChoice = (chosen: NotebookSelection, action: (chosen: NotebookSelection) => void, copying = false) => {
    if (!chosen.strokeIds.length) { action(chosen); return; }
    Alert.alert(ko ? "필기가 포함되어 있어요. 같이 옮길까요?" : "Handwriting is included. Include it?",
      copying ? (ko ? "복사·클립보드에도 같은 선택을 적용해요." : "This choice applies to the copied selection.") : undefined, [
      { text: t.cancel, style: "cancel" },
      { text: ko ? "음표·기호만" : "Notation only", onPress: () => action({ ...chosen, strokeIds: [] }) },
      { text: ko ? "같이 포함" : "Include handwriting", onPress: () => action(chosen) },
    ]);
  };
  const finishMove = (base: StaffPage, chosen: NotebookSelection, delta: StaffPoint, copy: boolean, paste = false, boundaryConfirmed = false) => {
    const boundaries = base.stamps?.filter((s) => chosen.stampIds.includes(s.id) && isManualBar(s));
    if (boundaries?.length && !boundaryConfirmed) {
      const crossesInk = boundaries.some((s) => notebookInkCrossesBoundary(base, rowAt(s.y + delta.y, base.staffCount ?? 7), s.x + delta.x));
      const message = ko ? "옮긴 경계를 기준으로 음표의 마디를 다시 계산해요. 음가는 유지돼요." : "Note membership will follow the moved boundary. Written durations stay unchanged.";
      setDecision({ title: ko ? "마디선 위치를 변경해요" : "Move barline",
        message: message + (crossesInk ? (ko ? "\n마디선을 가로지르는 필기는 줄이 바뀌면 화면에서 나뉘어요." : "\nHandwriting crossing the boundary may be split across rows on-screen.") : ""),
        options: [{ label: ko ? "계속" : "Continue", action: () => finishMove(base, chosen, delta, copy, paste, true) }] });
      return;
    }
    withInkChoice(chosen, (picked) => {
      if (mode === "select" && selectionUnit === "row" && unitRows && !copy && !paste) {
        const target = Math.max(0, Math.min((base.staffCount ?? 7) - 1, unitRows.first + Math.round(delta.y / ROW_HEIGHT)));
        const next = reorderNotebookRows(base, unitRows.first, unitRows.last, target, picked.strokeIds.length > 0);
        commitDocument(pageDocument(pageIndex, next), !!settings.autoSpacing, () => { setDragDraft(null); setUnitRows(null); setSelectionBox(null); setSelection(emptySelection()); });
        return;
      }
      const detached = (base.stamps ?? []).filter((s) => picked.stampIds.includes(s.id) && s.attachTo && !picked.stampIds.includes(s.attachTo));
      const source = { ...base, strokes: paste ? base.strokes.filter((s) => !chosen.strokeIds.includes(s.id) || picked.strokeIds.includes(s.id)) : base.strokes,
        stamps: base.stamps?.map((s) => detached.some((d) => d.id === s.id) ? { ...s, attachTo: undefined } : s) };
      const result = transformSelection(source, picked, delta, copy && !paste, () => id("object"), editingNote);
      const anchor = result.page.stamps?.find((s) => result.selection.stampIds.includes(s.id) && isNotebookNote(s.glyph))
        ?? result.page.stamps?.find((s) => result.selection.stampIds.includes(s.id));
      const doCommit = (next: StaffPage, mergedIds?: string[]) => {
        if (settings.autoSpacing && (copy || paste)) next = insertSelectionBeforeFollowing(next, result.selection);
        const at = anchor && next.stamps?.find((s) => s.id === anchor.id);
        commitDocument(pageDocument(pageIndex, { ...next, anchor: at ? { x: at.x, y: at.y } : page.anchor }, at && isNotebookNote(at.glyph) ? notebookSourceId(at) : undefined),
          !!settings.autoSpacing, (committed) => {
            const sources = new Set((next.stamps ?? []).filter((s) => result.selection.stampIds.includes(s.id)).map(notebookSourceId));
            const current = committed.pages.find((p) => p.stamps?.some((s) => anchor && s.id === notebookSourceId(anchor))) ?? committed.pages[pageIndex];
            const section = anchor?.sectionStart && current?.stamps?.find((s) => s.id === anchor.id);
            if (section) setSectionTarget({ pageId: current.id, point: { x: section.x, y: section.y } });
            setSelection({ strokeIds: result.selection.strokeIds, stampIds: (current?.stamps ?? []).filter((s) => sources.has(notebookSourceId(s))).map((s) => s.id) });
            setDragDraft(null);
            if (mergedIds) setMergedNoteIds(mergedIds);
            if (detached.length) notify(ko ? "연결 해제 ↗" : "Attachment released ↗");
          });
      };
      const movedNote = result.page.stamps?.find((s) => result.selection.stampIds.includes(s.id) && isNotebookNote(s.glyph));
      const overlap = movedNote && result.page.stamps?.find((s) => !s.split?.index && !result.selection.stampIds.includes(s.id) && isNotebookNote(s.glyph) &&
        Math.abs(s.x - movedNote.x) < 10 && rowAt(s.y, page.staffCount ?? 7) === rowAt(movedNote.y, page.staffCount ?? 7));
      const pendingGroup = movedNote && result.page.tuplets?.find((g) => !g.stampIds.includes(movedNote.id) && (() => {
        const members = result.page.stamps!.filter((s) => g.stampIds.includes(s.id));
        return members.length && members.every((s) => rowAt(s.y, page.staffCount ?? 7) === rowAt(movedNote.y, page.staffCount ?? 7)) &&
          movedNote.x > Math.min(...members.map((s) => s.x)) && movedNote.x < Math.max(...members.map((s) => s.x));
      })());
      if (pendingGroup && tupletIds === null) {
        Alert.alert(ko ? "잇단음표에 포함할까요?" : "Include in this tuplet?", ko ? "작성을 마친 묶음 안에 놓았어요." : "This position is inside a completed group.", [
          { text: t.cancel, style: "cancel" },
          { text: ko ? "별개 음표로" : "Keep separate", onPress: () => doCommit(result.page) },
          { text: ko ? "포함" : "Include", onPress: () => doCommit({ ...result.page, tuplets: result.page.tuplets?.map((g) => g.id === pendingGroup.id
            ? { ...g, stampIds: [...g.stampIds, movedNote!.id], ratio: standardTupletRatio(g.stampIds.length + 1) } : g) }) },
        ]);
      } else if (overlap && movedNote) {
        const chordId = overlap.chordId ?? id("chord");
        const merged = result.page.stamps?.map((s) => s.id === movedNote.id || s.id === overlap.id
          ? { ...s, chordId, x: overlap.x } : s);
        doCommit({ ...result.page, stamps: merged },
          (merged ?? []).filter((s) => s.chordId === chordId).map(notebookSourceId));
      } else doCommit(result.page);
    }, copy);
  };
  const commitDrag = (copy: boolean) => {
    if (!dragDraft) return;
    finishMove(dragDraft.base, dragDraft.selection, dragDraft.delta, copy, dragDraft.paste);
  };
  const saveClipboard = () => {
    if (!selectionCount(selection)) return;
    withInkChoice(selection, (picked) => {
      const captured = captureSelection(page, picked, editingNote);
      const entry = { id: id("clipboard"), label: `${ko ? "선택 묶음" : "Selection"} ${clipboard.length + 1}`,
        count: (captured.stamps?.length ?? 0) + captured.strokes.length, page: captured };
      setClipboard((previous) => [...previous, entry]);
    }, true);
  };
  const pasteClipboard = (key: string) => {
    const entry = clipboard.find((item) => item.id === key);
    if (!entry) return;
    playback.stop();
    const copied = transformSelection(entry.page, { strokeIds: entry.page.strokes.map((s) => s.id), stampIds: (entry.page.stamps ?? []).map((s) => s.id) }, { x: 0, y: 0 }, true, () => id("object"));
    // transformSelection(copy) retains originals; include only the fresh objects.
    const freshStrokes = copied.page.strokes.filter((s) => copied.selection.strokeIds.includes(s.id));
    const freshStamps = (copied.page.stamps ?? []).filter((s) => copied.selection.stampIds.includes(s.id));
    const base = { ...page, strokes: [...page.strokes, ...freshStrokes], stamps: [...(page.stamps ?? []), ...freshStamps],
      tuplets: [...(page.tuplets ?? []), ...(copied.page.tuplets ?? []).filter((t) => t.stampIds.every((id) => copied.selection.stampIds.includes(id)))] };
    const anchor = stampPosition(page, settings);
    setSelection(copied.selection); setDragDraft({ base, selection: copied.selection, delta: selectionDelta(base, copied.selection, anchor, settings.snap), paste: true, awaiting: true, point: { x: 40, y: 70 } });
    setTool("select");
  };
  const deleteSelection = () => {
    const boundary = page.stamps?.find((s) => selection.stampIds.includes(s.id) && isManualBar(s));
    const apply = () => { playback.stop(); commitDocument(pageDocument(pageIndex, removeSelection(page, selection)), !!settings.autoSpacing, () => { setSelection(emptySelection()); setDragDraft(null); }); };
    const ordinal = boundary ? boundaryOrdinal(boundary) : -1;
    if (ordinal >= 0) chooseBarToDelete(ordinal);
    else apply();
  };
  const resizeSelection = (factor: number) => {
    const bounds = selectionBounds(page, selection); if (!bounds) return;
    const origin = { x: bounds.x, y: bounds.y };
    const transform = (p: StaffPoint) => ({ x: origin.x + (p.x - origin.x) * factor, y: origin.y + (p.y - origin.y) * factor });
    const next = { ...page, strokes: page.strokes.map((s) => selection.strokeIds.includes(s.id) ? { ...s, width: s.width * factor, points: s.points.map(transform) } : s),
      stamps: page.stamps?.map((s) => selection.stampIds.includes(s.id) ? { ...s, ...transform(s), size: Math.max(4, Math.min(s.glyph === "photo" ? 1800 : 120, s.size * factor)) } : s) };
    const nextBounds = selectionBounds(next, selection)!;
    if (nextBounds.x + nextBounds.width > 900 || nextBounds.y + nextBounds.height > (page.staffCount ?? 7) * ROW_HEIGHT) return;
    commitDocument(pageDocument(pageIndex, next), !!settings.autoSpacing);
  };
  const selectedGroup = page.tuplets?.find((g) => g.stampIds.some((id) => selection.stampIds.includes(id)));
  const editObject = (stampId: string, patch: Partial<StaffStamp>, remove = false) => {
    const ownerIndex = editingNote.pages.findIndex((p) => p.stamps?.some((s) => s.id === stampId));
    const owner = editingNote.pages[ownerIndex];
    if (!owner) return;
    const next = remove ? removeSelection(owner, { stampIds: [stampId], strokeIds: [] }, false)
      : { ...owner, stamps: owner.stamps?.map((s) => {
        if (s.id !== stampId) return s;
        const original = restoreNotebookStamp(s);
        const edited = { ...original, ...patch, durationBeats: "glyph" in patch || "dotted" in patch ? undefined : original.durationBeats, generated: false };
        if (!s.split) return edited;
        return { ...s, role: edited.role, tremolo: edited.tremolo, flam: s.split.index ? undefined : edited.flam, split: { ...s.split, original: { ...s.split.original,
          glyph: edited.glyph, dotted: edited.dotted, durationBeats: edited.durationBeats } } };
      }) };
    const group = next.tuplets?.find((g) => g.id === selectedGroup?.id || g.stampIds.includes(stampId));
    if (group && next.stamps!.filter((s) => group.stampIds.includes(s.id)).reduce((sum, s) => sum + musicalDuration(s, [group]), 0) > tupletCapacity(ownerIndex, next, group.stampIds) + 1e-7) {
      layoutError(new Error("TUPLET_EXCEEDS_MEASURE")); return;
    }
    commitDocument(pageDocument(ownerIndex, next), !!settings.autoSpacing, (committed) => {
      const selected = new Set(selectedNotebookStamps(page, selection).filter((s) => !remove || s.id !== stampId).map((s) => s.id));
      setSelection((s) => ({ ...s, stampIds: committed.pages.flatMap((p) => p.stamps ?? []).filter((s) => selected.has(notebookSourceId(s))).map((s) => s.id) }));
    });
  };
  function tupletCapacity(pi: number, source: StaffPage, ids: string[]) {
    const first = source.stamps?.filter((s) => ids.includes(s.id)).sort((a, b) => rowAt(a.y, source.staffCount ?? 7) - rowAt(b.y, source.staffCount ?? 7) || a.x - b.x)[0];
    return first && inputSections[pi] ? meterLength(measureAtPoint(inputSections[pi], first, source.staffCount ?? 7).meter) : measureDuration(settings);
  }
  const editRatio = (actual: number, normal: number) => {
    if (!selectedGroup) return;
    const next = { ...page, tuplets: page.tuplets?.map((g) => g.id === selectedGroup.id ? { ...g, ratio: { actual, normal } } : g) };
    const group = next.tuplets!.find((g) => g.id === selectedGroup.id)!;
    if (next.stamps!.filter((s) => group.stampIds.includes(s.id)).reduce((sum, s) => sum + musicalDuration(s, [group]), 0) > tupletCapacity(pageIndex, next, group.stampIds) + 1e-7) { layoutError(new Error("TUPLET_EXCEEDS_MEASURE")); return; }
    commitDocument(pageDocument(pageIndex, next), !!settings.autoSpacing);
  };
  const following = playback.running && settings.follow;
  const dockLayoutKey = dockLayoutVersion + viewport.width * 10000 + viewport.height;
  const beginDockMove = () => {
    onPaperTouch({ x: 0, y: 0 }, "cancel");
    setToolPopup(null); setDockMoving(true);
    setDockLayoutVersion((version) => version + 1);
  };
  const endDockMove = () => {
    setDockMoving(false);
    setDockLayoutVersion((version) => version + 1);
  };
  const zoom = viewPolicy.zoom;
  const draftPage = dragDraft ? transformSelection(dragDraft.base, dragDraft.selection, dragDraft.delta).page : null;
  const sourcePaper = settings.random || playback.running ? visiblePage : photoResizeDraft ?? eraseDraft ?? draftPage ?? page;
  const projection = useMemo(() => {
    if (playbackPage) return trackingProjection;
    if (sourcePaper === page) return inputProjection;
    if (!(viewPolicy.portrait || viewPolicy.zoom !== 1 || hasSections)) return null;
    const source = settings.random ? performanceNote : { ...editingNote, pages: editingNote.pages.map((p, i) => i === pageIndex ? sourcePaper : p) };
    return projectNotebookPortrait(sourcePaper, settings, notebookDisplayColumns(viewPolicy.zoom, rowBase, viewPolicy.columns), viewPolicy.zoom, portraitBoost,
      notebookSections(source)[pageIndex], !viewPolicy.portrait && viewPolicy.zoom === 1);
  }, [sourcePaper, page, pageIndex, settings, editingNote, performanceNote, playbackPage, trackingProjection, inputProjection,
    viewPolicy.portrait, viewPolicy.columns, viewPolicy.zoom, portraitBoost, rowBase, hasSections]);
  const paperPage = projection?.page ?? sourcePaper;
  const percussionStamp = percussionItem && paperPage.stamps?.find((s) => s.id === percussionItem.id);
  const targetY = percussionStamp?.y;
  const effectiveScale = paperScale * zoom * (projection ? portraitBoost : paperPage.layoutScale ?? 1);
  useEffect(() => {
    if (targetY === undefined) return;
    const y = 72 + targetY * effectiveScale + offset.y * paperScale;
    const current = paperScrollOffset.current.y;
    if (y < current + 72 || y > current + viewport.height - 202)
      paperScroll.current?.scrollTo({ y: Math.max(0, y - viewport.height * .38), animated: false });
  }, [targetY, pageIndex, effectiveScale, offset.y, paperScale, viewport.height]);
  const externalTieIds = useMemo(() => new Set((settings.random || playback.running ? performanceNote : editingNote).pages
    .filter((p, i) => playback.running || i !== pageIndex).flatMap((p) => (p.stamps ?? []).map((s) => s.id))),
  [settings.random, playback.running, performanceNote, editingNote, pageIndex]);
  const drawingPoints = projection ? drawing.map(projection.forward) : drawing;
  const displayedSelection = projection ? { ...selection, strokeIds: [...projection.strokeOwners]
    .filter(([, owner]) => selection.strokeIds.includes(owner)).map(([key]) => key) } : selection;
  const changeZoom = (value: number | ((previous: number) => number)) => {
    if (toolPopup || panel === "menu" || decision || objectEditor) return;
    const next = notebookPortraitPolicy(windowSize.width, windowSize.height, typeof value === "number" ? value : value(displayScale));
    if (next.zoom === displayScale) return;
    const apply = () => {
      playback.stop(); resetTransient();
      if (sticking) setSticking(sticking);
      setScale(next.zoom); setOffset({ x: 0, y: 0 });
    };
    const columns = (policy: typeof portraitPolicy) => !policy.portrait && policy.zoom === 1 ? null
      : notebookDisplayColumns(policy.zoom, rowBase, policy.columns);
    if (editingNote.pages.some((p, i) => notebookInkWraps(p, inputSections[i], columns(portraitPolicy), columns(next)))) {
      setDecision({ title: ko ? "마디선을 가로지르는 필기가 있어요" : "Handwriting crosses a barline",
        message: ko ? "배율을 바꾸면 필기가 다른 줄에 나뉘어 보예요. 원본 획은 그대로예요." : "At this zoom the handwriting will appear on separate rows. The original stroke is kept.",
        options: [{ label: ko ? "배율 변경" : "Change zoom", action: apply }] });
      return;
    }
    apply();
  };
  const photoPickerBusy = useRef(false);
  const addTextToScore = () => {
    playback.stop();
    resetTransient();
    const point = constrainStaffPoint(page, placementPoint, false);
    const stamp: StaffStamp = { id: id("stamp"), glyph: "text", text: ko ? "텍스트" : "Text", ...point,
      x: Math.max(230, Math.min(naturalPaperWidth(page) - 230, point.x)), size: 22 };
    const next = { ...page, stamps: [...(page.stamps ?? []), stamp] };
    commitDocument(pageDocument(pageIndex, next), false, (result) => {
      const targetIndex = result.pages.findIndex((item) => item.stamps?.some((s) => s.id === stamp.id));
      if (targetIndex >= 0) setPageIndex(targetIndex);
      setSelection({ stampIds: [stamp.id], strokeIds: [] });
      setTool("select");
      setObjectEditor(true);
    });
  };
  const pickSourcePhoto = async (): Promise<PickedPhoto> => {
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, quality: 0.5, base64: true });
      if (picked.canceled || !picked.assets[0]) return null;
      const photo = await prepareNotebookPhoto(picked.assets[0]);
      return photo.imageUri.length > MAX_SOURCE_PHOTO ? "large" : photo;
    } catch { return "failed"; }
  };
  const addPhotoToScore = async () => {
    if (photoPickerBusy.current) return;
    photoPickerBusy.current = true;
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"], allowsEditing: true, quality: 0.72, base64: true,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const photo = await prepareNotebookPhoto(picked.assets[0]);
      const imageUri = photo.imageUri;
      if (imageUri.length > 2_600_000) {
        notify(ko ? "사진 용량이 커요. 더 작게 자른 뒤 다시 선택해 주세요." : "Photo is too large. Crop it smaller and choose it again.");
        return;
      }
      playback.stop();
      setDragDraft(null); setSelection(emptySelection()); setSelectionBox(null);
      const point = constrainStaffPoint(page, placementPoint, false);
      const stamp: StaffStamp = {
        id: id("stamp"), glyph: "photo", x: point.x, y: point.y, size: 96,
        imageUri, imageAspectRatio: photo.aspectRatio,
      };
      const bounds = notebookPhotoBounds(stamp);
      stamp.x = Math.max(bounds.width / 2, Math.min(naturalPaperWidth(page) - bounds.width / 2, stamp.x));
      stamp.y = Math.max(bounds.height / 2, Math.min((page.staffCount ?? 7) * ROW_HEIGHT - bounds.height / 2, stamp.y));
      const next = { ...page, anchor: page.anchor ?? point, stamps: [...(page.stamps ?? []), stamp] };
      commitDocument(pageDocument(pageIndex, next), false, (result) => {
        const targetIndex = result.pages.findIndex((item) => item.stamps?.some((itemStamp) => itemStamp.id === stamp.id));
        if (targetIndex >= 0) setPageIndex(targetIndex);
        setSelection({ stampIds: [stamp.id], strokeIds: [] });
        setTool("select");
      });
    } catch (error) {
      notify(ko ? "사진을 열지 못했어요. 다른 사진을 선택해 주세요." : "Could not open the photo. Choose another image.");
    } finally {
      photoPickerBusy.current = false;
    }
  };
  const editingPaper = inputProjection?.page ?? page;
  const displayWritingCursor = (currentKeyboardCursor && inputProjection?.forward(currentKeyboardCursor.point)) ?? currentKeyboardCursor?.point;
  const revealRow = (row: number) => {
    const ratio = paperScale * displayScale * (inputProjection ? portraitBoost : page.layoutScale ?? 1);
    const y = 72 + (ROW_HEIGHT * row + STAFF_TOP + 2 * STAFF_GAP) * ratio + offset.y * paperScale;
    const current = paperScrollOffset.current.y;
    if (y < current + 76 || y > current + viewport.height - 126) {
      paperScroll.current?.scrollTo({ y: Math.max(0, y - viewport.height * .45), animated: false });
    }
  };
  const moveWritingCursor = (action: "rowDown" | "rowUp" | "previous" | "next") => {
    const currentId = currentKeyboardCursor?.id ?? selection.stampIds[0] ?? selection.strokeIds[0];
    const objects = [
      ...(editingPaper.stamps ?? []).filter((stamp) => !stamp.generated).map((stamp) => ({ id: stamp.id, kind: "stamp" as const, point: stamp })),
      ...scoreStrokes(editingPaper).flatMap((stroke) => stroke.points[0]
        ? [{ id: inputProjection?.strokeOwners.get(stroke.id) ?? stroke.id, kind: "stroke" as const, point: stroke.points[0] }] : []),
    ];
    const position = (currentKeyboardCursor && !currentKeyboardCursor.id ? displayWritingCursor : objects.find((item) => item.id === currentId)?.point)
      ?? displayWritingCursor ?? editingPaper.anchor ?? { x: 55, y: STAFF_TOP + STAFF_GAP * 2 };
    const count = editingPaper.staffCount ?? 7;
    const row = rowAt(position.y, count);
    setSelectionBox(null); setUnitRows(null);
    if (action === "rowDown" || action === "rowUp") {
      const next = Math.max(0, Math.min(count - 1, row + (action === "rowDown" ? 1 : -1)));
      const displayMeasure = inputProjection?.regions.findIndex((region) => region.row === next) ?? -1;
      const measure = displayMeasure < 0 ? undefined : inputSections[pageIndex]?.[displayMeasure];
      const point = { x: measure ? Math.min(measure.right - 1, measure.left + 17) : 55, y: (measure?.row ?? next) * ROW_HEIGHT + STAFF_TOP + STAFF_GAP * 2 };
      setKeyboardCursor({ pageId: page.id, point }); setSelection(emptySelection());
      revealRow(next); return;
    }
    const direction = action === "previous" ? -1 : 1;
    const onRow = objects.filter((item) => rowAt(item.point.y, count) === row).sort((a, b) => a.point.x - b.point.x)
      .filter((item, i, entries) => entries.findIndex((other) => other.kind === item.kind && other.id === item.id) === i);
    const at = onRow.findIndex((item) => item.id === currentId);
    const next = onRow[at < 0 ? (direction > 0 ? 0 : onRow.length - 1) : at + direction];
    if (!next) return;
    const stamp = next.kind === "stamp" ? page.stamps?.find((item) => item.id === next.id) : null;
    const point = stamp ?? inputProjection?.inverse(next.point) ?? next.point;
    setKeyboardCursor({ pageId: page.id, id: next.id, point });
    setSelection(next.kind === "stamp" ? includeAttached(page, { stampIds: [next.id], strokeIds: [] }) : { stampIds: [], strokeIds: [next.id] });
    if (mode === "ink" && tool !== "select") { setMode("select"); setTool("select"); }
    revealRow(row);
  };
  const openKeyboardDialog = (kind: "guide" | "edit") => setKeyboardDialog(kind);
  const cancelDrop = () => { setDragDraft(null); if (dragDraft?.paste) setSelection(emptySelection()); };
  keyboardHandler.current = (event) => {
    if (keyboardObscured || !active || getWebAlert() || event.defaultPrevented || keyboardDialog || rudimentOpen ||
      event.isComposing || event.keyCode === 229 || event.getModifierState?.("AltGraph")) return;
    const editable = isEditableTarget(event);
    if (event.key === "Escape") {
      if (event.repeat) return;
      if (decision) setDecision(null);
      else if (noteHold.state) noteHold.cancel();
      else if (flam.draft) flam.close();
      else if (sticking) closeSticking();
      else if (objectEditor) setObjectEditor(false);
      else if (panel) closePanel();
      else if (toolPopup) setToolPopup(null);
      else if (toolsKeyboard.current?.route(event)) return;
      else if (playbackKeyboard.current?.(event)) return;
      else if (dragDraft) cancelDrop();
      else if (tupletIds !== null) setTupletIds(null);
      else return;
      event.preventDefault(); return;
    }
    if (editable || decision || noteHold.state || event.code === "Tab" || !bindingsLoaded) return;
    if (objectEditor || toolPopup || toolsKeyboard.current?.route(event) || playbackKeyboard.current?.(event)) return;
    const action = notebookKeyAction(event, keyboardBindings);
    if (!action || (panel && !["help", "save"].includes(action))) return;
    if ((sticking || flam.draft) && !["undo", "redo", "save", "zoomIn", "zoomOut"].includes(action)) return;
    const focused = (event.target as HTMLElement | null)?.closest?.("button,[role=button],[role=menuitem],[role=switch],[role=radio],[role=checkbox],a[href]");
    if (focused && ["Space", "Enter"].includes(event.code) && !event.ctrlKey && !event.metaKey && !event.altKey) return;
    event.preventDefault();
    if (event.repeat && !["rowUp", "rowDown", "previous", "next"].includes(action)) return;
    if (action === "help") { openKeyboardDialog("guide"); return; }
    if (action === "play") { void togglePlayback(); return; }
    if (action === "save") { void saveNow(); return; }
    if (action === "new") { if (!playback.running && !playback.preparing) fresh(); return; }
    if (action === "pagePrevious" || action === "pageNext") {
      if (playback.running || playback.preparing || dragDraft || flam.draft || sticking) return;
      resetTransient();
      setPageIndex(Math.max(0, Math.min(note.pages.length - 1, pageIndex + (action === "pageNext" ? 1 : -1))));
      setOffset({ x: 0, y: 0 });
      return;
    }
    if (action === "autoSpace") {
      if (!playback.running && !playback.preparing && !dragDraft) autoSpace();
      return;
    }
    if (["meterUp", "meterDown", "bpmUp", "bpmDown"].includes(action)) {
      if (playback.running || playback.preparing || settings.source) return;
      if (action.startsWith("meter")) {
        updateSettings({ beatsPerMeasure: Math.max(1, Math.min(12, (settings.beatsPerMeasure ?? 1) + (action === "meterUp" ? 1 : -1))) });
      } else {
        updateSettings({ bpm: Math.max(20, Math.min(300, settings.bpm + (action === "bpmUp" ? 1 : -1))) });
      }
      return;
    }
    if (action === "copy") { if (!dragDraft) saveClipboard(); return; }
    if (dragDraft || dockMoving) return;
    if (action === "undo") { undo(); return; }
    if (action === "redo") { redo(); return; }
    if (action === "zoomIn" || action === "zoomOut") { changeZoom((value) => +(value + (action === "zoomIn" ? .1 : -.1)).toFixed(2)); return; }
    if (["strong", "normal", "ghost", "rest"].includes(action)) {
      keyboardRole.current = action as typeof keyboardRole.current;
      const roleNames = { strong: ["스트롱", "Strong"], ghost: ["고스트", "Ghost"], normal: ["노말", "Normal"], rest: ["쉼표", "Rest"] };
      notify(roleNames[keyboardRole.current][ko ? 0 : 1]);
      return;
    }
    if (action.startsWith("category:")) {
      keyboardCategory.current = action.slice("category:".length) as NotebookSymbolCategory;
      return;
    }
    // The first edit during playback stops it, just like touching the paper.
    if (playback.running || playback.preparing || settings.random) {
      playback.stop();
      if (settings.random) updateSettings({ random: false });
      return;
    }
    if (action === "rowUp" || action === "rowDown" || action === "previous" || action === "next") { moveWritingCursor(action); return; }
    if (action === "delete") { if (selectionCount(selection)) deleteSelection(); return; }
    if (action === "paste") {
      const latest = clipboard.at(-1);
      if (latest) { setMode("select"); pasteClipboard(latest.id); }
      return;
    }
    if (action === "tool") {
      const next = keyboardTools[(keyboardTools.indexOf(tool) + 1) % keyboardTools.length];
      setTool(next); setMode(next === "select" ? "select" : "ink");
      return;
    }
    setMode("notes");
    if (action === "symbols") { setFrontDock("tools"); setSymbolRequest({ group: keyboardCategory.current }); return; }
    if (action === "tupletOpen" || action === "tupletClose") {
      if ((action === "tupletOpen") === (tupletIds === null)) closeTuplet();
      return;
    }
    const [variant, glyph] = action.split(":");
    if (variant === "note" || variant === "dot") {
      const role = keyboardRole.current;
      beginStamp({ glyph: role === "rest" ? `rest-${glyph}` : glyph, role: role === "rest" ? "normal" : role, dotted: variant === "dot" }, true);
    }
  };
  return (
    <View testID="notebook-workspace"
      dataSet={(keyboardDialog || rudimentOpen || decision || objectEditor || panel || toolPopup || flam.draft || noteHold.state || sticking || dragDraft) ? { navigationBlocked: "true" } : undefined}
      style={[styles.root, { backgroundColor: C.background }]}>
      <View testID="notebook-paper-stage" ref={paperStageRef} style={styles.paperStage} onLayout={(event) => {
        setViewport({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height });
        measureInTouchSpace(paperStageRef.current, (_x, y) => setPaperTop(y));
      }}>
        <ScrollView testID="notebook-horizontal-scroll" ref={horizontalScroll} horizontal style={styles.paperScroll}
          disableScrollViewPanResponder scrollEnabled={!noteHold.state && (Platform.OS === "web" || playback.running)}
          onContentSizeChange={(width) => { paperContentSize.current.width = width; }}
          scrollEventThrottle={16} onScroll={(event) => {
            if (paperScrollOffset.current.x !== event.nativeEvent.contentOffset.x) noteHold.cancel();
            paperScrollOffset.current.x = event.nativeEvent.contentOffset.x;
          }}
          contentContainerStyle={{ minWidth: "100%" }}
          showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <ScrollView testID="notebook-vertical-scroll" ref={paperScroll} style={{ height: viewport.height, width: Math.max(viewport.width, PAPER_WIDTH * paperScale * zoom) }}
          disableScrollViewPanResponder scrollEnabled={!noteHold.state && (Platform.OS === "web" || playback.running)}
          onContentSizeChange={(_width, height) => { paperContentSize.current.height = height; }}
          scrollEventThrottle={16} onScroll={(event) => {
            if (paperScrollOffset.current.y !== event.nativeEvent.contentOffset.y) noteHold.cancel();
            paperScrollOffset.current.y = event.nativeEvent.contentOffset.y;
          }}
          contentContainerStyle={[styles.paperContent, { paddingTop: following ? viewport.height / 2 : PAPER_TOP,
            paddingBottom: following ? viewport.height / 2 : 148 }]}
          nestedScrollEnabled showsVerticalScrollIndicator>
          <NotebookPaper
            mergedNoteIds={mergedNoteIds}
            settings={settings}
            externalTieIds={externalTieIds}
            page={paperPage} width={PAPER_WIDTH * paperScale * (projection ? Math.max(1, zoom) : zoom)} height={((paperPage.staffCount ?? 7) * ROW_HEIGHT +
              (paperPage.stamps?.some((s) => s.sticking?.lines.some(Boolean) || s.flam?.sticking?.lines.some(Boolean)) ? 75 : 0)) * effectiveScale}
            paperScale={paperScale} zoom={zoom}
            layoutScaleOverride={projection ? portraitBoost : undefined}
            displayRegions={projection?.regions}
            inheritedClefs={projection?.inheritedClefs}
            keyboardCursor={!playback.running && !currentKeyboardCursor?.id ? displayWritingCursor : undefined}
            percussionTarget={sticking?.target} flamDraft={flam.draft}
            offset={offset} tool={playback.running ? "move" : tool} lineWidth={lineWidth} lineColor={lineColor} handwriting={handwriting}
            drawing={drawingPoints} pendingGlyph={null} preview={null}
            selection={playback.running ? undefined : displayedSelection} selectionBox={projection && selectionBox ? (() => {
              const a = projection.forward(selectionBox), b = projection.forward({ x: selectionBox.x + selectionBox.width, y: selectionBox.y + selectionBox.height });
              return rectangle(a, b);
            })() : selectionBox}
            openTupletIds={tupletIds ?? undefined}
            onTouch={toolPopup || panel || dockMoving || decision || objectEditor ? undefined : onPaperTouch}
            onPan={noteHold.state ? undefined : panPaper}
            onZoomBy={toolPopup || panel || dockMoving || decision || objectEditor || noteHold.state ? undefined : (ratio) => changeZoom((current) => current * ratio)}
          />
        </ScrollView></ScrollView>
        {noteHold.state && (() => {
          const stamp = editingNote.pages.flatMap(p => p.stamps ?? []).find(s => s.id === noteHold.state!.id);
          return stamp && <NotebookNoteHoldOverlay state={noteHold.state} stamp={stamp} ko={ko}
            width={viewport.width} height={viewport.height} onChoose={noteHold.choose} onApply={noteHold.apply} onCancel={noteHold.cancel} />;
        })()}
        {panel === "menu" ? (
          <View style={[StyleSheet.absoluteFill, { zIndex: 35 }]} pointerEvents="box-none">
            <Pressable testID="notebook-panel-close" style={styles.dismissSurface} onPress={closePanel} accessibilityLabel={t.close} />
            <View style={[styles.modePopover, { top: 8, bottom: 8, right: 40, justifyContent: "center" }]} pointerEvents="box-none">
              <NotebookModeMenu ko={ko} mode={mode} onMode={changeMode} onLibrary={() => setPanel("library")} />
            </View>
          </View>
        ) : null}
        <Pressable ref={rightToggleRef} accessibilityRole="button" accessibilityLabel={panel === "menu" ? t.close : (ko ? "모드와 설정" : "Modes and settings")} accessibilityState={{ expanded: panel === "menu" }} testID="notebook-right-toggle" onPress={() => panel === "menu" ? closePanel() : openPanel("menu")} style={[styles.edgeHandle, styles.rightHandle, { backgroundColor: C.surface, borderColor: C.border }]}>
          <Ionicons name="chevron-back" size={17} color={C.text} />
        </Pressable>
        {playback.error || randomized.error || feedback || randomized.unchanged ? <View testID="notebook-feedback" accessibilityLiveRegion="polite" pointerEvents="none" style={[styles.playbackStatus, { backgroundColor: C.surface }]}><Text style={{ color: C.accent }}>{playback.error || (randomized.error ? (ko ? "반복·이동 기호의 유효한 랜덤 배치를 만들지 못했어요. 기호를 확인하거나 다시 섞어 주세요." : "No valid random navigation. Check the signs or reshuffle.") : feedback || (ko ? "이번 결과는 기존 순서와 같아요. 전체가 기호로 묶였다면 내부 섞기를 켜거나 다시 섞어 주세요." : "This order is unchanged. For one protected section, enable inner shuffle or reshuffle."))}</Text></View> : null}
        {playback.running ? <View pointerEvents="none" style={[styles.playbackTag, { backgroundColor: C.surface }]}><Text style={{ color: C.text, fontSize: 11 }}>{settings.source?.label ?? t.click}</Text></View> : null}
        {dragDraft?.awaiting && !panel && <View testID="notebook-drop-actions" style={[styles.previewActions, { backgroundColor: C.surfaceLight, bottom: undefined, left: Math.max(8, Math.min(viewport.width - 315, dragDraft.point.x - paperScrollOffset.current.x)), top: Math.max(8, Math.min(viewport.height - 108, dragDraft.point.y - paperScrollOffset.current.y)), alignSelf: "auto", maxWidth: viewport.width - 16, flexWrap: "wrap" }]}>
          <Pressable testID="notebook-drop-cancel" onPress={cancelDrop} style={[styles.previewButton, { backgroundColor: C.surface }]}><Text style={{ color: C.text }}>{t.cancel}</Text></Pressable>
          {!dragDraft.paste && <Pressable testID="notebook-drop-copy" onPress={() => commitDrag(true)} style={[styles.previewButton, { backgroundColor: C.surface }]}><Text style={{ color: C.text }}>{ko ? "여기에 복사" : "Copy here"}</Text></Pressable>}
          <Pressable testID="notebook-drop-move" onPress={() => commitDrag(false)} style={[styles.previewButton, { backgroundColor: C.surface }]}><Text style={{ color: C.text }}>{dragDraft.paste ? (ko ? "여기에 붙여넣기" : "Paste here") : (ko ? "여기로 이동" : "Move here")}</Text></Pressable>
        </View>}
      <NotebookFloatingDock id="playback" ko={ko} bounds={viewport} maxWidth={424} edge="top"
        active={frontDock === "playback"} onActivate={() => { toolsKeyboard.current?.dismissHistory(); setFrontDock("playback"); }}
        onDragStart={beginDockMove} onDragEnd={endDockMove}>
        <NotebookPlaybackBar ko={ko} settings={settings} running={playback.running} preparing={playback.preparing}
          pageIndex={pageIndex} pageCount={note.pages.length}
          onPage={(index) => { playback.stop(); resetTransient(); setPageIndex(index); setOffset({ x: 0, y: 0 }); }}
          keyboardRef={playbackKeyboard} onNewExercise={isRudimentNotebook(note) ? openRudiments : undefined}
          layoutKey={dockLayoutKey} pickerTop={paperTop} pickerBottom={paperTop + viewport.height}
          onSettings={updateSettings} onToggle={(mode) => void togglePlayback(mode)} />
      </NotebookFloatingDock>
      <NotebookFloatingDock id="tools" ko={ko} bounds={viewport} maxWidth={mode === "notes" ? 600 : mode === "ink" ? inkDockWidth : 680} edge="bottom"
        active={frontDock === "tools"} onActivate={() => setFrontDock("tools")}
        onDragStart={beginDockMove} onDragEnd={endDockMove}>
      {tupletIds !== null && <View style={[styles.tupletStatus, { backgroundColor: C.surfaceLight }]}><Text style={{ color: C.text }}>{ko ? `잇단음표 작성 중 · ${tupletIds.length}개` : `Open tuplet · ${tupletIds.length}`}</Text><Pressable testID="notebook-tuplet-cancel" onPress={() => setTupletIds(null)} style={{ padding: 8 }}><Text style={{ color: C.text }}>{t.cancel}</Text></Pressable></View>}
      {mode !== "ink" && mode !== "notes" && <View style={{ flexDirection: "row", justifyContent: "flex-end", backgroundColor: C.surface }}>
        <Pressable accessibilityLabel={t.undo} disabled={!undoStack.current.length} onPress={undo} style={{ padding: 10, opacity: undoStack.current.length ? 1 : 0.35 }}><Ionicons name="arrow-undo" size={18} color={C.textSecondary} /></Pressable>
        <Pressable accessibilityLabel={t.redo} disabled={!redoStack.current.length} onPress={redo} style={{ padding: 10, opacity: redoStack.current.length ? 1 : 0.35 }}><Ionicons name="arrow-redo" size={18} color={C.textSecondary} /></Pressable>
      </View>}
      {flam.draft ? <NotebookFlamTools ko={ko} offset={flam.draft.flam.offset}
        verticalOffset={flam.draft.flam.verticalOffset ?? 0} existing={existingFlam}
        onOffset={flam.setOffset} onVerticalOffset={flam.setVerticalOffset}
        onApply={() => saveFlam(flam.draft?.flam)} onClose={flam.close} onDelete={() => saveFlam()} /> :
      sticking ? <NotebookStickingTools ko={ko} part={percussionItem?.part}
        value={percussionItem?.part === "flam" ? percussionItem.stamp.flam?.sticking : percussionItem?.stamp.sticking}
        index={Math.max(0, percussionIndex)} count={percussionOrder.length} onStep={stepSticking} onChange={saveSticking} onClose={closeSticking}
        onUndo={undo} onRedo={redo} canUndo={undoStack.current.length > 0} canRedo={redoStack.current.length > 0} /> : null}
      <View style={(flam.draft || sticking) ? { display: "none" } : undefined}>
      <NotebookBottomTools ko={ko} mode={mode} tool={tool} lineWidth={lineWidth} scale={portraitPolicy.zoom} pickerTop={paperTop}
        keyboardRef={toolsKeyboard} symbolRequest={symbolRequest} onCloseKeyboardSymbols={() => setSymbolRequest(undefined)}
        onSticking={startSticking}
        onAddPhoto={addPhotoToScore}
        onAddText={addTextToScore}
        onPreferredWidth={mode === "ink" ? fitInkDock : undefined}
        pickerBottom={paperTop + viewport.height} layoutKey={dockLayoutKey}
        onAutoSpace={autoSpace} autoSpaceDisabled={playback.running || playback.preparing || !!dragDraft}
        lineColor={lineColor} onColor={setLineColor} eraserMode={eraserMode} onEraserMode={setEraserMode}
        handwriting={handwriting} onHandwriting={setHandwriting} onClearPage={clearPage}
        toolPopup={toolPopup} onToolPopup={(next) => { resetTransient(); setToolPopup(next); }}
        canUndo={undoStack.current.length > 0} canRedo={redoStack.current.length > 0}
        onTool={(next) => { playback.stop(); setDragDraft(null); setTool(next); }} onWidth={setLineWidth}
        onZoom={changeZoom} onUndo={undo} onRedo={redo}
        onChoose={(choice) => { beginStamp(choice, !!currentKeyboardCursor); }} swipePitchBase={swipePitchBase} notationMeter={sectionRegion.meter} onTuplet={closeTuplet} tupletCount={tupletIds?.length ?? null}
        selectionCount={selectionCount(selection) || (unitRows ? unitRows.last - unitRows.first + 1 : 0)} onClearSelection={() => { setSelection(emptySelection()); setDragDraft(null); setSelectionBox(null); setUnitRows(null); }}
        selectionUnit={selectionUnit} onSelectionUnit={(unit) => { setSelectionUnit(unit); setSelection(emptySelection()); setDragDraft(null); setUnitRows(null); setSelectionBox(null); }}
        onEditSelection={() => { noteHold.cancel(); playback.stop(); setObjectEditor(true); }}
        onSaveClipboard={saveClipboard} onDeleteSelection={deleteSelection} onResizeSelection={resizeSelection}
        clipboard={clipboard} onPaste={pasteClipboard} />
      </View>
      </NotebookFloatingDock>
      </View>
      {panel === "settings" ? (
        <View style={[StyleSheet.absoluteFill, { zIndex: 40 }]} pointerEvents="box-none">
          <Pressable style={styles.backdrop} onPress={closePanel} accessibilityLabel={t.close} />
          <View style={[styles.drawer, styles.drawerRight, { backgroundColor: C.surface, borderColor: C.border }]}>
            <View style={[styles.drawerHead, { borderBottomColor: C.border }]}>
              <Text style={[styles.drawerTitle, { color: C.text }]}>{t.settings}</Text>
              <Pressable testID="notebook-panel-close" accessibilityLabel={t.close} onPress={closePanel} hitSlop={12} style={styles.closeButton}><Ionicons name="close" size={22} color={C.text} /></Pressable>
            </View>
            <NotebookSettingsPanel
              onKeyboardGuide={Platform.OS === "web" ? () => openKeyboardDialog("guide") : undefined}
              onKeyboardEdit={Platform.OS === "web" ? () => openKeyboardDialog("edit") : undefined}
              portraitLayout={portraitPolicy.portrait}
              ko={ko} t={t} note={note} settings={settings} patterns={patterns} patternLoading={patternLoading} patternError={patternError}
              notebooks={notebooks} error={error}
              onSettings={updateSettings} onPattern={loadPattern}
              onRefresh={() => void refresh()} onNew={fresh} onSave={() => void saveNow()}
              onLoad={(saved) => loadSavedNotebook(saved)}
              onDelete={deleteSavedNotebook}
              onTitle={changeTitle} onTitleFocus={rememberTitle} onRudiment={isRudimentNotebook(note) ? openRudiments : undefined}
              pageIndex={pageIndex} onPage={(index) => { playback.stop(); resetTransient(); setPageIndex(index); setOffset({ x: 0, y: 0 }); }}
              onAddPage={addPage} onRows={setRows} onZoom={changeZoom} scale={portraitPolicy.zoom}
              onReshuffle={() => updateSettings({ randomSeed: (settings.randomSeed ?? 1) + 1 })}
            />
          </View>
        </View>
      ) : null}
      {panel === "library" ? (
        <View style={[StyleSheet.absoluteFill, { zIndex: 40 }]} pointerEvents="box-none">
          <Pressable style={styles.backdrop} onPress={closePanel} accessibilityLabel={t.close} />
          <View testID="notebook-library-panel" accessibilityViewIsModal style={[styles.drawer, styles.drawerRight, { backgroundColor: C.surface, borderColor: C.border }]}>
            <View style={[styles.drawerHead, { borderBottomColor: C.border }]}>
              <Text style={[styles.drawerTitle, { color: C.text }]}>{t.savedNotes}</Text>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Pressable testID="notebook-library-refresh" accessibilityRole="button" accessibilityLabel={ko ? "보관함 새로고침" : "Refresh library"} onPress={() => void refresh()} hitSlop={10} style={styles.closeButton}>
                  <Ionicons name="refresh" size={18} color={C.accent} />
                </Pressable>
                <Pressable testID="notebook-library-close" accessibilityRole="button" accessibilityLabel={t.close} onPress={closePanel} hitSlop={12} style={styles.closeButton}>
                  <Ionicons name="close" size={22} color={C.text} />
                </Pressable>
              </View>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
              <NotebookLibraryContent
                ko={ko} t={t} note={note} notebooks={notebooks} error={error}
                onNew={freshFromLibrary} onSave={() => void saveNow()}
                onLoad={(saved) => loadSavedNotebook(saved, true)}
                onDelete={deleteSavedNotebook}
                onTitle={changeTitle} onTitleFocus={rememberTitle} onRudiment={isRudimentNotebook(note) ? openRudiments : undefined}
              />
            </ScrollView>
          </View>
        </View>
      ) : null}
      {objectEditor && <View style={{ position: "absolute", bottom: 82, left: 8, right: 8, maxHeight: "70%", zIndex: 48 }}>
        <NotebookObjectEditor ko={ko} stamps={selectedNotebookStamps(page, selection)} group={selectedGroup}
          onChange={editObject} onRatio={editRatio} onDelete={(stampId) => editObject(stampId, {}, true)}
          onFlam={(stamp) => {
            const sourcePage = editingNote.pages.findIndex((p) => p.stamps?.some((s) => s.id === stamp.id));
            if (sourcePage >= 0) { setPageIndex(sourcePage); setMode("notes"); setTool("select"); setObjectEditor(false);
              flam.open({ id: stamp.id, flam: editingNote.pages[sourcePage].stamps?.find((s) => s.id === stamp.id)?.flam ?? defaultFlam }); }
          }} onClose={() => setObjectEditor(false)} />
      </View>}
      <Modal visible={!!decision} transparent animationType="fade" onRequestClose={() => setDecision(null)}>
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 24, backgroundColor: "rgba(0,0,0,.4)" }}>
          <View testID="notebook-layout-choice" accessibilityViewIsModal style={{ width: 360, maxWidth: "100%", maxHeight: "90%", borderRadius: 16, padding: 18, backgroundColor: C.surface }}>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 17, fontWeight: "700", marginBottom: 8 }}>{decision?.title}</Text>
            <Text style={{ color: C.textSecondary, fontSize: 13, lineHeight: 20, marginBottom: 14 }}>{decision?.message}</Text>
            <ScrollView>{decision?.options.map((option, i) => <Pressable key={i} testID={`notebook-layout-option-${i}`} accessibilityRole="button" onPress={() => { setDecision(null); option.action(); }} style={{ minHeight: 46, justifyContent: "center", padding: 10, marginBottom: 6, borderRadius: 9, backgroundColor: C.surfaceLight }}><Text style={{ color: C.text }}>{option.label}</Text></Pressable>)}</ScrollView>
            <Pressable testID="notebook-layout-cancel" accessibilityRole="button" onPress={() => setDecision(null)} style={{ minHeight: 44, justifyContent: "center", alignItems: "center" }}><Text style={{ color: C.text }}>{t.cancel}</Text></Pressable>
          </View>
        </View>
      </Modal>
      {rudimentOpen && <NotebookRudimentDialog ko={ko} initial={rudimentOptions.current} initialCustom={rudimentCustom.current} initialPlay={rudimentPlay.current}
        notebooks={[note, ...notebooks.filter((saved) => saved.id !== note.id)]} onPickPhoto={pickSourcePhoto}
        onClose={() => setRudimentOpen(false)} onCreate={createRudiments} onCreateCustom={createSourceMix} />}
      {keyboardDialog && <NotebookKeyboardDialog ko={ko} edit={keyboardDialog === "edit"} bindings={keyboardBindings} loaded={bindingsLoaded}
        onClose={() => setKeyboardDialog(null)} onSave={persistNotebookKeys} />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, overflow: "hidden" },
  paperStage: { flex: 1, minHeight: 0, position: "relative" },
  paperScroll: { width: "100%", flex: 1 },
  paperContent: { minHeight: "100%", alignItems: "flex-start" },
  edgeHandle: { position: "absolute", top: "45%", width: 32, height: 58, alignItems: "center", justifyContent: "center", borderWidth: 1, elevation: 5, shadowColor: "#181714", shadowOpacity: 0.14, shadowRadius: 6 },
  leftHandle: { left: 0, borderTopRightRadius: 14, borderBottomRightRadius: 14 },
  rightHandle: { right: 0, borderTopLeftRadius: 14, borderBottomLeftRadius: 14, zIndex: 36 },
  dismissSurface: { ...StyleSheet.absoluteFillObject, backgroundColor: "transparent" },
  modePopover: { position: "absolute", zIndex: 2, maxWidth: "100%" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(21,20,18,0.25)" },
  drawer: { position: "absolute", top: 0, bottom: 0, width: 344, maxWidth: "88%", borderWidth: 1, elevation: 12, shadowColor: "#201e1a", shadowOpacity: 0.2, shadowRadius: 18 },
  drawerLeft: { left: 0, borderTopRightRadius: 15, borderBottomRightRadius: 15 },
  drawerRight: { right: 0, borderTopLeftRadius: 15, borderBottomLeftRadius: 15 },
  drawerHead: { minHeight: 54, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: StyleSheet.hairlineWidth },
  drawerTitle: { fontSize: 15, fontWeight: "700" },
  closeButton: { padding: 7 },
  playbackTag: { position: "absolute", bottom: 12, alignSelf: "center", paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, elevation: 2 },
  playbackStatus: { position: "absolute", top: 58, alignSelf: "center", maxWidth: "92%", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, zIndex: 20 },
  previewActions: { position: "absolute", bottom: 16, alignSelf: "center", flexDirection: "row", gap: 10, padding: 6, borderRadius: 12, backgroundColor: "#ece7de", elevation: 5 },
  previewButton: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 8, backgroundColor: "#ffffff" },
  tupletStatus: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, backgroundColor: "#f8f1df", minHeight: 30 },
});
