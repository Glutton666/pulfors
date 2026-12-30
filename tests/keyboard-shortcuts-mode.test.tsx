/** @jest-environment jsdom */

import { act, renderHook } from "@testing-library/react";
import { Platform } from "react-native";
import {
  DEFAULT_BINDINGS,
  type KeyBindingsMap,
  type RecorderKeyboardActions,
} from "@/lib/keyboard-bindings";
import {
  useKeyboardShortcuts,
  type BarKeyboardActions,
} from "@/hooks/useKeyboardShortcuts";

type TestState = {
  barMode: { current: boolean };
  noteMode: { current: boolean };
  barStartBeat: { current: number | null };
  engine: { current: { getIsRunning: () => boolean } | null };
  addBar: jest.Mock;
  applyBeatSubdivision: jest.Mock;
  appendBarSubdivision: jest.Mock;
  removeBarSubdivision: jest.Mock;
  setBarStartBeat: jest.Mock;
  tapTempo: jest.Mock;
  requireLab: jest.Mock;
  setActiveModal: jest.Mock;
  noteNext: jest.Mock;
  modalOpen: { current: boolean };
  recorderKeyboard: { current: RecorderKeyboardActions | null };
};

function makeTestState(): TestState {
  return {
    barMode: { current: true },
    noteMode: { current: false },
    barStartBeat: { current: 2 },
    engine: { current: { getIsRunning: () => false } },
    addBar: jest.fn(),
    applyBeatSubdivision: jest.fn(),
    appendBarSubdivision: jest.fn(),
    removeBarSubdivision: jest.fn(),
    setBarStartBeat: jest.fn(),
    tapTempo: jest.fn(),
    requireLab: jest.fn(() => true),
    setActiveModal: jest.fn(),
    noteNext: jest.fn(),
    modalOpen: { current: false },
    recorderKeyboard: { current: null },
  };
}

function renderShortcuts(state: TestState) {
  const keyBindingsRef = { current: DEFAULT_BINDINGS as KeyBindingsMap };
  const noopRef = { current: jest.fn() };
  const updateBeats = jest.fn();
  const stateSetter = jest.fn();
  const barKeyboardActions: BarKeyboardActions = {
    selectAdjacent: jest.fn(),
    completeBlock: jest.fn(),
    applySymbol: jest.fn(),
    copy: jest.fn(),
    paste: jest.fn(),
    toggleRepeatMode: jest.fn(),
    getRepeatMode: jest.fn(() => "count"),
    setRepeatValue: jest.fn(),
    addLayer: jest.fn(),
    quickSave: jest.fn(),
    openAudio: jest.fn(),
    deleteSelected: jest.fn(),
    insertAfterSelected: jest.fn(),
    moveSelected: jest.fn(),
  };
  const beatEditActions = { quickSave: jest.fn(), denominator: jest.fn(), reset: jest.fn() };

  const hook = renderHook(() =>
    useKeyboardShortcuts({
      keyBindingsRef,
      bpmRef: { current: 120 },
      barBpmRef: { current: 120 },
      updateBpmRef: noopRef,
      handleBarBpmChangeRef: noopRef,
      beatsPerMeasureRef: { current: 4 },
      updateTimeSignatureRef: { current: updateBeats },
      barModeRef: state.barMode,
      barStartBeatRef: state.barStartBeat,
      noteModeRef: state.noteMode,
      stopwatchTimerRef: { current: null },
      stopwatchTimerLandscapeRef: { current: null },
      subdivisionPatternRef: { current: ["normal"] },
      beatTypesRef: { current: ["strong", "normal", "normal", "normal"] },
      dialConfigRef: { current: {} as never },
      handleNoteTogglePlayRef: { current: null },
      anyModalOpenRef: state.modalOpen,
      showKbShortcutsRef: { current: false },
      showNativeKbHintRef: { current: false },
      engineRef: state.engine as never,
      togglePlayPauseRef: noopRef,
      handleBarModeChangeRef: noopRef,
      handleAddBarRef: { current: state.addBar },
      applyCurrentBeatSubdivisionRef: { current: state.applyBeatSubdivision },
      appendBarSubdivisionRef: { current: state.appendBarSubdivision },
      removeBarSubdivisionRef: { current: state.removeBarSubdivision },
      barKeyboardActionsRef: { current: barKeyboardActions },
      beatEditActionsRef: { current: beatEditActions },
      requireLabRef: { current: state.requireLab },
      noteNextRef: { current: state.noteNext },
      recorderKeyboardActionsRef: state.recorderKeyboard,
      setNoteMode: stateSetter,
      setBarStartBeat: state.setBarStartBeat,
      setShowKbShortcuts: stateSetter,
      setShowNativeKbHint: stateSetter,
      setActiveModal: state.setActiveModal,
      setBarLoopMode: stateSetter,
      setBlockPlayMode: stateSetter,
      setBeatsPerMeasure: stateSetter,
      setBeatTypes: stateSetter,
      setBeatSubdivisions: stateSetter,
      setSubdivisionPattern: stateSetter,
      persistSettings: {
        flush: jest.fn(),
        cancel: jest.fn(),
        getStatus: jest.fn(),
        subscribeStatus: jest.fn(),
      } as never,
    }),
  );
  return { ...hook, barKeyboardActions, beatEditActions, updateBeats, updateBpm: noopRef.current, keyBindingsRef };
}

