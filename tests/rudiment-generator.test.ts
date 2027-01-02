import { COMPOUND_CELLS, METERS, SIMPLE_CELLS, MAX_HAND_RUN, createRudimentExercise, handsCanPlay, isRudimentEasterEggTitle, rudimentPlainShare, hitBeats, longestHandRun, otherHand, rudimentNotebook, type RudimentLevel, type RudimentMeter } from "../lib/rudiment-generator";
import { isNotebook } from "../lib/staff-notebook";
import { layoutNotebookMusic, isMusic } from "../lib/notebook-music-layout";
import { notebookBeaming } from "../lib/notebook-beaming";
import { notebookTupletSpans } from "../lib/notebook-tuplet-layout";
import { buildNotebookNotationPlan } from "../lib/notebook-playback-plan";

const meters = Object.keys(METERS) as RudimentMeter[];
const levels: RudimentLevel[] = [1, 2, 3];
const every = (run: (seed: number, level: RudimentLevel, meter: RudimentMeter) => void, seeds = 60) => {
  for (const meter of meters) for (const level of levels) for (let seed = 1; seed <= seeds; seed++) run(seed, level, meter);
};

test("every rudiment fills whole beats", () => {
  for (const c of SIMPLE_CELLS) expect([c.id, c.beats % 1]).toEqual([c.id, 0]);
  for (const c of COMPOUND_CELLS) expect([c.id, c.beats % 1.5]).toEqual([c.id, 0]);
});

test("every measure is full, hands alternate between rudiments and no hand is overloaded", () => {
  every((seed, level, meter) => {
    const exercise = createRudimentExercise({ seed, level, meter, measures: 8, bpm: 80 });
    expect(exercise).toHaveLength(8);
    for (const measure of exercise)
      expect(measure.cells.flatMap((c) => c.hits).reduce((sum, hit) => sum + hitBeats(hit), 0)).toBeCloseTo(METERS[meter].length);
    const cells = exercise.flatMap((m) => m.cells);
    cells.slice(1).forEach((c, i) => expect(c.hits[0].hand).toBe(otherHand(cells[i].hits[cells[i].hits.length - 1].hand)));
    expect(longestHandRun(cells.flatMap((c) => c.hits))).toBeLessThanOrEqual(MAX_HAND_RUN);
    expect(longestHandRun(cells.flatMap((c) => c.hits.map((hit) => ({ ...hit, grace: undefined }))))).toBeLessThanOrEqual(2);
    cells.slice(2).forEach((c, i) => expect(c.id === cells[i].id && c.id === cells[i + 1].id).toBe(false));
    const known = new Map(METERS[meter].cells.map((c) => [c.id, c.level]));
    for (const c of cells) expect(known.get(c.id) ?? 1).toBeLessThanOrEqual(level);
  });
});

test("four measures go theme, repeat, variation, ending", () => {
  every((seed, level, meter) => {
    const ids = createRudimentExercise({ seed, level, meter, measures: 8, bpm: 80 }).map((m) => m.cells.map((c) => c.id).join());
    for (const at of [0, 4]) { expect(ids[at + 1]).toBe(ids[at]); expect(ids[at + 2]).not.toBe(ids[at]); }
    expect(ids[7].endsWith("ending")).toBe(true);
  }, 50);
});

test("both hands can follow every exercise at the chosen tempo", () => {
  for (const bpm of [60, 80, 120, 160]) every((seed, level, meter) => {
    const hits = createRudimentExercise({ seed, level, meter, measures: 8, bpm }).flatMap((m) => m.cells.flatMap((c) => c.hits));
    expect([bpm, level, meter, seed, handsCanPlay(hits, bpm, level)]).toEqual([bpm, level, meter, seed, true]);
  }, 30);
});

