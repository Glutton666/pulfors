export type BeatIndicatorStyle = "ring" | "flow";

export function normalizeBeatIndicatorStyle(value: unknown): BeatIndicatorStyle {
  return value === "flow" ? "flow" : "ring";
}

export function flowBeatPosition(index: number, current: number, total: number, size: number) {
  const slot = (index - current + total) % total;
  if (!slot) return { x: size / 2, y: size * 0.78 };
  const fraction = total === 2 ? 0 : (slot - 1) / (total - 2);
  return { x: size * (0.2 + 0.6 * fraction), y: size * 0.18 };
}

export function flowDotSize(total: number, size: number) {
  return Math.min(size * 0.078, size * 0.55 / Math.max(1, total - 2));
}

export function flowTravelPoint(startX: number, size: number, phase: number) {
  "worklet";
  const t = Math.min(1, Math.max(0, phase)) ** 2;
  const a = 1 - t;
  return { x: a ** 3 * startX + 3 * a * a * t * size * 0.03 + 3 * a * t * t * size * 0.08 + t ** 3 * size * 0.5,
    y: size * (a ** 3 * 0.18 + 3 * a * a * t * 0.38 + 3 * a * t * t * 0.78 + t ** 3 * 0.78) };
}
