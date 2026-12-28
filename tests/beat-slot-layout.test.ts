import { scaleToDial } from "@/lib/beat-slot-layout";
import type { ScaleValues } from "@/lib/scale";

test("scaling keeps the proportions of the full-size dial", () => {
  const S = { ms: (n: number) => n * 1.2, dialSize: 300, dialRadius: 150, dotRadiusFromCenter: 120, dotSize: 40 } as ScaleValues;
  const small = scaleToDial(S, 150);
  expect(small).toMatchObject({ dialSize: 150, dialRadius: 75, dotRadiusFromCenter: 60, dotSize: 20 });
  expect(small.ms(10)).toBeCloseTo(6);
});
