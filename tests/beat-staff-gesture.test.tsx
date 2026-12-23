/** @jest-environment jsdom */
import React from "react";
import { act, fireEvent, render, renderHook } from "@testing-library/react";
import * as ReactNative from "react-native";

import { BeatStaffMode } from "@/components/BeatStaffMode";
import { useBeatStaffControls } from "@/hooks/useBeatStaffControls";
import { findBeatStaffCellTarget, type BeatStaffCellRects } from "@/lib/beat-staff-logic";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
const mockWithTiming = jest.fn((value: number) => value);
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  default: { View: ({ children }: { children: React.ReactNode }) => children },
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: () => ({}),
  withSequence: (...values: number[]) => values[values.length - 1],
  withSpring: (value: number) => value,
  withTiming: (value: number) => mockWithTiming(value),
}));

const getLastPanResponderConfig = (
  ReactNative as unknown as { __getLastPanResponderConfig: () => any }
).__getLastPanResponderConfig;

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    colors: {
      accent: "#fc0",
      accentDim: "#330",
      border: "#555",
      surface: "#111",
      textSecondary: "#ddd",
      textTertiary: "#999",
      background: "#000",
      backgroundSecondary: "#111",
    },
  }),
}));

jest.mock("@/components/BeatNotebookStaff", () => ({
  BeatNotebookStaff: () => null,
}));

