import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, PanResponder, Platform, StyleSheet, Text, View } from "react-native";
import Svg, { Ellipse, Line } from "react-native-svg";
import { useTheme } from "@/contexts/ThemeContext";
import type { NotePickerChoice } from "@/lib/notebook-note-picker";
import {
  SWIPE, finishSwipeEntry, moveSwipeEntry, rememberSwipeEntry, startSwipeEntry, swipeDurations, swipeRoleLetter, swipeRoles,
  type SwipeEntryResult, type SwipeEntryState, type SwipeRemembered, type SwipeRole,
} from "@/lib/notebook-swipe-entry";
import { NotebookGlyphPreview } from "./NotebookGlyph";
import { themeNotebookStyles } from "./notebook-theme";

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
    parts.push(`${ko ? "높이" : "Pitch"} ${delta > 0 ? "+" : ""}${delta}${state.pinned.length ? ` (${ko ? "화음" : "chord"} ${new Set([...state.pinned, state.pitch]).size})` : ""}`);
  }
  if (state.stage !== "pitch") parts.push(`${swipeRoleLetter[state.role]} ${roleWords[lang][state.role]}`);
  parts.push(`${durationWords[lang][state.glyph]}${ko ? "음표" : ""}${state.dotted ? (ko ? " · 점" : " · dotted") : ""}`);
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
    selected: { ...themed.selected, backgroundColor: C.white, borderColor: C.accent },
    chipLetter: { ...themed.chipLetter, color: "#3d2f22" },
    chipWord: { ...themed.chipWord, color: "#7a6650" },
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
      const current: Session = { state: startSwipeEntry(saved.current, latest.current.pitchBase, start, { top: latest.current.top, bottom: latest.current.height }) };
      session.current = current;
      suppressPress();
      setActive(true);
      latest.current.onBegin();
      latest.current.dockRef.current?.measureInWindow((x, y) => {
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
      ? <SwipeOverlay state={display.state} dock={display.dock} width={options.width} top={options.top} ko={options.ko} styles={styles} lineColor={C.textSecondary} accent={C.accent} />
      : null,
  };
}

