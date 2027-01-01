/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { Platform } from "react-native";
import { markAudioPlaying, markAudioPreparing, markAudioStopped, _resetAudioLifecycleForTests } from "@/lib/audio-lifecycle";
import { clearMediaCard } from "@/lib/media-card";
import { useMediaCard } from "@/hooks/useMediaCard";
import { setPlaybackNotificationsEnabled, showPausedNotification, showPlayingNotification } from "@/lib/notification-controls";

interface Card { title: string; subtitle: string; playing: boolean; canAdjustBpm: boolean }
const mockCards: (Card | null)[] = [];
let mockPress: (control: string) => void = () => {};
const mockSchedule = jest.fn();
const mockHold = jest.fn(async () => {});

jest.mock("@/modules/sparse-metronome/src", () => ({
  isMediaCardSupported: true,
  setMediaControls: async (card: Card | null) => { mockCards.push(card); },
  addMediaControlListener: (listener: (control: string) => void) => {
    mockPress = listener;
    return { remove: jest.fn() };
  },
  setNotificationTimersEnabled: jest.fn(async () => {}),
}));
jest.mock("@/lib/android-foreground-service", () => ({
  holdForegroundForPausedNotification: () => mockHold(),
  releasePausedNotificationHold: jest.fn(),
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { appOwnership: null, executionEnvironment: "standalone" },
}));
jest.mock("expo-notifications", () => ({
  __esModule: true,
  setNotificationHandler: jest.fn(),
  scheduleNotificationAsync: (...args: unknown[]) => mockSchedule(...args),
  dismissNotificationAsync: jest.fn(async () => {}),
}));
jest.mock("@/lib/error-tracking", () => ({ captureBreadcrumb: jest.fn(), reportOperationalFailure: jest.fn() }));

const lastCard = () => mockCards[mockCards.length - 1];
const originalOS = Platform.OS;

/** A small stand-in for the screen: same refs, same calls, same order. */
function renderMetronome(options: { mode?: string; canStart?: boolean; activeBarIndex?: number; barBpms?: number[] } = {}) {
  const mode = options.mode ?? "beat";
  const state = { bpm: 120, startedAt: [] as { bpm: number; bar: number | null }[], stops: 0 };
  const isPlayingRef = { current: false };
  const isPreparingRef = { current: false };
  const barStartBeatRef = { current: null as number | null };
  const randomBarPreviousModeRef = { current: null as unknown };
  const toggle = jest.fn(async () => {
    if (isPlayingRef.current || isPreparingRef.current) {
      isPlayingRef.current = false;
      isPreparingRef.current = false;
      state.stops += 1;
      markAudioStopped();
      void showPausedNotification(state.bpm, mode, "ko");
      return true;
    }
    const bar = barStartBeatRef.current;
    markAudioPreparing();
    isPreparingRef.current = true;
    await Promise.resolve();
    if (!isPreparingRef.current) return false;
    isPreparingRef.current = false;
    if (options.canStart === false) {
      markAudioStopped();
      return false;
    }
    isPlayingRef.current = true;
    state.startedAt.push({ bpm: state.bpm, bar });
    markAudioPlaying();
    void showPlayingNotification(state.bpm, mode, "ko");
    return true;
  });
  const noteToggle = jest.fn();
  const hook = renderHook(() => useMediaCard({
    languageRef: { current: "ko" },
    getPlaybackContextRef: { current: () => ({
      bpm: options.barBpms?.[options.activeBarIndex ?? 0] ?? state.bpm, modeLabel: mode, mode, activeBarIndex: options.activeBarIndex,
    }) as never },
    setPlaybackBpmRef: { current: (bpm: number, context: { activeBarIndex?: number }) => {
      if (options.barBpms) options.barBpms[context.activeBarIndex ?? 0] = bpm;
      state.bpm = bpm;
    } },
    isPlayingRef,
    isPreparingRef,
    togglePlaybackRef: { current: toggle },
    noteModeRef: { current: mode === "note" },
    handleNoteTogglePlayRef: { current: noteToggle },
    barStartBeatRef,
    randomBarPreviousModeRef,
  }));
  return { state, toggle, noteToggle, barStartBeatRef, randomBarPreviousModeRef, isPlayingRef, hook };
}

/** The native card flips its own button before JS hears about the press. */
const press = (control: string) => act(async () => { mockPress(control); await jest.advanceTimersByTimeAsync(1); });
const settle = (ms = 1000) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  jest.useFakeTimers();
  (Platform as { OS: string }).OS = "android";
  _resetAudioLifecycleForTests();
  clearMediaCard();
  setPlaybackNotificationsEnabled(true);
  mockCards.length = 0;
  mockSchedule.mockClear();
  mockHold.mockClear();
});
afterEach(() => {
  setPlaybackNotificationsEnabled(false);
  (Platform as { OS: string }).OS = originalOS;
  jest.useRealTimers();
});

test("play and pause keep working round after round, with one card and no second notification", async () => {
  const { state, toggle } = renderMetronome();
  await act(async () => { await toggle(); });
  for (let round = 0; round < 8; round += 1) {
    await press("PAUSE");
    expect(lastCard()).toMatchObject({ title: "120 BPM", playing: false });
    await press("PLAY");
    expect(lastCard()).toMatchObject({ title: "120 BPM", playing: true });
  }
  expect(state.stops).toBe(8);
  expect(state.startedAt).toHaveLength(9);
  expect(mockSchedule).not.toHaveBeenCalled();
});

