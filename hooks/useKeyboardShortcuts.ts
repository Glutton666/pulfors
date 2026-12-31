import { isLessonShown } from "@/lib/tutorial/lesson-store";
import { useEffect, useRef, useCallback } from "react";
import { AppState, Platform, TextInput } from "react-native";
import { getWebAlert } from "@/lib/alert";
import {
  matchesBinding,
  isEditableTarget,
  nativeKeyToCode,
  nativeKeyImpliesShift,
  type KeyBindingsMap,
  type NormalizedKeyEvent,
  type RecorderKeyboardActions,
} from "@/lib/keyboard-bindings";
import type { MetronomeEngine, BeatType } from "@/lib/metronome-engine";
import type { StopwatchTimerHandle } from "@/components/StopwatchTimer";
import type { ActiveModal } from "@/lib/modal-routing";
import type { DebouncedPersister } from "@/lib/persist";
import type { MetronomeSettings } from "@/lib/storage";
import type { DialConfig } from "@/lib/index.helpers";
import { createBeatResetShortcut } from "@/lib/beat-reset-shortcut";

export interface UseKeyboardShortcutsResult {
  /** 네이티브 뷰의 onKeyDown 이벤트에 연결할 핸들러 */
  handleNativeKeyDown: (nativeEvent: { key: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean }) => void;
  /** 네이티브 뷰의 onKeyUp 이벤트에 연결할 핸들러 */
  handleNativeKeyUp: (nativeEvent: { key: string }) => void;
}

export type BarSymbolShortcut = "repeat" | "jump_from" | "jump_to" | "volta" | "end";

export interface BarKeyboardActions {
  selectAdjacent: (direction: -1 | 1) => void;
  completeBlock: (firstBeat: number, secondBeat: number) => void;
  applySymbol: (symbol: BarSymbolShortcut) => void;
  copy: () => void;
  paste: () => void;
  toggleRepeatMode: () => void;
  getRepeatMode: () => "count" | "duration";
  setRepeatValue: (value: number) => void;
  addLayer: () => void;
  quickSave: () => void;
  openAudio: () => void;
  deleteSelected?: () => void;
  insertAfterSelected?: () => void;
  moveSelected?: (direction: -1 | 1) => void;
}

interface UseKeyboardShortcutsParams {
  // Stable refs — all captured at mount time (dep array is [])
  keyBindingsRef: React.MutableRefObject<KeyBindingsMap>;
  bpmRef: React.MutableRefObject<number>;
  barBpmRef: React.MutableRefObject<number>;
  updateBpmRef: React.MutableRefObject<(bpm: number) => void>;
  handleBarBpmChangeRef: React.MutableRefObject<(bpm: number) => void>;
  beatsPerMeasureRef: React.MutableRefObject<number>;
  updateTimeSignatureRef: React.MutableRefObject<(beats: number) => void>;
  barModeRef: React.MutableRefObject<boolean>;
  barStartBeatRef: React.MutableRefObject<number | null>;
  noteModeRef: React.MutableRefObject<boolean>;
  stopwatchTimerRef: React.MutableRefObject<StopwatchTimerHandle | null>;
  stopwatchTimerLandscapeRef: React.MutableRefObject<StopwatchTimerHandle | null>;
  subdivisionPatternRef: React.MutableRefObject<BeatType[]>;
  beatTypesRef: React.MutableRefObject<BeatType[]>;
  dialConfigRef: React.MutableRefObject<DialConfig>;
  handleNoteTogglePlayRef: React.MutableRefObject<(() => void) | null>;
  anyModalOpenRef: React.MutableRefObject<boolean>;
  notebookOwnsKeyboardRef?: React.MutableRefObject<boolean>;
  beatEditActionsRef?: React.MutableRefObject<{
    quickSave: () => void;
    denominator: (direction: -1 | 1) => void;
    reset: () => void;
  }>;
  showKbShortcutsRef: React.MutableRefObject<boolean>;
  showNativeKbHintRef: React.MutableRefObject<boolean>;
  engineRef: React.MutableRefObject<MetronomeEngine | null>;
  /** Set by the owner while audio startup is preparing but the engine is not running yet. */
  isPreparingRef?: React.MutableRefObject<boolean>;
  togglePlayPauseRef: React.MutableRefObject<() => void>;
  handleBarModeChangeRef: React.MutableRefObject<(toBarMode: boolean) => void>;
  handleAddBarRef: React.MutableRefObject<() => void>;
  applyCurrentBeatSubdivisionRef: React.MutableRefObject<() => boolean>;
  appendBarSubdivisionRef: React.MutableRefObject<(type: BeatType) => boolean>;
  removeBarSubdivisionRef: React.MutableRefObject<() => boolean>;
  barKeyboardActionsRef: React.MutableRefObject<BarKeyboardActions>;
  /** Asks for Premium like the Lab menu does; false keeps the Lab closed. */
  requireLabRef: React.MutableRefObject<() => boolean>;
  noteNextRef: React.MutableRefObject<(phase: "down" | "up" | "cancel") => void>;
  recorderKeyboardActionsRef: React.MutableRefObject<RecorderKeyboardActions | null>;
  // Stable setters from useState (identity stable across renders)
  setNoteMode: (v: boolean) => void;
  setBarStartBeat: React.Dispatch<React.SetStateAction<number | null>>;
  setShowKbShortcuts: React.Dispatch<React.SetStateAction<boolean>>;
  setShowNativeKbHint: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveModal: React.Dispatch<React.SetStateAction<ActiveModal>>;
  setBarLoopMode: React.Dispatch<React.SetStateAction<"loop" | "once">>;
  setBlockPlayMode: React.Dispatch<React.SetStateAction<"sequential" | "loop" | "random">>;
  setBeatsPerMeasure: React.Dispatch<React.SetStateAction<number>>;
  setBeatTypes: React.Dispatch<React.SetStateAction<BeatType[]>>;
  setBeatSubdivisions: React.Dispatch<React.SetStateAction<Record<string, BeatType[]>>>;
  setSubdivisionPattern: React.Dispatch<React.SetStateAction<BeatType[]>>;
  persistSettings: DebouncedPersister<MetronomeSettings>;
}

