import { rudimentShape, COMPOUND_CELLS, METERS, SIMPLE_CELLS, MAX_HAND_RUN, createRudimentExercise, handsCanPlay, isRudimentEasterEggTitle, rudimentPlainShare, hitBeats, longestHandRun, otherHand, rudimentNotebook, type RudimentLevel, type RudimentMeter } from "../lib/rudiment-generator";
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
    const exercise = createRudimentExercise({ seed, levels: [level], meter, measures: 8, bpm: 80 });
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

// 세로로 든 휴대폰은 한 줄에 한 마디만 보이므로 마디끼리 견준다.
const bars = (seed: number, chosen: RudimentLevel[], meter: RudimentMeter, bpm = 80) =>
  createRudimentExercise({ seed, levels: chosen, meter, measures: 16, bpm }).map((m) => ({ shape: rudimentShape([m]), hand: m.cells[0].hits[0].hand }));
const pairs = (list: ReturnType<typeof bars>) => list.flatMap((b, i) => list.slice(0, i).map((a, j) => ({ a, b, apart: i - j }))).filter(({ a, b }) => a.shape === b.shape);

test("easy and medium never repeat a line, not even with the hands swapped", () => {
  for (const bpm of [60, 80, 100]) for (const meter of meters) for (const chosen of [[1], [2], [1, 2]] as RudimentLevel[][]) for (let seed = 1; seed <= 12; seed++)
    expect([bpm, meter, chosen, seed, pairs(bars(seed, chosen, meter, bpm))]).toEqual([bpm, meter, chosen, seed, []]);
});

test("where a fast tempo leaves too few pieces, easy and medium still never swap the hands", () => {
  for (const bpm of [120, 150, 200]) for (const meter of meters) for (const chosen of [[1], [2]] as RudimentLevel[][]) for (let seed = 1; seed <= 12; seed++)
    expect([bpm, meter, chosen, seed, pairs(bars(seed, chosen, meter, bpm)).filter(({ a, b }) => a.hand !== b.hand)]).toEqual([bpm, meter, chosen, seed, []]);
});

test("hard may bring a line back with the hands swapped, but never as the next line", () => {
  let swapped = 0;
  for (const meter of meters) for (const chosen of [[3], [1, 3], [1, 2, 3]] as RudimentLevel[][]) for (let seed = 1; seed <= 25; seed++) {
    const same = pairs(bars(seed, chosen, meter));
    swapped += same.length;
    expect([meter, chosen, seed, same.filter(({ a, b, apart }) => apart < 2 || a.hand === b.hand)]).toEqual([meter, chosen, seed, []]);
  }
  expect(swapped).toBeGreaterThan(20);
});

test("several levels give pieces of each, and no others besides the easy ones", () => {
  for (const meter of meters) {
    const level = new Map(METERS[meter].cells.map((c) => [c.id, c.level]));
    const seen = (chosen: RudimentLevel[]) => new Set(Array.from({ length: 30 }, (_, i) => createRudimentExercise({ seed: i + 1, levels: chosen, meter, measures: 8, bpm: 70 }))
      .flat(2).flatMap((m) => m.cells.map((c) => level.get(c.id) ?? 1)));
    expect(seen([2, 3])).toEqual(new Set([1, 2, 3]));
    expect(seen([1, 3])).toEqual(new Set([1, 3]));
    expect(seen([2])).toEqual(new Set([1, 2]));
  }
});

test("both hands can follow every exercise at the chosen tempo", () => {
  for (const bpm of [60, 80, 120, 160]) every((seed, level, meter) => {
    const hits = createRudimentExercise({ seed, levels: [level], meter, measures: 8, bpm }).flatMap((m) => m.cells.flatMap((c) => c.hits));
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
  const make = (seed: number) => createRudimentExercise({ seed, levels: [3], meter: "2/4", measures: 8, bpm: 80 });
  expect(make(7)).toEqual(make(7));
  expect(new Set(Array.from({ length: 100 }, (_, i) => JSON.stringify(make(i + 1)))).size).toBe(100);
});

test("the exercise is a valid notebook whose measures survive the app's own layout", () => {
  every((seed, level, meter) => {
    const note = rudimentNotebook({ seed, levels: [level], meter, measures: 8, bpm: 80 }, "Rudiments", 1);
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
  const note = rudimentNotebook({ seed: 3, levels: [1], meter: "2/4", measures: 4, bpm: 80 }, "Rudiments", 1);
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
  const options = { seed: 1, levels: [1 as const], meter: "2/4" as const, measures: 16 as const };
  expect(rudimentPlainShare({ ...options, bpm: 80 })).toBeLessThan(0.4);
  expect(rudimentPlainShare({ ...options, bpm: 200 })).toBeGreaterThan(0.6);
});
