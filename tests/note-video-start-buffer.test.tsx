/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { startNoteVideoOutput, useNoteVideoPlayback } from "@/hooks/useNoteVideoPlayback";

jest.mock("@/lib/audio-renderer", () => ({
  ensureWebClickBuffers: jest.fn(async () => true),
  getWebAudioContext: () => null,
}));
jest.mock("react-native", () => ({
  ...jest.requireActual("react-native"),
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));

test("queue playback waits for a small initial buffer while click sounds prepare", () => {
  jest.useFakeTimers();
  const hook = renderHook(() => useNoteVideoPlayback());
  const driver = { play: jest.fn(), pause: jest.fn(), seek: jest.fn() };
  const request = {
    video: {
      source: { kind: "youtube" as const, videoId: "abcdefghijk" },
      startSeconds: 0,
      firstBeatSeconds: 1,
      countInMeasures: 0,
      offsetMs: 0,
    },
    waitForOutput: true,
    ticks: [],
    durationMs: 2000,
    beats: 2,
    beatMs: 500,
    repeat: false,
    fire: jest.fn(),
    cue: jest.fn(),
    silence: jest.fn(),
    done: jest.fn(),
  };

  let key = 0;
  act(() => { key = hook.result.current.begin(request); });
  act(() => {
    hook.result.current.onDriver(key, driver);
    hook.result.current.onReading(key, {
      phase: "ready", seconds: 0, duration: 10, rate: 1, bufferedAheadSeconds: 0.2,
    });
  });
  expect(driver.play).not.toHaveBeenCalled();

  act(() => hook.result.current.releaseOutput(key));
  expect(hook.result.current.session?.preparingBuffer).toBe(true);
  expect(driver.play).not.toHaveBeenCalled();

  act(() => {
    hook.result.current.onReading(key, {
      phase: "ready", seconds: 0, duration: 10, rate: 1, bufferedAheadSeconds: 1,
    });
  });
  expect(driver.play).toHaveBeenCalledTimes(1);
  expect(hook.result.current.session?.preparingBuffer).toBe(false);

  act(() => hook.result.current.stop());
  hook.unmount();
  jest.useRealTimers();
});

test("a reserved start loads and seeks the media at once but plays it only at the reserved time", () => {
  jest.useFakeTimers();
  const hook = renderHook(() => useNoteVideoPlayback());
  const driver = { play: jest.fn(), pause: jest.fn(), seek: jest.fn() };
  let key = 0;
  act(() => {
    key = hook.result.current.begin({
      video: { source: { kind: "youtube", videoId: "abcdefghijk" }, startSeconds: 4, firstBeatSeconds: 4, countInMeasures: 0, offsetMs: 0 },
      waitForOutput: true, ticks: [], durationMs: 2000, beats: 2, beatMs: 500, repeat: false,
      fire: jest.fn(), cue: jest.fn(), silence: jest.fn(), done: jest.fn(),
    });
  });
  const ready = (seconds: number) => hook.result.current.onReading(key, {
    phase: "ready", seconds, duration: 60, rate: 1, bufferedAheadSeconds: 5,
  });
  // Longer than the 20 s load limit, which must count from the reserved time.
  act(() => hook.result.current.releaseOutput(key, performance.now() + 25000));
  act(() => { hook.result.current.onDriver(key, driver); ready(0); });
  expect(driver.seek).toHaveBeenCalledWith(4);
  act(() => ready(4));
  act(() => { jest.advanceTimersByTime(24900); });
  expect(driver.play).not.toHaveBeenCalled();
  act(() => { jest.advanceTimersByTime(120); });
  expect(driver.play).toHaveBeenCalledTimes(1);
  hook.unmount();
  jest.useRealTimers();
});

test("cancelling a reservation keeps the media from starting", async () => {
  jest.useFakeTimers();
  let current = true;
  const onReady = jest.fn(), releaseOutput = jest.fn();
  const started = startNoteVideoOutput({
    begin: () => 1, releaseOutput, onReady, onFailure: jest.fn(), dispatch: jest.fn(), observe: jest.fn(),
    silence: jest.fn(), done: jest.fn(), isCurrent: () => current, startAt: performance.now() + 5000,
    engine: { setPreRenderedAudio: jest.fn(), setBaseClickMuted: jest.fn(), setRepeatUntilSkipped: jest.fn(),
      getScheduleInfo: () => ({ ticks: [], durationMs: 2000 }) } as any,
    entry: { bpm: 120, beatsPerMeasure: 4 } as any,
    video: { source: { kind: "youtube", videoId: "abcdefghijk" }, startSeconds: 0, firstBeatSeconds: 0, countInMeasures: 0, offsetMs: 0 },
    repeat: false, denominator: 4, soundSet: "classic",
  });
  await jest.advanceTimersByTimeAsync(1000);
  expect(releaseOutput).toHaveBeenCalledWith(1, expect.any(Number));
  expect(onReady).not.toHaveBeenCalled();
  current = false;
  await jest.advanceTimersByTimeAsync(5000);
  await started;
  expect(onReady).not.toHaveBeenCalled();
  jest.useRealTimers();
});