test("hand limits catch what a player cannot do", () => {
  const hit = (hand: "R" | "L", more = {}) => ({ hand, glyph: "sixteenth" as const, ...more });
  // 80 BPM: a sixteenth lasts 187.5 ms.
  expect(handsCanPlay([hit("R"), hit("R")], 80, 1)).toBe(true);
  expect(handsCanPlay([hit("R"), hit("R"), hit("R")], 80, 1)).toBe(false);
  expect(handsCanPlay([hit("R"), hit("R"), hit("R")], 80, 2)).toBe(true);
  expect(handsCanPlay([hit("R"), hit("R", { accent: true })], 80, 2)).toBe(false);
  expect(handsCanPlay([hit("R"), hit("R", { accent: true })], 80, 3)).toBe(true);
  expect(handsCanPlay([hit("R"), hit("L", { grace: 1 })], 80, 2)).toBe(false);
  expect(handsCanPlay([hit("R"), hit("L", { grace: 1 })], 80, 3)).toBe(true);
  const roll = [{ hand: "R" as const, glyph: "eighth" as const, roll: 4 }];
  expect(handsCanPlay(roll, 80, 1)).toBe(false);
  expect(handsCanPlay(roll, 80, 2)).toBe(true);
});

test("the same number always gives the same exercise, another number another one", () => {
  const make = (seed: number) => createRudimentExercise({ seed, level: 3, meter: "2/4", measures: 8, bpm: 80 });
  expect(make(7)).toEqual(make(7));
  expect(new Set(Array.from({ length: 100 }, (_, i) => JSON.stringify(make(i + 1)))).size).toBe(100);
});

test("the exercise is a valid notebook whose measures survive the app's own layout", () => {
  every((seed, level, meter) => {
    const note = rudimentNotebook({ seed, level, meter, measures: 8, bpm: 80 }, "Rudiments", 1);
    expect(isNotebook(note)).toBe(true);
    const count = (n: typeof note) => n.pages.flatMap((p) => p.stamps ?? []).filter(isMusic).length;
    const laid = layoutNotebookMusic(note, { allowCrowded: true }).note;
    expect(isNotebook(laid)).toBe(true);
    expect(count(laid)).toBe(count(note));
    expect(laid.pages.flatMap((p) => p.stamps ?? []).some((s) => s.split)).toBe(false);
    expect(buildNotebookNotationPlan(note).durationMs).toBeCloseTo(8 * METERS[meter].length * 60_000 / 80);
  }, 15);
});

test("notes of one beat are beamed without printing a tuplet number", () => {
  const note = rudimentNotebook({ seed: 3, level: 1, meter: "2/4", measures: 4, bpm: 80 }, "Rudiments", 1);
  const beams = note.pages[0].tuplets!.filter((t) => t.ratio?.actual === t.ratio?.normal);
  expect(beams.length).toBeGreaterThan(0);
  const beaming = notebookBeaming(note.pages[0], note.settings);
  for (const beam of beams) expect(beaming.groups.some((g) => g.noteIds.length === beam.stampIds.length && g.noteIds.every((id) => beam.stampIds.includes(id)))).toBe(true);
  const shown = notebookTupletSpans(note.pages[0], undefined, beaming).map((s) => s.id);
  for (const beam of beams) expect(shown).not.toContain(beam.id);
});

test("only the exact word opens the exercise window", () => {
  for (const title of ["paradiddddddle", " Paradiddddddle "]) expect(isRudimentEasterEggTitle(title)).toBe(true);
  for (const title of ["", "paradiddle", "paradidddddle", "paradidddddddle", "choooooord"]) expect(isRudimentEasterEggTitle(title)).toBe(false);
});

test("the window can tell when the tempo leaves little room for rudiments", () => {
  const options = { seed: 1, level: 1 as const, meter: "2/4" as const, measures: 16 as const };
  expect(rudimentPlainShare({ ...options, bpm: 80 })).toBeLessThan(0.4);
  expect(rudimentPlainShare({ ...options, bpm: 200 })).toBeGreaterThan(0.6);
});
