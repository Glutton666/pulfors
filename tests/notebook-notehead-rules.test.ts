import { notebookNoteHeadAt } from "../lib/notebook-notehead-rules";
import { DEFAULT_NOTEBOOK_SETTINGS, isNotebook, type StaffNotebook } from "../lib/staff-notebook";
import { ROW_HEIGHT, STAFF_GAP, STAFF_TOP } from "../lib/staff-notebook-layout";

const document = (settings: StaffNotebook["settings"]): StaffNotebook => ({
  id: "notehead-rules", title: "Noteheads", updatedAt: 1, settings,
  pages: [{ id: "page", staffCount: 2, strokes: [], stamps: [] }],
});

test("position rules apply to the same line or space in every staff row and only when enabled", () => {
  const settings = { ...DEFAULT_NOTEBOOK_SETTINGS, noteheadByStaffPositionEnabled: true, noteheadByStaffStep: { 0: "cross" as const, 4: "diamond" as const } };
  const rowZero = STAFF_TOP + 4 * (STAFF_GAP / 2);
  const rowOne = ROW_HEIGHT + STAFF_TOP;
  expect(notebookNoteHeadAt(rowZero, 2, settings)).toBe("diamond");
  expect(notebookNoteHeadAt(rowOne, 2, settings)).toBe("cross");
  expect(notebookNoteHeadAt(rowOne + STAFF_GAP / 2, 2, settings)).toBeUndefined();
  expect(notebookNoteHeadAt(rowOne + 2, 2, { ...settings, noteheadByStaffPositionEnabled: false })).toBeUndefined();
});

test("legacy notebooks remain valid and notehead rules reject invalid positions or shapes", () => {
  const legacy = document({ follow: false, lineUnit: "measure", playbackZoom: 1, bpm: 84, random: false, offsetX: 0, offsetY: 0, snap: true });
  expect(isNotebook(legacy)).toBe(true);
  expect(isNotebook(document({ ...DEFAULT_NOTEBOOK_SETTINGS, noteheadByStaffPositionEnabled: true, noteheadByStaffStep: { 8: "cross" } }))).toBe(true);
  expect(isNotebook(document({ ...DEFAULT_NOTEBOOK_SETTINGS, noteheadByStaffStep: { 9: "cross" as never } }))).toBe(false);
  expect(isNotebook(document({ ...DEFAULT_NOTEBOOK_SETTINGS, noteheadByStaffStep: { 4: "crescent" as never } }))).toBe(false);
});

test("photo stamps require a bounded inline JPEG and a valid aspect ratio", () => {
  const base = document(DEFAULT_NOTEBOOK_SETTINGS);
  const photo = {
    id: "photo", glyph: "photo", x: 100, y: 102, size: 96,
    imageUri: "data:image/jpeg;base64,ZmFrZQ==", imageAspectRatio: 1.5,
  };
  expect(isNotebook({ ...base, pages: [{ ...base.pages[0], stamps: [photo] }] })).toBe(true);
  expect(isNotebook({ ...base, pages: [{ ...base.pages[0], stamps: [{ ...photo, size: 600 }] }] })).toBe(true);
  expect(isNotebook({ ...base, pages: [{ ...base.pages[0], stamps: [{ ...photo, size: 1801 }] }] })).toBe(false);
  expect(isNotebook({ ...base, pages: [{ ...base.pages[0], stamps: [{ ...photo, imageUri: "https://example.com/photo.jpg" }] }] })).toBe(false);
  expect(isNotebook({ ...base, pages: [{ ...base.pages[0], stamps: [{ ...photo, imageAspectRatio: 0 }] }] })).toBe(false);
  expect(isNotebook({ ...base, pages: [{ ...base.pages[0], stamps: [{ ...photo, glyph: "quarter" }] }] })).toBe(false);
});
