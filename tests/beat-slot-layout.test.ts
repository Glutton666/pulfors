import { fitBeatSlotDial, scaleToDial } from "@/lib/beat-slot-layout";
import type { ScaleValues } from "@/lib/scale";

test("the dial rises between the header buttons only while the circle clears them", () => {
  // 844x390 phone: room between the two button groups.
  expect(fitBeatSlotDial(304, 118, 28, 73).dial).toBe(146);
  // 568x320 phone: no room, so the dial stays inside the slot.
  expect(fitBeatSlotDial(202, 65, 28, 73).dial).toBe(65);
  expect(fitBeatSlotDial(60, 118, 28, 73).dial).toBe(60);
  expect(fitBeatSlotDial(304, 118, 0, 73).dial).toBe(118);
});

test("scaling keeps the proportions of the full-size dial", () => {
  const S = { ms: (n: number) => n * 1.2, dialSize: 300, dialRadius: 150, dotRadiusFromCenter: 120, dotSize: 40 } as ScaleValues;
  const small = scaleToDial(S, 150);
  expect(small).toMatchObject({ dialSize: 150, dialRadius: 75, dotRadiusFromCenter: 60, dotSize: 20 });
  expect(small.ms(10)).toBeCloseTo(6);
});
