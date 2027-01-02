import AsyncStorage from "@react-native-async-storage/async-storage";
import { MAX_MIX_PHOTOS, cutNotebookSources, deleteRudimentSource, isRudimentSource, listRudimentSources, mixRudimentSources, mixWithRudiments, photoSource, saveRudimentSources, sourceMixNotebook, RUDIMENT_SOURCE_KEY_PREFIX, type RudimentSource } from "../lib/rudiment-sources";
import { rudimentNotebook } from "../lib/rudiment-generator";
import { buildNotebookNotationPlan } from "../lib/notebook-playback-plan";
import { notebookMeasureRegions, notebookStampMeasure } from "../lib/notebook-measures";
import { createStaffNotebook, isNotebook, type StaffNotebook, type StaffStamp } from "../lib/staff-notebook";
import { rowAt } from "../lib/staff-notebook-layout";
import { validateProfileBackupData } from "../lib/backup/profile-validation";
import { isProfileBackupKey } from "../lib/backup/shared";

const meter = { beats: 2, unit: 4 } as const;
const written = rudimentNotebook({ seed: 5, levels: [2], meter: "2/4", measures: 8, bpm: 80 }, "Book", 1);
const image = (size = 40) => ({ imageUri: `data:image/jpeg;base64,${"A".repeat(size)}`, aspectRatio: 6 });
const notes = (page: { stamps?: StaffStamp[] }) => (page.stamps ?? []).filter((s) => s.sticking).map((s) => `${s.glyph}${s.sticking!.lines[0]}`).join(" ");
const mix = (sources: RudimentSource[], measures = 8, seed = 3) => mixRudimentSources(sources, { seed, measures, meter: "2/4", bpm: 80 });

test.each([1, 2, 4])("a written notebook is cut into pieces of %i measures with every note kept", (n) => {
  const cut = cutNotebookSources(written, n, meter);
  expect(cut).toMatchObject({ linked: 0, uneven: 0 });
  expect(cut.sources).toHaveLength(8 / n);
  expect(cut.sources.every(isRudimentSource)).toBe(true);
  expect(cut.sources.map((s) => notes(s.page)).join(" ")).toBe(notes(written.pages[0]));
  for (const source of cut.sources) expect(source.page.measureCounts!.reduce((a, b) => a + b)).toBe(n);
});

test("a tie or tuplet over the edge leaves that piece out instead of cutting it", () => {
  const page = written.pages[0];
  const measure = (i: number) => page.stamps!.filter((s) => s.sticking && rowAt(s.y, page.staffCount!) * 2 + notebookStampMeasure(page, s, written.settings) === i);
  const from = measure(1).at(-1)!, to = measure(2)[0];
  const tied: StaffNotebook = { ...written, pages: [{ ...page, stamps: page.stamps!.map((s) => s.id === from.id ? { ...s, tieTo: to.id } : s.id === to.id ? { ...s, tieFrom: from.id } : s) }] };
  expect(cutNotebookSources(tied, 1, meter)).toMatchObject({ linked: 2, sources: { length: 6 } });
  expect(cutNotebookSources(tied, 2, meter)).toMatchObject({ linked: 2, sources: { length: 2 } });
  expect(cutNotebookSources(tied, 4, meter)).toMatchObject({ linked: 0, sources: { length: 2 } });
});

test("drawn measures keep their shape, blank ones are skipped and the chosen meter is used", () => {
  const blank = createStaffNotebook("Drawing");
  const line = (id: string, row: number) => ({ id, width: 2, points: [{ x: 100, y: row * 155 + 90 }, { x: 300, y: row * 155 + 130 }] });
  const note = { ...blank, pages: [{ ...blank.pages[0], strokes: [line("a", 1), line("b", 4)] }] };
  const { sources } = cutNotebookSources(note, 1, { beats: 3, unit: 4 });
  expect(sources.map((s) => s.meter)).toEqual([{ beats: 3, unit: 4 }, { beats: 3, unit: 4 }]);
  for (const s of sources) expect(s.page.strokes[0].points).toEqual(line("x", 0).points);
});

