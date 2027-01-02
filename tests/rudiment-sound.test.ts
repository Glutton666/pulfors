import { METERS, createRudimentExercise, handSequence, hitBeats, rudimentNotebook, type RudimentMeter } from "../lib/rudiment-generator";
import { GRACE_LEAD_MS } from "../lib/rudiment-sound";
import { prepareNotebookPatternOutput } from "../lib/notebook-pattern-output";
import { exerciseSounds } from "../lib/metronome-engine";
import { notebookMeasurePosition } from "../lib/notebook-playback-plan";
import { isNotebook } from "../lib/staff-notebook";

const clickSchedule: any = () => ({ ticks: [{ time: 0 }], durationMs: 1000 });
const bpm = 75, beatMs = 60_000 / bpm;
const make = (seed: number, meter: RudimentMeter) => ({ seed, level: (seed % 2 ? "basic" : "hard") as "basic" | "hard", meter, measures: 8 as const, bpm });

test("every written stroke sounds at its own time, on the sample of its own hand", () => {
  for (const meter of Object.keys(METERS) as RudimentMeter[]) for (let seed = 1; seed <= 12; seed++) {
    const options = make(seed, meter), hits = createRudimentExercise(options).flatMap((m) => m.cells.flatMap((c) => c.hits));
    const { schedule, plan, continuousClick } = prepareNotebookPatternOutput(rudimentNotebook(options, "x", 1), false, clickSchedule);
    expect(continuousClick).toBe(false);
    const snare = schedule.ticks.filter((t: any) => t.layerIndex) as { time: number; type: string; layerSoundSet: string }[];
    expect(snare).toHaveLength(handSequence(hits).length);
    const lead = hits[0].grace ? hits[0].grace * GRACE_LEAD_MS : 0;
    expect(schedule.durationMs).toBeCloseTo(plan.durationMs + lead);
    let at = 0;
    for (const hit of hits) {
      const time = lead + at * beatMs, here = snare.filter((t) => Math.abs(t.time - time) < 0.01);
      expect(here).toHaveLength(1);
      expect(here[0].layerSoundSet).toBe(`rudiment${hit.hand}`);
      expect(Object.hasOwn(exerciseSounds, here[0].layerSoundSet)).toBe(true);
      expect(here[0].type === "strong").toBe(!!hit.accent);
      for (let i = 1; i <= (hit.grace ?? 0); i++) expect(snare.some((t) => t.type === "normal" && Math.abs(t.time - (time - i * GRACE_LEAD_MS)) < 0.01)).toBe(true);
      at += hitBeats(hit);
    }
  }
});

test("6/8 clicks on the two main beats and other meters on quarters", () => {
  const clicks = (meter: RudimentMeter) => {
    const { schedule } = prepareNotebookPatternOutput(rudimentNotebook(make(3, meter), "x", 1), true, clickSchedule);
    return schedule.ticks.filter((t) => !t.layerIndex).slice(0, 3).map((t) => [Math.round(t.time), t.type]);
  };
  expect(clicks("6/8")).toEqual([[0, "strong"], [1.5 * beatMs, "normal"], [3 * beatMs, "strong"]]);
  expect(clicks("2/4")).toEqual([[0, "strong"], [beatMs, "normal"], [2 * beatMs, "strong"]]);
});

test("the sound can be turned off, and a repeat keeps its length", () => {
  const note = rudimentNotebook(make(1, "2/4"), "x", 1);
  const quiet = { ...note, settings: { ...note.settings!, exerciseSound: false } };
  expect(isNotebook(quiet)).toBe(true);
  expect(prepareNotebookPatternOutput(quiet, false, clickSchedule).schedule.ticks.some((t) => t.layerIndex)).toBe(false);
  const stamps = note.pages[0].stamps!.map((s, i, all) => s === all.find((x) => x.sticking) ? { ...s, flam: { offset: -21 } } : s);
  const flam = { ...note, pages: [{ ...note.pages[0], stamps }] };
  const { schedule, plan } = prepareNotebookPatternOutput(flam, true, clickSchedule, { loop: true });
  expect(schedule.durationMs).toBe(plan.durationMs);
  expect(schedule.ticks[schedule.ticks.length - 1].time).toBeCloseTo(plan.durationMs - GRACE_LEAD_MS);
});

test("a count-in of at least four clicks comes first, only when played from the notebook", () => {
  for (const [meter, beats, clicks] of [["2/4", 4, 4], ["4/4", 4, 4], ["6/8", 6, 4]] as const) {
    const made = rudimentNotebook(make(2, meter), "x", 1), note = { ...made, settings: { ...made.settings!, countIn: true } };
    const plain = prepareNotebookPatternOutput(note, true, clickSchedule), counted = prepareNotebookPatternOutput(note, false, clickSchedule, { loop: false });
    const ms = beats * beatMs;
    expect(counted.schedule.durationMs).toBeCloseTo(plain.schedule.durationMs + ms);
    expect(counted.schedule.ticks.filter((t) => t.time < ms - 100)).toHaveLength(clicks);
    expect(notebookMeasurePosition(counted.plan, ms - 1)).toMatchObject({ row: 0, measure: 0 });
    const rows = plain.plan.rowEnds;
    expect(notebookMeasurePosition(counted.plan, ms + rows[0] + 1).row).toBe(1);
    expect(notebookMeasurePosition(counted.plan, ms + rows[2] - 1).row).toBe(2);
  }
});
