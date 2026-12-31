import { DEFAULT_POLYGON_LAYER, computeLayerLayout, computeVertexPoints, findSideAt, resizeSplitPolygon, splitPolygonSide, type PolygonLayer } from "@/components/polygon-mode/PolygonTypes";
import { readPolygonSetup } from "@/lib/polygon-layer-storage";
import { polygonBarBeats, polygonVertexMs } from "@/lib/polygon-meter";
import { clampPolygonOffsetMs } from "@/lib/polygon-offset";
import { buildPolygonSchedule, createPolygonScheduleRunner } from "@/lib/polygon-scheduler";
import { maxSidePieces, polygonVertexSlotMs } from "@/lib/polygon-vertices";

const shape = (patch: Partial<PolygonLayer> = {}): PolygonLayer =>
  ({ ...DEFAULT_POLYGON_LAYER, id: "a", color: "#FF6B6B", ...patch });

/** Milliseconds from the start of the bar at which each vertex sounds. */
function heard(layer: PolygonLayer, bpm: number): number[] {
  jest.useFakeTimers();
  jest.setSystemTime(0);
  const dues: number[] = [];
  const beats = polygonBarBeats([layer]);
  const schedule = buildPolygonSchedule({ layers: [layer], beatsPerMeasure: beats });
  const barMs = beats * 60000 / bpm;
  const runner = createPolygonScheduleRunner((event) => { dues[event.vertex] = event.tick / 720720 * barMs; });
  for (let beat = 0; beat < beats; beat++) {
    runner.scheduleBeat({ sessionId: 1, schedule, absoluteBeat: beat, bpm });
    jest.advanceTimersByTime(60000 / bpm);
  }
  runner.dispose();
  jest.useRealTimers();
  return dues;
}

test("splitting a side of a square adds evenly spaced vertices inside that beat and keeps 4/4", () => {
  const split = splitPolygonSide(shape(), 1, 3);
  expect(split.sides).toBe(4);
  expect(polygonBarBeats([split])).toBe(4);
  const times = heard(split, 120);
  [0, 500, 500 + 500 / 3, 500 + 1000 / 3, 1000, 1500].forEach((at, i) => expect(times[i]).toBeCloseTo(at, 2));
  // Corners keep their accent, new vertices start as normal ones.
  expect(split.beatTypes).toEqual(["accent", "accent", "normal", "normal", "accent", "accent"]);
});

test("a vertex moved by some ms sounds exactly that much away, at any tempo, split or not", () => {
  const split = splitPolygonSide(shape(), 1, 2);
  for (const bpm of [47, 120, 233]) {
    const sideMs = polygonVertexMs(bpm, 1, [split], split.sides);
    const before = heard(split, bpm);
    for (const [vertex, ms] of [[1, 7], [2, -13], [2, 5], [4, 31], [1, -1]]) {
      const slot = polygonVertexSlotMs(split, vertex, sideMs);
      const offsets = [...split.offsets];
      offsets[vertex] = clampPolygonOffsetMs(ms, slot) / slot;
      const after = heard({ ...split, offsets }, bpm);
      after.forEach((at, i) => expect(at - before[i]).toBeCloseTo(i === vertex ? ms : 0, 2));
    }
  }
});

test("splitting, changing the count and undoing leave the other vertices as they were", () => {
  const start = shape({ offsets: [0, 0.1, -0.2, 0.3], beatTypes: ["strong", "normal", "mute", "accent"] });
  const twice = splitPolygonSide(splitPolygonSide(start, 0, 4), 2, 2);
  expect(twice.offsets).toEqual([0, 0, 0, 0, 0.1, -0.2, 0, 0.3]);
  expect(twice.beatTypes).toEqual(["strong", "normal", "normal", "normal", "normal", "mute", "normal", "accent"]);
  expect(splitPolygonSide(splitPolygonSide(twice, 0, 1), 2, 1)).toEqual(start);
});

test("a new side count keeps the pieces of the sides that remain, and a circle has none", () => {
  const split = splitPolygonSide(splitPolygonSide(shape(), 1, 2), 3, 5);
  expect(resizeSplitPolygon(split, 3).splits).toEqual([1, 2, 1]);
  expect(resizeSplitPolygon(split, 5).splits).toEqual([1, 2, 1, 5, 1]);
  const circle = resizeSplitPolygon(split, 1);
  expect(circle.splits).toBeUndefined();
  expect(circle.offsets).toHaveLength(1);
});

test("vertices of a split side sit on the straight side, and a tap near it finds that side", () => {
  const layer = splitPolygonSide(shape(), 0, 4);
  const layouts = computeLayerLayout([layer], 400);
  const points = computeVertexPoints(layer, layouts[0]);
  expect(points[2].x).toBeCloseTo((points[0].x + points[4].x) / 2);
  expect(points[2].y).toBeCloseTo((points[0].y + points[4].y) / 2);
  const at = (x: number, y: number) => findSideAt([layer], layouts, null, x, y, 24);
  expect(at(points[2].x + 8, points[2].y - 8)).toEqual({ layerId: "a", side: 0 });
  expect(at(points[5].x - 40, points[5].y - 40)).toEqual({ layerId: "a", side: 2 });
  expect(at(200, 200)).toBeNull();
});

test("both sides of a two-sided shape can be reached, and only the edited shape answers", () => {
  const line = shape({ sides: 2 });
  const square = shape({ id: "b" });
  const layers = [square, line];
  const layouts = computeLayerLayout(layers, 400);
  expect(findSideAt(layers, layouts, "a", 210, 200, 24)).toEqual({ layerId: "a", side: 0 });
  expect(findSideAt(layers, layouts, "a", 190, 200, 24)).toEqual({ layerId: "a", side: 1 });
  expect(findSideAt(layers, layouts, "b", 210, 200, 24)).toBeNull();
});

test("split sides survive saving, and broken ones are refused", () => {
  const layer = splitPolygonSide(shape({ sides: 16 }), 0, maxSidePieces(16));
  const saved = (value: unknown) => JSON.parse(JSON.stringify({ version: 1, layers: [value], playbackRate: 1 }));
  expect(readPolygonSetup(saved(layer)).layers[0]).toEqual(layer);
  expect(() => readPolygonSetup(saved({ ...layer, splits: [900] }))).toThrow();
  expect(() => readPolygonSetup(saved({ ...layer, splits: [1.5] }))).toThrow();
});

test("removing a split while playing does not silence the later corners of that bar", () => {
  jest.useFakeTimers();
  const heardIds: string[] = [];
  const runner = createPolygonScheduleRunner((event) => { heardIds.push(event.id); });
  const play = (layer: PolygonLayer, beat: number) => {
    runner.scheduleBeat({ sessionId: 1, schedule: buildPolygonSchedule({ layers: [layer], beatsPerMeasure: 4 }), absoluteBeat: beat, bpm: 120 });
    jest.advanceTimersByTime(500);
  };
  const split = splitPolygonSide(shape(), 0, 4);
  play(split, 0);
  runner.cancelLayer(1, "a");
  for (const beat of [1, 2, 3]) play(shape(), beat);
  expect(heardIds).toEqual(["a:0", "a:0+1/4", "a:0+2/4", "a:0+3/4", "a:1", "a:2", "a:3"]);
  runner.dispose();
  jest.useRealTimers();
});
