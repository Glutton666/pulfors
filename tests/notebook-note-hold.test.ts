import { beginNoteHold, finishNoteHold, moveNoteHold, type HoldRect, type NoteHoldState } from "../lib/notebook-note-hold";
import { flamPositions } from "../lib/notebook-percussion";
import { DEFAULT_NOTEBOOK_SETTINGS, isNotebook, type StaffNotebook, type StaffStamp } from "../lib/staff-notebook";
import { captureSelection, hitObject, selectRectangle, selectionBounds, transformSelection } from "../lib/notebook-editing";
import { buildNotebookNotationPlan } from "../lib/notebook-playback-plan";
import { layoutNotebookMusic } from "../lib/notebook-music-layout";

jest.mock("@/lib/profile-storage", () => ({ __esModule: true, default: {} }));
const stamp: StaffStamp = { id: "n", glyph: "quarter", x: 240, y: 102, size: 26 };
const center = (r: HoldRect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const start = () => beginNoteHold(stamp, { x: 195, y: 220 }, 390, 650, 1);
function category(stage: "grace" | "tremolo") {
  const state = start();
  return moveNoteHold(state, center(stage === "grace" ? state.layout.left : state.layout.right));
}
function positioned(count: 1 | 2 | 3, initial: NoteHoldState = category("grace")) {
  const selected = moveNoteHold(initial, center(initial.layout.grace[count]));
  return moveNoteHold(selected, { ...selected.point, x: selected.point.x + 20 });
}
test("category release, central return and leaving tremolo choices cancel without a patch", () => {
  expect(finishNoteHold(start())).toBeNull();
  const right = category("tremolo");
  expect(right.stage).toBe("tremolo");
  expect(finishNoteHold(right)).toBeNull();
  expect(finishNoteHold(moveNoteHold(right, right.layout.anchor))).toBeNull();
  expect(finishNoteHold(moveNoteHold(right, { x: 1000, y: 1000 }))).toBeNull();
  expect(finishNoteHold(category("grace"))).toBeNull();
});
test.each([0, 1, 2, 3] as const)("tremolo %i commits only a notation patch", count => {
  const right = category("tremolo");
  const selected = moveNoteHold(right, center(right.layout.tremolo[count]));
  expect(finishNoteHold(selected)).toEqual({ id: stamp.id, patch: { tremolo: count || undefined } });
});
test.each([1, 2, 3] as const)("grace %i requires a deliberate sideways turn before release", count => {
  const left = category("grace");
  const selected = moveNoteHold(left, center(left.layout.grace[count]));
  expect(selected.count).toBe(count);
  expect(finishNoteHold(selected)).toBeNull();
  expect(moveNoteHold(selected, { x: selected.point.x + 10, y: selected.point.y + 2 }).stage).toBe("grace");
  const position = positioned(count);
  expect(position.stage).toBe("position");
  expect(position.flam.offset).toBe(-21);
  expect(position.flam.count).toBe(count);
  const moved = moveNoteHold(position, { ...position.point, x: position.point.x - 14 });
  expect(moved.flam.offset).toBe(-35);
  expect(moved.count).toBe(count);
  expect(finishNoteHold(moved)?.patch.flam).toMatchObject({ count, offset: -35 });
});
test("position keeps count and vertical/sticking data through centre, cancelling only in the explicit area", () => {
  const original = { offset: -35, verticalOffset: 18, sticking: { size: 14, lines: ["L", "R"] as [string, string] } };
  const initial = beginNoteHold({ ...stamp, flam: original }, { x: 195, y: 220 }, 390, 650, 1);
  const left = moveNoteHold(initial, center(initial.layout.left));
  const positionedState = positioned(3, left);
  const moved = moveNoteHold(positionedState, positionedState.layout.anchor);
  expect(moved.stage).toBe("position");
  expect(finishNoteHold(moved)?.patch.flam).toMatchObject({ count: 3, verticalOffset: 18, sticking: original.sticking });
  expect(finishNoteHold(moveNoteHold(moved, center(moved.layout.cancel)))).toBeNull();
  expect(finishNoteHold(moveNoteHold(moveNoteHold(moved, center(moved.layout.cancel)), moved.layout.anchor))).not.toBeNull();
});
test("none deletes grace without entering the spacing stage", () => {
  const left = category("grace");
  const none = moveNoteHold(left, center(left.layout.grace[0]));
  expect(none.stage).toBe("grace");
  expect(finishNoteHold(none)).toEqual({ id: stamp.id, patch: { flam: undefined } });
});
test.each([[390, 650], [844, 300], [320, 245]])("all displayed hit regions stay within %ix%i, retaining left/right meanings", (width, height) => {
  for (const point of [{ x: 3, y: 3 }, { x: width - 3, y: height - 3 }]) {
    let state = beginNoteHold(stamp, point, width, height, 1);
    const layout = state.layout;
    for (const rect of [layout.left, layout.right, ...layout.grace, ...layout.tremolo, layout.cancel]) {
      expect(rect.x).toBeGreaterThanOrEqual(0); expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(height);
    }
    expect(center(layout.left).x).toBeLessThan(layout.anchor.x);
    expect(center(layout.right).x).toBeGreaterThan(layout.anchor.x);
    state = moveNoteHold(state, layout.anchor);
    expect(state.stage).toBe("category");
    expect(moveNoteHold(state, center(layout.left)).stage).toBe("grace");
    expect(moveNoteHold(state, center(layout.right)).stage).toBe("tremolo");
  }
});
test("legacy flam and new grace groups retain data in JSON, copying, movement and rhythmic splitting", () => {
  const flam = { offset: -36, verticalOffset: 12, count: 3 as const, sticking: { size: 14, lines: ["L", ""] as [string, string] } };
  const note: StaffNotebook = { id: "book", title: "Grace", updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, measuresPerRow: 1 },
    pages: [{ id: "p", staffCount: 2, strokes: [], stamps: [{ ...stamp, glyph: "half", flam, tremolo: 2 }] }] };
  expect(isNotebook(JSON.parse(JSON.stringify(note)))).toBe(true);
  const clip = captureSelection(note.pages[0], { stampIds: [stamp.id], strokeIds: [] }, note);
  const copied = transformSelection(clip, { stampIds: [stamp.id], strokeIds: [] }, { x: 30, y: 10 }, true, () => "copy");
  expect(copied.page.stamps?.find(s => s.id === "copy")).toMatchObject({ flam, tremolo: 2 });
  const laid = layoutNotebookMusic(note, { allowCrowded: true }).note;
  expect(laid.pages.flatMap(p => p.stamps ?? []).filter(s => s.flam)).toHaveLength(1);
  const clean = { ...note, pages: [{ ...note.pages[0], stamps: [{ ...stamp, glyph: "half" }] }] };
  expect(buildNotebookNotationPlan(note)).toEqual(buildNotebookNotationPlan(clean));
  for (const count of [0, 4, -1, 2.5, "2", null]) {
    const invalid = JSON.parse(JSON.stringify(note));
    invalid.pages[0].stamps[0].flam.count = count;
    expect(isNotebook(invalid)).toBe(false);
  }
  expect(flamPositions(stamp, { offset: -21, count: 3 }, 900)).toHaveLength(3);
  expect(flamPositions(stamp, { offset: -21 }, 900)).toHaveLength(1);
});

test("grace-group bounds include every head and resolve selection to the main note", () => {
  for (const offset of [-45, 45]) {
    const marked = { ...stamp, flam: { offset, verticalOffset: 30, count: 3 as const } };
    const page = { id: "p", strokes: [], stamps: [marked] };
    const bounds = selectionBounds(page, { stampIds: [stamp.id], strokeIds: [] })!;
    for (const head of flamPositions(marked, marked.flam, 900)) {
      expect(head.x).toBeGreaterThan(bounds.x);
      expect(head.x).toBeLessThan(bounds.x + bounds.width);
      expect(hitObject(page, head)).toEqual({ id: stamp.id, kind: "stamp" });
      expect(selectRectangle(page, { ...head, width: 1, height: 1 }).stampIds).toEqual([stamp.id]);
    }
  }
});
