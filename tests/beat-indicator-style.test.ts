import { flowBeatPosition, flowTravelPoint, normalizeBeatIndicatorStyle } from "@/lib/beat-indicator-style";
import { visualBeatWindow } from "@/lib/playback-visual";
import type { ScheduledTick } from "@/lib/metronome-engine-pure";

describe("flow beat indicator", () => {
  test("only a saved flow choice opts in", () => {
    for (const unused of [undefined, null, "unknown", "ring"]) expect(normalizeBeatIndicatorStyle(unused)).toBe("ring");
    expect(normalizeBeatIndicatorStyle("flow")).toBe("flow");
  });

  test("a new beat instantly claims the bottom slot and the previous one returns to the right", () => {
    const size = 200;
    expect(flowBeatPosition(3, 3, 4, size)).toEqual({ x: 100, y: 156 });
    expect(flowBeatPosition(0, 3, 4, size).x).toBe(40);
    expect(flowBeatPosition(3, 0, 4, size)).toEqual({ x: 160, y: 36 });
    expect(flowBeatPosition(0, 0, 1, size)).toEqual({ x: 100, y: 156 });
    expect(Number.isFinite(flowBeatPosition(1, 0, 2, size).x)).toBe(true);
  });

  test("the incoming arc moves slowly at first and ends at the bottom", () => {
    const point = (t: number) => flowTravelPoint(40, 200, t);
    const distance = (first: number, last: number) => Math.hypot(point(last).x - point(first).x, point(last).y - point(first).y);
    expect(point(0)).toEqual({ x: 40, y: 36 });
    expect(point(1)).toEqual({ x: 100, y: 156 });
    expect(point(0.5).x).toBeLessThan(40);
    expect(distance(0, 0.25)).toBeLessThan(distance(0.75, 1));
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
