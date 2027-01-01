/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useNoteVideoPlayback } from "@/hooks/useNoteVideoPlayback";

jest.mock("@/lib/audio-renderer", () => ({ ensureWebClickBuffers: jest.fn(), getWebAudioContext: () => null }));
jest.mock("react-native", () => ({
  ...jest.requireActual("react-native"),
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** Plays 119 BPM over a player that is asked every 50 ms but whose clock steps every 250 ms. */
function play(runMs: number, clock: (ms: number) => number) {
  const hook = renderHook(() => useNoteVideoPlayback());
  const beatMs = 60000 / 119, fired: number[] = [];
  const begun = performance.now();
  let key = 0;
  act(() => {
    key = hook.result.current.begin({
      video: { source: { kind: "youtube", videoId: "abcdefghijk" }, startSeconds: 0, firstBeatSeconds: 0, countInMeasures: 0, offsetMs: 0 },
      ticks: [0, 1, 2, 3, 4].map((beat) => ({ beat, time: beat * beatMs, type: "normal" })) as any,
      durationMs: 5 * beatMs, beats: 5, beatMs, repeat: true,
      fire: () => { fired.push(performance.now() - begun); }, cue: jest.fn(), silence: jest.fn(), done: jest.fn(),
    });
    hook.result.current.onDriver(key, { play: jest.fn(), pause: jest.fn(), seek: jest.fn() });
  });
  const report = (phase: "ready" | "playing", seconds: number) =>
    act(() => hook.result.current.onReading(key, { phase, seconds, duration: 600, rate: 1, bufferedAheadSeconds: 9 }));
  report("ready", 0);
  for (let ms = 0; ms <= runMs; ms += 50) {
    report("playing", clock(ms));
    act(() => { jest.advanceTimersByTime(50); });
  }
  hook.unmount();
  return { fired, beatMs };
}

it("plays every beat evenly although YouTube's clock moves in 250 ms steps", () => {
  const { fired, beatMs } = play(30000, (ms) => Math.floor((ms + 30) / 250) * 0.25);
  expect(fired.length).toBeGreaterThanOrEqual(Math.floor(30000 / beatMs));
  const gaps = fired.slice(2).map((at, i) => at - fired[i + 1]);
  for (const gap of gaps) expect(Math.abs(gap - beatMs)).toBeLessThan(40);
});

it("plays the beat at the start although the first report comes a little late", () => {
  const { fired, beatMs } = play(3000, (ms) => 0.06 + Math.floor(ms / 250) * 0.25);
  expect(fired[0]).toBeLessThan(40);
  expect(Math.abs(fired[1] - (beatMs - 60))).toBeLessThan(40);
});

it("does not run on while an advert keeps the clock still", () => {
  const { fired } = play(5000, () => 0);
  expect(fired.length).toBeLessThanOrEqual(1);
});
