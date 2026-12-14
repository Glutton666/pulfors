import { getCycleBoundaryDistances } from "@/lib/note-cycle-position";

describe("media end distance to cycle boundaries", () => {
  it("reports signed-side distances to the previous and next cycle edges", () => {
    expect(getCycleBoundaryDistances(7000, 2580)).toEqual({
      positionMs: 1840,
      previousMs: 1840,
      nextMs: 740,
      aligned: false,
    });
  });

  it("reports zero to the next boundary when the chosen end is exactly aligned", () => {
    expect(getCycleBoundaryDistances(5160, 2580)).toEqual({
      positionMs: 0,
      previousMs: 2580,
      nextMs: 0,
      aligned: true,
    });
  });

  it("rejects invalid cycle times", () => {
    expect(getCycleBoundaryDistances(-1, 1000)).toBeNull();
    expect(getCycleBoundaryDistances(500, 0)).toBeNull();
  });
});