/**
 * Registers keyboard shortcut listeners for both web (window keydown/keyup) and
 * native (nativeKbDownRef / nativeKbUpRef). Extracted from useMetronomeScreen so
 * the ~300-line handler lives in one focused module.
 *
 * The effect has an empty dep array — all mutable state is accessed through stable
 * refs, so the listener is registered once at mount and cleaned up on unmount.
 */
export function useKeyboardShortcuts(params: UseKeyboardShortcutsParams): UseKeyboardShortcutsResult {
  const {
    keyBindingsRef, bpmRef, barBpmRef, updateBpmRef, handleBarBpmChangeRef,
    beatsPerMeasureRef, updateTimeSignatureRef,
    barModeRef, barStartBeatRef, noteModeRef, stopwatchTimerRef, stopwatchTimerLandscapeRef,
    subdivisionPatternRef, beatTypesRef, dialConfigRef, handleNoteTogglePlayRef, anyModalOpenRef,
    showKbShortcutsRef, showNativeKbHintRef, engineRef, isPreparingRef, notebookOwnsKeyboardRef, beatEditActionsRef,
    togglePlayPauseRef, setNoteMode, handleBarModeChangeRef, setShowKbShortcuts, setShowNativeKbHint,
    handleAddBarRef, applyCurrentBeatSubdivisionRef, appendBarSubdivisionRef, removeBarSubdivisionRef,
    barKeyboardActionsRef, requireLabRef, noteNextRef, recorderKeyboardActionsRef,
    setBarStartBeat, setActiveModal, setBarLoopMode, setBlockPlayMode, setBeatsPerMeasure, setBeatTypes,
    setBeatSubdivisions, setSubdivisionPattern, persistSettings,
  } = params;

  // 네이티브 키 핸들러 ref — useEffect 내부에서 등록·해제한다.
  const nativeKbDownRef = useRef<((e: NormalizedKeyEvent) => void) | null>(null);
  const nativeKbUpRef = useRef<((e: NormalizedKeyEvent) => void) | null>(null);

  useEffect(() => {
    const repeatTimerRef = { current: null as ReturnType<typeof setInterval> | null };
    const heldKeyRef = { current: "" };
    const repeatCountRef = { current: 0 };
    let barDurationDigits = "";
    let pendingBlockStart: number | null = null;
    let previousBarMode = barModeRef.current;
    let noteNextHeldCode = "";
    const resetShortcut = createBeatResetShortcut();

    const clearRepeat = () => {
      resetShortcut.clear();
      if (noteNextHeldCode) noteNextRef.current("cancel");
      noteNextHeldCode = "";
      if (repeatTimerRef.current) { clearInterval(repeatTimerRef.current); repeatTimerRef.current = null; }
      heldKeyRef.current = "";
      repeatCountRef.current = 0;
    };

    const isPlaybackEditLocked = () =>
      (engineRef.current?.getIsRunning() ?? false) || (isPreparingRef?.current ?? false) || !!notebookOwnsKeyboardRef?.current;

    const applyActiveBpm = (nextBpm: number) => {
      if (isPlaybackEditLocked()) {
        clearRepeat();
        return;
      }
      if (barModeRef.current) {
        handleBarBpmChangeRef.current(nextBpm);
      } else {
        updateBpmRef.current(nextBpm);
      }
    };

    const applyBpmDelta = (delta: number) => {
      const activeBpm = barModeRef.current ? barBpmRef.current : bpmRef.current;
      applyActiveBpm(activeBpm + delta);
    };

    const applyBeatDelta = (delta: number) => {
      if (isPlaybackEditLocked()) {
        clearRepeat();
        return;
      }
      updateTimeSignatureRef.current(beatsPerMeasureRef.current + delta);
    };

    const tapTimestamps: number[] = [];
    const TAP_RESET_MS = 2000;
    const TAP_MIN_TAPS = 2;

    const kb = () => keyBindingsRef.current;

    const handleKeyDown = (e: NormalizedKeyEvent) => {
      if (notebookOwnsKeyboardRef?.current) { clearRepeat(); return; }
      const recorderKeyboard = recorderKeyboardActionsRef.current;
      if (recorderKeyboard?.isActive() && e.code === "Escape") {
        e.preventDefault();
        recorderKeyboard.cancel();
        return;
      }
      if (isEditableTarget(e)) { resetShortcut.clear(); return; }

      const b = kb();
      const inNoteMode = noteModeRef.current;
      const inBarMode = barModeRef.current;
      const modalOpen = anyModalOpenRef.current || isLessonShown();
      if (previousBarMode !== inBarMode) {
        barDurationDigits = "";
        pendingBlockStart = null;
        previousBarMode = inBarMode;
      }

      if (modalOpen && recorderKeyboard?.isActive()) {
        if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
          e.preventDefault();
          recorderKeyboard.moveSelection(e.code === "ArrowLeft" ? -1 : 1);
        } else if (e.code === "Enter") {
          e.preventDefault();
          recorderKeyboard.confirm();
        } else if (e.code === "Escape") {
          e.preventDefault();
          recorderKeyboard.cancel();
        }
        return;
      }

      // Escape — priority: note mode → bar mode → shortcut modal → native hint → other modals
      if (matchesBinding(e, b.escape)) {
        if (e.repeat) { e.preventDefault(); return; }
        const hadBarSelection = barStartBeatRef.current !== null || pendingBlockStart !== null;
        barDurationDigits = "";
        pendingBlockStart = null;
        if (inNoteMode) { e.preventDefault(); setNoteMode(false); return; }
        if (inBarMode) {
          e.preventDefault();
          if (hadBarSelection) {
            barStartBeatRef.current = null;
            setBarStartBeat(null);
            return;
          }
          handleBarModeChangeRef.current(false);
          return;
        }
        if (showKbShortcutsRef.current) { e.preventDefault(); setShowKbShortcuts(false); return; }
        if (showNativeKbHintRef.current) { e.preventDefault(); setShowNativeKbHint(false); return; }
        if (modalOpen) return;
        return;
      }

      if (modalOpen) { resetShortcut.clear(); return; }

      // Shift+P — open Pulse Polygon from the keyboard settings binding.
      if (matchesBinding(e, b.openPolygon)) {
        e.preventDefault();
        if (!requireLabRef.current()) return;
        setActiveModal((prev) => (prev === "polygon" ? null : "polygon"));
        return;
      }

      // Space — play/pause (note mode: toggle note playback)
      if (matchesBinding(e, b.playPause)) {
        e.preventDefault();
        if (inNoteMode && handleNoteTogglePlayRef.current) {
          handleNoteTogglePlayRef.current();
        } else {
          togglePlayPauseRef.current();
        }
        return;
      }

      // Note mode: Space and next-queue are the only active shortcuts.
      if (inNoteMode) {
        resetShortcut.clear();
        if (matchesBinding(e, b.noteNext)) {
          e.preventDefault();
          if (e.repeat || noteNextHeldCode === e.code) return;
          noteNextHeldCode = e.code;
          noteNextRef.current("down");
        }
        return;
      }

      const playbackEditLocked = isPlaybackEditLocked();
      const playing = engineRef.current?.getIsRunning() ?? false;
      if (!inBarMode) {
        if (matchesBinding(e, b.beatQuickSave)) {
          e.preventDefault();
          if (!e.repeat && !playbackEditLocked) beatEditActionsRef?.current.quickSave();
          return;
        }
        if (matchesBinding(e, b.denominatorUp) || matchesBinding(e, b.denominatorDown)) {
          e.preventDefault();
          if (!playbackEditLocked) beatEditActionsRef?.current.denominator(matchesBinding(e, b.denominatorUp) ? 1 : -1);
          return;
        }
        if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey &&
            ["ArrowLeft", "ArrowRight"].includes(e.code)) {
          e.preventDefault();
          if (playbackEditLocked) { resetShortcut.clear(); return; }
          if (resetShortcut.press(e.code, performance.now(), e.repeat)) {
            beatEditActionsRef?.current.reset();
          }
          return;
        }
        resetShortcut.clear();
      }
      if (inBarMode && !playing) {
        if (matchesBinding(e, b.barDelete) || matchesBinding(e, b.barMoveLeft) || matchesBinding(e, b.barMoveRight)) {
          e.preventDefault();
          if (playbackEditLocked || e.repeat) return;
          if (matchesBinding(e, b.barDelete)) barKeyboardActionsRef.current.deleteSelected?.();
          else barKeyboardActionsRef.current.moveSelected?.(matchesBinding(e, b.barMoveLeft) ? -1 : 1);
          return;
        }
        if (matchesBinding(e, b.barPrevious) || matchesBinding(e, b.barNext)) {
          e.preventDefault();
          barKeyboardActionsRef.current.selectAdjacent(
            matchesBinding(e, b.barPrevious) ? -1 : 1,
          );
          barDurationDigits = "";
          return;
        }

        if (matchesBinding(e, b.barBlock)) {
          e.preventDefault();
          if (playbackEditLocked) return;
          const selected = barStartBeatRef.current;
          if (selected === null) return;
          if (pendingBlockStart === null) {
            pendingBlockStart = selected;
          } else if (pendingBlockStart !== selected) {
            barKeyboardActionsRef.current.completeBlock(pendingBlockStart, selected);
            pendingBlockStart = null;
          }
          return;
        }

        const symbolShortcuts: {
          binding: typeof b.barRepeat;
          symbol: BarSymbolShortcut;
        }[] = [
          { binding: b.barRepeat, symbol: "repeat" },
          { binding: b.barJumpFrom, symbol: "jump_from" },
          { binding: b.barJumpTo, symbol: "jump_to" },
          { binding: b.barVolta, symbol: "volta" },
          { binding: b.barEnd, symbol: "end" },
        ];
        for (const { binding, symbol } of symbolShortcuts) {
          if (matchesBinding(e, binding)) {
            e.preventDefault();
            if (playbackEditLocked) return;
            barKeyboardActionsRef.current.applySymbol(symbol);
            return;
          }
        }

        if (matchesBinding(e, b.barCopy)) {
          e.preventDefault();
          barKeyboardActionsRef.current.copy();
          return;
        }
        if (matchesBinding(e, b.barPaste)) {
          e.preventDefault();
          if (playbackEditLocked) return;
          barKeyboardActionsRef.current.paste();
          barDurationDigits = "";
          return;
        }
        if (matchesBinding(e, b.barRepeatMode)) {
          e.preventDefault();
          if (playbackEditLocked) return;
          barKeyboardActionsRef.current.toggleRepeatMode();
          barDurationDigits = "";
          return;
        }
        if (matchesBinding(e, b.barAddLayer)) {
          e.preventDefault();
          if (playbackEditLocked) return;
          barKeyboardActionsRef.current.addLayer();
          return;
        }
        if (matchesBinding(e, b.barQuickSave)) {
          e.preventDefault();
          barKeyboardActionsRef.current.quickSave();
          return;
        }
        if (matchesBinding(e, b.barOpenAudio)) {
          e.preventDefault();
          barKeyboardActionsRef.current.openAudio();
          return;
        }

        if (
          /^Digit[0-9]$/.test(e.code) &&
          e.shiftKey &&
          !e.ctrlKey &&
          !e.altKey &&
          !e.metaKey
        ) {
          e.preventDefault();
          if (playbackEditLocked) return;
          const digit = Number(e.code.slice(5));
          if (barKeyboardActionsRef.current.getRepeatMode() === "count") {
            barKeyboardActionsRef.current.setRepeatValue(digit);
            barDurationDigits = "";
          } else {
            barDurationDigits = `${barDurationDigits}${digit}`.slice(-4);
            if (barDurationDigits.length === 4) {
              const minutes = Number(barDurationDigits.slice(0, 2));
              const seconds = Number(barDurationDigits.slice(2));
              if (seconds < 60) {
                const totalSeconds = minutes * 60 + seconds;
                if (totalSeconds >= 1 && totalSeconds <= 59 * 60 + 59) {
                  barKeyboardActionsRef.current.setRepeatValue(totalSeconds);
                }
              }
              barDurationDigits = "";
            }
          }
          return;
        }
      }

      // Shift+Enter — apply the current subdivision pattern to the last beat
      // in beat mode. In bar mode Enter has a separate edit/add meaning below.
      if (
        !inBarMode &&
        matchesBinding(e, b.applySubdivision)
      ) {
        e.preventDefault();
        if (playbackEditLocked) return;
        applyCurrentBeatSubdivisionRef.current();
        return;
      }

      // Enter — append with no selection, otherwise insert after the selected
      // bar. Keep timer input confirmation ahead of this mode action.
      if (inBarMode && matchesBinding(e, b.barConfirm)) {
        const swRef = stopwatchTimerRef.current || stopwatchTimerLandscapeRef.current;
        if (swRef?.isTimerInputActive()) {
          e.preventDefault();
          swRef.handleEnterKey();
          return;
        }
        e.preventDefault();
        if (isPlaybackEditLocked() && barStartBeatRef.current === null) return;
        if (e.repeat) return;
        if (barStartBeatRef.current === null) {
          handleAddBarRef.current();
        } else {
          if (!isPlaybackEditLocked() && !e.repeat) barKeyboardActionsRef.current.insertAfterSelected?.();
        }
        barDurationDigits = "";
        pendingBlockStart = null;
        return;
      }

      // Enter — confirm timer input if active, otherwise tap tempo
      if (!inBarMode && matchesBinding(e, b.tapTempo)) {
        const swRef = stopwatchTimerRef.current || stopwatchTimerLandscapeRef.current;
        if (swRef?.isTimerInputActive()) {
          e.preventDefault();
          swRef.handleEnterKey();
          return;
        }
        e.preventDefault();
        if (playbackEditLocked) return;
        const now = performance.now();
        if (tapTimestamps.length > 0 && now - tapTimestamps[tapTimestamps.length - 1] > TAP_RESET_MS) {
          tapTimestamps.length = 0;
        }
        tapTimestamps.push(now);
        if (tapTimestamps.length >= TAP_MIN_TAPS) {
          const intervals: number[] = [];
          for (let i = 1; i < tapTimestamps.length; i++) {
            intervals.push(tapTimestamps[i] - tapTimestamps[i - 1]);
          }
          const avgMs = intervals.reduce((a, b) => a + b, 0) / intervals.length;
          const tapBpm = Math.round(60000 / avgMs);
          if (tapBpm >= 20 && tapBpm <= 300) {
            applyActiveBpm(tapBpm);
          }
        }
        if (tapTimestamps.length > 8) tapTimestamps.splice(0, tapTimestamps.length - 8);
        return;
      }

      // Arrow Up/Down — beats ±1 (with key-repeat acceleration)
      if (matchesBinding(e, b.bpmUp) || matchesBinding(e, b.bpmDown)) {
        e.preventDefault();
        if (playbackEditLocked) return;
        const delta = matchesBinding(e, b.bpmUp) ? 1 : -1;
        applyBeatDelta(delta);
        if (heldKeyRef.current !== e.code) {
          clearRepeat();
          heldKeyRef.current = e.code;
          repeatCountRef.current = 0;
          repeatTimerRef.current = setInterval(() => {
            repeatCountRef.current++;
            const d = repeatCountRef.current > 10 ? delta * 2 : delta;
            applyBeatDelta(d);
          }, 150);
        }
        return;
      }

      // Arrow Left/Right — BPM ±5 (with key-repeat acceleration)
      if (matchesBinding(e, b.bpmRight) || matchesBinding(e, b.bpmLeft)) {
        e.preventDefault();
        if (playbackEditLocked) return;
        const delta = matchesBinding(e, b.bpmRight) ? 5 : -5;
        applyBpmDelta(delta);
        if (heldKeyRef.current !== e.code) {
          clearRepeat();
          heldKeyRef.current = e.code;
          repeatCountRef.current = 0;
          repeatTimerRef.current = setInterval(() => {
            repeatCountRef.current++;
            const step = repeatCountRef.current > 10 ? 20 : repeatCountRef.current > 5 ? 10 : 5;
            const d = matchesBinding(e, b.bpmRight) ? step : -step;
            applyBpmDelta(d);
          }, 120);
        }
        return;
      }

      // Tab — menu toggle
      if (!inBarMode && matchesBinding(e, b.toggleMenu)) {
        e.preventDefault();
        setActiveModal((prev) => (prev === "menu" ? null : "menu"));
        return;
      }

      // W — stopwatch toggle
      if (matchesBinding(e, b.toggleStopwatch)) {
        e.preventDefault();
        const ref = stopwatchTimerRef.current || stopwatchTimerLandscapeRef.current;
        if (ref) ref.openStopwatch();
        return;
      }

      // T — timer toggle
      if (matchesBinding(e, b.toggleTimer)) {
        e.preventDefault();
        const ref = stopwatchTimerRef.current || stopwatchTimerLandscapeRef.current;
        if (ref) ref.openTimer();
        return;
      }

      // P — Practice Book
      if (matchesBinding(e, b.openPracticeBook)) {
        e.preventDefault();
        setActiveModal((prev) => (prev === "practiceBook" ? null : "practiceBook"));
        return;
      }

      // ? — shortcut list (web) / hint overlay (native)
      if (matchesBinding(e, b.showShortcuts) || (Platform.OS !== "web" && e.key === "?")) {
        e.preventDefault();
        if (Platform.OS === "web") {
          setShowKbShortcuts((prev) => !prev);
        } else {
          setShowNativeKbHint((prev) => !prev);
        }
        return;
      }

      // S/A/N/M — add subdivisions in bar mode, beats in beat mode
      if (!playing && inBarMode) {
        const barSubdivisionShortcuts: { binding: typeof b.addBeatStrong; type: BeatType }[] = [
          { binding: b.addBeatStrong, type: "strong" },
          { binding: b.addBeatAccent, type: "accent" },
          { binding: b.addBeatNormal, type: "normal" },
          { binding: b.addBeatMute, type: "mute" },
        ];
        for (const { binding, type } of barSubdivisionShortcuts) {
          if (matchesBinding(e, binding)) {
            e.preventDefault();
            if (playbackEditLocked) return;
            appendBarSubdivisionRef.current(type);
            return;
          }
        }

        // Backspace — remove the selected bar's final subdivision cell.
        if (matchesBinding(e, b.barRemoveSubdivision)) {
          e.preventDefault();
          if (playbackEditLocked) return;
          removeBarSubdivisionRef.current();
          return;
        }
      }

      if (!playing && !barModeRef.current && !noteModeRef.current) {
        const addBeatShortcuts: { binding: typeof b.addBeatStrong; type: BeatType }[] = [
          { binding: b.addBeatStrong, type: "strong" },
          { binding: b.addBeatAccent, type: "accent" },
          { binding: b.addBeatNormal, type: "normal" },
          { binding: b.addBeatMute,   type: "mute" },
        ];
        for (const { binding, type } of addBeatShortcuts) {
          if (matchesBinding(e, binding)) {
            e.preventDefault();
            if (playbackEditLocked) return;
            const cur = beatsPerMeasureRef.current;
            if (cur < 16) {
              const newBeats = cur + 1;
              const newTypes: BeatType[] = [...beatTypesRef.current, type];
               beatsPerMeasureRef.current = newBeats;
               beatTypesRef.current = newTypes;
               dialConfigRef.current.beatsPerMeasure = newBeats;
               dialConfigRef.current.beatTypes = newTypes;
              setBeatsPerMeasure(newBeats);
              setBeatTypes(newTypes);
              engineRef.current?.setBeatsPerMeasure(newBeats);
              engineRef.current?.setBeatTypes(newTypes);
              if (!inBarMode) persistSettings({ beatsPerMeasure: newBeats });
            }
            return;
          }
        }

        // D — remove last beat
        if (matchesBinding(e, b.removeBeat)) {
          e.preventDefault();
          if (playbackEditLocked) return;
          const cur = beatsPerMeasureRef.current;
          if (cur > 1) {
            const newBeats = cur - 1;
            const newTypes = beatTypesRef.current.slice(0, newBeats);
             const cleanedSubdivisions = Object.fromEntries(
               Object.entries(dialConfigRef.current.beatSubdivisions)
                 .filter(([key]) => Number(key) < newBeats),
             );
             beatsPerMeasureRef.current = newBeats;
             beatTypesRef.current = newTypes;
             dialConfigRef.current.beatsPerMeasure = newBeats;
             dialConfigRef.current.beatTypes = newTypes;
             dialConfigRef.current.beatSubdivisions = cleanedSubdivisions;
            setBeatsPerMeasure(newBeats);
            setBeatTypes(newTypes);
             setBeatSubdivisions(cleanedSubdivisions);
             engineRef.current?.setAllBeatSubdivisions(cleanedSubdivisions);
            engineRef.current?.setBeatsPerMeasure(newBeats);
            engineRef.current?.setBeatTypes(newTypes);
             if (!inBarMode) {
               persistSettings({
                 beatsPerMeasure: newBeats,
                 beatSubdivisions: cleanedSubdivisions,
               });
             }
          }
          return;
        }
      }

      // Shift+S/A/N/M — add subdivision cell (beat mode only, not while playing)
      if (!playing && !barModeRef.current && !noteModeRef.current) {
        const addSubShortcuts: { binding: typeof b.addSubStrong; type: BeatType }[] = [
          { binding: b.addSubStrong, type: "strong" },
          { binding: b.addSubAccent, type: "accent" },
          { binding: b.addSubNormal, type: "normal" },
          { binding: b.addSubMute,   type: "mute" },
        ];
        for (const { binding, type } of addSubShortcuts) {
          if (matchesBinding(e, binding)) {
            e.preventDefault();
            if (playbackEditLocked) return;
            const p = subdivisionPatternRef.current;
            if (p.length < 9) {
              const newP: BeatType[] = [...p, type];
               subdivisionPatternRef.current = newP;
               dialConfigRef.current.subdivisionPattern = newP;
              setSubdivisionPattern(newP);
              persistSettings({ subdivisionPattern: newP });
            }
            return;
          }
        }

        // Shift+D — remove last subdivision cell
        if (matchesBinding(e, b.removeSub)) {
          e.preventDefault();
          if (playbackEditLocked) return;
          const p = subdivisionPatternRef.current;
          if (p.length > 1) {
            const newP = p.slice(0, -1);
             subdivisionPatternRef.current = newP;
             dialConfigRef.current.subdivisionPattern = newP;
            setSubdivisionPattern(newP);
            persistSettings({ subdivisionPattern: newP });
          }
          return;
        }
      }

      // 0 — cycle subdivision cell types (beat mode only)
      if (!barModeRef.current && !noteModeRef.current && matchesBinding(e, b.cycleBeatTypes)) {
        e.preventDefault();
        if (playbackEditLocked) return;
        const subCycleOrder: BeatType[] = ["strong", "accent", "normal", "mute"];
        const prev = subdivisionPatternRef.current;
        const first = prev[0] || "normal";
        const idx = subCycleOrder.indexOf(first as BeatType);
        const next = subCycleOrder[(idx + 1) % subCycleOrder.length];
        const newP = prev.map(() => next) as BeatType[];
         subdivisionPatternRef.current = newP;
         dialConfigRef.current.subdivisionPattern = newP;
        setSubdivisionPattern(newP);
        persistSettings({ subdivisionPattern: newP });
        return;
      }

      // Digit keys — forward to active timer input only
      if (/^Digit[0-9]$/.test(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const swRef = stopwatchTimerRef.current || stopwatchTimerLandscapeRef.current;
        if (swRef?.isTimerInputActive()) {
          const digit = e.code.slice(5);
          swRef.handleDigit(digit);
          return;
        }
      }

      // L — loop mode toggle (bar mode)
      if (inBarMode && matchesBinding(e, b.loopToggle)) {
        e.preventDefault();
        if (playbackEditLocked) return;
        setBarLoopMode((prev) => (prev === "once" ? "loop" : "once"));
        return;
      }

      // G — block play mode cycle (bar mode)
      if (inBarMode && matchesBinding(e, b.blockPlayModeNext)) {
        e.preventDefault();
        if (playbackEditLocked) return;
        setBlockPlayMode((prev) => {
          const order: ("sequential" | "loop" | "random")[] = ["sequential", "loop", "random"];
          const idx = order.indexOf(prev);
          return order[(idx + 1) % order.length];
        });
        return;
      }
    };

    const handleKeyUp = (e: NormalizedKeyEvent) => {
      if (["ControlLeft", "ControlRight", "MetaLeft", "MetaRight"].includes(e.code)) resetShortcut.clear();
      if (e.code === noteNextHeldCode) {
        noteNextHeldCode = "";
        noteNextRef.current("up");
      }
      if (e.code === heldKeyRef.current) clearRepeat();
    };

    if (Platform.OS === "web") {
      // RN Web Pressable consumes Enter on a focused row before a bubbling
      // listener sees it. Own this one editing key before it toggles selection.
      // A focused note-next button would otherwise also press itself on Enter.
      const selectedRowEnter = (e: KeyboardEvent) => {
        if (e.defaultPrevented || anyModalOpenRef.current || isLessonShown() || isEditableTarget(e)) return;
        const target = e.target as HTMLElement | null;
        const barRow = barModeRef.current && matchesBinding(e, kb().barConfirm) &&
          target?.closest?.('[data-testid^="bar-row-"]');
        const noteNext = noteModeRef.current && matchesBinding(e, kb().noteNext) &&
          target?.closest?.('[data-testid="note-next-entry"]');
        if (!barRow && !noteNext) return;
        handleKeyDown(e);
        if (e.defaultPrevented) e.stopImmediatePropagation();
      };
      const webKeyDown = (e: KeyboardEvent) => {
        if (!e.defaultPrevented && !getWebAlert()) handleKeyDown(e);
      };
      const webKeyUp = (e: KeyboardEvent) => handleKeyUp(e);
      const visibilityChanged = () => {
        if (document.visibilityState !== "visible") clearRepeat();
      };
      window.addEventListener("keydown", webKeyDown);
      window.addEventListener("keydown", selectedRowEnter, true);
      window.addEventListener("keyup", webKeyUp);
      window.addEventListener("blur", clearRepeat);
      window.addEventListener("pagehide", clearRepeat);
      document.addEventListener("visibilitychange", visibilityChanged);
      return () => {
        clearRepeat();
        window.removeEventListener("keydown", webKeyDown);
        window.removeEventListener("keydown", selectedRowEnter, true);
        window.removeEventListener("keyup", webKeyUp);
        window.removeEventListener("blur", clearRepeat);
        window.removeEventListener("pagehide", clearRepeat);
        document.removeEventListener("visibilitychange", visibilityChanged);
      };
    } else {
      nativeKbDownRef.current = handleKeyDown;
      nativeKbUpRef.current = handleKeyUp;
      const subscription = AppState.addEventListener("change", (state) => {
        if (state !== "active") clearRepeat();
      });
      return () => {
        clearRepeat();
        subscription.remove();
        nativeKbDownRef.current = null;
        nativeKbUpRef.current = null;
      };
    }
  }, []);

  // ── 네이티브 키 어댑터 ──────────────────────────────────────────────────────
  // 네이티브 뷰의 onKeyDown/onKeyUp 이벤트를 NormalizedKeyEvent로 변환해 핸들러에 전달한다.
  // 웹에서는 window.addEventListener가 직접 처리하므로 이 콜백은 호출되지 않는다.
  const handleNativeKeyDown = useCallback((nativeEvent: {
    key: string;
    shiftKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    metaKey?: boolean;
  }) => {
    if (!nativeKbDownRef.current) return;
    if (TextInput.State?.currentlyFocusedInput?.()) return;
    const e: NormalizedKeyEvent = {
      code: nativeKeyToCode(nativeEvent.key),
      key: nativeEvent.key,
      shiftKey: nativeEvent.shiftKey ?? nativeKeyImpliesShift(nativeEvent.key),
      ctrlKey: nativeEvent.ctrlKey ?? false,
      altKey: nativeEvent.altKey ?? false,
      metaKey: nativeEvent.metaKey ?? false,
      preventDefault: () => {},
      target: null,
    };
    nativeKbDownRef.current(e);
  }, []); // nativeKbDownRef is a stable ref

  const handleNativeKeyUp = useCallback((nativeEvent: { key: string }) => {
    if (!nativeKbUpRef.current) return;
    const e: NormalizedKeyEvent = {
      code: nativeKeyToCode(nativeEvent.key),
      key: nativeEvent.key,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      preventDefault: () => {},
      target: null,
    };
    nativeKbUpRef.current(e);
  }, []); // nativeKbUpRef is a stable ref

  return { handleNativeKeyDown, handleNativeKeyUp };
}
