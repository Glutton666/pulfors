import React, { CSSProperties, ReactNode, useMemo, useState } from "react";
import "./_group.css";
import { NotebookGlyphPreview, NOTEBOOK_DURATIONS, NotebookDuration } from "./_glyphs";
import {
  NOTEBOOK_BASELINE_CONTEXT, moveSwipeEntry, startSwipeEntry, swipeDurations,
  swipePreviewLayout, swipeRoleLetter, swipeRoles, swipeCancelPoint, SWIPE, SwipeState, SwipeStage,
} from "./_swipe-source";

// Thin React-DOM boundary for the copied React Native-style SwipeOverlay.
type Style = CSSProperties & Record<string, unknown>;
const flatten = (value: any): Record<string, any> => Array.isArray(value)
  ? Object.assign({}, ...value.map(flatten))
  : value && typeof value === "object" ? value : {};
const domStyle = (input: any): CSSProperties => {
  const output: Record<string, any> = {};
  for (const [key, value] of Object.entries(flatten(input))) {
    if (key === "paddingHorizontal") { output.paddingLeft = value; output.paddingRight = value; }
    else if (key === "paddingVertical") { output.paddingTop = value; output.paddingBottom = value; }
    else if (key === "backgroundColor") output.backgroundColor = value;
    else if (key === "borderWidth") output.borderWidth = value;
    else if (key === "borderColor") output.borderColor = value;
    else if (key === "borderRadius") output.borderRadius = value;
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

/** Exact source baseStyles from NotebookSwipeEntry.tsx, interpreted as DOM CSS. */
const baseStyles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFillObject, overflow: "visible", zIndex: 80, pointerEvents: "none" },
  summary: { position: "absolute", backgroundColor: "#161B22", borderRadius: 8, borderWidth: 1, borderColor: "#30363D", borderStyle: "solid", paddingHorizontal: 8, paddingVertical: 4 },
  durationSummary: { display: "flex", flexDirection: "row", alignItems: "center", gap: 8 },
  durationPreview: { width: 56, height: 56, backgroundColor: "#ffffff", borderRadius: 5, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  summaryCopy: { flexShrink: 1, minWidth: 0 },
  summaryText: { color: "#F0F6FC", fontSize: 12, fontWeight: 800 },
  hintText: { color: "#8B949E", fontSize: 9, fontWeight: 600, marginTop: 1 },
  staffCard: { position: "absolute", backgroundColor: "#161B22", borderRadius: 8, borderWidth: 1, borderColor: "#30363D", borderStyle: "solid" },
  chip: { position: "absolute", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#30363D", borderStyle: "solid" },
  selected: { backgroundColor: "#FFFFFF", borderColor: "#D4A846", borderWidth: 2 },
  chipLetter: { color: "#3d2f22", fontSize: 13, fontWeight: 900, lineHeight: "14px" },
  chipWord: { color: "#7a6650", fontSize: 6.5, fontWeight: 700 },
  zone: { position: "absolute", minWidth: 44, height: 26, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#f5ece0", borderWidth: 1, borderColor: "#cdbb9e", borderStyle: "solid", paddingHorizontal: 6 },
  zoneActive: { backgroundColor: "#eed2bd", borderColor: "#ad7456" },
  zoneText: { color: "#634a38", fontSize: 10, fontWeight: 800 },
  cancel: { position: "absolute", width: 116, height: 22, paddingHorizontal: 6, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#f5ece0", borderWidth: 1, borderColor: "#cdbb9e", borderStyle: "solid" },
});

const placement = (left: number, top: number) => ({ left, top });
function summary(state: SwipeState) {
  const rest = state.role === "rest";
  const chunks = [];
  if (!rest) chunks.push(`Pitch ${state.pitchBase - state.pitch >= 0 ? "+" : ""}${state.pitchBase - state.pitch}`);
  if (state.stage !== "pitch") chunks.push(`${swipeRoleLetter[state.role]} ${{ strong: "Strong", normal: "Normal", ghost: "Ghost", rest: "Rest" }[state.role]}`);
  chunks.push(`1/${{ whole: 1, half: 2, quarter: 4, eighth: 8, sixteenth: 16, thirty_second: 32 }[state.glyph]}${rest ? "Rest" : ""}${state.dotted ? " · dotted" : ""}`);
  return chunks.join(" · ");
}

/** Copied/adapted production SwipeOverlay; stage geometry comes from source helper. */
function SwipeOverlay({ state, dockY = 0 }: { state: SwipeState; dockY?: number }) {
  const local = (x: number, y: number) => placement(x, y - dockY);
  const chip = (x: number, y: number, size = 30) => ({ ...local(x - size / 2, y - size / 2), width: size, height: size, borderRadius: size / 2 });
  const durationChip = Math.min(54, state.durationStep - 4);
  const compactDurations = durationChip < 40;
  const rest = state.role === "rest";
  const { width, height } = NOTEBOOK_BASELINE_CONTEXT.viewport;
  const preview = swipePreviewLayout(width, NOTEBOOK_BASELINE_CONTEXT.pickerTop, height, { x: state.start.x, y: NOTEBOOK_BASELINE_CONTEXT.dockTop });
  const summaryWidth = preview.summaryWidth;
  const summaryX = state.stage === "pitch" ? preview.summaryX : (width - summaryWidth) / 2;
  const summaryY = state.stage === "pitch" ? preview.summaryY : NOTEBOOK_BASELINE_CONTEXT.pickerTop + 6;
  const step = 6, staffTop = 48;
  const cancelPoint = swipeCancelPoint(state);
  const styles = baseStyles;
  return <View testID="notebook-swipe-entry" dataSet={{ stage: state.stage, settling: String(state.settling), pitch: String(state.pitch), durationStep: String(state.durationStep) }} style={styles.layer}>
    <View testID="notebook-swipe-summary" style={[styles.summary, local(summaryX, summaryY), { width: summaryWidth }, state.stage === "duration" && styles.durationSummary]}>
      {state.stage === "duration" && <View testID="notebook-swipe-selected-preview" style={styles.durationPreview}>
        <NotebookGlyphPreview glyph={rest ? `rest-${state.glyph}` : state.glyph} size={56} role={state.role === "rest" ? undefined : state.role} dotted={state.dotted} />
      </View>}
      <View style={styles.summaryCopy}>
        <Text style={styles.summaryText} numberOfLines={1}>{summary(state)}</Text>
        <Text style={styles.hintText} numberOfLines={2}>{state.settling ? "Move to the selected item to continue"
          : state.stage === "pitch" ? "↕ Pitch · hold edge · ← Chord · → Role"
            : state.stage === "role" ? "↔ S·A·N·M · ↑ Length · ← Back"
              : rest ? "↕ Length · ← Dot · release to insert" : "↕ Length · ← Dot · → Stack · release"}</Text>
      </View>
    </View>
    {state.stage === "pitch" && <View testID="notebook-swipe-pitch" style={[styles.staffCard, local(preview.staffX, preview.staffY), { width: 104, height: preview.staffHeight }]}>
      <svg width="104" height={preview.staffHeight} viewBox="0 0 104 132">
        {[0, 2, 4, 6, 8].map((line) => <line key={line} x1="8" x2="96" y1={staffTop + line * step} y2={staffTop + line * step} stroke="#8B949E" strokeWidth="1" />)}
        <ellipse cx="52" cy={staffTop + state.pitch * step} rx="7" ry="5.1" fill="#D4A846" />
      </svg>
    </View>}
    {state.stage === "role" && swipeRoles.map((role, i) => <View key={role} testID={`notebook-swipe-role-${role}`}
      dataSet={{ selected: String(role === state.role) }} style={[styles.chip, chip(state.origin.x + i * SWIPE.roleSlot, state.origin.y), role === state.role && styles.selected]}>
      <Text style={[styles.chipLetter, role === state.role && { color: "#D4A846" }]}>{swipeRoleLetter[role]}</Text>
      <Text style={styles.chipWord} numberOfLines={1}>{({ strong: "Strong", normal: "Normal", ghost: "Ghost", rest: "Rest" })[role]}</Text>
    </View>)}
    {state.stage === "duration" && <>
      {swipeDurations.map((glyph, i) => <View key={glyph} testID={`notebook-swipe-duration-${glyph}`}
        dataSet={{ selected: String(glyph === state.glyph) }}
        style={[styles.chip, chip(state.origin.x, state.origin.y - (i - state.durationBase) * state.durationStep, durationChip), glyph === state.glyph && styles.selected]}>
        {compactDurations ? <Text style={[styles.chipLetter, { fontSize: Math.max(10, Math.min(16, durationChip * .65)), lineHeight: `${durationChip - 2}px` }]}>{({ whole: "1", half: "2", quarter: "4", eighth: "8", sixteenth: "16", thirty_second: "32" })[glyph]}</Text>
          : <NotebookGlyphPreview glyph={rest ? `rest-${glyph}` : glyph} size={durationChip - 4} role={state.role === "rest" ? undefined : state.role} dotted={glyph === state.glyph && state.dotted} />}
      </View>)}
      <View testID="notebook-swipe-dot" dataSet={{ dotted: String(state.dotted) }}
        style={[styles.zone, local(state.origin.x - SWIPE.dot - 44, state.origin.y - (swipeDurations.indexOf(state.glyph) - state.durationBase) * state.durationStep - 13), state.dotted && styles.zoneActive]}>
        <Text style={styles.zoneText}>Dot{state.dotted ? " ✓" : ""}</Text>
      </View>
      {!rest && <View testID="notebook-swipe-stack" dataSet={{ active: String(state.stack) }}
        style={[styles.zone, local(state.origin.x + SWIPE.stack, state.origin.y - (swipeDurations.indexOf(state.glyph) - state.durationBase) * state.durationStep - 13), state.stack && styles.zoneActive]}>
        <Text style={styles.zoneText}>Stack</Text>
      </View>}
    </>}
    {state.stage !== "pitch" && <View testID="notebook-swipe-cancel" dataSet={{ hovered: String(state.cancelHovered) }}
      style={[styles.cancel, local(cancelPoint.x - 58, cancelPoint.y - 11), state.cancelHovered && styles.zoneActive]}>
      <Text style={styles.zoneText} numberOfLines={1}>Release to cancel</Text>
    </View>}
  </View>;
}

function durationBaseline(): SwipeState {
  // Start a real source swipe, transition pitch -> role -> duration, settle at
  // the source-clamped duration origin, then choose sixteenth with source moves.
  let state = startSwipeEntry("quarter", "normal", false, 4, { x: 195, y: NOTEBOOK_BASELINE_CONTEXT.dockTop }, { top: NOTEBOOK_BASELINE_CONTEXT.pickerTop, bottom: 844, width: 390 });
  state = moveSwipeEntry(state, { x: 233, y: NOTEBOOK_BASELINE_CONTEXT.dockTop });
  state = moveSwipeEntry(state, { x: state.origin.x + SWIPE.roleSlot, y: state.origin.y });
  state = moveSwipeEntry(state, { x: state.last.x, y: NOTEBOOK_BASELINE_CONTEXT.dockTop - 38 });
  state = moveSwipeEntry(state, state.origin);
  state = moveSwipeEntry(state, { x: state.origin.x, y: state.origin.y + state.durationStep * 2 });
  return state;
}
function stageBaseline(stage: SwipeStage): SwipeState {
  let state = durationBaseline();
  if (stage === "duration") return state;
  // Same source transition path for the other selectable reference stages.
  const start = { x: 195, y: 420 };
  state = startSwipeEntry("quarter", "normal", false, 4, { ...start, y: NOTEBOOK_BASELINE_CONTEXT.dockTop }, { top: NOTEBOOK_BASELINE_CONTEXT.pickerTop, bottom: 844, width: 390 });
  if (stage === "pitch") return state;
  return moveSwipeEntry(state, { x: 233, y: NOTEBOOK_BASELINE_CONTEXT.dockTop });
}

export function Current() {
  const [stage, setStage] = useState<SwipeStage>("duration");
  const state = useMemo(() => stageBaseline(stage), [stage]);
  return <main className="notebook-input" aria-label="Notebook note entry baseline">
    <div className="chrome-title">Notebook</div>
    <div className="chrome-subtitle">Score · 1 / 1</div>
    <nav className="stage-picker" aria-label="Swipe stage reference">
      {(["pitch", "role", "duration"] as const).map((item) => <button key={item} aria-pressed={stage === item} onClick={() => setStage(item)}>{item}</button>)}
    </nav>
    <div className="paper">
      <div className="paper-title">Untitled score</div>
      <div className="source-label">Notebook paper</div>
      {[94, 282, 470].map((top) => <div key={top} className="paper-staff" style={{ top }} />)}
    </div>
    {/* The fixed viewport is the source overlay's measuring coordinate space. */}
    <SwipeOverlay state={state} />
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: NOTEBOOK_BASELINE_CONTEXT.dockHeight, zIndex: 30, background: "#202226", borderTop: "1px solid #393a3e" }}>
      <div style={{ display: "flex", gap: 4, height: 72, padding: "7px 6px", alignItems: "stretch" }}>
        <button style={drawerStyles.noteOrigin} aria-label="Note entry">
          <div style={drawerStyles.iconFrame}><NotebookGlyphPreview glyph="quarter" size={44} /></div>
          <span style={drawerStyles.label}>Note</span>
        </button>
        <button style={drawerStyles.category}><span style={{ color: "#D4A846", fontSize: 20 }}>3</span><span style={drawerStyles.label}>Tuplet</span></button>
        <button style={drawerStyles.category}><span style={{ color: "#D4A846", fontSize: 20 }}>♫</span><span style={drawerStyles.label}>Marks</span></button>
        <button style={drawerStyles.more} aria-label="More editing tools">•••</button>
      </div>
    </div>
  </main>;
}

// NotebookBottomTools.tsx note drawer row values copied from its source baseStyles.
const drawerStyles: Record<string, CSSProperties> = {
  noteOrigin: { flex: "1 1 0", minWidth: 0, height: 72, borderRadius: 11, border: "1px solid #d7cbb7", background: "#fffdf9", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, padding: 0 },
  category: { flex: "1 1 0", minWidth: 46, height: 72, borderRadius: 11, border: "1px solid #e7dfd2", background: "#fffdf9", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, padding: 0 },
  iconFrame: { height: 44, width: 56, display: "flex", alignItems: "center", justifyContent: "center", overflow: "visible" },
  label: { color: "#62543e", fontSize: 10, fontWeight: 700, letterSpacing: ".1px" },
  more: { width: 44, height: 44, alignSelf: "center", borderRadius: 10, border: "1px solid #ded5c7", background: "#f5f0e8", color: "#786f63", fontSize: 17 },
};

