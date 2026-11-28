import type { StaffPoint, StaffStamp } from "./staff-notebook";

export type PhotoResizeHandle = "top" | "bottom" | "topLeft" | "topRight" | "bottomLeft" | "bottomRight";
export function notebookPhotoBounds(stamp: Pick<StaffStamp, "x" | "y" | "size" | "imageAspectRatio">) {
  const ratio = stamp.imageAspectRatio ?? 1;
  const width = stamp.size * Math.min(1, ratio);
  const height = stamp.size * Math.min(1, 1 / ratio);
  return { x: stamp.x - width / 2, y: stamp.y - height / 2, width, height };
}

export function notebookPhotoHandles(stamp: StaffStamp): { handle: PhotoResizeHandle; x: number; y: number }[] {
  const b = notebookPhotoBounds(stamp);
  return [
    { handle: "top", x: stamp.x, y: b.y },
    { handle: "bottom", x: stamp.x, y: b.y + b.height },
    { handle: "topLeft", x: b.x, y: b.y },
    { handle: "topRight", x: b.x + b.width, y: b.y },
    { handle: "bottomLeft", x: b.x, y: b.y + b.height },
    { handle: "bottomRight", x: b.x + b.width, y: b.y + b.height },
  ];
}

/** Resize from an immutable drag-start stamp, keeping the opposite edge/corner fixed. */
export function resizeNotebookPhoto(stamp: StaffStamp, handle: PhotoResizeHandle, delta: StaffPoint): StaffStamp {
  const b = notebookPhotoBounds(stamp);
  const top = handle === "top" || handle.startsWith("top");
  const verticalOnly = handle === "top" || handle === "bottom";
  const sx = handle.endsWith("Left") ? -1 : 1;
  const sy = top ? -1 : 1;
  const requested = verticalOnly ? 1 + sy * delta.y / b.height
    : 1 + (sx * b.width * delta.x + sy * b.height * delta.y) / (b.width ** 2 + b.height ** 2);
  const factor = Math.max(16 / stamp.size, Math.min(1800 / stamp.size, requested));
  return { ...stamp, size: stamp.size * factor,
    x: stamp.x + (verticalOnly ? 0 : sx * b.width * (factor - 1) / 2),
    y: stamp.y + sy * b.height * (factor - 1) / 2 };
}
