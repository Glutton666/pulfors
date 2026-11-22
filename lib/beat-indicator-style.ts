export type BeatIndicatorStyle = "ring" | "flow";

export function normalizeBeatIndicatorStyle(value: unknown): BeatIndicatorStyle {
  return value === "flow" ? "flow" : "ring";
}

const BOTTOM = Math.PI / 2;
const TOP = Math.PI * 1.5;
const QUEUE_HALF_ARC = Math.PI * (55 / 180);

export function flowTrackRadius(size: number) {
  "worklet";
  return size * 0.29;
}

export function flowPointOnTrack(size: number, angle: number) {
  "worklet";
  const r = flowTrackRadius(size);
  return { x: size / 2 + r * Math.cos(angle), y: size / 2 + r * Math.sin(angle) };
}

function queueAngle(slot: number, total: number) {
  "worklet";
  if (total <= 2) return TOP;
  return TOP + ((2 * (slot - 1)) / (total - 2) - 1) * QUEUE_HALF_ARC;
}

export function flowBeatPosition(index: number, current: number, total: number, size: number) {
  const slot = (index - current + total) % total;
  return flowPointOnTrack(size, slot === 0 ? BOTTOM : queueAngle(slot, total));
}

export function flowDotSize(total: number, size: number, active = false) {
  if (active) return size * 0.088;
  const chord = 2 * flowTrackRadius(size) * Math.sin(QUEUE_HALF_ARC / Math.max(1, total - 2));
  return Math.min(size * 0.064, chord * 0.77);
}

export function flowReturnDuration(beatMs: number) {
  return Math.min(112, beatMs * 0.42);
}

export function flowTravelPoint(total: number, size: number, phase: number, direction: "in" | "out") {
  "worklet";
  const t = Math.min(1, Math.max(0, phase));
  const start = direction === "in" ? queueAngle(1, total) : BOTTOM;
  const end = direction === "in" ? BOTTOM : queueAngle(total - 1, total) - 2 * Math.PI;
  const eased = direction === "in" ? t ** 2 : 1 - (1 - t) ** 2;
  return flowPointOnTrack(size, start + (end - start) * eased);
}