test("a repeated press of the same command does not flip the state", async () => {
  const { state, toggle, isPlayingRef } = renderMetronome();
  await act(async () => { await toggle(); });
  await press("PLAY");
  expect(isPlayingRef.current).toBe(true);
  await press("PAUSE");
  await press("PAUSE");
  expect(isPlayingRef.current).toBe(false);
  expect(state.stops).toBe(1);
});

test("a start that fails returns the card to paused", async () => {
  const { toggle } = renderMetronome({ canStart: false });
  await showPausedNotification(120, "beat", "ko");
  await press("PLAY");
  expect(toggle).toHaveBeenCalledTimes(1);
  expect(lastCard()).toMatchObject({ playing: false });
});

test("BPM taps during playback become one restart at the final tempo, still shown as playing", async () => {
  const { state, toggle } = renderMetronome();
  await act(async () => { await toggle(); });
  mockCards.length = 0;
  await press("BPM_UP");
  await settle(350);
  await press("BPM_UP");
  await settle(350);
  await press("BPM_UP");
  expect(lastCard()).toMatchObject({ title: "123 BPM", playing: true });
  expect(state.stops).toBe(0);
  await settle();
  expect(state.stops).toBe(1);
  expect(state.startedAt.map((start) => start.bpm)).toEqual([120, 123]);
  expect(mockCards.every((card) => card?.playing)).toBe(true);
  expect(lastCard()).toMatchObject({ title: "123 BPM", playing: true });
});

test("a tempo change in bar mode continues from the playing bar and keeps the user's start bar", async () => {
  const { state, toggle, barStartBeatRef } = renderMetronome({ mode: "bar", activeBarIndex: 3 });
  barStartBeatRef.current = 1;
  await act(async () => { await toggle(); });
  await press("BPM_DOWN");
  await settle();
  expect(state.startedAt).toEqual([{ bpm: 120, bar: 1 }, { bpm: 119, bar: 3 }]);
  expect(barStartBeatRef.current).toBe(1);
});

test("a bar with its own BPM is changed from that BPM, and playback goes on from that bar", async () => {
  const options = { mode: "bar", activeBarIndex: 0, barBpms: [95, 160] };
  const { state, toggle } = renderMetronome(options);
  state.bpm = 95;
  await act(async () => { await toggle(); });
  options.activeBarIndex = 1;
  await press("BPM_UP");
  options.activeBarIndex = 0; // The next pass begins before the taps have settled.
  await settle();
  expect(options.barBpms).toEqual([95, 161]);
  expect(state.startedAt[1]).toEqual({ bpm: 161, bar: 1 });
  expect(lastCard()).toMatchObject({ title: "161 BPM", playing: true });
});

test("pausing right after a BPM tap stays paused and keeps the new tempo", async () => {
  const { state, toggle, isPlayingRef } = renderMetronome();
  await act(async () => { await toggle(); });
  await press("BPM_UP");
  await press("PAUSE");
  await settle();
  expect(isPlayingRef.current).toBe(false);
  expect(state.bpm).toBe(121);
  expect(lastCard()).toMatchObject({ title: "121 BPM", playing: false });
});

test("pausing in the middle of a tempo restart wins", async () => {
  const { state, toggle, isPlayingRef } = renderMetronome();
  await act(async () => { await toggle(); });
  await press("BPM_UP");
  await settle(410);
  expect(state.stops).toBe(1);
  await press("PAUSE");
  await settle();
  expect(isPlayingRef.current).toBe(false);
  expect(state.startedAt).toHaveLength(1);
  expect(lastCard()).toMatchObject({ playing: false });
});

test("BPM changes at once while paused, and a quick second tap makes 5", async () => {
  const { state } = renderMetronome();
  await showPausedNotification(120, "beat", "ko");
  await press("BPM_DOWN");
  expect(state.bpm).toBe(119);
  await press("BPM_DOWN");
  expect(state.bpm).toBe(115);
  expect(lastCard()).toMatchObject({ title: "115 BPM", playing: false });
});

test("a BPM edited in the app shows on the paused card", async () => {
  const { state, hook } = renderMetronome();
  await showPausedNotification(120, "beat", "ko");
  state.bpm = 90;
  hook.rerender();
  expect(lastCard()).toMatchObject({ title: "90 BPM" });
});

test("note mode uses the queue's own toggle and offers no BPM buttons", async () => {
  const { toggle, noteToggle } = renderMetronome({ mode: "note" });
  await showPausedNotification(120, "note", "ko");
  expect(lastCard()).toMatchObject({ canAdjustBpm: false });
  await press("PLAY");
  expect(noteToggle).toHaveBeenCalledTimes(1);
  expect(toggle).not.toHaveBeenCalled();
});

test("a random bar run hides the BPM buttons, because a restart would end it", async () => {
  const { toggle, randomBarPreviousModeRef } = renderMetronome({ mode: "bar" });
  randomBarPreviousModeRef.current = "loop";
  await act(async () => { await toggle(); });
  expect(lastCard()).toMatchObject({ playing: true, canAdjustBpm: false });
});

test("swiping the card away removes it only while paused", async () => {
  const { toggle } = renderMetronome();
  await act(async () => { await toggle(); });
  await press("DISMISS");
  expect(lastCard()).toMatchObject({ playing: true });
  await press("PAUSE");
  await press("DISMISS");
  expect(lastCard()).toBeNull();
});
