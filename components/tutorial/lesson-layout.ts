import type { GestureKind, Spot } from "@/lib/tutorial/lesson";
import type { TargetRect } from "@/lib/tutorial/bridge";

export interface Size { width: number; height: number }

export function unionRects(rects: readonly TargetRect[]): TargetRect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x, y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  };
}

/** Applies a spot's part and padding, then keeps the result on screen. */
export function spotRect(rect: TargetRect, { part, pad = 0 }: Spot, screen: Size): TargetRect | null {
  const [x0, x1] = part?.x ?? [0, 1];
  const [y0, y1] = part?.y ?? [0, 1];
  const left = Math.max(0, rect.x + rect.width * x0 - pad);
  const top = Math.max(0, rect.y + rect.height * y0 - pad);
  const right = Math.min(screen.width, rect.x + rect.width * x1 + pad);
  const bottom = Math.min(screen.height, rect.y + rect.height * y1 + pad);
  return right - left > 1 && bottom - top > 1 ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

export interface CardArea { top: number; bottom: number; left: number; right: number }

/**
 * Beside the lit area where the card fits, preferring below; if it fits
 * nowhere, at the end of the screen away from `keepClear` (where the finger starts).
 */
export function placeCard(
  hole: TargetRect | null, card: Size, screen: Size, safe: CardArea, keepClear: TargetRect | null = hole,
): { left: number; top: number } {
  const gap = 12;
  const minX = safe.left, maxX = Math.max(minX, screen.width - safe.right - card.width);
  const minY = safe.top, maxY = Math.max(minY, screen.height - safe.bottom - card.height);
  const clampX = (x: number) => Math.min(maxX, Math.max(minX, x));
  const clampY = (y: number) => Math.min(maxY, Math.max(minY, y));
  const centerX = clampX((screen.width - card.width) / 2);
  if (!hole) return { left: centerX, top: maxY };
  const beside = clampX(hole.x + hole.width / 2 - card.width / 2);
  const below = hole.y + hole.height + gap;
  const above = hole.y - gap - card.height;
  if (below <= maxY) return { left: beside, top: below };
  if (above >= minY) return { left: beside, top: above };
  const right = hole.x + hole.width + gap;
  const left = hole.x - gap - card.width;
  const middle = clampY(hole.y + hole.height / 2 - card.height / 2);
  if (right <= maxX) return { left: right, top: middle };
  if (left >= minX) return { left, top: middle };
  const clear = keepClear ?? hole;
  return { left: beside, top: clear.y + clear.height / 2 <= screen.height / 2 ? maxY : minY };
}

/** Rounded-rectangle outline, for an even-odd hole in the dimmed layer. */
export function roundedPath({ x, y, width, height }: TargetRect, radius: number): string {
  const r = Math.min(radius, width / 2, height / 2);
  return `M${x + r} ${y}H${x + width - r}A${r} ${r} 0 0 1 ${x + width} ${y + r}V${y + height - r}`
    + `A${r} ${r} 0 0 1 ${x + width - r} ${y + height}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + height - r}`
    + `V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}

export interface FingerFrame { x: number; y: number; press: number }
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const center = (rect: TargetRect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });

/** One demonstration as evenly spaced frames; `press` is 1 while the finger is down. */
export function fingerFrames(kind: GestureKind, from: TargetRect, to: TargetRect | null): { frames: FingerFrame[]; ms: number } {
  const start = center(from);
  const move = (points: { x: number; y: number }[], ms: number) => ({
    frames: [{ ...points[0], press: 0 }, ...points.map((point) => ({ ...point, press: 1 })), { ...points[points.length - 1], press: 0 }],
    ms,
  });
  const line = (end: { x: number; y: number }, steps = 10) =>
    Array.from({ length: steps + 1 }, (_, i) => ({ x: mix(start.x, end.x, i / steps), y: mix(start.y, end.y, i / steps) }));
  const still = (presses: number[], ms: number) => ({ frames: presses.map((press) => ({ ...start, press })), ms });
  const reach = Math.min(90, Math.max(46, from.width * 0.3));
  switch (kind) {
    case "tap": return still([0, 0, 1, 0, 0], 1100);
    case "taps": return still([0, 1, 0, 1, 0, 1, 0, 1, 0], 3000);
    case "hold": return still([0, 1, 1, 1, 1, 1, 1, 0], 1900);
    case "right": return move(line({ x: start.x + reach, y: start.y }), 1200);
    case "left": return move(line({ x: start.x - reach, y: start.y }), 1200);
    case "up": return move(line({ x: start.x, y: start.y - 90 }), 1200);
    case "drag": {
      const end = to ? center(to) : { x: start.x, y: start.y - 120 };
      // Sideways is a swipe on the pattern, so lift it first where the target sits beside it.
      if (Math.abs(end.x - start.x) <= Math.abs(end.y - start.y)) return move(line(end, 14), 1700);
      const lifted = { x: start.x, y: start.y - 60 };
      const across = Array.from({ length: 11 }, (_, i) => ({ x: mix(lifted.x, end.x, i / 10), y: mix(lifted.y, end.y, i / 10) }));
      return move([...line(lifted, 5), ...across], 2100);
    }
    case "shake": return move([0, 1, -1, 1, -1, 1, -1, 0].map((side) => ({ x: start.x + side * 34, y: start.y })), 1500);
    case "clockwise":
    case "counterclockwise": {
      const radius = Math.min(from.width, from.height) * 0.36;
      const turn = kind === "clockwise" ? 1 : -1;
      // Starts in the gap between beats: a drag that starts on a beat edits that beat.
      return move(Array.from({ length: 13 }, (_, i) => {
        const angle = -0.87 + turn * (i / 12) * 1.6;
        return { x: start.x + Math.cos(angle) * radius, y: start.y + Math.sin(angle) * radius };
      }), 1700);
    }
  }
}
