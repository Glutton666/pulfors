jest.mock("expo-haptics", () => ({ impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Heavy: "heavy", Light: "light", Soft: "soft" } }));
jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
const mockStored = new Map<string, string>();
jest.mock("@/lib/profile-storage", () => ({ __esModule: true, default: {
  getItem: async (key: string) => mockStored.get(key) ?? null,
  setItem: async (key: string, value: string) => { mockStored.set(key, value); },
} }));

import { createOutputDelay, judgeDelay, readDelay, type DelayedOutput } from "@/lib/output-delay";
import { MetronomeEngine } from "@/lib/metronome-engine";

beforeEach(() => { jest.useFakeTimers(); mockStored.clear(); });
afterEach(() => { jest.useRealTimers(); });

/** A looping output heard `delay(ms since start)` late, asked about on every 50 ms. */
function listen(tracker: ReturnType<typeof createOutputDelay>, delay: (at: number) => number, runMs: number, kind: DelayedOutput["outputDelay"] | null = "usual", durationMs = 2000) {
  const start = performance.now();
  const output: DelayedOutput = {
    outputDelay: kind ?? undefined,
    getPositionSeconds: () => {
      const at = performance.now() - start;
      return ((((at - delay(at)) % durationMs) + durationMs) % durationMs) / 1000;
    },
  };
  const clock = () => ({ startMs: start + Math.floor((performance.now() - start) / durationMs) * durationMs, durationMs });
  const values: number[] = [];
  for (let at = 0; at < runMs; at += 50) {
    values.push(tracker.current(output, clock, () => output));
    jest.advanceTimersByTime(50);
  }
  tracker.current(null, clock, () => null);
  return values;
}
const changes = (values: number[]) => values.filter((value, i) => i > 0 && value !== values[i - 1]).length;

test("the delay is found across the end of the loop", () => {
  expect(readDelay({ startMs: 0, durationMs: 2000 }, 500, 380)).toBe(120);
  expect(readDelay({ startMs: 2000, durationMs: 2000 }, 2050, 1930)).toBe(120);
  expect(readDelay({ startMs: 0, durationMs: 2000 }, 500, 520)).toBe(-20);
  expect(readDelay({ startMs: 0, durationMs: 2000 }, 500, NaN)).toBeNull();
});

test("few, jumpy or oddly large readings are not trusted", () => {
  expect(judgeDelay([120, 120, 120, 120])).toBeNull();
  expect(judgeDelay([92, 131, 101, 108, 117])).toBe(108);
  expect(judgeDelay([120, 118, 900, 121, 119, 120])).toBe(120);
  expect(judgeDelay([20, 300, 90, 210, 150])).toBeNull();
  expect(judgeDelay([700, 700, 700, 700, 700])).toBeNull();
});

test("the phone's delay is matched within two seconds and used from the first beat next time", async () => {
  const tracker = createOutputDelay();
  const first = listen(tracker, () => 118, 5000);
  expect(first[0]).toBe(0);
  expect(first[40]).toBe(118);
  expect(listen(tracker, () => 118, 500)[0]).toBe(118);

  const reopened = createOutputDelay();
  await reopened.load();
  expect(listen(reopened, () => 118, 500)[0]).toBe(118);
});

test("readings that swing as measured on the phone move nothing from beat to beat", () => {
  const swing = [92, 131, 101, 125, 97, 108, 118, 95, 128, 104, 111, 99, 122];
  let i = 0;
  const values = listen(createOutputDelay(), () => swing[i++ % swing.length], 60_000);
  expect(changes(values)).toBe(1);
  expect(Math.abs(values[values.length - 1] - 108)).toBeLessThanOrEqual(15);
});

test("another output is followed once, within about ten seconds", () => {
  const values = listen(createOutputDelay(), at => at < 10_000 ? 118 : 200, 25_000);
  expect(values[values.length - 1]).toBe(200);
  expect(changes(values)).toBe(2);
});

test("a value that keeps jumping, is too large or is missing ends at zero", () => {
  let i = 0;
  const jumps = [10, 350, 180, 90, 270];
  for (const later of [() => jumps[i++ % jumps.length], () => 800, () => NaN]) {
    const tracker = createOutputDelay();
    const values = listen(tracker, at => at < 5000 ? 118 : later(), 40_000);
    expect(values[90]).toBe(118);
    expect(values[values.length - 1]).toBe(0);
    expect(tracker.getRemembered()).toBeNull();
  }
});

test("outputs that are already matched are left alone", () => {
  const tracker = createOutputDelay();
  listen(tracker, () => 118, 5000);
  // Sound matching, the room and the trainer: the position is not what is heard.
  expect(new Set(listen(tracker, () => 118, 5000, null))).toEqual(new Set([0]));
  // Started early for a scheduled time: only what is really left counts.
  expect(new Set(listen(tracker, () => 3, 5000, "aligned"))).toEqual(new Set([0]));
  expect(tracker.getRemembered()).toBe(118);
});

test("a very short loop keeps the known value", () => {
  const tracker = createOutputDelay();
  listen(tracker, () => 118, 5000);
  expect(new Set(listen(tracker, () => 118, 30_000, "usual", 400))).toEqual(new Set([118]));
});

test("one beat a measure is enough to find the delay", () => {
  const tracker = createOutputDelay();
  // 1/4 at 86 BPM.
  expect(listen(tracker, () => 112, 5000, "usual", 698).at(-1)).toBe(112);
});

test("nothing keeps running after the output is gone", () => {
  listen(createOutputDelay(), () => 118, 3000);
  expect(jest.getTimerCount()).toBe(0);
});

describe("in the engine", () => {
  function beats(setup: (e: MetronomeEngine) => void) {
    const engine = new MetronomeEngine();
    engine.setBpm(120);
    engine.setBeatsPerMeasure(4);
    engine.setPreRenderedAudio(true);
    setup(engine);
    const at: number[] = [];
    const t0 = performance.now();
    engine.setOnBeat(() => at.push(Math.round(performance.now() - t0)));
    engine.start();
    for (let i = 0; i < 1300; i++) jest.advanceTimersByTime(1);
    engine.stop();
    return at;
  }
  const near = (actual: number[], expected: number[]) => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((value, i) => expect(Math.abs(value - expected[i])).toBeLessThanOrEqual(3));
  };

  test("the beat is shown when it is heard, and the audio offset adds to that", () => {
    near(beats(e => e.setOutputDelayProvider(() => 120)), [120, 620, 1120]);
    near(beats(e => { e.setOutputDelayProvider(() => 120); e.setAudioOffsetMs(20); }), [100, 600, 1100]);
    near(beats(e => e.setOutputDelayProvider(() => 0)), [0, 500, 1000]);
  });

  test("live clicks and the voice count, which follows the sound itself, are not delayed", () => {
    near(beats(e => { e.setPreRenderedAudio(false); e.setOutputDelayProvider(() => 120); }), [0, 500, 1000]);
    near(beats(e => { e.setVisualTimingProvider(elapsed => elapsed); e.setOutputDelayProvider(() => 120); }), [0, 500, 1000]);
  });
});
