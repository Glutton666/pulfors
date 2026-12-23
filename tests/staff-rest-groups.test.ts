import { getStaffRestGroups } from "@/lib/staff-rhythm-notation";

// "x" = note, "-" = muted cell. Result: [start, span, rest value, dotted]
const rests = (pattern: string, meter: 2 | 4 | 8 = 4) =>
  [...getStaffRestGroups(meter, [...pattern].map((cell) => cell === "-"))]
    .map(([start, r]) => [start, r.span, r.noteValueDenominator, r.dotted]);

describe("merged beat staff rests", () => {
  test("half of a beat is an eighth rest in x/4", () => {
    expect(rests("x-")).toEqual([[1, 1, 8, false]]);
    expect(rests("x-", 2)).toEqual([[1, 1, 4, false]]);
    expect(rests("x-", 8)).toEqual([[1, 1, 16, false]]);
  });

  test("merges on the halving grid only", () => {
    expect(rests("--xx")).toEqual([[0, 2, 8, false]]);
    expect(rests("xx--")).toEqual([[2, 2, 8, false]]);
    expect(rests("x--x")).toEqual([[1, 1, 16, false], [2, 1, 16, false]]);
    expect(rests("x---")).toEqual([[1, 1, 16, false], [2, 2, 8, false]]);
  });

  test("uses a dotted rest for the first three quarters", () => {
    expect(rests("---x")).toEqual([[0, 3, 8, true]]);
    expect(rests("------x-")).toEqual([[0, 6, 8, true], [7, 1, 32, false]]);
  });

  test("a silent beat is one beat rest", () => {
    for (const pattern of ["-", "--", "---", "----", "-----"]) {
      expect(rests(pattern)).toEqual([[0, pattern.length, 4, false]]);
    }
  });

  test("keeps partial tuplet rests per cell", () => {
    expect(rests("--x")).toEqual([[0, 1, 8, false], [1, 1, 8, false]]);
  });
});
