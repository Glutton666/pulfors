/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useNoteVideoPlayback } from "@/hooks/useNoteVideoPlayback";
import { MetronomeEngine } from "@/lib/metronome-engine";

jest.mock("react-native", () => ({
  ...jest.requireActual("react-native"),
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));

afterEach(() => jest.useRealTimers());
const video = { source: { kind: "youtube" as const, videoId: "abcdefghijk" },
  startSeconds: 0, firstBeatSeconds: 0, countInMeasures: 0, offsetMs: 0 };

test.each([{ sync: true, target: 0.5 }, { sync: false, target: 0.9 }])(
  "actual click delivery respects independent clocks when synchronization is $sync", ({ sync, target }) => {
    jest.useFakeTimers();
    const engine = new MetronomeEngine();
    engine.setBpm(120); engine.setBeatsPerMeasure(2);
    const hook = renderHook(() => useNoteVideoPlayback()), clicks: number[] = [];
    const request = {
      ...engine.getScheduleInfo(), video: { ...video, syncRates: sync, mediaRate: 0.5, metronomeRate: target },
      repeat: true, beats: 2, beatMs: 500, fire: () => clicks.push(performance.now()),
      cue: jest.fn(), silence: jest.fn(), done: jest.fn(),
    };
    let key = 0;
    act(() => { key = hook.result.current.begin(request); });
    act(() => {
      hook.result.current.onDriver(key, { play: jest.fn(), pause: jest.fn(), seek: jest.fn() });
      hook.result.current.onReading(key, { phase: "ready", seconds: 0, duration: 100, rate: 0.5, bufferedAheadSeconds: 10 });
    });
    for (let elapsed = 0; elapsed < 3800; elapsed += 12) {
      act(() => {
        hook.result.current.onReading(key, { phase: "playing", seconds: elapsed / 1000 * 0.5,
          duration: 100, rate: 0.5, bufferedAheadSeconds: 10 });
        jest.advanceTimersByTime(12);
      });
    }
    expect(clicks.length).toBeGreaterThanOrEqual(4);
    const average = (clicks.at(-1)! - clicks[0]) / (clicks.length - 1);
    expect(Math.abs(average - 500 / target)).toBeLessThan(13);
    hook.unmount();
  });

test.each([true, false])("legacy count-in is ignored and media starts immediately when synchronization is %s", sync => {
  jest.useFakeTimers();
  const hook = renderHook(() => useNoteVideoPlayback()), cues: number[] = [];
  const driver = { play: jest.fn(), pause: jest.fn(), seek: jest.fn() };
  let key = 0;
  act(() => {
    key = hook.result.current.begin({
      video: { ...video, countInMeasures: 1, syncRates: sync, mediaRate: 0.5, metronomeRate: 0.8 },
      ticks: [], durationMs: 2000, repeat: false, beats: 2, beatMs: 500,
      fire: jest.fn(), cue: () => cues.push(performance.now()), silence: jest.fn(), done: jest.fn(),
    });
    hook.result.current.onDriver(key, driver);
    hook.result.current.onReading(key, { phase: "ready", seconds: 0, duration: 100, rate: 0.5, bufferedAheadSeconds: 10 });
  });
  expect(driver.play).toHaveBeenCalledTimes(1);
  expect(hook.result.current.session?.countBeat).toBeNull();
  act(() => jest.advanceTimersByTime(2200));
  expect(cues).toHaveLength(0);
  expect(driver.play).toHaveBeenCalledTimes(1);
  act(() => { hook.result.current.toggle(); hook.result.current.toggle(); });
  expect(driver.play).toHaveBeenCalledTimes(2);
  expect(cues).toHaveLength(0);
  hook.unmount();
});

test("a repeated media segment waits for the next cycle boundary before restarting", () => {
  jest.useFakeTimers();
  const engine = new MetronomeEngine();
  engine.setBpm(120); engine.setBeatsPerMeasure(2);
  const hook = renderHook(() => useNoteVideoPlayback());
  const driver = { play: jest.fn(), pause: jest.fn(), seek: jest.fn() };
  const request = {
    ...engine.getScheduleInfo(),
    video: { ...video, endSeconds: 2.5, loopAlignment: "cycle" as const },
    repeat: true, beats: 2, beatMs: 500, fire: jest.fn(),
    cue: jest.fn(), silence: jest.fn(), done: jest.fn(),
  };
  let key = 0;
  act(() => { key = hook.result.current.begin(request); });
  act(() => {
    hook.result.current.onDriver(key, driver);
    hook.result.current.onReading(key, { phase: "ready", seconds: 0, duration: 10, rate: 1, bufferedAheadSeconds: 5 });
    hook.result.current.onReading(key, { phase: "playing", seconds: 2.5, duration: 10, rate: 1, bufferedAheadSeconds: 5 });
    jest.advanceTimersByTime(12);
  });
  expect(hook.result.current.session?.alignmentWaiting).toBe(true);
  expect(driver.pause).toHaveBeenCalled();
  expect(driver.seek).toHaveBeenCalledWith(0);
  expect(driver.play).toHaveBeenCalledTimes(1);

  // Pre-seek settles while still waiting for the cycle boundary; playback stays paused until the boundary.
  act(() => {
    hook.result.current.onReading(key, { phase: "paused", seconds: 0, duration: 10, rate: 1, bufferedAheadSeconds: 5 });
  });
  expect(hook.result.current.session?.alignmentWaiting).toBe(true);
  expect(driver.play).toHaveBeenCalledTimes(1);

  act(() => jest.advanceTimersByTime(520));
  expect(hook.result.current.session?.alignmentWaiting).toBe(false);
  expect(driver.seek).toHaveBeenCalledTimes(1);
  expect(driver.play).toHaveBeenCalledTimes(2);
  hook.unmount();
});
