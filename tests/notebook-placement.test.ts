import { resolveNotebookPlacementTarget } from "../lib/notebook-placement";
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
