/** Staff steps: top line 0, bottom line 8, adjacent space/line one step apart. */
export function notebookLedgerSteps(step: number): number[] {
  if (!Number.isFinite(step)) return [];
  const result: number[] = [];
  if (step <= -2) for (let line = -2; line >= step - 0.001; line -= 2) result.push(line);
  if (step >= 10) for (let line = 10; line <= step + 0.001; line += 2) result.push(line);
  return result;
}

type LedgerNote = { id: string; glyph: string; x: number; y: number; size: number };
export type NotebookLedgerLine = { x1: number; x2: number; y: number; ownerIds: string[] };
export const notebookLedgerHalfWidth = (note: { size: number; glyph: string }) =>
  Math.max(10, note.size * (note.glyph === "whole" ? 0.48 : 0.4));

/** Merge overlapping lines in chords so a shared ledger is engraved only once.
 * Ownership is retained so the paper can apply the same erasure masks as the notes.
 */
export function notebookLedgerLines(notes: readonly LedgerNote[], staffTop: number, staffGap: number, rowHeight: number, staffCount: number): NotebookLedgerLine[] {
  const lines: NotebookLedgerLine[] = [];
  for (const note of notes) {
    if (!/^(whole|half|quarter|eighth|sixteenth|thirty_second)$/.test(note.glyph)) continue;
    const row = Math.max(0, Math.min(staffCount - 1, Math.floor(note.y / rowHeight)));
    const top = row * rowHeight + staffTop;
    const step = (note.y - top) / (staffGap / 2);
    for (const ledger of notebookLedgerSteps(step)) {
      const half = notebookLedgerHalfWidth(note);
      lines.push({ x1: note.x - half, x2: note.x + half, y: top + ledger * staffGap / 2, ownerIds: [note.id] });
    }
  }
  lines.sort((a, b) => a.y - b.y || a.x1 - b.x1);
  const merged: NotebookLedgerLine[] = [];
  for (const line of lines) {
    const previous = merged[merged.length - 1];
    if (previous && previous.y === line.y && line.x1 <= previous.x2) {
      previous.x2 = Math.max(previous.x2, line.x2);
      previous.ownerIds.push(...line.ownerIds);
    } else merged.push({ ...line });
  }
  return merged;
}
