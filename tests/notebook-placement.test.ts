import { resolveNotebookPlacementTarget, sequentialNotebookPosition } from "../lib/notebook-placement";
import { layoutNotebookMusic, notebookStampEnvelope } from "../lib/notebook-music-layout";
import { DEFAULT_NOTEBOOK_SETTINGS } from "../lib/staff-notebook";
import type { StaffStamp } from "../lib/staff-notebook";

const stamp: StaffStamp = { id: "selected", glyph: "quarter", x: 180, y: 102, size: 26 };

test("empty selected paper position becomes the exact first note placement", () => {
  const point = { x: 245, y: 257 };
  expect(resolveNotebookPlacementTarget({ sectionPoint: point })).toEqual({ directPoint: point, explicit: true });
});

test("selected note becomes the anchor for the next note placement", () => {
  expect(resolveNotebookPlacementTarget({ sectionPoint: { x: 180, y: 102 }, selectedStamp: stamp }))
    .toEqual({ afterStamp: stamp, explicit: true });
});

test("a selected note on another staff row anchors placement even without a tap position", () => {
  const otherRow = { ...stamp, id: "other-row", x: 245, y: 257 };
  expect(resolveNotebookPlacementTarget({ selectedStamp: otherRow }))
    .toEqual({ afterStamp: otherRow, explicit: true });
});

test("keyboard cursor takes priority over a previously selected paper position", () => {
  const point = { x: 300, y: 410 };
  expect(resolveNotebookPlacementTarget({ caret: { point }, sectionPoint: { x: 80, y: 102 }, selectedStamp: stamp }))
    .toEqual({ directPoint: point, explicit: true });
});

test("no explicit target preserves ordinary writing-tail placement", () => {
  expect(resolveNotebookPlacementTarget({})).toEqual({ explicit: false });
});

test.each(["quarter", "eighth", "sixteenth", "thirty_second", "rest-sixteenth"])(
  "sequential %s input leaves space for dots, ghost marks and flags", (glyph) => {
    const previous = { ...stamp, glyph, dotted: true, role: "ghost" as const };
    const next = { ...stamp, id: "new", glyph, dotted: true };
    const page = { id: "p", strokes: [], staffCount: 4, stamps: [previous] };
    const point = sequentialNotebookPosition(page, previous, next);
    expect(point.needsLayout).toBe(false);
    expect(point.x - notebookStampEnvelope(next).left)
      .toBeGreaterThan(previous.x + notebookStampEnvelope(previous).right);
    expect(point.y).toBe(previous.y);
  },
);

test("tight insertion is reflowed instead of committing overlapping notes", () => {
  const following = { ...stamp, id: "following", x: stamp.x + 28 };
  const next = { ...stamp, id: "new", glyph: "sixteenth", dotted: true };
  const page = { id: "p", strokes: [], staffCount: 4, stamps: [stamp, following] };
  const point = sequentialNotebookPosition(page, stamp, next);
  expect(point.needsLayout).toBe(true);
  expect(point.x).toBeGreaterThan(stamp.x);
  expect(point.x).toBeLessThan(following.x);
  const result = layoutNotebookMusic({ id: "n", title: "", updatedAt: 0,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, rowsPerPage: 4 },
    pages: [{ ...page, stamps: [...page.stamps, { ...next, x: point.x, y: point.y }] }] });
  expect(result.reason).not.toBe("crowded");
  const placed = result.note.pages[0].stamps!.filter(s => !s.attachTo).sort((a, b) => a.x - b.x);
  expect(placed.map(s => s.id)).toEqual([stamp.id, next.id, following.id]);
  placed.slice(1).forEach((s, i) => expect(s.x - notebookStampEnvelope(s).left)
    .toBeGreaterThan(placed[i].x + notebookStampEnvelope(placed[i]).right));
  expect(page.stamps).toEqual([stamp, following]);
});

test("wide attachments and chord members are included in insertion spacing", () => {
  const previous = { ...stamp, chordId: "chord" };
  const member = { ...previous, id: "member", y: 90, size: 52, flam: { offset: 40 } };
  const accidental = { ...stamp, id: "sharp", glyph: "sharp", x: 240, attachTo: previous.id };
  const page = { id: "p", strokes: [], staffCount: 4, stamps: [previous, member, accidental] };
  const point = sequentialNotebookPosition(page, previous, { ...stamp, id: "new" });
  const right = Math.max(...[previous, member].map(s => s.x + notebookStampEnvelope(s, page.stamps).right));
  expect(point.x - notebookStampEnvelope(stamp).left).toBeGreaterThan(right);
});

test("end of row requests safe reflow rather than clamping multiple notes onto one position", () => {
  const previous = { ...stamp, x: 840, y: 567 };
  const point = sequentialNotebookPosition({ id: "p", staffCount: 4, strokes: [], stamps: [previous] }, previous, stamp);
  expect(point.needsLayout).toBe(true);
});

test("sequential spacing reserves the visible width on a folded phone staff", () => {
  const next = { ...stamp, id: "new", dotted: true };
  const page = { id: "p", strokes: [], stamps: [stamp] };
  const ratio = .38, point = sequentialNotebookPosition(page, stamp, next, ratio);
  expect((point.x - stamp.x) * ratio)
    .toBeGreaterThan(notebookStampEnvelope(stamp).right + notebookStampEnvelope(next).left);
});