describe("BeatStaffMode native gestures", () => {
  function renderStaff(overrides: Partial<React.ComponentProps<typeof BeatStaffMode>> = {}) {
    const onBeatsChange = jest.fn();
    const onDeleteBeat = jest.fn();
    const onTogglePlay = jest.fn();
    const cellRectsRef: { current: BeatStaffCellRects } = {
      current: {
        0: { x: 10, y: 20, w: 80, h: 50 },
        1: { x: 100, y: 20, w: 80, h: 50 },
      },
    };
    const view = render(
      <BeatStaffMode
        beatsPerMeasure={2}
        beatDenominator={4}
        beatTypes={["strong", "normal"]}
        beatSubdivisions={{}}
        currentBeat={0}
        activeSubNote={0}
        isPlaying={false}
        isPreparing={false}
        onTogglePlay={onTogglePlay}
        onBeatsChange={onBeatsChange}
        onBeatTypeChange={jest.fn()}
        onDeleteBeat={onDeleteBeat}
        cellRectsRef={cellRectsRef}
        dropTargetBeat={null}
        hintText="hint"
        settingsText="settings"
        playText="play"
        stopText="stop"
        beatTypeLabels={{ strong: "strong", accent: "accent", normal: "normal", mute: "mute" }}
        {...overrides}
      />,
    );
    return { ...view, onBeatsChange, onDeleteBeat, onTogglePlay, cellRectsRef };
  }

  it("does not treat vertical motion as a swipe", () => {
    renderStaff();
    expect(getLastPanResponderConfig().onMoveShouldSetPanResponder({}, { dx: 20, dy: 40 })).toBe(false);
  });

  it("keeps the play/stop control available while edit controls are locked", () => {
    const { getByTestId, queryByTestId, onTogglePlay, onBeatsChange } = renderStaff({ isPlaying: true });

    fireEvent.click(getByTestId("beat-staff-play-toggle"));
    expect(queryByTestId("beat-staff-add")).toBeNull();

    expect(onTogglePlay).toHaveBeenCalledTimes(1);
    expect(onBeatsChange).not.toHaveBeenCalled();
  });

  it("adds and removes one beat per swipe around the play button, within one to sixteen", () => {
    const swipe = (beatsPerMeasure: number, dx: number, isPlaying = false) => {
      const view = renderStaff({ beatsPerMeasure, beatTypes: Array(beatsPerMeasure).fill("normal"), isPlaying });
      const pan = getLastPanResponderConfig();
      pan.onPanResponderRelease({}, { dx, dy: 2 });
      view.unmount();
      return view;
    };

    expect(swipe(15, 50).onBeatsChange).toHaveBeenCalledWith(16);
    expect(swipe(16, 50).onBeatsChange).not.toHaveBeenCalled();
    expect(swipe(4, -50).onDeleteBeat).toHaveBeenCalledWith(3);
    expect(swipe(1, -50).onDeleteBeat).not.toHaveBeenCalled();
    expect(swipe(4, -50, true).onDeleteBeat).not.toHaveBeenCalled();
    expect(swipe(4, 10).onBeatsChange).not.toHaveBeenCalled();

    // The bounce leans the way the finger moved, and only when the count changes.
    mockWithTiming.mockClear();
    swipe(4, 50);
    swipe(4, -50);
    swipe(16, 50);
    swipe(1, -50);
    expect(mockWithTiming.mock.calls.map(([value]) => Math.sign(value))).toEqual([1, -1]);
  });

  it("supports cell press and accessibility deletion while stopped", () => {
    const onBeatTypeChange = jest.fn();
    const { getByTestId, onDeleteBeat } = renderStaff({ onBeatTypeChange });
    const cell = getByTestId("beat-staff-cell-1");
    fireEvent.click(cell);
    const fiberKey = Object.keys(cell).find((key) => key.startsWith("__reactFiber$"));
    let fiber = (cell as any)[fiberKey!];
    while (fiber && typeof fiber.memoizedProps?.onAccessibilityAction !== "function") {
      fiber = fiber.return;
    }
    expect(fiber).toBeTruthy();
    fiber.memoizedProps.onAccessibilityAction({ nativeEvent: { actionName: "decrement" } });
    expect(onBeatTypeChange).toHaveBeenCalledWith(1, "mute");
    expect(onDeleteBeat).toHaveBeenCalledWith(1);
  });

  it("reindexes deletion and applies measured-cell subdivision drops across state, config, engine and storage", () => {
    let types: any[] = ["strong", "normal", "accent"];
    let subs: Record<string, any[]> = { "0": ["strong"], "1": ["normal", "normal"], "2": ["accent"] };
    let count = 3;
    const engine = {
      setBeatsPerMeasure: jest.fn(), setBeatTypes: jest.fn((v) => { types = v; }),
      setAllBeatSubdivisions: jest.fn((v) => { subs = v; }),
      setBeatSubdivision: jest.fn(), getBeatTypes: jest.fn(() => types),
    };
    const dial = { current: { beatsPerMeasure: count, beatTypes: types, beatSubdivisions: subs } };
    const persistSettings = jest.fn();
    const setters = {
      setBeatsPerMeasure: jest.fn((v) => { count = v; }),
      setBeatTypes: jest.fn((v) => { types = typeof v === "function" ? v(types) : v; }),
      setBeatSubdivisions: jest.fn((v) => { subs = typeof v === "function" ? v(subs) : v; }),
    };
    const { result, rerender } = renderHook(() => useBeatStaffControls({
      engineRef: { current: engine as any }, barModeRef: { current: false },
      barConfigRef: { current: { ...dial.current } }, dialConfigRef: dial,
      beatTypes: types, beatSubdivisions: subs, ...setters, persistSettings: persistSettings as any,
      scheduleReRender: jest.fn(),
    }));
    act(() => result.current.handleBeatStaffDelete(1));
    expect(types).toEqual(["strong", "accent"]);
    expect(subs).toEqual({ "0": ["strong"], "1": ["accent"] });
    expect(engine.setAllBeatSubdivisions).toHaveBeenCalledWith(subs);
    expect(dial.current.beatSubdivisions).toEqual(subs);
    expect(persistSettings).toHaveBeenCalledWith({ beatsPerMeasure: 2, beatSubdivisions: subs });

    rerender();
    const rects = { 0: { x: 10, y: 20, w: 80, h: 50 }, 1: { x: 100, y: 20, w: 80, h: 50 } };
    const target = findBeatStaffCellTarget(120, 40, rects);
    act(() => result.current.applyBeatStaffSubdivision(target!, ["accent", "normal"]));
    expect(engine.setBeatSubdivision).toHaveBeenCalledWith(1, ["accent", "normal"]);
    expect(dial.current.beatSubdivisions["1"]).toEqual(["accent", "normal"]);
    expect(persistSettings).toHaveBeenLastCalledWith({ beatSubdivisions: { "0": ["strong"], "1": ["accent", "normal"] } });
  });
});
