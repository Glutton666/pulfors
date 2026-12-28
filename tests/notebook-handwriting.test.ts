import { clearNotebookPage } from "../lib/notebook-handwriting";
import { createEraserShake } from "../lib/notebook-eraser-shake";
import { hitObject, selectRectangle } from "../lib/notebook-editing";
import { projectNotebookPortrait } from "../lib/notebook-portrait-layout";
import { layoutNotebookMusic } from "../lib/notebook-music-layout";
import { stampPosition } from "../lib/staff-notebook-layout";
import { createStaffNotebook, DEFAULT_NOTEBOOK_SETTINGS, isNotebook, type StaffPage } from "../lib/staff-notebook";

const page = (): StaffPage => ({ id: "p", staffCount: 4, measureCounts: [2, 1, 1, 1], completedRows: [0],
  strokes: [{ id: "memo", points: [{ x: 100, y: 100 }], width: 3 },
    { id: "hand", points: [{ x: 500, y: 300 }, { x: 520, y: 300 }], width: 3, layer: "handwriting" }] });

test("handwriting does not move the writing position and cannot be picked up by selection", () => {
  const p = page(), settings = { ...DEFAULT_NOTEBOOK_SETTINGS, snap: false };
  expect(stampPosition(p, settings)).toEqual(stampPosition({ ...p, strokes: [p.strokes[0]] }, settings));
  expect(hitObject(p, { x: 510, y: 300 })).toBeNull();
  expect(selectRectangle(p, { x: 0, y: 0, width: 900, height: 620 }).strokeIds).toEqual(["memo"]);
});

test("the layer survives display folding, spacing and storage validation", () => {
  const p = page(), note = { ...createStaffNotebook(), settings: { ...DEFAULT_NOTEBOOK_SETTINGS, rowsPerPage: 4 }, pages: [p] };
  const layers = (strokes: StaffPage["strokes"]) => strokes.map((s) => s.layer);
  expect(layers(projectNotebookPortrait(p, note.settings, 1).page.strokes)).toEqual([undefined, "handwriting"]);
  expect(layers(layoutNotebookMusic(note).note.pages[0].strokes)).toEqual([undefined, "handwriting"]);
  expect(isNotebook(JSON.parse(JSON.stringify(note)))).toBe(true);
  expect(isNotebook({ ...note, pages: [{ ...p, strokes: [{ ...p.strokes[0], layer: "other" }] }] })).toBe(false);
});

test("clearing keeps the paper itself and reports an already empty page by identity", () => {
  const cleared = clearNotebookPage(page(), false);
  expect(cleared).toMatchObject({ strokes: [], staffCount: 4, measureCounts: [2, 1, 1, 1] });
  expect(cleared.completedRows).toBeUndefined();
  expect(clearNotebookPage(cleared, true)).toBe(cleared);
});

const play = (xs: number[], step = 50) => { const shake = createEraserShake(xs[0]); return xs.slice(1).map((x, i) => shake(x, i * step)); };
test("four real turns clear once; tremor, a single swipe and slow movement do not", () => {
  expect(play([0, 20, 0, 20, 0])).not.toContain(true);
  expect(play([0, 20, 0, 20, 0, 20, 0, 20, 0, 20, 0]).filter(Boolean)).toHaveLength(1);
  expect(play([0, 5, 0, 5, 0, 5, 0, 5, 0, 5])).not.toContain(true);
  expect(play([0, 40, 80, 120, 160])).not.toContain(true);
  expect(play([0, 20, 0, 20, 0, 20], 900)).not.toContain(true);
  // Many tiny samples of the same movement count the same as a few large ones.
  const fine = [0, 1, 2, 3, 4].flatMap((leg) => Array.from({ length: 20 }, (_, i) => leg % 2 ? 20 - i : i));
  expect(play(fine, 10).filter(Boolean)).toHaveLength(1);
});
