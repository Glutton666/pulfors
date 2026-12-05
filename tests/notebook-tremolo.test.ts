import { createStaffNotebook, isNotebook, saveStaffNotebook, listStaffNotebooks, type StaffStamp } from "../lib/staff-notebook";
import { layoutNotebookMusic } from "../lib/notebook-music-layout";
import { captureSelection, transformSelection } from "../lib/notebook-editing";
import { buildNotebookNotationPlan } from "../lib/notebook-playback-plan";

test("tremolo survives storage, movement and copying without changing the duration", async () => {
  const note = createStaffNotebook("Tremolo");
  const stamp: StaffStamp = { id: "n", glyph: "quarter", x: 150, y: 102, size: 26, tremolo: 3 };
  note.pages[0].stamps = [stamp];
  expect(isNotebook(note)).toBe(true);
  const plain = { ...note, pages: [{ ...note.pages[0], stamps: [{ ...stamp, tremolo: undefined }] }] };
  expect(buildNotebookNotationPlan(note)).toEqual(buildNotebookNotationPlan(plain));
  await saveStaffNotebook(note);
  expect((await listStaffNotebooks()).find((n) => n.id === note.id)?.pages[0].stamps?.[0].tremolo).toBe(3);
  const moved = transformSelection(note.pages[0], { stampIds: ["n"], strokeIds: [] }, { x: 40, y: -12 }, true, () => "copy");
  expect(moved.page.stamps?.find((s) => s.id === "copy")).toMatchObject({ tremolo: 3, glyph: "quarter" });
});

test("split pieces keep tremolo and copying a continuation restores the original note", () => {
  const note = createStaffNotebook("Split tremolo");
  note.pages[0].stamps = [
    { id: "a", glyph: "half", dotted: true, x: 120, y: 102, size: 26 },
    { id: "b", glyph: "half", x: 240, y: 102, size: 26, tremolo: 2 },
  ];
  const result = layoutNotebookMusic(note, { allowCrowded: true }).note;
  const pieces = result.pages.flatMap((p) => p.stamps ?? []).filter((s) => s.split?.sourceId === "b");
  expect(pieces).toHaveLength(2);
  expect(pieces.every((s) => s.tremolo === 2)).toBe(true);
  expect(isNotebook(result)).toBe(true);
  const page = result.pages.find((p) => p.stamps?.includes(pieces[1]))!;
  expect(captureSelection(page, { stampIds: [pieces[1].id], strokeIds: [] }, result).stamps)
    .toEqual([expect.objectContaining({ id: "b", glyph: "half", tremolo: 2 })]);
});

test("malformed tremolo counts and marks on rests or decorations are refused", () => {
  const note = createStaffNotebook("Invalid tremolo");
  for (const value of [0, 4, -1, 1.5, "2", null]) {
    note.pages[0].stamps = [{ id: "n", glyph: "quarter", x: 100, y: 102, size: 26, tremolo: value } as StaffStamp];
    expect(isNotebook(note)).toBe(false);
  }
  for (const glyph of ["rest-quarter", "sharp", "text"]) {
    note.pages[0].stamps = [{ id: "n", glyph, x: 100, y: 102, size: 26, tremolo: 1 }];
    expect(isNotebook(note)).toBe(false);
  }
});
