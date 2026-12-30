import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, PanResponder, Platform, StyleSheet, Text, View } from "react-native";
import Svg, { Ellipse, Line } from "react-native-svg";
import { useTheme } from "@/contexts/ThemeContext";
import type { NotePickerChoice } from "@/lib/notebook-note-picker";
import {
  SWIPE, advanceSwipePitchAtEdge, finishSwipeEntry, moveSwipeEntry, rememberSwipeEntry, startSwipeEntry, swipeCancelPoint, swipeDurationBackY, swipePreviewLayout, swipeDurations, swipeRoles,
  type SwipeEntryResult, type SwipeEntryState, type SwipeRemembered, type SwipeRole,
} from "@/lib/notebook-swipe-entry";
import { NotebookGlyphPreview } from "./NotebookGlyph";
import { themeNotebookStyles } from "./notebook-theme";
import { notebookLedgerSteps } from "@/lib/notebook-ledger-lines";
import { measureInTouchSpace } from "@/lib/measure-in-touch-space";

export type NotebookSwipeChoice = SwipeEntryResult;
type Options = {
  ko: boolean;
  dockRef: React.RefObject<View | null>;
  width: number;
  /** Window-space top of the room the gesture may use, and the window height. */
  top: number;
  height: number;
  resetKey: string;
  /** Staff step of the note the next entry follows (0 top line … 8 bottom line). */
  pitchBase: number;
  onBegin: () => void;
  onChoose: (choice: NotebookSwipeChoice) => void;
};
type Session = { state: SwipeEntryState; dock?: { x: number; y: number } };
const initial: SwipeRemembered = { glyph: "quarter", role: "normal", dotted: false };

const roleWords = {
  ko: { strong: "강하게", normal: "보통", ghost: "고스트", rest: "쉼표" },
  en: { strong: "Strong", normal: "Normal", ghost: "Ghost", rest: "Rest" },
} as const;
const durationWords = {
  ko: { whole: "온", half: "2분", quarter: "4분", eighth: "8분", sixteenth: "16분", thirty_second: "32분" },
  en: { whole: "1/1", half: "1/2", quarter: "1/4", eighth: "1/8", sixteenth: "1/16", thirty_second: "1/32" },
} as const;

export function swipeSummary(state: SwipeEntryState, ko: boolean) {
  const lang = ko ? "ko" : "en";
  const parts: string[] = [];
  const rest = state.role === "rest";
  if (!rest) {
    const delta = state.pitchBase - state.pitch;
    parts.push(`${ko ? "높이" : "Pitch"} ${delta > 0 ? "+" : ""}${delta}`);
  }
  if (state.stage !== "pitch") parts.push(roleWords[lang][state.role]);
  parts.push(`${durationWords[lang][state.glyph]}${ko ? (rest ? "쉼표" : "음표") : (rest ? " rest" : " note")}${state.dotted ? (ko ? " · 점" : " · dotted") : ""}`);
  if (state.stack) parts.push(ko ? "쌓기" : "Stack");
  return parts.join(" · ");
}

