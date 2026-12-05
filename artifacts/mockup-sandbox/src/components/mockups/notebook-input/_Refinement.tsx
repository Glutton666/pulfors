import React, { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { NotebookGlyphPreview } from "./_glyphs";
import {
  advanceSwipePitchAtEdge, finishSwipeEntry, moveSwipeEntry, rememberSwipeEntry,
  startSwipeEntry, swipeCancelPoint, swipeDurations, swipePreviewLayout,
  swipeRoleLetter, swipeRoles, SWIPE,
} from "./_swipe-source";
import type { SwipeRole, SwipeStage, SwipeState, SwipeResult } from "./_swipe-source";

type Props = { initialStage: SwipeStage; landscape?: boolean };
type Remembered = { glyph: SwipeState["glyph"]; role: Exclude<SwipeRole, "rest">; dotted: boolean };
type Style = CSSProperties & Record<string, unknown>;
const initial: Remembered = { glyph: "quarter", role: "normal", dotted: false };
const roleName: Record<SwipeRole, string> = { strong: "강하게", normal: "보통", ghost: "고스트", rest: "쉼표" };
const roleWord: Record<SwipeRole, string> = roleName;
const durationWord: Record<SwipeState["glyph"], string> = {
  whole: "온", half: "2분", quarter: "4분", eighth: "8분", sixteenth: "16분", thirty_second: "32분",
};

const flatten = (value: any): Record<string, any> => Array.isArray(value)
  ? Object.assign({}, ...value.map(flatten))
  : value && typeof value === "object" ? value : {};
const domStyle = (input: any): CSSProperties => {
  const output: Record<string, any> = { display: "flex", flexDirection: "column" };
  for (const [key, value] of Object.entries(flatten(input))) {
    if (key === "paddingHorizontal") { output.paddingLeft = value; output.paddingRight = value; }
    else if (key === "paddingVertical") { output.paddingTop = value; output.paddingBottom = value; }
    else output[key] = value;
  }
  if (("flexDirection" in output || "alignItems" in output || "justifyContent" in output) && !("display" in output)) output.display = "flex";
  return output as CSSProperties;
};
const View = ({ children, style, testID, dataSet, ...props }: { children?: ReactNode; style?: any; testID?: string; dataSet?: Record<string, string>; [key: string]: any }) =>
  <div data-testid={testID} {...Object.fromEntries(Object.entries(dataSet ?? {}).map(([key, value]) => [`data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, value]))}
    {...props} style={domStyle(style) as Style}>{children}</div>;
const Text = ({ children, style, numberOfLines, ...props }: { children?: ReactNode; style?: any; numberOfLines?: number; [key: string]: any }) =>
  <span {...props} style={{ ...domStyle(style), ...(numberOfLines ? { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } : {}) } as Style}>{children}</span>;
const StyleSheet = { create: <T extends Record<string, any>>(styles: T) => styles, absoluteFillObject: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } };

const baseStyles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFillObject, overflow: "visible", zIndex: 80, pointerEvents: "none" },
  summary: { position: "absolute", backgroundColor: "#fffdf7", borderRadius: 8, borderWidth: 1, borderColor: "#d2b994", borderStyle: "solid", paddingHorizontal: 8, paddingVertical: 4 },
  durationSummary: { display: "flex", flexDirection: "row", alignItems: "center", gap: 8 },
  durationPreview: { width: 56, height: 56, backgroundColor: "#ffffff", borderRadius: 5, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  summaryCopy: { flexShrink: 1, minWidth: 0 },
  summaryText: { color: "#3d2f22", fontSize: 12, fontWeight: 800 },
  hintText: { color: "#7a6650", fontSize: 9, fontWeight: 600, marginTop: 1 },
  staffCard: { position: "absolute", backgroundColor: "#fffdf7", borderRadius: 8, borderWidth: 1, borderColor: "#d2b994", borderStyle: "solid" },
  chip: { position: "absolute", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#fffdf7", borderWidth: 1, borderColor: "#e3d6bf", borderStyle: "solid" },
  selected: { backgroundColor: "#f1e4c9", borderColor: "#d2b994", borderWidth: 2 },
  chipLetter: { color: "#3d2f22", fontSize: 13, fontWeight: 900, lineHeight: "14px" },
  chipWord: { color: "#7a6650", fontSize: 6.5, fontWeight: 700 },
  zone: { position: "absolute", minWidth: 44, height: 26, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#f5ece0", borderWidth: 1, borderColor: "#cdbb9e", borderStyle: "solid", paddingHorizontal: 6 },
  zoneActive: { backgroundColor: "#eed2bd", borderColor: "#ad7456" },
  zoneText: { color: "#634a38", fontSize: 10, fontWeight: 800 },
  cancel: { position: "absolute", width: 116, height: 22, paddingHorizontal: 6, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#f5ece0", borderWidth: 1, borderColor: "#cdbb9e", borderStyle: "solid" },
});

function summary(state: SwipeState) {
  const rest = state.role === "rest";
  const chunks = [];
  if (!rest) {
    const delta = state.pitchBase - state.pitch;
    chunks.push(`높이 ${delta > 0 ? "+" : ""}${delta}${state.pinned.length ? ` (화음 ${new Set([...state.pinned, state.pitch]).size})` : ""}`);
  }
  if (state.stage !== "pitch") chunks.push(`${swipeRoleLetter[state.role]} ${roleName[state.role]}`);
  chunks.push(`${durationWord[state.glyph]}${rest ? "쉼표" : "음표"}${state.dotted ? " · 점" : ""}`);
  if (state.stack) chunks.push("쌓기");
  return chunks.join(" · ");
}

function SwipeOverlay({ state, width, top, bottom, dockY }: {
  state: SwipeState; width: number; top: number; bottom: number; dockY: number;
}) {
  const local = (x: number, y: number) => ({ left: x, top: y - dockY });
  const chip = (x: number, y: number, size = 30) => ({ ...local(x - size / 2, y - size / 2), width: size, height: size, borderRadius: size / 2 });
  const durationChip = Math.min(54, state.durationStep - 4);
  const compactDurations = durationChip < 40;
  const rest = state.role === "rest";
  const preview = swipePreviewLayout(width, top, bottom, { x: state.start.x, y: dockY });
  const summaryWidth = preview.summaryWidth;
  const summaryX = state.stage === "pitch" ? preview.summaryX : (width - summaryWidth) / 2;
  const summaryY = state.stage === "pitch" ? preview.summaryY : top + 6;
  const step = 6, staffTop = 48;
  const heads = rest ? [] : [...new Set([...state.pinned, state.pitch])];
  const ledgers = [...new Set(heads.flatMap((head) => {
    const lines: number[] = [];
    if (head <= -2) for (let line = -2; line >= head - 0.001; line -= 2) lines.push(line);
    if (head >= 10) for (let line = 10; line <= head + 0.001; line += 2) lines.push(line);
    return lines;
  }))];
  const cancelPoint = swipeCancelPoint(state);
  return <View testID="notebook-swipe-entry" dataSet={{ stage: state.stage, settling: String(state.settling), pitch: String(state.pitch), durationStep: String(state.durationStep) }} style={baseStyles.layer}>
    <View testID="notebook-swipe-summary" style={[baseStyles.summary, local(summaryX, summaryY), { width: summaryWidth }, state.stage === "duration" && baseStyles.durationSummary]}>
      {state.stage === "duration" && <View testID="notebook-swipe-selected-preview" style={baseStyles.durationPreview}>
        <NotebookGlyphPreview glyph={rest ? `rest-${state.glyph}` : state.glyph} size={56} role={state.role === "rest" ? undefined : state.role} dotted={state.dotted} />
      </View>}
      <View style={baseStyles.summaryCopy}>
        <Text style={baseStyles.summaryText} numberOfLines={1}>{summary(state)}</Text>
        <Text style={baseStyles.hintText} numberOfLines={2}>{state.settling ? "선택된 항목으로 손을 옮겨 계속하세요"
          : state.stage === "pitch" ? "↕ 높이 · 가장자리 유지 · ← 화음 · → 세기"
            : state.stage === "role" ? "좌우 S·A·N·M · ↑ 길이 · ← 높이"
              : rest ? "↕ 길이 · ← 점 · 놓으면 입력" : "↕ 길이 · ← 점 · → 쌓기 · 놓으면 입력"}</Text>
      </View>
    </View>
    {state.stage === "pitch" && <View testID="notebook-swipe-pitch" style={[baseStyles.staffCard, local(preview.staffX, preview.staffY), { width: 104, height: preview.staffHeight }]}>
      <svg width="104" height={preview.staffHeight} viewBox="0 0 104 132">
        {[0, 2, 4, 6, 8].map((line) => <line key={line} x1="8" x2="96" y1={staffTop + line * step} y2={staffTop + line * step} stroke="#7a6650" strokeWidth="1" />)}
        {ledgers.map((line) => <line key={line} x1="36" x2="68" y1={staffTop + line * step} y2={staffTop + line * step} stroke="#7a6650" strokeWidth="1" />)}
        {heads.map((head) => <ellipse key={head} cx="52" cy={staffTop + head * step} rx="7" ry="5.1" fill={head === state.pitch ? "#a77a2d" : "#9d8c72"} />)}
      </svg>
    </View>}
    {state.stage === "role" && swipeRoles.map((role, i) => <View key={role} testID={`notebook-swipe-role-${role}`}
      dataSet={{ selected: String(role === state.role) }} style={[baseStyles.chip, chip(state.origin.x + i * SWIPE.roleSlot, state.origin.y), role === state.role && baseStyles.selected]}>
      <Text style={[baseStyles.chipLetter, role === state.role && { color: "#a77a2d" }]}>{swipeRoleLetter[role]}</Text>
      <Text style={baseStyles.chipWord} numberOfLines={1}>{roleWord[role]}</Text>
    </View>)}
    {state.stage === "duration" && <>
      {swipeDurations.map((glyph, i) => <View key={glyph} testID={`notebook-swipe-duration-${glyph}`}
        dataSet={{ selected: String(glyph === state.glyph) }}
        style={[baseStyles.chip, chip(state.origin.x, state.origin.y - (i - state.durationBase) * state.durationStep, durationChip), glyph === state.glyph && baseStyles.selected]}>
        {compactDurations ? <Text style={[baseStyles.chipLetter, { fontSize: Math.max(10, Math.min(16, durationChip * .65)), lineHeight: `${durationChip - 2}px` }]}>{({ whole: "1", half: "2", quarter: "4", eighth: "8", sixteenth: "16", thirty_second: "32" })[glyph]}</Text>
          : <NotebookGlyphPreview glyph={rest ? `rest-${glyph}` : glyph} size={durationChip - 4} role={state.role === "rest" ? undefined : state.role} dotted={glyph === state.glyph && state.dotted} />}
      </View>)}
      <View testID="notebook-swipe-dot" dataSet={{ dotted: String(state.dotted) }}
        style={[baseStyles.zone, local(state.origin.x - SWIPE.dot - 44, state.origin.y - (swipeDurations.indexOf(state.glyph) - state.durationBase) * state.durationStep - 13), state.dotted && baseStyles.zoneActive]}>
        <Text style={baseStyles.zoneText}>점{state.dotted ? " ✓" : ""}</Text>
      </View>
      {!rest && <View testID="notebook-swipe-stack" dataSet={{ active: String(state.stack) }}
        style={[baseStyles.zone, local(state.origin.x + SWIPE.stack, state.origin.y - (swipeDurations.indexOf(state.glyph) - state.durationBase) * state.durationStep - 13), state.stack && baseStyles.zoneActive]}>
        <Text style={baseStyles.zoneText}>쌓기</Text>
      </View>}
    </>}
    {state.stage !== "pitch" && <View testID="notebook-swipe-cancel" dataSet={{ hovered: String(state.cancelHovered) }}
      style={[baseStyles.cancel, local(cancelPoint.x - 58, cancelPoint.y - 11), state.cancelHovered && baseStyles.zoneActive]}>
      <Text style={baseStyles.zoneText} numberOfLines={1}>여기서 놓으면 취소</Text>
    </View>}
  </View>;
}

function referenceState(stage: SwipeStage, width: number, height: number, dockY: number, remembered: Remembered): SwipeState {
  const bounds = { top: 84, bottom: height, width };
  let state = startSwipeEntry(remembered, 4, { x: width / 2, y: dockY }, bounds);
  if (stage === "pitch") return state;
  state = moveSwipeEntry(state, { x: state.last.x + SWIPE.enter + 10, y: state.last.y });
  if (state.settling) state = moveSwipeEntry(state, state.origin);
  if (stage === "role") return state;
  state = moveSwipeEntry(state, { x: state.origin.x + SWIPE.roleSlot, y: state.origin.y });
  state = moveSwipeEntry(state, { x: state.last.x, y: state.last.y - SWIPE.enter - 10 });
  if (state.settling) state = moveSwipeEntry(state, state.origin);
  return state;
}

export function NotebookRefinement({ initialStage, landscape = false }: Props) {
  const frameRef = useRef<HTMLElement>(null);
  const stateRef = useRef<SwipeState | null>(null);
  const pointerRef = useRef<number | null>(null);
  const rememberedRef = useRef<Remembered>(initial);
  const [gesture, setGesture] = useState<SwipeState | null>(null);
  const [saved, setSaved] = useState<Remembered>(initial);
  const [lastInserted, setLastInserted] = useState<SwipeResult | null>(null);
  const [previewStage, setPreviewStage] = useState(initialStage);
  const rect = frameRef.current?.getBoundingClientRect();
  const width = rect?.width || (landscape ? 844 : 390);
  const height = rect?.height || (landscape ? 390 : 844);
  const dockY = Math.max(0, height - 78);
  const bounds = { top: 84, bottom: height, width };
  useEffect(() => setPreviewStage(initialStage), [initialStage]);
  const reference = useMemo(() => referenceState(previewStage, width, height, dockY, saved), [previewStage, width, height, dockY, saved]);
  const display = gesture ?? reference;

  const pointFromEvent = (event: PointerEvent | ReactPointerEvent<HTMLElement>) => {
    const boundsRect = frameRef.current?.getBoundingClientRect();
    return { x: event.clientX - (boundsRect?.left ?? 0), y: event.clientY - (boundsRect?.top ?? 0) };
  };
  const updateGesture = (next: SwipeState) => {
    stateRef.current = next;
    setGesture({ ...next, pinned: [...next.pinned] });
  };
  const beginGesture = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary || pointerRef.current !== null) return;
    event.preventDefault();
    const point = pointFromEvent(event);
    const next = startSwipeEntry(rememberedRef.current, 4, point, bounds);
    pointerRef.current = event.pointerId;
    updateGesture(next);
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Window listeners provide the same release path. */ }
  };
  const cancelGesture = () => {
    pointerRef.current = null;
    stateRef.current = null;
    setGesture(null);
  };
  const finishGesture = () => {
    const state = stateRef.current;
    if (!state) return;
    const result = finishSwipeEntry(state);
    if (result) {
      const next = rememberSwipeEntry(rememberedRef.current, result);
      rememberedRef.current = next;
      setSaved(next);
      setLastInserted(result);
    }
    pointerRef.current = null;
    stateRef.current = null;
    setGesture(null);
  };

  useEffect(() => {
    if (!gesture) return;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerRef.current || !stateRef.current) return;
      const point = pointFromEvent(event);
      updateGesture(moveSwipeEntry(stateRef.current, point));
    };
    const up = (event: PointerEvent) => { if (event.pointerId === pointerRef.current) finishGesture(); };
    const cancel = (event: PointerEvent) => { if (event.pointerId === pointerRef.current) cancelGesture(); };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("blur", cancelGesture);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("blur", cancelGesture);
    };
  }, [!!gesture]);

  useEffect(() => {
    if (!gesture) return;
    const timer = window.setInterval(() => {
      const state = stateRef.current;
      if (!state) return;
      const next = advanceSwipePitchAtEdge(state);
      if (next !== state) updateGesture(next);
    }, SWIPE.edgeInterval);
    return () => window.clearInterval(timer);
  }, [!!gesture]);

  return (
    <main ref={frameRef} className={`notebook-input refinement${landscape ? " refinement--landscape" : ""}`} aria-label="Notebook note entry">
      <div className="chrome-title">Notebook</div>
      <div className="chrome-subtitle">Score · 1 / 1</div>
      <div className="paper">
        <div className="paper-title">Untitled score</div>
        <div className="source-label">Notebook paper</div>
        {[94, 282, 470].map((top) => <div key={top} className="paper-staff" style={{ top }} />)}
        {lastInserted && <span className="score-added-note" style={{ left: "56%", top: 172 }}>
          <NotebookGlyphPreview glyph={lastInserted.glyph} size={30} role={lastInserted.glyph.startsWith("rest-") ? undefined : lastInserted.role} dotted={lastInserted.dotted} />
        </span>}
      </div>

      <div className="source-overlay" aria-hidden="true" style={{ top: dockY }}>
        <SwipeOverlay state={display} width={width} top={bounds.top} bottom={height} dockY={dockY} />
      </div>

      <div className="source-dock" style={{ top: dockY }}>
        <div className="source-dock-row">
          <button className={`source-note${gesture ? " neighbor-hidden" : ""}`} type="button" onPointerDown={beginGesture} aria-label="Note entry">
            <span className="source-note-icon"><NotebookGlyphPreview glyph={saved.glyph} size={44} role={saved.role} dotted={saved.dotted} /></span>
            <span>음표</span>
          </button>
          <div className={`source-tool${gesture ? " neighbor-hidden" : ""}`} aria-hidden="true"><b>3</b><span>잇단음표</span></div>
          <div className={`source-tool${gesture ? " neighbor-hidden" : ""}`} aria-hidden="true"><b className="source-marks">♫</b><span>기호</span></div>
          <div className={`source-more${gesture ? " neighbor-hidden" : ""}`} aria-hidden="true">•••</div>
        </div>
      </div>
    </main>
  );
}
