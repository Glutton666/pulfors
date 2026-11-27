import { createBeatResetShortcut } from "@/lib/beat-reset-shortcut";

test("reset requires alternating, timely, non-repeated presses and accepts either starting side", () => {
  const reset = createBeatResetShortcut();
  expect(["ArrowRight", "ArrowLeft", "ArrowRight", "ArrowLeft"].map((code, i) => reset.press(code, i * 100)))
    .toEqual([false, false, false, true]);
  reset.clear();
  for (let i = 0; i < 10; i++) expect(reset.press("ArrowLeft", 1000 + i)).toBe(false);
  expect(reset.press("ArrowRight", 1100, true)).toBe(false);
  expect(reset.press("ArrowRight", 3000)).toBe(false);
  expect(reset.press("ArrowLeft", 3100)).toBe(false);
  expect(reset.press("KeyS", 3200)).toBe(false);
  expect(reset.press("ArrowRight", 3300)).toBe(false);
});