function press(code: string, init: KeyboardEventInit = {}) {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        code,
        key: code.startsWith("Key") ? code.slice(3).toLowerCase() : code,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });
}

describe("mode-specific keyboard shortcuts", () => {
  it("keeps Delete separate from Backspace and moves only via Ctrl arrows", () => {
    const state = makeTestState();
    const { unmount, barKeyboardActions } = renderShortcuts(state);
    press("Delete");
    expect(barKeyboardActions.deleteSelected).toHaveBeenCalledTimes(1);
    expect(state.removeBarSubdivision).not.toHaveBeenCalled();
    press("ArrowLeft", { ctrlKey: true });
    press("ArrowRight", { ctrlKey: true });
    expect(barKeyboardActions.moveSelected).toHaveBeenNthCalledWith(1, -1);
    expect(barKeyboardActions.moveSelected).toHaveBeenNthCalledWith(2, 1);
    state.engine.current = { getIsRunning: () => true };
    press("Delete");
    press("ArrowRight", { ctrlKey: true });
    expect(barKeyboardActions.deleteSelected).toHaveBeenCalledTimes(1);
    expect(barKeyboardActions.moveSelected).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("clears bar selection on the first Escape instead of leaving the mode", () => {
    const state = makeTestState();
    const { unmount, updateBpm: exitMode } = renderShortcuts(state);
    press("Escape");
    expect(state.barStartBeat.current).toBeNull();
    expect(state.setBarStartBeat).toHaveBeenCalledWith(null);
    expect(exitMode).not.toHaveBeenCalled();
    press("Escape");
    expect(exitMode).toHaveBeenCalledWith(false);
    unmount();
  });
  it("handles Enter before a focused RN Web bar row can toggle its selection", () => {
    const state = makeTestState();
    const { unmount, barKeyboardActions } = renderShortcuts(state);
    const row = document.createElement("button");
    row.dataset.testid = "bar-row-2";
    const rowPress = jest.fn();
    row.addEventListener("keydown", rowPress);
    document.body.appendChild(row);
    act(() => row.dispatchEvent(new KeyboardEvent("keydown", {
      code: "Enter", key: "Enter", bubbles: true, cancelable: true,
    })));
    expect(barKeyboardActions.insertAfterSelected).toHaveBeenCalledTimes(1);
    expect(rowPress).not.toHaveBeenCalled();
    row.remove();
    unmount();
  });

  it("adds beat save, denominator changes and the alternating reset without changing BPM", () => {
    const state = makeTestState();
    state.barMode.current = false;
    const { unmount, beatEditActions, updateBpm } = renderShortcuts(state);
    press("KeyS", { ctrlKey: true });
    press("PageUp");
    press("PageDown");
    expect(beatEditActions.quickSave).toHaveBeenCalledTimes(1);
    expect(beatEditActions.denominator.mock.calls).toEqual([[1], [-1]]);
    for (const code of ["ArrowLeft", "ArrowRight", "ArrowLeft"]) press(code, { ctrlKey: true });
    expect(beatEditActions.reset).not.toHaveBeenCalled();
    press("ArrowRight", { ctrlKey: true, repeat: true });
    expect(beatEditActions.reset).not.toHaveBeenCalled();
    press("ArrowRight", { ctrlKey: true });
    expect(beatEditActions.reset).toHaveBeenCalledTimes(1);
    expect(updateBpm).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new Event("blur")));
    press("ArrowLeft", { ctrlKey: true });
    expect(beatEditActions.reset).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("does not apply new editing shortcuts while a modal, text field or playback owns input", () => {
    const state = makeTestState();
    state.barMode.current = false;
    const { unmount, beatEditActions } = renderShortcuts(state);
    const input = document.createElement("input");
    document.body.appendChild(input);
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS", ctrlKey: true, bubbles: true })));
    state.modalOpen.current = true;
    press("PageUp");
    state.modalOpen.current = false;
    state.engine.current = { getIsRunning: () => true };
    press("KeyS", { ctrlKey: true });
    press("PageDown");
    expect(beatEditActions.quickSave).not.toHaveBeenCalled();
    expect(beatEditActions.denominator).not.toHaveBeenCalled();
    input.remove();
    unmount();
  });
  const originalPlatform = Platform.OS;

  beforeEach(() => {
    Platform.OS = "web";
  });

  afterEach(() => {
    Platform.OS = originalPlatform;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each(["blur", "pagehide", "visibilitychange"])("stops held-key repeats on %s and accepts a fresh press", (eventName) => {
    jest.useFakeTimers();
    const state = makeTestState();
    state.barMode.current = false;
    const { unmount, updateBeats } = renderShortcuts(state);
    press("ArrowUp");
    act(() => jest.advanceTimersByTime(300));
    expect(updateBeats).toHaveBeenCalledTimes(3);
    act(() => {
      if (eventName === "visibilitychange") {
        jest.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        document.dispatchEvent(new Event(eventName));
      } else window.dispatchEvent(new Event(eventName));
    });
    act(() => jest.advanceTimersByTime(1000));
    expect(updateBeats).toHaveBeenCalledTimes(3);
    jest.restoreAllMocks();
    press("ArrowUp");
    act(() => jest.advanceTimersByTime(150));
    expect(updateBeats).toHaveBeenCalledTimes(5);
    unmount();
    act(() => jest.advanceTimersByTime(1000));
    expect(updateBeats).toHaveBeenCalledTimes(5);
  });

  it("also stops BPM repeats on window blur", () => {
    jest.useFakeTimers();
    const state = makeTestState();
    state.barMode.current = false;
    const { unmount, updateBpm } = renderShortcuts(state);
    press("ArrowRight");
    act(() => jest.advanceTimersByTime(240));
    expect(updateBpm).toHaveBeenCalledTimes(3);
    act(() => window.dispatchEvent(new Event("blur")));
    act(() => jest.advanceTimersByTime(1000));
    expect(updateBpm).toHaveBeenCalledTimes(3);
    unmount();
  });

  it("allows a note-mode-only binding to reuse an inactive beat key", () => {
    const state = makeTestState();
    state.barMode.current = false;
    state.noteMode.current = true;
    const { unmount, keyBindingsRef } = renderShortcuts(state);
    keyBindingsRef.current = { ...DEFAULT_BINDINGS, noteNext: { code: "KeyN", label: "N" } };
    press("KeyN");
    expect(state.noteNext).toHaveBeenCalledTimes(1);
    expect(state.appendBarSubdivision).not.toHaveBeenCalled();
    unmount();
  });

  it("note next accepts distinct presses but ignores held-key and OS repeats", () => {
    const state = makeTestState();
    state.barMode.current = false;
    state.noteMode.current = true;
    const { unmount } = renderShortcuts(state);
    press("Enter");
    press("Enter");
    press("Enter", { repeat: true });
    expect(state.noteNext.mock.calls).toEqual([["down"]]);
    act(() => window.dispatchEvent(new KeyboardEvent("keyup", { code: "Enter" })));
    press("Enter", { repeat: true });
    expect(state.noteNext.mock.calls).toEqual([["down"], ["up"]]);
    press("Enter");
    act(() => window.dispatchEvent(new Event("blur")));
    expect(state.noteNext.mock.calls).toEqual([["down"], ["up"], ["down"], ["cancel"]]);
    unmount();
  });
  it("adds subdivision cells in bar mode and ignores the removed Shift variants", () => {
    const state = makeTestState();
    const { unmount } = renderShortcuts(state);

    press("KeyS");
    expect(state.appendBarSubdivision).toHaveBeenCalledWith("strong");

    state.appendBarSubdivision.mockClear();
    press("KeyS", { shiftKey: true });
    expect(state.appendBarSubdivision).not.toHaveBeenCalled();

    unmount();
  });

  it("uses Backspace for the selected bar's final subdivision", () => {
    const state = makeTestState();
    const { unmount } = renderShortcuts(state);

    press("Backspace");
    expect(state.removeBarSubdivision).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("inserts after the selected bar with Enter and appends when none is selected", () => {
    const state = makeTestState();
    const { unmount, barKeyboardActions } = renderShortcuts(state);

    press("Enter");
    expect(barKeyboardActions.insertAfterSelected).toHaveBeenCalledTimes(1);
    expect(state.setBarStartBeat).not.toHaveBeenCalled();
    expect(state.addBar).not.toHaveBeenCalled();
    expect(state.tapTempo).not.toHaveBeenCalled();

    state.setBarStartBeat.mockClear();
    state.barStartBeat.current = null;
    press("Enter");
    expect(state.addBar).toHaveBeenCalledTimes(1);
    expect(state.setBarStartBeat).not.toHaveBeenCalled();

    unmount();
  });

  it("asks for Premium before Shift+P opens the polygon", () => {
    const state = makeTestState();
    state.requireLab.mockReturnValue(false);
    const { unmount } = renderShortcuts(state);

    press("KeyP", { shiftKey: true });
    expect(state.requireLab).toHaveBeenCalledTimes(1);
    expect(state.setActiveModal).not.toHaveBeenCalled();

    state.requireLab.mockReturnValue(true);
    press("KeyP", { shiftKey: true });
    expect(state.setActiveModal).toHaveBeenCalledTimes(1);
    expect(state.setActiveModal.mock.calls[0][0](null)).toBe("polygon");

    unmount();
  });

  it("keeps Shift+Enter as the beat-mode subdivision apply action", () => {
    const state = makeTestState();
    state.barMode.current = false;
    state.barStartBeat.current = null;
    const { unmount } = renderShortcuts(state);

    press("Enter", { shiftKey: true });
    expect(state.applyBeatSubdivision).toHaveBeenCalledTimes(1);
    expect(state.tapTempo).not.toHaveBeenCalled();

    unmount();
  });

  it("selects adjacent bars with minus and equal", () => {
    const state = makeTestState();
    const { unmount, barKeyboardActions } = renderShortcuts(state);

    press("Minus", { key: "-" });
    press("Equal", { key: "=" });

    expect(barKeyboardActions.selectAdjacent).toHaveBeenNthCalledWith(1, -1);
    expect(barKeyboardActions.selectAdjacent).toHaveBeenNthCalledWith(2, 1);
    unmount();
  });

  it("routes block and symbol keys to the selected bar", () => {
    const state = makeTestState();
    const { unmount, barKeyboardActions } = renderShortcuts(state);

    press("BracketLeft", { key: "[" });
    state.barStartBeat.current = 4;
    press("BracketLeft", { key: "[" });
    expect(barKeyboardActions.completeBlock).toHaveBeenCalledWith(2, 4);

    const symbols = [
      ["KeyR", "repeat"],
      ["KeyJ", "jump_from"],
      ["KeyK", "jump_to"],
      ["KeyC", "volta"],
      ["KeyE", "end"],
    ] as const;
    for (const [code, symbol] of symbols) {
      press(code);
      expect(barKeyboardActions.applySymbol).toHaveBeenCalledWith(symbol);
    }
    unmount();
  });

  it("routes clipboard, layer, save, and audio shortcuts without colliding with S/C", () => {
    const state = makeTestState();
    const { unmount, barKeyboardActions } = renderShortcuts(state);

    press("KeyC", { ctrlKey: true });
    press("KeyV", { ctrlKey: true });
    press("Slash", { key: "/" });
    press("KeyS", { ctrlKey: true });
    press("KeyO");

    expect(barKeyboardActions.copy).toHaveBeenCalledTimes(1);
    expect(barKeyboardActions.paste).toHaveBeenCalledTimes(1);
    expect(barKeyboardActions.addLayer).toHaveBeenCalledTimes(1);
    expect(barKeyboardActions.quickSave).toHaveBeenCalledTimes(1);
    expect(barKeyboardActions.openAudio).toHaveBeenCalledTimes(1);
    expect(state.appendBarSubdivision).not.toHaveBeenCalled();
    unmount();
  });

  it("uses Tab and Shift+digits for count and four-digit MMSS input", () => {
    const state = makeTestState();
    const { unmount, barKeyboardActions } = renderShortcuts(state);

    press("Tab");
    expect(barKeyboardActions.toggleRepeatMode).toHaveBeenCalledTimes(1);

    press("Digit7", { key: "&", shiftKey: true });
    expect(barKeyboardActions.setRepeatValue).toHaveBeenLastCalledWith(7);

    (barKeyboardActions.getRepeatMode as jest.Mock).mockReturnValue("duration");
    (barKeyboardActions.setRepeatValue as jest.Mock).mockClear();
    for (const digit of ["0", "1", "3", "0"]) {
      press(`Digit${digit}`, { key: digit, shiftKey: true });
    }
    expect(barKeyboardActions.setRepeatValue).toHaveBeenCalledWith(90);

    for (const digit of ["0", "1", "6", "0"]) {
      press(`Digit${digit}`, { key: digit, shiftKey: true });
    }
    expect(barKeyboardActions.setRepeatValue).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("advances the note queue with Enter instead of tapping tempo", () => {
    const state = makeTestState();
    state.barMode.current = false;
    state.noteMode.current = true;
    const { unmount } = renderShortcuts(state);

    press("Enter");
    expect(state.noteNext).toHaveBeenCalledTimes(1);
    expect(state.tapTempo).not.toHaveBeenCalled();
    unmount();
  });

  it("keeps recorder-modal keys ahead of bar-mode shortcuts in every phase", () => {
    const state = makeTestState();
    const cancel = jest.fn();
    const confirm = jest.fn();
    const moveSelection = jest.fn();
    state.modalOpen.current = true;
    state.recorderKeyboard.current = {
      isActive: () => true,
      moveSelection,
      confirm,
      cancel,
    };
    const { unmount, barKeyboardActions } = renderShortcuts(state);

    press("ArrowLeft");
    press("Enter");
    press("Escape");

    expect(moveSelection).toHaveBeenCalledWith(-1);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(barKeyboardActions.selectAdjacent).not.toHaveBeenCalled();
    unmount();
  });
});