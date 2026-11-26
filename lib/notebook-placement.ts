import type { StaffPoint, StaffStamp } from "./staff-notebook";

export type NotebookPlacementTarget = {
  directPoint?: StaffPoint;
  afterStamp?: StaffStamp;
  explicit: boolean;
};

export function resolveNotebookPlacementTarget(input: {
  caret?: { id?: string; point: StaffPoint } | null;
  sectionPoint?: StaffPoint;
  selectedStamp?: StaffStamp;
}): NotebookPlacementTarget {
  if (input.caret) {
    return input.caret.id
      ? { afterStamp: input.selectedStamp, explicit: true }
      : { directPoint: input.caret.point, explicit: true };
  }
  if (input.sectionPoint && input.selectedStamp) {
    return { afterStamp: input.selectedStamp, explicit: true };
  }
  if (input.sectionPoint) return { directPoint: input.sectionPoint, explicit: true };
  return { explicit: false };
}
