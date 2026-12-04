import { notebookLedgerLines, notebookLedgerSteps } from "../lib/notebook-ledger-lines";
import { ROW_HEIGHT, STAFF_GAP, STAFF_TOP } from "../lib/staff-notebook-layout";

test.each([
  [-6, [-2, -4, -6]], [-5, [-2, -4]], [-2, [-2]], [-1, []], [0, []],
  [4, []], [8, []], [9, []], [10, [10]], [11, [10]], [12, [10, 12]],
  [NaN, []],
])("ledger lines at staff step %s", (step, expected) => {
  expect(notebookLedgerSteps(step as number)).toEqual(expected);
});

const note = (id: string, step: number, x = 100, row = 0, glyph = "quarter") => ({
  id, glyph, x, y: STAFF_TOP + row * ROW_HEIGHT + step * STAFF_GAP / 2, size: 26,
});
const lines = (notes: ReturnType<typeof note>[]) => notebookLedgerLines(notes, STAFF_TOP, STAFF_GAP, ROW_HEIGHT, 4);

test("ledgers remain short and relative to their actual staff row", () => {
  const result = lines([note("high", -6), note("low", 12, 200, 2)]);
  expect(result.map((l) => l.y)).toEqual([42, 54, 66, 448, 460]);
  result.forEach((line) => expect(line.x2 - line.x1).toBeCloseTo(20.8));
});

test("shared chord ledgers are drawn once, but unrelated notes keep their own lines", () => {
  const result = lines([note("a", -4), note("b", -6), note("c", -4, 180)]);
  expect(result).toHaveLength(5);
  expect(result.filter((l) => l.x1 < 110 && l.y === 66)).toHaveLength(1);
  expect(result.find((l) => l.x1 < 110 && l.y === 66)?.ownerIds).toEqual(["a", "b"]);
});

test("rests, marks, and notes in the first outside space do not acquire ledgers", () => {
  expect(lines([note("a", -6, 80, 0, "rest-quarter"), note("b", 12, 80, 0, "sharp"), note("c", -1), note("d", 9)])).toEqual([]);
});
