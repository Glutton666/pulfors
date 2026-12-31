import { selectNextAllowedNoteIndex } from "@/lib/premium-entitlement";
import type { PracticeEntry } from "@/lib/storage";

const next = (length: number, currentIndex: number, order: number[]) => selectNextAllowedNoteIndex({
  queue: Array.from({ length }, (_, i) => ({ id: String(i), mode: "dial" }) as unknown as PracticeEntry),
  currentIndex, playMode: "random", skipLockedOnly: false, canUseStaffNotebook: true,
  shuffledIndices: Array.from({ length }, (_, i) => i), shuffledPos: length - 1, createShuffled: () => order,
});

it("does not open a new random round with the item that just played", () => {
  const result = next(4, 3, [3, 1, 0, 2]);
  expect(result.nextIndex).toBe(1);
  expect(result.shuffledIndices).toEqual([1, 0, 2, 3]);
});

it("keeps other orders, and a queue of one still repeats", () => {
  expect(next(4, 3, [0, 3, 1, 2]).shuffledIndices).toEqual([0, 3, 1, 2]);
  expect(next(1, 0, [0]).nextIndex).toBe(0);
});