export function useNotebookSwipeEntry(options: Options) {
  const { colors: C } = useTheme();
  const themed = useMemo(() => themeNotebookStyles(baseStyles, C), [C]);
  // Glyphs are engraved in black, so chips stay paper-white in both themes (as in the rest picker).
  const styles = useMemo(() => ({
    ...themed,
    chip: { ...themed.chip, backgroundColor: C.white },
    durationPreview: { ...themed.durationPreview, backgroundColor: C.white },
    selected: { ...themed.selected, backgroundColor: C.white, borderColor: C.accent },
    chipLetter: { ...themed.chipLetter, color: "#3d2f22" },
    summaryText: { ...themed.summaryText, color: C.text },
    hintText: { ...themed.hintText, color: C.textSecondary },
  }), [themed, C]);
  const latest = useRef(options); latest.current = options;
  const originRef = useRef<View>(null);
  const session = useRef<Session | null>(null);
  const saved = useRef<SwipeRemembered>(initial);
  const [choice, setChoice] = useState<NotePickerChoice>(initial);
  const [active, setActive] = useState(false);
  const [display, setDisplay] = useState<Session | null>(null);
  const suppressPointerPress = useRef(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressPress = useCallback(() => {
    suppressPointerPress.current = true;
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = setTimeout(() => { suppressPointerPress.current = false; }, 250);
  }, []);
  const cancel = useCallback(() => {
    if (session.current) suppressPress();
    session.current = null;
    setActive(false); setDisplay(null);
  }, [suppressPress]);
  const setAccessibleChoice = (patch: Partial<NotePickerChoice>) => {
    saved.current = { ...saved.current, ...patch } as SwipeRemembered;
    setChoice(saved.current);
  };
  useEffect(() => { cancel(); }, [options.resetKey, cancel]);
  useEffect(() => () => {
    session.current = null;
    if (pressTimer.current) clearTimeout(pressTimer.current);
  }, []);
  useEffect(() => {
    if (!active) return;
    if (Platform.OS !== "web") {
      const back = BackHandler.addEventListener("hardwareBackPress", () => { cancel(); return true; });
      return () => back.remove();
    }
    window.addEventListener("blur", cancel);
    return () => { window.removeEventListener("blur", cancel); };
  }, [active, cancel]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const current = session.current;
      if (!current) return;
      const next = advanceSwipePitchAtEdge(current.state);
      if (next === current.state) return;
      current.state = next;
      setDisplay({ ...current });
    }, SWIPE.edgeInterval);
    return () => clearInterval(timer);
  }, [active]);

  const finish = useCallback(() => {
    const current = session.current;
    if (!current) return;
    const result = finishSwipeEntry(current.state);
    suppressPress();
    cancel();
    if (!result) return;
    saved.current = rememberSwipeEntry(saved.current, result);
    setChoice(saved.current);
    latest.current.onChoose(result);
  }, [cancel, suppressPress]);
  // Web: a release over the drawer's own controls can arrive without the mouseup
  // the responder system needs, so the window also ends an active swipe (capture phase).
  useEffect(() => {
    if (!active || Platform.OS !== "web") return;
    // Some targets deliver pointerup without the compatibility mouseup.
    const events = ["pointerup", "mouseup", "touchend"] as const;
    const up = (event: Event) => {
      if ("touches" in event && (event as TouchEvent).touches.length > 0) return;
      if ("isPrimary" in event && !(event as PointerEvent).isPrimary) return;
      finish();
    };
    events.forEach((type) => window.addEventListener(type, up, true));
    return () => events.forEach((type) => window.removeEventListener(type, up, true));
  }, [active, finish]);

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: () => true,
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: ({ nativeEvent }) => {
      const start = { x: nativeEvent.pageX, y: nativeEvent.pageY };
      const current: Session = { state: startSwipeEntry(saved.current, latest.current.pitchBase, start, { top: latest.current.top, bottom: latest.current.height, width: latest.current.width }) };
      session.current = current;
      suppressPress();
      setActive(true);
      latest.current.onBegin();
      measureInTouchSpace(latest.current.dockRef.current, (x, y) => {
        if (session.current !== current) return;
        current.dock = { x, y };
        setDisplay({ ...current });
      });
    },
    onPanResponderStart: (event) => { if (event.nativeEvent.touches.length > 1) cancel(); },
    onPanResponderMove: (_event, movement) => {
      const current = session.current;
      if (!current) return;
      if (movement.numberActiveTouches > 1) { cancel(); return; }
      current.state = moveSwipeEntry(current.state, { x: movement.moveX, y: movement.moveY });
      setDisplay({ ...current });
    },
    onPanResponderRelease: () => finish(),
    onPanResponderTerminate: cancel,
    onPanResponderTerminationRequest: () => false,
  }), [cancel, suppressPress, finish]);

  return {
    active, choice, originRef, cancel, panHandlers: responder.panHandlers,
    consumePress: () => {
      const suppressed = suppressPointerPress.current;
      suppressPointerPress.current = false;
      return suppressed;
    },
    setAccessibleChoice,
    overlay: display?.dock
      ? <SwipeOverlay state={display.state} dock={display.dock} width={options.width} top={options.top} bottom={options.height} ko={options.ko} styles={styles} lineColor={C.textSecondary} accent={C.accent} />
      : null,
  };
}

