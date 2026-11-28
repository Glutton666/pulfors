import { notebookPhotoBounds, notebookPhotoHandles, resizeNotebookPhoto } from "../lib/notebook-photo-geometry";
import type { StaffStamp } from "../lib/staff-notebook";

const photo: StaffStamp = { id: "photo", glyph: "photo", x: 300, y: 200, size: 120, imageAspectRatio: 2 };

test.each([.5, 1, 2])("photo bounds follow the image's aspect ratio %s", (imageAspectRatio) => {
  const b = notebookPhotoBounds({ ...photo, imageAspectRatio });
  expect(b.width / b.height).toBeCloseTo(imageAspectRatio);
  expect(Math.max(b.width, b.height)).toBe(120);
  expect(b.x + b.width / 2).toBe(300);
  expect(b.y + b.height / 2).toBe(200);
});

test.each(notebookPhotoHandles(photo))("$handle grows and shrinks around the opposite anchor", ({ handle, x, y }) => {
  const delta = { x: x - photo.x, y: y - photo.y };
  const grown = resizeNotebookPhoto(photo, handle, delta);
  const small = resizeNotebookPhoto(photo, handle, { x: -delta.x / 2, y: -delta.y / 2 });
  expect(grown.size).toBeCloseTo(180);
  expect(small.size).toBeCloseTo(90);
  const before = notebookPhotoBounds(photo), after = notebookPhotoBounds(grown);
  expect(after.width / after.height).toBe(2);
  const top = handle.startsWith("top");
  expect(top ? after.y + after.height : after.y).toBeCloseTo(top ? before.y + before.height : before.y);
  if (handle === "top" || handle === "bottom") expect(grown.x).toBe(photo.x);
  else {
    const left = handle.endsWith("Left");
    expect(left ? after.x + after.width : after.x).toBeCloseTo(left ? before.x + before.width : before.x);
  }
  expect(photo.size).toBe(120);
});

test("resize is bounded and retains the original image", () => {
  expect(resizeNotebookPhoto(photo, "bottomRight", { x: -10000, y: -10000 }).size).toBeCloseTo(16);
  expect(resizeNotebookPhoto(photo, "bottomRight", { x: 10000, y: 10000 }).size).toBeCloseTo(1800);
});
