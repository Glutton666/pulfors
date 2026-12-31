/** How far to raise a view so that the keyboard does not cover it, without pushing its top off screen. */
export function computeKeyboardLift({ top, height, keyboardTop, minTop, gap }: {
  top: number;
  height: number;
  keyboardTop: number;
  /** The highest the view may go, such as below the status bar. */
  minTop: number;
  gap: number;
}): number {
  const overlap = top + height + gap - keyboardTop;
  // When both cannot fit, the top (the input) wins over the bottom.
  return Math.max(0, Math.min(overlap, top - minTop));
}