const CHIP = 30;
function SwipeOverlay({ state, dock, width, top, bottom, ko, styles, lineColor, accent }: {
  state: SwipeEntryState; dock: { x: number; y: number }; width: number; top: number; bottom: number; ko: boolean; styles: typeof baseStyles; lineColor: string; accent: string;
}) {
  const local = (x: number, y: number) => ({ left: x - dock.x, top: y - dock.y });
  const chip = (x: number, y: number, size = CHIP) => ({ ...local(x - size / 2, y - size / 2), width: size, height: size, borderRadius: size / 2 });
  const durationChip = Math.min(54, state.durationStep - 4);
  const compactDurations = durationChip < 40;
  const rest = state.role === "rest";
  const preview = swipePreviewLayout(width, top, bottom, { x: state.start.x, y: dock.y });
  const { summaryWidth, staffY, staffHeight } = preview;
  const summaryX = state.stage === "pitch" ? preview.summaryX : (width - summaryWidth) / 2;
  const summaryY = state.stage === "pitch" ? preview.summaryY : top + 6;
  const step = 6;
  const staffWidth = Math.max(1, width - 16);
  const staffCenterY = staffHeight / 2;
  const ledgers = rest ? [] : notebookLedgerSteps(state.pitch);
  const cancelPoint = swipeCancelPoint(state);
  const cancelWidth = state.stage === "role" ? 44 : state.stage === "pitch" ? 60 : 96;
  return <View testID="notebook-swipe-entry" dataSet={{ stage: state.stage, settling: String(state.settling), pitch: String(state.pitch), durationStep: String(state.durationStep) }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.layer}>
    <View testID="notebook-swipe-summary" style={[styles.summary, local(summaryX, summaryY), { width: summaryWidth }, state.stage === "duration" && styles.durationSummary]}>
      {state.stage === "duration" && <View testID="notebook-swipe-selected-preview" style={styles.durationPreview}>
        <NotebookGlyphPreview glyph={rest ? `rest-${state.glyph}` : state.glyph} size={56} role={state.role === "rest" ? undefined : state.role} dotted={state.dotted} fit />
      </View>}
      <View style={styles.summaryCopy}>
        <Text style={styles.summaryText} numberOfLines={1}>{swipeSummary(state, ko)}</Text>
        <Text style={styles.hintText} numberOfLines={2}>{
        state.settling ? (ko ? "선택된 항목으로 손을 옮겨 계속하세요" : "Move to the selected item to continue")
          : state.stage === "pitch" ? (ko ? "↕ 높이 · 가장자리 유지 · ← 취소 · → 세기" : "↕ Pitch · hold edge · ← Cancel · → Role")
          : state.stage === "role" ? (ko ? "↔ 기호 선택 · ↑ 길이 · 왼쪽 끝 이전 · 오른쪽 끝 취소" : "↔ Symbols · ↑ Length · left end: back · right end: cancel")
            : rest ? (ko ? "↕ 길이 · 32분 아래 이전 · ← 점 · 놓으면 입력" : "↕ Length · below 1/32: back · ← Dot · release")
              : (ko ? "↕ 길이 · 32분 아래 이전 · ← 점 · → 쌓기" : "↕ Length · below 1/32: back · ← Dot · → Stack")
        }</Text>
      </View>
    </View>
    {state.stage === "pitch" && <View testID="notebook-swipe-pitch" style={[styles.staffCard, local(8, staffY), { width: staffWidth, height: staffHeight, overflow: "hidden" }]}>
      <Svg width={staffWidth} height={staffHeight} viewBox={`0 0 ${staffWidth} ${staffHeight}`}>
        {[0, 2, 4, 6, 8].map((line) => {
          const y = staffCenterY + (line - state.pitch) * step;
          return <Line key={line} x1={12} x2={staffWidth - 12} y1={y} y2={y} stroke={lineColor} strokeWidth={1} />;
        })}
        {ledgers.map((ledger) => {
          const y = staffCenterY + (ledger - state.pitch) * step;
          return <Line testID="notebook-swipe-ledger" key={ledger} x1={staffWidth / 2 - 18} x2={staffWidth / 2 + 18} y1={y} y2={y} stroke={lineColor} strokeWidth={1} />;
        })}
        {!rest && <Ellipse testID="notebook-swipe-note-head" cx={staffWidth / 2} cy={staffCenterY} rx={7} ry={5.1} fill={accent} />}
      </Svg>
    </View>}
    {state.stage === "role" && swipeRoles.map((role: SwipeRole, i) => <View key={role} testID={`notebook-swipe-role-${role}`} dataSet={{ selected: String(role === state.role) }}
      style={[styles.chip, chip(state.origin.x + i * SWIPE.roleSlot, state.origin.y, 40), role === state.role && styles.selected]}>
      <NotebookGlyphPreview glyph={role === "rest" ? "rest-quarter" : "quarter"} size={36}
        role={role === "rest" ? undefined : role} fit />
    </View>)}
    {state.stage === "duration" && <>
      {swipeDurations.map((glyph, i) => <View key={glyph} testID={`notebook-swipe-duration-${glyph}`} dataSet={{ selected: String(glyph === state.glyph) }}
        style={[styles.chip, chip(state.origin.x, state.origin.y - (i - state.durationBase) * state.durationStep, durationChip), glyph === state.glyph && styles.selected]}>
        {compactDurations
          ? <Text style={[styles.chipLetter, { fontSize: Math.max(10, Math.min(16, durationChip * 0.65)), lineHeight: durationChip - 2 }]}>{durationWords.en[glyph].replace("1/", "")}</Text>
          : <NotebookGlyphPreview glyph={rest ? `rest-${glyph}` : glyph} size={durationChip - 4} role={state.role === "rest" ? undefined : state.role} dotted={glyph === state.glyph && state.dotted} fit />}
      </View>)}
      <View testID="notebook-swipe-duration-back" style={[styles.cancel, { width: 72 }, local(state.origin.x - 36, swipeDurationBackY(state) + 2)]}>
        <Text style={styles.zoneText} numberOfLines={1}>{ko ? "↓ 이전" : "↓ Back"}</Text>
      </View>
      <View testID="notebook-swipe-dot" dataSet={{ dotted: String(state.dotted) }} style={[styles.zone, local(state.origin.x - SWIPE.dot - 44, state.origin.y - (swipeDurations.indexOf(state.glyph) - state.durationBase) * state.durationStep - 13), state.dotted && styles.zoneActive]}>
        <Text style={styles.zoneText}>{ko ? "점" : "Dot"}{state.dotted ? " ✓" : ""}</Text>
      </View>
      {!rest && <View testID="notebook-swipe-stack" dataSet={{ active: String(state.stack) }} style={[styles.zone, local(state.origin.x + SWIPE.stack, state.origin.y - (swipeDurations.indexOf(state.glyph) - state.durationBase) * state.durationStep - 13), state.stack && styles.zoneActive]}>
        <Text style={styles.zoneText}>{ko ? "쌓기" : "Stack"}</Text>
      </View>}
    </>}
    {state.stage === "role" && <View testID="notebook-swipe-back"
      style={[styles.cancel, styles.back, local(state.origin.x - SWIPE.roleSlot - 22, state.origin.y - 11)]}>
      <Text style={styles.zoneText} numberOfLines={1}>{ko ? "이전" : "Back"}</Text>
    </View>}
    <View testID="notebook-swipe-cancel" dataSet={{ hovered: String(state.cancelHovered) }}
      style={[styles.cancel, { width: cancelWidth, paddingHorizontal: 2 }, local(cancelPoint.x - cancelWidth / 2, cancelPoint.y - 11), state.cancelHovered && styles.zoneActive]}>
      <Text style={styles.zoneText} numberOfLines={1}>
        {state.stage === "pitch" ? (ko ? "← 취소" : "← Cancel") : state.stage === "role" ? (ko ? "취소" : "Cancel") : (ko ? "여기서 놓으면 취소" : "Release to cancel")}
      </Text>
    </View>
  </View>;
}

