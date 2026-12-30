import { polygonBarBeats, polygonVertexMs } from "@/lib/polygon-meter";

const shapes = (...sides: number[]) => sides.map((count) => ({ sides: count }));

test.each([1, 3, 4, 5, 16])("one shape with %i sides is a bar of that many beats, one vertex per beat", (sides) => {
  expect(polygonBarBeats(shapes(sides))).toBe(sides);
  expect(polygonVertexMs(120, 1, shapes(sides), sides)).toBe(500);
  expect(polygonVertexMs(120, 2, shapes(sides), sides)).toBe(250);
});

test("the first shape sets the bar and the others spread over it", () => {
  expect(polygonBarBeats(shapes(4, 3))).toBe(4);
  expect(polygonVertexMs(120, 1, shapes(4, 3), 3)).toBeCloseTo(2000 / 3);
  expect(polygonBarBeats(shapes(3, 4))).toBe(3);
  expect(polygonVertexMs(120, 1, shapes(3, 4), 4)).toBe(375);
});

test("without shapes the bar is 4 beats", () => expect(polygonBarBeats([])).toBe(4));
