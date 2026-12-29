const mockImpact = jest.fn();
jest.mock("expo-haptics", () => ({
  impactAsync: (style: string) => { mockImpact(style); return Promise.resolve(); },
  ImpactFeedbackStyle: { Heavy: "heavy", Light: "light", Soft: "soft" },
}));
jest.mock("react-native", () => ({ Platform: { OS: "android" } }));

import { MetronomeEngine, clampHapticOffsetMs } from "@/lib/metronome-engine";

/** Records when each vibration starts, in ms since playback began. */
function play(setup: (e: MetronomeEngine) => void, runMs: number, during?: (e: MetronomeEngine, at: number) => void) {
  const engine = new MetronomeEngine();
  engine.setBpm(120);
  engine.setBeatsPerMeasure(4);
  setup(engine);
  const felt: { at: number; style: string }[] = [];
  const beats: number[] = [];
  const t0 = performance.now();
  const at = () => Math.round(performance.now() - t0);
  mockImpact.mockImplementation((style: string) => felt.push({ at: at(), style }));
  engine.setOnBeat(() => beats.push(at()));
  engine.start();
  for (let i = 0; i < runMs; i++) { during?.(engine, i); jest.advanceTimersByTime(1); }
  const running = engine.getIsRunning();
  engine.stop();
  return { felt: felt.map(f => f.at), styles: felt.map(f => f.style), beats, running };
}

function near(actual: number[], expected: number[]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, i) => expect(Math.abs(value - expected[i])).toBeLessThanOrEqual(3));
}

beforeEach(() => { jest.useFakeTimers(); mockImpact.mockReset(); });
afterEach(() => { jest.useRealTimers(); });

test("the offset is a whole number of milliseconds within 200 ms either way", () => {
  expect([-500, -12.4, 0, 33.6, 999, NaN, undefined, "5"].map(clampHapticOffsetMs))
    .toEqual([-200, -12, 0, 34, 200, 0, 0, 0]);
});

for (const rendered of [true, false]) {
  describe(rendered ? "rendered audio" : "live clicks", () => {
    test("without an offset the vibration stays on the beat", () => {
      near(play(e => e.setPreRenderedAudio(rendered), 2300).felt, [0, 500, 1000, 1500, 2000]);
    });

    test("a positive offset delays only the vibration", () => {
      const run = play(e => { e.setPreRenderedAudio(rendered); e.setHapticOffsetMs(120); }, 2300);
      near(run.beats, [0, 500, 1000, 1500, 2000]);
      near(run.felt, [120, 620, 1120, 1620, 2120]);
    });

    test("a negative offset vibrates ahead, across the measure line, once per beat", () => {
      const run = play(e => { e.setPreRenderedAudio(rendered); e.setHapticOffsetMs(-80); }, 4300);
      near(run.beats, [0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000]);
      near(run.felt, [0, 420, 920, 1420, 1920, 2420, 2920, 3420, 3920]);
      expect(run.styles.filter(s => s === "heavy")).toHaveLength(3);
    });
  });
}

test("a lead longer than the gap between notes still reaches past the measure line", () => {
  const run = play(e => {
    e.setBpm(240);
    e.setAllBeatSubdivisions({ "0": ["accent", "normal"], "1": ["normal", "normal"], "2": ["normal", "normal"], "3": ["normal", "normal"] });
    e.setPreRenderedAudio(true);
    e.setHapticOffsetMs(-200);
  }, 1990);
  // 125 ms notes: the first two are due before playback begins, the rest are 200 ms early.
  near(run.felt.slice(2, 17), Array.from({ length: 15 }, (_, i) => (i + 2) * 125 - 200));
});

test("a negative audio offset on live clicks adds to the vibration offset", () => {
  near(play(e => { e.setAudioOffsetMs(-100); }, 1200).felt, [100, 600, 1100]);
  near(play(e => { e.setAudioOffsetMs(-100); e.setHapticOffsetMs(-60); }, 1200).felt, [40, 540, 1040]);
  near(play(e => { e.setAudioOffsetMs(-50); e.setHapticOffsetMs(-90); }, 1200).felt, [0, 460, 960]);
});

