import {
  filterPracticeBookEntries,
  isScorePracticeEntry,
  matchesPracticeBookMode,
  practiceBookItems,
} from "../lib/practice-book-filter";
import type { PracticeEntry } from "../lib/storage";

const entry = (
  id: string,
  mode?: PracticeEntry["mode"],
  scoreId?: string,
): PracticeEntry => ({
  id,
  label: id,
  createdAt: 1,
  mode,
  scoreId,
  bpm: 120,
  beatsPerMeasure: 4,
  beatTypes: ["strong", "normal", "normal", "normal"],
  beatSubdivisions: {},
  barRepeats: {},
  barLoopMode: "loop",
  subdivisionPattern: [],
});

describe("practice book mode filters", () => {
  const entries = [
    entry("legacy"),
    entry("beat", "beat"),
    entry("legacy-score", "beat", "score-legacy"),
    entry("bar", "bar"),
    entry("note", "note"),
    entry("score", "score", "score-current"),
    entry("rhythm", "rhythm"),
  ];

  test("keeps the integrated book unchanged", () => {
    expect(filterPracticeBookEntries(entries, "all")).toEqual(entries);
  });

  test("classifies legacy and score-linked entries consistently", () => {
    expect(filterPracticeBookEntries(entries, "beat").map((item) => item.id)).toEqual([
      "legacy",
      "beat",
    ]);
    expect(filterPracticeBookEntries(entries, "score").map((item) => item.id)).toEqual([
      "legacy-score",
      "score",
    ]);
    expect(isScorePracticeEntry(entries[2])).toBe(true);
    expect(matchesPracticeBookMode(entries[0], "beat")).toBe(true);
  });

  test("filters bar and note entries without copying or transforming them", () => {
    expect(filterPracticeBookEntries(entries, "bar")).toEqual([entries[3]]);
    expect(filterPracticeBookEntries(entries, "note")).toEqual([entries[4]]);
  });
  test("keeps recorded rhythm distinct from metronome and score entries", () => {
    expect(filterPracticeBookEntries(entries, "rhythm")).toEqual([entries[6]]);
    expect(isScorePracticeEntry(entries[6])).toBe(false);
  });

  test("combines existing stores only for All and Staff, preserving original references", () => {
    const notebook = { id: "staff", title: "Staff", updatedAt: 2, pages: [{ id: "p", strokes: [] }] };
    const all = practiceBookItems(entries, [notebook], "all");
    expect(all[0]).toEqual({ kind: "notebook", notebook });
    expect(all.some((item) => item.kind === "practice" && item.entry === entries[6])).toBe(true);
    expect(practiceBookItems(entries, [notebook], "notebook")).toEqual([{ kind: "notebook", notebook }]);
    for (const mode of ["beat", "bar", "note"] as const) {
      const items = practiceBookItems(entries, [notebook], mode);
      expect(items.every((item) => item.kind === "practice" && matchesPracticeBookMode(item.entry, mode))).toBe(true);
    }
    expect(practiceBookItems([], [], "notebook")).toEqual([]);
    expect(filterPracticeBookEntries(entries, "notebook")).toEqual([]);
  });
});