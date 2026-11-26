import type { PracticeEntry } from "@/lib/storage";
import type { StaffNotebook } from "@/lib/staff-notebook";

export type PracticeBookMode = "beat" | "bar" | "note" | "score" | "rhythm";
export type PracticeBookFilter = "all" | "notebook" | PracticeBookMode;

export type PracticeBookItem =
  | { kind: "practice"; entry: PracticeEntry }
  | { kind: "notebook"; notebook: StaffNotebook };

export function isScorePracticeEntry(entry: PracticeEntry): boolean {
  return entry.mode === "score"
    || (!!entry.scoreId && (!entry.mode || entry.mode === "beat"));
}

export function matchesPracticeBookMode(
  entry: PracticeEntry,
  mode: PracticeBookMode,
): boolean {
  if (mode === "score") return isScorePracticeEntry(entry);
  if (mode === "beat") {
    return (!entry.mode || entry.mode === "beat") && !entry.scoreId;
  }
  return entry.mode === mode;
}

export function filterPracticeBookEntries(
  entries: PracticeEntry[],
  filter: PracticeBookFilter,
): PracticeEntry[] {
  return filter === "all"
    ? entries
    : filter === "notebook" ? []
    : entries.filter((entry) => matchesPracticeBookMode(entry, filter));
}

/** Notebooks stay in their own store; these are view items, never saved copies. */
export function practiceBookItems(
  entries: PracticeEntry[],
  notebooks: StaffNotebook[],
  filter: PracticeBookFilter,
): PracticeBookItem[] {
  const items: PracticeBookItem[] = filterPracticeBookEntries(entries, filter)
    .map((entry) => ({ kind: "practice", entry }));
  if (filter === "all" || filter === "notebook") {
    items.push(...notebooks.map((notebook): PracticeBookItem => ({ kind: "notebook", notebook })));
  }
  return items.sort((a, b) => (
    b.kind === "practice" ? b.entry.createdAt : b.notebook.updatedAt
  ) - (a.kind === "practice" ? a.entry.createdAt : a.notebook.updatedAt));
}