test("a mix is a valid notebook of the asked length, repeatable, with no piece twice in a row", () => {
  const sources = cutNotebookSources(written, 1, meter).sources.concat(cutNotebookSources(written, 2, meter).sources);
  for (let seed = 1; seed <= 30; seed++) {
    const picked = mix(sources, 16, seed);
    expect(picked.reduce((sum, s) => sum + s.measures, 0)).toBe(16);
    expect(picked.some((s, i) => i > 0 && s.id === picked[i - 1].id)).toBe(false);
    expect(new Set(picked.map((s) => s.id)).size).toBeGreaterThan(8);
    const note = sourceMixNotebook(picked, { seed, measures: 16, meter: "2/4", bpm: 80 }, "Mix");
    expect(isNotebook(note)).toBe(true);
    expect(notes(note.pages[0])).toBe(picked.map((s) => notes(s.page)).join(" "));
    expect(notebookMeasureRegions(note.pages[0], note.settings)).toHaveLength(16);
    expect(new Set(note.pages[0].stamps!.map((s) => s.id)).size).toBe(note.pages[0].stamps!.length);
    expect(buildNotebookNotationPlan(note).durationMs).toBeCloseTo(16 * 1500);
  }
  expect(mix(sources, 16, 9)).toEqual(mix(sources, 16, 9));
});

test("lengths that cannot fill the exercise are filled as far as they go", () => {
  const three = cutNotebookSources(written, 3, meter);
  expect(three).toMatchObject({ uneven: 1, sources: { length: 2 } });
  expect(mix(three.sources, 8).map((s) => s.measures)).toEqual([3, 3]);
  expect(mixRudimentSources(three.sources, { seed: 1, measures: 8, meter: "4/4", bpm: 80 })).toEqual([]);
});

test("a photo of several measures is one cell that lasts as long as they do, and photos stay within the size limit", () => {
  const photo = photoSource(image(), 2, meter, "Photo", 5);
  expect(isRudimentSource(photo)).toBe(true);
  const note = sourceMixNotebook(mix([photo, photoSource(image(), 2, meter, "Other", 6)], 8), { seed: 1, measures: 8, meter: "2/4", bpm: 120 }, "Mix");
  expect(isNotebook(note)).toBe(true);
  expect(note.pages[0].staffCount).toBe(4);
  expect(buildNotebookNotationPlan(note).durationMs).toBe(8 * 1000);
  const heavy = [photoSource(image(MAX_MIX_PHOTOS / 2 - 100), 2, meter, "Big", 7), photoSource(image(MAX_MIX_PHOTOS / 2 - 100), 2, meter, "Big", 8)];
  expect(mix(heavy, 16)).toHaveLength(2);
});

test("sources are stored one by one, survive a broken neighbour and are part of a backup", async () => {
  await AsyncStorage.clear();
  const { sources } = cutNotebookSources(written, 4, meter);
  await saveRudimentSources(sources);
  await AsyncStorage.setItem(`${RUDIMENT_SOURCE_KEY_PREFIX}broken`, "{");
  expect(await listRudimentSources()).toEqual(sources);
  await deleteRudimentSource(sources[0].id);
  expect(await listRudimentSources()).toEqual([sources[1]]);
  const key = RUDIMENT_SOURCE_KEY_PREFIX + sources[1].id;
  expect(isProfileBackupKey(key)).toBe(true);
  expect(() => validateProfileBackupData({ [key]: JSON.stringify(sources[1]) })).not.toThrow();
  expect(() => validateProfileBackupData({ [key]: JSON.stringify({ ...sources[1], page: {} }) })).toThrow("Invalid rudiment source");
});

test("chosen levels and the player's own sources share one exercise", () => {
  const own = cutNotebookSources(written, 1, { beats: 2, unit: 4 }, 5).sources.slice(0, 3);
  const options = { seed: 9, measures: 8, meter: "2/4", bpm: 80 };
  const mix = mixWithRudiments(own, options, [1, 2]);
  const ids = new Set(own.map((s) => s.id));
  expect(mix).toHaveLength(8);
  expect(mix.filter((s) => ids.has(s.id))).toHaveLength(4);
  expect(isNotebook(sourceMixNotebook(mix, options, "Mix", 1))).toBe(true);
  expect(mixWithRudiments(own, options, [])).toEqual(mixRudimentSources(own, options));
  expect(mixWithRudiments([], options, [1])).toEqual([]);
});
