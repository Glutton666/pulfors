import { notebookTextLayout } from "../lib/notebook-text";
import { hitObject, selectionBounds } from "../lib/notebook-editing";
import { createStaffNotebook, isNotebook, saveStaffNotebook, listStaffNotebooks } from "../lib/staff-notebook";

test("text wraps Korean and English and shares its visible bounds with selection", () => {
  const stamp = { id: "text", glyph: "text", x: 300, y: 200, size: 22, text: "여기에 연주할 악기 이름을 자유롭게 입력합니다\nCrescendo" };
  const layout = notebookTextLayout(stamp);
  expect(layout.lines.length).toBeGreaterThan(2);
  expect(layout.width).toBeLessThanOrEqual(440);
  expect(layout.x + layout.width / 2).toBe(stamp.x);
  const page = { id: "p", strokes: [], stamps: [stamp] };
  expect(selectionBounds(page, { strokeIds: [], stampIds: [stamp.id] })).toMatchObject({
    x: layout.x, y: layout.y, width: layout.width, height: layout.height,
  });
  expect(hitObject(page, { x: layout.x + 2, y: stamp.y })).toEqual({ kind: "stamp", id: stamp.id });
});

test("text is saved and restored, while malformed or oversized contents are rejected", async () => {
  const note = createStaffNotebook("Text");
  const stamp = { id: "t", glyph: "text", text: "스네어\nPlay softly", size: 22, x: 240, y: 120 };
  note.pages[0].stamps = [stamp];
  expect(isNotebook(note)).toBe(true);
  await saveStaffNotebook(note);
  expect((await listStaffNotebooks()).find((n) => n.id === note.id)?.pages[0].stamps?.[0].text).toBe(stamp.text);
  for (const text of [undefined, "", "   ", "x".repeat(301), 42]) {
    expect(isNotebook({ ...note, pages: [{ ...note.pages[0], stamps: [{ ...stamp, text }] }] })).toBe(false);
  }
});