const baseStyles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFillObject, overflow: "visible", zIndex: 80, elevation: 22 },
  summary: { position: "absolute", backgroundColor: "#fffdf7", borderRadius: 8, borderWidth: 1, borderColor: "#d2b994", paddingHorizontal: 8, paddingVertical: 4 },
  durationSummary: { flexDirection: "row", alignItems: "center", gap: 8 },
  durationPreview: { width: 56, height: 56, backgroundColor: "#ffffff", borderRadius: 5, alignItems: "center", justifyContent: "center" },
  summaryCopy: { flexShrink: 1, minWidth: 0 },
  summaryText: { color: "#3d2f22", fontSize: 12, fontWeight: "800" },
  hintText: { color: "#7a6650", fontSize: 9, fontWeight: "600", marginTop: 1 },
  staffCard: { position: "absolute", backgroundColor: "#fffdf7", borderRadius: 8, borderWidth: 1, borderColor: "#d2b994" },
  chip: { position: "absolute", alignItems: "center", justifyContent: "center", backgroundColor: "#fffdf7", borderWidth: 1, borderColor: "#e3d6bf" },
  selected: { backgroundColor: "#f1e4c9", borderColor: "#d2b994", borderWidth: 2 },
  chipLetter: { color: "#3d2f22", fontSize: 13, fontWeight: "900", lineHeight: 14 },
  zone: { position: "absolute", minWidth: 44, height: 26, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: "#f5ece0", borderWidth: 1, borderColor: "#cdbb9e", paddingHorizontal: 6 },
  zoneActive: { backgroundColor: "#eed2bd", borderColor: "#ad7456" },
  zoneText: { color: "#634a38", fontSize: 10, fontWeight: "800" },
  cancel: { position: "absolute", width: 116, height: 22, paddingHorizontal: 6, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: "#f5ece0", borderWidth: 1, borderColor: "#cdbb9e" },
  back: { width: 44 },
});