test("stopping at the end of a pass leaves no vibration for the next one", () => {
  const run = play(e => { e.setPreRenderedAudio(true); e.setHapticOffsetMs(-150); }, 2500,
    (e, at) => { if (at === 100) e.requestStopAfterMeasure(); });
  expect(run.running).toBe(false);
  near(run.felt, [0, 350, 850, 1350]);
});

test("changing the offset while playing neither repeats nor drops a beat", () => {
  const run = play(e => { e.setPreRenderedAudio(true); e.setHapticOffsetMs(-150); }, 2300,
    (e, at) => { if (at === 900) e.setHapticOffsetMs(0); if (at === 1200) e.setHapticOffsetMs(-50); });
  near(run.felt, [0, 350, 850, 1450, 1950]);
});

test("a tempo change right after an early vibration does not repeat it", () => {
  const run = play(e => { e.setHapticOffsetMs(-150); }, 1300,
    (e, at) => { if (at === 400) e.setBpm(60); });
  expect(run.felt.filter(at => at > 350 && at < 700)).toHaveLength(0);
});

test("vibration turned off stays off with an offset", () => {
  expect(play(e => { e.setHapticMode("off"); e.setHapticOffsetMs(-100); }, 1200).felt).toEqual([]);
});

describe("audio offset with rendered audio", () => {
  const rendered = (offset: number, haptic = 0) => (e: MetronomeEngine) => {
    e.setPreRenderedAudio(true);
    e.setAudioOffsetMs(offset);
    e.setHapticOffsetMs(haptic);
  };

  test("zero changes nothing", () => {
    const run = play(rendered(0), 2300);
    near(run.beats, [0, 500, 1000, 1500, 2000]);
    near(run.felt, run.beats);
  });

  test("a late sound moves the screen and the vibration later together, over the full range", () => {
    const run = play(rendered(-180), 2300);
    near(run.beats, [180, 680, 1180, 1680, 2180]);
    near(run.felt, run.beats);
  });

  test("an early sound moves them earlier, across the measure line", () => {
    const run = play(rendered(150), 4300);
    near(run.beats, [0, 350, 850, 1350, 1850, 2350, 2850, 3350, 3850]);
    near(run.felt, run.beats);
  });

  test("the vibration offset adds to it", () => {
    const run = play(rendered(-100, -30), 1300);
    near(run.beats, [100, 600, 1100]);
    near(run.felt, [70, 570, 1070]);
  });

  test("the sound's own events stay put: beats sounded, the stop, and the cycle position", () => {
    for (const offset of [-150, 150]) {
      const sounded: number[] = [];
      let stoppedAt = -1;
      const cycle: number[] = [];
      const t0 = performance.now();
      play(e => {
        rendered(offset)(e);
        e.setOnBeatSounded(() => sounded.push(Math.round(performance.now() - t0)));
      }, 2500, (e, at) => {
        if (at === 100) e.requestStopAfterMeasure();
        if (at === 700) cycle.push(Math.round(e.getCyclePosition()!.elapsedMs));
        if (stoppedAt < 0 && !e.getIsRunning()) stoppedAt = at;
      });
      near(sounded, [0, 500, 1000, 1500]);
      near([stoppedAt], [2000]);
      near(cycle, [700]);
    }
  });

  test("the screen frame agrees with the beat it was told about", () => {
    for (const offset of [-150, 0, 150]) {
      const wrong: string[] = [];
      let shown = -1;
      play(e => { rendered(offset)(e); }, 4300, (e, at) => {
        const visual = e.getPlaybackVisual();
        shown = e.getCurrentBeat();
        // Within a couple of ms of a beat either answer is right.
        if (visual && (at - Math.max(0, -offset) + 1000 + Math.max(0, offset)) % 500 > 5 &&
          (at + offset + 1000) % 500 < 495 && visual.beat !== shown) wrong.push(`${offset}@${at}`);
      });
      expect(wrong).toEqual([]);
    }
  });
});
