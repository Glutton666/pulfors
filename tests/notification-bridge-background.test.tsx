/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useNotificationBridge } from "@/hooks/useNotificationBridge";

let press: (action: string) => void;
const mockUpdate = jest.fn();
let mockPlayButtonShown = false;
jest.mock("@/lib/notification-controls", () => ({
  addNotificationActionListener: (callback: (action: string) => void) => {
    press = callback;
    return { remove: jest.fn() };
  },
  isPlayButtonShown: () => mockPlayButtonShown,
  isSparsePlaybackActive: () => false,
  updateNotificationBpm: (...args: unknown[]) => mockUpdate(...args),
}));
jest.mock("@/lib/error-tracking", () => ({ captureBreadcrumb: jest.fn() }));

afterEach(() => jest.useRealTimers());

test("BPM buttons apply without waiting for a timer; a quick second tap makes ±5", async () => {
  jest.useFakeTimers();
  let bpm = 120;
  renderHook(() => useNotificationBridge({
    engineRef: { current: null },
    languageRef: { current: "ko" },
    getPlaybackContextRef: { current: () => ({ bpm, modeLabel: "Beat" }) as never },
    setPlaybackBpmRef: { current: (next: number) => { bpm = next; } },
    stopRenderedAudio: jest.fn(),
    isPlayingRef: { current: false },
    isPreparingRef: { current: false },
    togglePlaybackRef: { current: null },
    noteModeRef: { current: false },
    handleNoteTogglePlayRef: { current: null },
    barStartBeatRef: { current: null },
    randomBarPreviousModeRef: { current: null },
  }));

  await act(async () => press("BPM_UP"));
  expect(bpm).toBe(121);
  await act(async () => press("BPM_UP"));
  expect(bpm).toBe(125);
  expect(mockUpdate).toHaveBeenLastCalledWith(125, "Beat", false, "ko");

  jest.setSystemTime(Date.now() + 1000);
  await act(async () => press("BPM_DOWN"));
  expect(bpm).toBe(124);
});

function renderToggleBridge(options: { noteMode?: boolean; preparing?: boolean } = {}) {
  const toggleMetronome = jest.fn(async () => true);
  const toggleNoteQueue = jest.fn();
  const isPreparingRef = { current: options.preparing ?? false };
  renderHook(() => useNotificationBridge({
    engineRef: { current: null },
    languageRef: { current: "ko" },
    getPlaybackContextRef: { current: () => ({ bpm: 120, modeLabel: "Beat" }) as never },
    setPlaybackBpmRef: { current: jest.fn() },
    stopRenderedAudio: jest.fn(),
    isPlayingRef: { current: false },
    isPreparingRef,
    togglePlaybackRef: { current: toggleMetronome },
    noteModeRef: { current: options.noteMode ?? false },
    handleNoteTogglePlayRef: { current: toggleNoteQueue },
    barStartBeatRef: { current: null },
    randomBarPreviousModeRef: { current: null },
  }));
  return { toggleMetronome, toggleNoteQueue, isPreparingRef };
}

test("every press reaches the metronome, not only the first", async () => {
  mockPlayButtonShown = false;
  const { toggleMetronome } = renderToggleBridge();
  for (let i = 0; i < 6; i += 1) await act(async () => press("TOGGLE_PLAY"));
  expect(toggleMetronome).toHaveBeenCalledTimes(6);
});

test("in note mode the button drives the note queue", async () => {
  mockPlayButtonShown = false;
  const { toggleMetronome, toggleNoteQueue } = renderToggleBridge({ noteMode: true });
  for (let i = 0; i < 4; i += 1) await act(async () => press("TOGGLE_PLAY"));
  expect(toggleNoteQueue).toHaveBeenCalledTimes(4);
  expect(toggleMetronome).not.toHaveBeenCalled();
});

test("pressing Play again while it is starting does not cancel the start", async () => {
  mockPlayButtonShown = true;
  const { toggleMetronome, isPreparingRef } = renderToggleBridge({ preparing: true });
  await act(async () => press("TOGGLE_PLAY"));
  expect(toggleMetronome).not.toHaveBeenCalled();
  isPreparingRef.current = false;
  await act(async () => press("TOGGLE_PLAY"));
  expect(toggleMetronome).toHaveBeenCalledTimes(1);
});
