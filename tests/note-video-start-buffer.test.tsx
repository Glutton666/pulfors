/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { createStartGate } from "@/lib/sync/start-gate";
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

describe("a start shared with other phones", () => {
  const setup = (kind: "youtube" | "file", covered = false) => {
    jest.useFakeTimers();
    const hook = renderHook(() => useNoteVideoPlayback());
    const media = { seconds: 0, playing: false, advertMs: 0, lagMs: 150, startsAt: 0 };
    const driver = {
      play: jest.fn(() => { media.playing = true; media.startsAt = performance.now() + media.lagMs + media.advertMs; media.advertMs = 0; }),
      pause: jest.fn(() => { media.playing = false; }),
      seek: jest.fn((seconds: number) => { media.seconds = seconds; }),
      mute: jest.fn(),
    };
    let key = 0;
    act(() => {
      key = hook.result.current.begin({
        video: {
          source: kind === "youtube" ? { kind, videoId: "abcdefghijk" } : { kind, assetId: "a", name: "a.mp4" } as any,
          startSeconds: 4, firstBeatSeconds: 4, countInMeasures: 0, offsetMs: 0,
        },
        waitForOutput: true, ticks: [], durationMs: 2000, beats: 2, beatMs: 500, repeat: false,
        fire: jest.fn(), cue: jest.fn(), silence: jest.fn(), done: jest.fn(),
      });
      hook.result.current.onDriver(key, driver);
    });
    const run = (ms: number) => act(() => {
      for (let passed = 0; passed < ms; passed += 10) {
        jest.advanceTimersByTime(10);
        const moving = media.playing && performance.now() > media.startsAt;
        if (moving) media.seconds += 0.01;
        hook.result.current.onReading(key, {
          phase: media.playing ? moving || performance.now() > media.startsAt - 5000 ? "playing" : "buffering" : "paused",
          seconds: media.seconds, duration: 60, rate: 1, bufferedAheadSeconds: 5,
        });
      }
    });
    const done = jest.fn();
    const held = createStartGate(done);
    act(() => hook.result.current.releaseOutput(key, { ...held.gate, covered }));
    return { hook, driver, media, run, done, held };
  };
  afterEach(() => { jest.useRealTimers(); });

  test("sits through an advert, then waits rewound and starts early by the measured lag", async () => {
    const { hook, driver, media, run, done, held } = setup("youtube");
    media.advertMs = 15000;
    run(14000);
    expect(done).not.toHaveBeenCalled();
    expect(driver.mute.mock.calls).toEqual([[false]]); // The advert is neither hidden, muted nor skipped.
    run(5000);
    expect(done).toHaveBeenCalledWith(true);
    expect(driver.mute).toHaveBeenLastCalledWith(false);
    expect(media).toMatchObject({ playing: false, seconds: 4 });
    const plays = driver.play.mock.calls.length;
    run(30000); // Other phones may take long; nothing times out meanwhile.
    expect(driver.play).toHaveBeenCalledTimes(plays);
    const startAt = performance.now() + 3000;
    await act(async () => { held.open(startAt); });
    run(2800);
    expect(driver.play).toHaveBeenCalledTimes(plays);
    run(100);
    expect(driver.play).toHaveBeenCalledTimes(plays + 1);
    expect(Math.abs(media.startsAt - startAt)).toBeLessThan(25);
    hook.unmount();
  });

  test("rehearses a file silently and reports one that never plays", () => {
    const { hook, driver, media, run, done } = setup("file");
    media.advertMs = 1e9;
    run(1000);
    expect(driver.mute.mock.calls[0]).toEqual([true]);
    act(() => { jest.advanceTimersByTime(121000); });
    expect(done).toHaveBeenCalledWith(false);
    hook.unmount();
  });

  test("does not start a YouTube player that something covers", () => {
    const { hook, driver, run, done } = setup("youtube", true);
    run(500);
    expect(done).toHaveBeenCalledWith(true);
    expect(driver.play).not.toHaveBeenCalled();
    hook.unmount();
  });
});
