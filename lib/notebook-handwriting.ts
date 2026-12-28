import type { StaffPage, StaffStroke } from "./staff-notebook";
import { removeSelection } from "./notebook-editing";

/** Ink the pen wrote with handwriting mode on. It sits above the score: music
 * layout, writing position, selection and the ordinary eraser all ignore it. */
export const isHandwriting = (stroke: StaffStroke) => stroke.layer === "handwriting";
/** Ink that belongs to the score itself (everything drawn with the mode off). */
export const scoreStrokes = (page: StaffPage) => page.strokes.filter((stroke) => !isHandwriting(stroke));

/** Empty one page. Rows and measure counts are paper, not content, so they stay.
 * Returns the same page when there is nothing to clear. */
export function clearNotebookPage(page: StaffPage, handwritingOnly: boolean): StaffPage {
  if (handwritingOnly) return page.strokes.some(isHandwriting) ? { ...page, strokes: scoreStrokes(page) } : page;
  if (!page.strokes.length && !page.stamps?.length) return page;
  return {
    ...removeSelection(page, { strokeIds: page.strokes.map((s) => s.id), stampIds: (page.stamps ?? []).map((s) => s.id) }),
    anchor: undefined, completedRows: undefined, blankRows: undefined,
  };
}
