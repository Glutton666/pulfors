import { test } from "node:test";
import assert from "node:assert/strict";

import { MetronomeEngine, setDefaultDurationEndMode, type DurationEndMode } from "../lib/metronome-engine";

// 40 BPM: one bar is one beat of 1500 ms, so whole seconds rarely fit exactly.
function makeEngine(mode: DurationEndMode, bpm = 40): MetronomeEngine {
  const engine = new MetronomeEngine();
  engine.setBpm(bpm);
  engine.setBeatsPerMeasure(2);
  engine.setBeatTypes(["normal", "normal"]);
  engine.setDurationEndMode(mode);
  return engine;
}

const startOf = (engine: MetronomeEngine, beat: number) =>
  engine.getScheduleInfo().ticks.find(tick => tick.beat === beat)!.time;

test("a timed bar ends exactly on time in immediate mode", () => {
  for (const seconds of [1, 5, 7, 8]) {
    const engine = makeEngine("immediate");
    engine.setAllBarRepeats({ 0: { type: "duration", value: seconds } });
    assert.equal(startOf(engine, 1), seconds * 1000);
    assert.equal(engine.getScheduleInfo().durationMs, seconds * 1000 + 1500);
  }
});

test("a timed bar finishes the beat it started in end-of-cycle mode", () => {
  for (const [seconds, expected] of [[1, 1500], [5, 6000], [6, 6000], [7, 7500]]) {
    const engine = makeEngine("end-of-cycle");
    engine.setAllBarRepeats({ 0: { type: "duration", value: seconds } });
    assert.equal(startOf(engine, 1), expected);
  }
});

test("both modes agree, without an extra click, when the time fits exactly", () => {
  // 60000 / 180 is not representable, so a naive comparison would add a beat.
  for (const bpm of [60, 120, 180, 210]) {
    const ticks = (["immediate", "end-of-cycle"] as const).map(mode => {
      const engine = makeEngine(mode, bpm);
      engine.setAllBarRepeats({ 0: { type: "duration", value: 10 } });
      const info = engine.getScheduleInfo();
      assert.ok(Math.abs(startOf(engine, 1) - 10_000) < 0.01);
      return info.ticks.length;
    });
    assert.equal(ticks[0], ticks[1]);
    assert.equal(ticks[0], bpm / 6 + 1);
  }
});

test("immediate mode also cuts subdivisions and layers at the limit", () => {
  const engine = makeEngine("immediate");
  engine.setAllBeatSubdivisions({ "0": ["normal", "normal", "normal"] });
  engine.setAllBarRepeats({ 0: { type: "duration", value: 2,
    layers: [{ subdivisions: ["normal", "normal"] }] } });
  const first = engine.getScheduleInfo().ticks.filter(tick => tick.beat === 0);
  assert.deepEqual(first.filter(tick => tick.layerIndex === 0).map(tick => tick.time), [0, 500, 1000, 1500]);
  assert.deepEqual(first.filter(tick => tick.layerIndex === 1).map(tick => tick.time), [0, 750, 1500]);
});

test("a timed block is cut in immediate mode and finishes its pass otherwise", () => {
  const block = { startBeat: 0, endBeat: 1, type: "duration" as const, value: 4 };
  for (const [mode, expected] of [["immediate", 4000], ["end-of-cycle", 6000]] as const) {
    const engine = makeEngine(mode);
    engine.setLoopBlocks([block]);
    assert.equal(engine.getScheduleInfo().durationMs, expected);
  }
});

test("a nested timed block keeps its exact length inside a counted block", () => {
  const engine = makeEngine("immediate");
  engine.setLoopBlocks([
    { startBeat: 0, endBeat: 1, type: "count", value: 2 },
    { startBeat: 0, endBeat: 0, type: "duration", value: 2 },
  ]);
  assert.equal(engine.getScheduleInfo().durationMs, 2 * (2000 + 1500));
});

test("a timed block fills its time even when a volta shortens later passes", () => {
  const engine = makeEngine("immediate");
  engine.setAllBarRepeats({ 0: { type: "count", value: 1, voltaMax: 1 } });
  engine.setLoopBlocks([{ startBeat: 0, endBeat: 1, type: "duration", value: 8 }]);
  assert.equal(engine.getScheduleInfo().durationMs, 8000);
});

test("changing the mode rebuilds cached schedules, and new engines use the default", () => {
  const engine = makeEngine("end-of-cycle");
  engine.setLoopBlocks([{ startBeat: 0, endBeat: 1, type: "duration", value: 4 }]);
  assert.equal(engine.getScheduleInfo().durationMs, 6000);
  engine.setDurationEndMode("immediate");
  assert.equal(engine.getScheduleInfo().durationMs, 4000);
  engine.setDurationEndMode("end-of-cycle");
  assert.equal(engine.getScheduleInfo().durationMs, 6000);

  setDefaultDurationEndMode("immediate");
  try {
    const preview = new MetronomeEngine();
    preview.setBpm(40);
    preview.setBeatsPerMeasure(1);
    preview.setAllBarRepeats({ 0: { type: "duration", value: 5 } });
    assert.equal(preview.getScheduleInfo().durationMs, 5000);
  } finally {
    setDefaultDurationEndMode("end-of-cycle");
  }
});