const CHIP = 30;
function SwipeOverlay({ state, dock, width, top, ko, styles, lineColor, accent }: {
  state: SwipeEntryState; dock: { x: number; y: number }; width: number; top: number; ko: boolean; styles: typeof baseStyles; lineColor: string; accent: string;
}) {
  const local = (x: number, y: number) => ({ left: x - dock.x, top: y - dock.y });
  const chip = (x: number, y: number, size = CHIP) => ({ ...local(x - size / 2, y - size / 2), width: size, height: size, borderRadius: size / 2 });
  const durationChip = Math.min(CHIP, state.durationStep - 2);
  const lang = ko ? "ko" : "en";
  const rest = state.role === "rest";
  const summaryWidth = Math.min(260, width - 16);
  const summaryX = Math.max(8, Math.min(width - summaryWidth - 8, state.last.x - summaryWidth / 2));
  // Above the finger: the drawer sits low and the screen ends close below it.
  const summaryY = Math.max(top, state.last.y - 92);
  const staffX = Math.max(8, Math.min(width - 80, state.last.x - 36));
  const staffY = Math.max(top, summaryY - 102);
  const step = 6, staffTop = 24;
  const heads = state.stage === "pitch" ? [...new Set([...state.pinned, state.pitch])] : [];
  return <View testID="notebook-swipe-entry" dataSet={{ stage: state.stage, durationStep: String(state.durationStep) }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.layer}>
    <View testID="notebook-swipe-summary" style={[styles.summary, local(summaryX, summaryY), { width: summaryWidth }]}>
      <Text style={styles.summaryText} numberOfLines={1}>{swipeSummary(state, ko)}</Text>
      <Text style={styles.hintText} numberOfLines={1}>{
        state.stage === "pitch" ? (ko ? "위아래 높이 · 왼쪽 튕기면 화음 찍기 · 오른쪽 세기" : "Up/down pitch · flick left to add chord note · right for role")
          : state.stage === "role" ? (ko ? "좌우로 S·A·N·M · 위로 길이 · 왼쪽 끝 높이로" : "Sideways S·A·N·M · up for length · far left back")
            : rest ? (ko ? "위아래 길이 · 왼쪽 밀면 점 · 놓으면 입력" : "Up/down length · push left for dot · release")
              : (ko ? "위아래 길이 · 왼쪽 밀면 점 · 오른쪽 끝에서 놓으면 쌓기" : "Up/down length · push left for dot · release far right to stack")
      }</Text>
    </View>
    {state.stage === "pitch" && <View testID="notebook-swipe-pitch" style={[styles.staffCard, local(staffX, staffY)]}>
      <Svg width={72} height={96}>
        {[0, 2, 4, 6, 8].map((line) => <Line key={line} x1={6} x2={66} y1={staffTop + line * step} y2={staffTop + line * step} stroke={lineColor} strokeWidth={1} />)}
        {heads.map((head) => <React.Fragment key={head}>
          {(head < 0 || head > 8) && Array.from({ length: Math.floor(Math.abs(head < 0 ? head : head - 8) / 2) }, (_, i) => {
            const y = staffTop + (head < 0 ? -(i + 1) * 2 : 8 + (i + 1) * 2) * step;
            return <Line key={`ledger-${i}`} x1={26} x2={46} y1={y} y2={y} stroke={lineColor} strokeWidth={1} />;
          })}
          <Ellipse cx={36} cy={staffTop + head * step} rx={5.5} ry={4.2} fill={head === state.pitch ? accent : lineColor} />
        </React.Fragment>)}
      </Svg>
    </View>}
    {state.stage === "role" && swipeRoles.map((role: SwipeRole, i) => <View key={role} testID={`notebook-swipe-role-${role}`} dataSet={{ selected: String(role === state.role) }}
      style={[styles.chip, chip(state.origin.x + i * SWIPE.roleSlot, state.origin.y), role === state.role && styles.selected]}>
      <Text style={[styles.chipLetter, role === state.role && { color: accent }]}>{swipeRoleLetter[role]}</Text>
      <Text style={styles.chipWord} numberOfLines={1}>{roleWords[lang][role]}</Text>
    </View>)}
    {state.stage === "duration" && <>
      {swipeDurations.map((glyph, i) => <View key={glyph} testID={`notebook-swipe-duration-${glyph}`} dataSet={{ selected: String(glyph === state.glyph) }}
        style={[styles.chip, chip(state.origin.x, state.origin.y - (i - state.durationBase) * state.durationStep, durationChip), glyph === state.glyph && styles.selected]}>
        <NotebookGlyphPreview glyph={rest ? `rest-${glyph}` : glyph} size={Math.min(18, durationChip - 6)} role={state.role === "rest" ? undefined : state.role} dotted={glyph === state.glyph && state.dotted} />
      </View>)}
      <View testID="notebook-swipe-dot" dataSet={{ dotted: String(state.dotted) }} style={[styles.zone, local(state.origin.x - SWIPE.dot - 44, state.origin.y - 13), state.dotted && styles.zoneActive]}>
        <Text style={styles.zoneText}>{ko ? "점" : "Dot"}{state.dotted ? " ✓" : ""}</Text>
      </View>
      {!rest && <View testID="notebook-swipe-stack" dataSet={{ active: String(state.stack) }} style={[styles.zone, local(state.origin.x + SWIPE.stack, state.origin.y - 13), state.stack && styles.zoneActive]}>
        <Text style={styles.zoneText}>{ko ? "쌓기" : "Stack"}</Text>
      </View>}
    </>}
    {state.stage !== "pitch" && <View testID="notebook-swipe-cancel" dataSet={{ hovered: String(state.cancelHovered) }}
      style={[styles.cancel, local(state.start.x - 50, state.start.y - 11), state.cancelHovered && styles.zoneActive]}>
      <Text style={styles.zoneText} numberOfLines={1}>{ko ? "여기서 놓으면 취소" : "Release to cancel"}</Text>
    </View>}
  </View>;
}

const baseStyles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFillObject, overflow: "visible", zIndex: 80, elevation: 22 },
  summary: { position: "absolute", backgroundColor: "#fffdf7", borderRadius: 8, borderWidth: 1, borderColor: "#d2b994", paddingHorizontal: 8, paddingVertical: 4 },
  summaryText: { color: "#3d2f22", fontSize: 12, fontWeight: "800" },
  hintText: { color: "#7a6650", fontSize: 9, fontWeight: "600", marginTop: 1 },
  staffCard: { position: "absolute", backgroundColor: "#fffdf7", borderRadius: 8, borderWidth: 1, borderColor: "#d2b994" },
  chip: { position: "absolute", alignItems: "center", justifyContent: "center", backgroundColor: "#fffdf7", borderWidth: 1, borderColor: "#e3d6bf" },
  selected: { backgroundColor: "#f1e4c9", borderColor: "#d2b994", borderWidth: 2 },
  chipLetter: { color: "#3d2f22", fontSize: 13, fontWeight: "900", lineHeight: 14 },
  chipWord: { color: "#7a6650", fontSize: 6.5, fontWeight: "700" },
  zone: { position: "absolute", minWidth: 44, height: 26, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: "#f5ece0", borderWidth: 1, borderColor: "#cdbb9e", paddingHorizontal: 6 },
  zoneActive: { backgroundColor: "#eed2bd", borderColor: "#ad7456" },
  zoneText: { color: "#634a38", fontSize: 10, fontWeight: "800" },
  cancel: { position: "absolute", minWidth: 84, height: 22, paddingHorizontal: 6, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: "#f5ece0", borderWidth: 1, borderColor: "#cdbb9e" },
});
