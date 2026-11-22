import { flowBeatPosition, flowDotSize, flowReturnDuration, flowTrackRadius, flowTravelPoint, normalizeBeatIndicatorStyle } from "@/lib/beat-indicator-style";
import { visualBeatWindow } from "@/lib/playback-visual";
import type { ScheduledTick } from "@/lib/metronome-engine-pure";

describe("flow beat indicator", () => {
  test("only a saved flow choice opts in", () => {
    for (const unused of [undefined, null, "unknown", "ring"]) expect(normalizeBeatIndicatorStyle(unused)).toBe("ring");
    expect(normalizeBeatIndicatorStyle("flow")).toBe("flow");
  });

  test("the current beat occupies the bottom and queued beats gather evenly along the top of the same circle", () => {
    const size = 200;
    const bottom = { x: 100, y: 158 };
    expect(flowBeatPosition(3, 3, 4, size)).toEqual(bottom);
    expect(flowBeatPosition(0, 0, 1, size)).toEqual(bottom);
    for (const total of [2, 4, 16]) {
      const points = Array.from({ length: total - 1 }, (_, i) => flowBeatPosition(i + 1, 0, total, size));
      points.forEach((p, i) => {
        expect(p.y).toBeLessThan(100);
        expect(Math.hypot(p.x - 100, p.y - 100)).toBeCloseTo(flowTrackRadius(size));
        if (i > 0) {
          expect(p.x).toBeGreaterThan(points[i - 1].x);
          expect(Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y)).toBeGreaterThan(flowDotSize(total, size));
        }
      });
      expect(flowDotSize(total, size)).toBeLessThan(flowDotSize(total, size, true));
    }
  });

  test("incoming accelerates on the left, outgoing takes a short right arc, and both trace the guide", () => {
    const size = 200;
    for (const total of [2, 4, 16]) {
      const point = (t: number, dir: "in" | "out") => flowTravelPoint(total, size, t, dir);
      const distance = (first: number, last: number, dir: "in" | "out") =>
        Math.hypot(point(last, dir).x - point(first, dir).x, point(last, dir).y - point(first, dir).y);
      expect(point(0, "in")).toEqual(flowBeatPosition(1, 0, total, size));
      expect(point(1, "in")).toEqual(flowBeatPosition(0, 0, total, size));
      expect(point(0, "out")).toEqual(flowBeatPosition(0, 0, total, size));
      expect(distance(0, 0.25, "in")).toBeLessThan(distance(0.75, 1, "in"));
      expect(distance(0, 0.25, "out")).toBeGreaterThan(distance(0.75, 1, "out"));
      expect(point(0.5, "in").x).toBeLessThan(100);
      expect(point(0.5, "out").x).toBeGreaterThan(100);
      const right = flowBeatPosition(total - 1, 0, total, size);
      expect(point(1, "out").x).toBeCloseTo(right.x);
      expect(point(1, "out").y).toBeCloseTo(right.y);
      for (const t of [0, 0.15, 0.4, 0.6, 0.85, 1]) {
        for (const p of [point(t, "in"), point(t, "out")]) {
          expect(Math.hypot(p.x - 100, p.y - 100)).toBeCloseTo(flowTrackRadius(size));
        }
      }
    }
    expect(flowReturnDuration(600)).toBeLessThan(120);
    expect(flowReturnDuration(80)).toBeGreaterThan(0);
    expect(flowReturnDuration(80)).toBeLessThan(40);
  });

  test("uneven subdivision durations and other layers do not restart the full-beat clock", () => {
    const tick = (time: number, beat: number, subBeat: number, layerIndex = 0) => ({
      time, beat, subBeat, layerIndex, type: "normal",
    } as ScheduledTick);
    const schedule = [tick(0, 0, 0), tick(50, 0, 0, 1), tick(110, 0, 1), tick(300, 0, 2), tick(600, 1, 0)];
    expect(visualBeatWindow(schedule, 2, 1130)).toEqual({ elapsedBeforeSlotMs: 110, beatIntervalMs: 600 });
    expect(visualBeatWindow(schedule, 3, 1130)).toEqual({ elapsedBeforeSlotMs: 300, beatIntervalMs: 600 });
    expect(visualBeatWindow(schedule, 4, 1130)).toEqual({ elapsedBeforeSlotMs: 0, beatIntervalMs: 530 });
    expect(visualBeatWindow([tick(0, 0, 0), tick(450, 0, 0)], 0, 900).beatIntervalMs).toBe(450);
  });
});
