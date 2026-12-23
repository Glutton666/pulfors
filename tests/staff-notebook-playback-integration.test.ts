/** @jest-environment jsdom */
import { act, cleanup, renderHook } from "@testing-library/react";
import * as renderer from "../lib/audio-renderer";
import * as audioExport from "../lib/audio-export";
import { resetPCMCacheForTests } from "../lib/pcm-cache";
import { useNotebookPlayback } from "../hooks/useNotebookPlayback";
import { DEFAULT_NOTEBOOK_SETTINGS, type StaffNotebook } from "../lib/staff-notebook";
import { materializeRows, ROW_HEIGHT } from "../lib/staff-notebook-layout";
import type { PracticeEntry } from "../lib/storage";
import type { BeatType } from "../lib/metronome-engine";

// Keep the engine, export path, plan and PCM mixer real. Only asset decoding and
// the output device are replaced. Distinct one-sample clicks expose every mixed
// event (including missing, extra, muted and incorrectly reordered events).
jest.mock("react-native", () => ({
  ...jest.requireActual("react-native"),
  Platform: { OS: "web" },
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));
jest.mock("../lib/audio-renderer", () => ({
  __esModule: true,
  ...jest.requireActual("../lib/audio-renderer"),
  loadAssetPCM: jest.fn(),
  getWebAudioContext: jest.fn(),
  playWebRenderedLoop: jest.fn(),
}));

const SR = renderer.getRenderSampleRate();
const amplitude: Record<BeatType, number> = { strong: 0.125, accent: 0.25, normal: 0.375, mute: 0 };
const sourceOrder = [0, 1, 2, 1, 2, 3, 4, 5, 6, 7];
// Bar cells are single pulses, even with a stored meter numerator. 3/8 at
// BPM 120 normalizes to quarter-note BPM 60 (1000ms); per-cell BPM overrides
// and subdivisions must both survive.
const duration = [500, 1000, 1000, 500, 500, 250, 500, 500];
const patterns: BeatType[][] = [
  ["strong"], ["accent", "normal"], ["normal", "mute", "accent"],
  ["mute", "mute"], ["normal"], ["strong", "normal", "accent", "normal"],
  ["accent"], ["normal"],
];

function makeNote(lineUnit: "measure" | "phrase", count: number, invalidNavigation = false): StaffNotebook {
  const source: PracticeEntry = {
    id: "complex-bar", label: "Mixed meter / repeats / rests", createdAt: 1,
    mode: "bar", bpm: 120, beatsPerMeasure: 8,
    beatTypes: ["strong", "accent", "normal", "mute", "normal", "strong", "accent", "normal"],
    beatSubdivisions: { "1": ["normal", "normal"], "2": ["normal", "mute", "accent"],
      "3": ["normal", "accent"], "5": ["normal", "normal", "accent", "normal"] },
    barRepeats: {
      0: { type: "count", value: 1, meterNumerator: 3, meterDenominator: 4 },
      1: { type: "count", value: 1, bpm: 60, meterNumerator: 2, meterDenominator: 4 },
      2: { type: "count", value: 1, bpm: 120, meterNumerator: 3, meterDenominator: 8 },
      5: { type: "count", value: 1, bpm: 240, meterNumerator: 2, meterDenominator: 4 },
    },
    loopBlocks: [{ startBeat: 1, endBeat: 2, type: "count", value: 2 }],
    blockPlayMode: "sequential", barLoopMode: "once", subdivisionPattern: [],
  };
  // One row per page also catches accidental pageIndex/rowIndex confusion.
  return {
    id: "written", title: "Do not change", updatedAt: 7,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, bpm: 120, lineUnit, random: true, source, followSymbols: invalidNavigation },
    pages: Array.from({ length: count }, (_, i) => ({
      id: `page-${i}`, staffCount: 1,
      strokes: [{ id: `ink-${i}`, width: 2, points: [{ x: 60 + i, y: 102 }] }],
      stamps: [{ id: `stamp-${i}`, glyph: invalidNavigation && i === 0 ? "dal_segno" : "sharp", x: 90 + i, y: 102, size: 26 }],
    })),
  };
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freezeDeep);
    Object.freeze(value);
  }
  return value;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

// Independent oracle: no calls to buildNotebookPlan or schedule filtering.
function expectedPlayback(rowOrder: number[], perRow: number) {
  const events: { time: number; type: BeatType; beat: number; subBeat: number }[] = [];
  const rowEnds: number[] = [];
  const beats: number[] = [];
  const durationMs = rowOrder.length * perRow * 2000;
  rowOrder.forEach((_, i) => rowEnds.push((i + 1) * perRow * 2000));
  let cursor = 0, bar = 0;
  while (cursor < durationMs) {
      const beat = sourceOrder[bar++ % sourceOrder.length];
      beats.push(beat);
      patterns[beat].forEach((type, subBeat) => {
        const time = cursor + duration[beat] * subBeat / patterns[beat].length;
        if (time < durationMs) events.push({ time, type, beat, subBeat });
      });
      cursor += duration[beat];
  }
  return { events, rowEnds, beats, durationMs };
}

let presentedMs = 1;
let outputRunning = true;
const stopOutput = jest.fn(() => { outputRunning = false; });
let mix: jest.SpyInstance;
let render: jest.SpyInstance;
let random: jest.SpyInstance;

function expectPlaybackMatches(note: StaffNotebook, rows: ReturnType<typeof useNotebookPlayback>["rows"],
  _order: number[], perRow: number, renderCalls = 1, outputCalls = 1) {
  const order = note.pages.map((_, i) => i);
  const expected = expectedPlayback(order, perRow);
  expect(rows.map((row) => row.pageIndex)).toEqual(order);
  expect(render).toHaveBeenCalledTimes(renderCalls);
  expect(mix).toHaveBeenCalledTimes(outputCalls);
  expect(renderer.playWebRenderedLoop).toHaveBeenCalledTimes(outputCalls);
  const params = mix.mock.calls[outputCalls - 1][0] as Parameters<typeof renderer.renderMeasureAbortable>[0];
  expect(params.measureDurationMs).toBe(expected.durationMs);
  expect(params.schedule).toHaveLength(expected.events.length);
  params.schedule.forEach((tick, i) => {
    const { time, ...identity } = expected.events[i];
    expect(tick).toMatchObject(identity);
    expect(tick.time).toBeCloseTo(time, 7);
  });
  expect(params.schedule.filter((tick) => tick.subBeat === 0).map((tick) => tick.beat)).toEqual(expected.beats);
  // Every occurrence of the atomic block is complete and internally ordered.
  expected.beats.forEach((beat, i) => {
    if (beat === 1 && expected.beats[i - 1] !== 2) expect(expected.beats.slice(i, i + 4)).toEqual([1, 2, 1, 2].slice(0, expected.beats.length - i));
  });

  const pcm = jest.mocked(renderer.playWebRenderedLoop).mock.calls[outputCalls - 1][0];
  expect(pcm).toBeInstanceOf(Float32Array);
  if (!(pcm instanceof Float32Array)) throw new Error("Expected mono notebook output");
  expect(pcm.length).toBe(Math.ceil(expected.durationMs / 1000 * SR));
  const actualEvents: { sample: number; value: number }[] = [];
  pcm.forEach((value, sample) => { if (value !== 0) actualEvents.push({ sample, value }); });
  expect(actualEvents).toEqual(expected.events.filter((event) => event.type !== "mute")
    .map((event) => ({ sample: Math.round(event.time / 1000 * SR), value: amplitude[event.type] })));

  const paper = materializeRows(note, rows);
  expect(paper.strokes.map((stroke) => stroke.points[0])).toEqual(
    order.map((original, i) => ({ x: 60 + original, y: 102 + i * ROW_HEIGHT })));
  expect(paper.stamps?.map(({ x, y }) => ({ x, y }))).toEqual(
    order.map((original, i) => ({ x: 90 + original, y: 102 + i * ROW_HEIGHT })));
  return expected;
}

beforeEach(() => {
  resetPCMCacheForTests();
  // The production mixer yields through setTimeout. Only the presentation
  // interval is virtual, so preparation still executes its real async path.
  jest.useFakeTimers({ doNotFake: ["setTimeout", "performance"] });
  presentedMs = 1;
  outputRunning = true;
  stopOutput.mockClear();
  jest.mocked(renderer.loadAssetPCM).mockReset()
    .mockResolvedValueOnce(new Float32Array([amplitude.strong]))
    .mockResolvedValueOnce(new Float32Array([amplitude.accent]))
    .mockResolvedValueOnce(new Float32Array([amplitude.normal]));
  jest.mocked(renderer.getWebAudioContext).mockReturnValue({ state: "running" } as AudioContext);
  jest.mocked(renderer.playWebRenderedLoop).mockReset().mockReturnValue({
    stop: stopOutput,
    isRunning: () => outputRunning,
    getPresentedPositionSeconds: () => presentedMs / 1000,
    // Deliberately different: following render-ahead instead of audible time
    // must fail the boundary checks below.
    getPositionSeconds: () => 999,
  });
  mix = jest.spyOn(renderer, "renderMeasureAbortable");
  render = jest.spyOn(audioExport, "renderNotebookPatternPCM");
  random = jest.spyOn(Math, "random").mockReturnValue(0);
});

test("queue notebook can reserve the next measure boundary and releases it on stop", async () => {
  const note = makeNote("measure", 3);
  const complete = jest.fn(), interrupt = jest.fn();
  const { result } = renderHook(() => useNotebookPlayback(note, true));
  await act(async () => { await result.current.start(note, { onComplete: complete, onInterrupt: interrupt }); });
  act(() => { presentedMs = 1000; });
  expect(result.current.requestStopAfterMeasure()).toBe(true);
  act(() => { presentedMs = 1999; jest.advanceTimersByTime(30); });
  expect(complete).not.toHaveBeenCalled();
  act(() => { presentedMs = 2001; jest.advanceTimersByTime(30); });
  expect(complete).toHaveBeenCalledTimes(1);
  expect(stopOutput).toHaveBeenCalledTimes(1);
  expect(result.current.requestStopAfterMeasure()).toBe(false);
  act(() => jest.advanceTimersByTime(300));
  expect(complete).toHaveBeenCalledTimes(1);
});

test("same-order repeat loops the rendered pass until the user stops it", async () => {
  const note = makeNote("measure", 2);
  const complete = jest.fn();
  const { result } = renderHook(() => useNotebookPlayback(note, true));
  await act(async () => { await result.current.start(note, { mode: "repeat", onComplete: complete }); });
  expect(renderer.playWebRenderedLoop).toHaveBeenCalledTimes(1);
  expect(jest.mocked(renderer.playWebRenderedLoop).mock.calls[0][5]).toBe(true);
  act(() => { presentedMs = 4001; jest.advanceTimersByTime(30); });
  expect(result.current.running).toBe(true);
  expect(complete).not.toHaveBeenCalled();
  act(() => result.current.stop());
  expect(stopOutput).toHaveBeenCalled();
});

test("new-order repeat starts another prepared pass only after the prior pass ends", async () => {
  const note = makeNote("measure", 1);
  const next = { ...note, settings: { ...note.settings!, random: true, randomSeed: 4 } };
  const onNextCycle = jest.fn(() => next);
  render.mockImplementation(async () => ({ pcm: new Float32Array(SR * 2) }));
  jest.mocked(renderer.loadAssetPCM).mockResolvedValue(new Float32Array([amplitude.normal]));
  jest.mocked(renderer.playWebRenderedLoop).mockImplementation((_pcm, _onEnded) => {
    outputRunning = true;
    return {
      stop: stopOutput,
      isRunning: () => outputRunning,
      getPresentedPositionSeconds: () => presentedMs / 1000,
      getPositionSeconds: () => 999,
    };
  });
  const { result } = renderHook(() => useNotebookPlayback(note, true));
  await act(async () => { await result.current.start(note, { mode: "reshuffle", onNextCycle }); });
  expect(jest.mocked(renderer.playWebRenderedLoop).mock.calls[0][5]).toBe(false);
  await act(async () => {
    jest.mocked(renderer.playWebRenderedLoop).mock.calls[0][1]?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(onNextCycle).toHaveBeenCalledTimes(1);
  expect(renderer.playWebRenderedLoop).toHaveBeenCalledTimes(2);
  expect(result.current.running).toBe(true);
  act(() => result.current.stop());
});

test.each([1, 4] as const)("simple 3/4 meter drives actual PCM and %s-measure row timing", async (perRow) => {
  const note = makeNote(perRow === 4 ? "phrase" : "measure", 2);
  note.settings = { ...DEFAULT_NOTEBOOK_SETTINGS, bpm: 120, beatsPerMeasure: 3, notationMeter: { beats: 3, unit: 4 }, lineUnit: perRow === 4 ? "phrase" : "measure" };
  const { result } = renderHook(() => useNotebookPlayback(note, true));
  await act(async () => { await result.current.start(note); });
  const args = mix.mock.calls[0][0];
  expect(args.measureDurationMs).toBe(1500 * perRow * 2);
  const pcm = jest.mocked(renderer.playWebRenderedLoop).mock.calls[0][0] as Float32Array;
  expect(pcm[0]).toBe(amplitude.accent);
  expect(pcm[Math.round(0.5 * SR)]).toBe(amplitude.normal);
  expect(pcm[Math.round(1.0 * SR)]).toBe(amplitude.normal);
  expect(pcm[Math.round(1.5 * SR)]).toBe(amplitude.accent);
  act(() => { presentedMs = 1500 * perRow + 1; jest.advanceTimersByTime(35); });
  expect(result.current.position?.row).toBe(1);
  act(() => result.current.stop());
});

test("7/8 and 3/4 notation change row timing without shifting the 2/4 click loop", async () => {
  const note = makeNote("measure", 3);
  note.settings = { ...DEFAULT_NOTEBOOK_SETTINGS, bpm: 120, beatsPerMeasure: 2, notationMeter: { beats: 4, unit: 4 } };
  note.pages[1].stamps!.push({ id: "seven", glyph: "time-7-8", x: 80, y: 102, size: 26, sectionStart: true });
  note.pages[2].stamps!.push({ id: "three", glyph: "time-3-4", x: 80, y: 102, size: 26, sectionStart: true });
  const { result } = renderHook(() => useNotebookPlayback(note, true));
  await act(async () => { await result.current.start(note); });
  const schedule = render.mock.calls[0][2] as NonNullable<Parameters<typeof audioExport.renderNotebookPatternPCM>[2]>;
  expect(schedule.durationMs).toBe(6000); // five-and-a-quarter seconds of paper, six complete 2/4 clicks.
  expect(schedule.ticks.filter((tick) => tick.type === "accent").map((tick) => tick.time)).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
  act(() => { presentedMs = 3750; jest.advanceTimersByTime(35); });
  expect(result.current.position).toEqual({ row: 2, progress: 0 });
  act(() => result.current.stop());
});
test.each([true, false])("manual boundary add/move/delete drives actual rendered duration (show=%s)", async (showBarlines) => {
  jest.mocked(renderer.loadAssetPCM).mockResolvedValue(new Float32Array([amplitude.normal]));
  const note = makeNote("phrase", 1);
  note.settings = { ...DEFAULT_NOTEBOOK_SETTINGS, measuresPerRow: 4, bpm: 60,
    notationMeter: { beats: 4, unit: 4 }, showBarlines };
  note.pages[0].measureCounts = [4];
  const { result } = renderHook(() => useNotebookPlayback(note, true));
  for (const x of [300, 600, null]) {
    note.pages[0].stamps = x === null ? [] : [{ id: "manual", glyph: "barline", x, y: 102, size: 26 }];
    await act(async () => { await result.current.start(note); });
    expect(result.current.error).toBe("");
    expect(result.current.running).toBe(true);
    const ms = x === null ? 16000 : 8000;
    expect(mix.mock.calls.at(-1)![0].measureDurationMs).toBe(ms);
    const pcm = jest.mocked(renderer.playWebRenderedLoop).mock.calls.at(-1)![0] as Float32Array;
    expect(pcm.length).toBe(Math.ceil(ms / 1000 * SR));
    act(() => result.current.stop());
    outputRunning = true;
  }
});
test("repeat-follow output repeats actual source PCM while presentation returns to its original row", async () => {
  const note = makeNote("measure", 3);
  note.settings = { ...DEFAULT_NOTEBOOK_SETTINGS, bpm: 120, notationMeter: { beats: 1, unit: 4 }, followSymbols: true, source: {
    ...note.settings!.source!, bpm: 120, beatsPerMeasure: 3,
    beatTypes: ["strong", "normal", "accent"], beatSubdivisions: {}, barRepeats: {}, loopBlocks: [],
  } };
  note.pages[1].stamps = [{ id: "repeat", glyph: "repeat_end", x: 800, y: 102, size: 26 }];
  const { result } = renderHook(() => useNotebookPlayback(note, true));
  await act(async () => { await result.current.start(note); });
  expect(result.current.error).toBe("");
  const pcm = jest.mocked(renderer.playWebRenderedLoop).mock.calls[0][0] as Float32Array;
  expect(mix.mock.calls[0][0].measureDurationMs).toBe(2500);
  expect([0, 500, 1000, 1500, 2000].map((ms) => pcm[Math.round(ms / 1000 * SR)]))
    .toEqual([amplitude.strong, amplitude.normal, amplitude.accent, amplitude.strong, amplitude.normal]);
  act(() => { presentedMs = 1001; jest.advanceTimersByTime(35); });
  expect(result.current.position?.row).toBe(0);
  act(() => { presentedMs = 2001; jest.advanceTimersByTime(35); });
  expect(result.current.position?.row).toBe(2);
  act(() => result.current.stop());
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe.each(["measure", "phrase"] as const)("%s cancellation during asset decoding", (lineUnit) => {
  describe.each(["stop", "inactive", "unmount"] as const)("%s", (cancellation) => {
    test.each(["resolve", "reject"] as const)("ignores late decode %s without output, paper timers or errors", async (completion) => {
      const note = freezeDeep(makeNote(lineUnit, lineUnit === "measure" ? 10 : 5));
      const before = JSON.stringify(note);
      const delayed = deferred<Float32Array>();
      // The decoder intentionally ignores abort and settles only AFTER leaving
      // preparation. The export, engine, plan and mixer are not stubbed.
      jest.mocked(renderer.loadAssetPCM).mockReset()
        .mockReturnValueOnce(delayed.promise)
        .mockResolvedValueOnce(new Float32Array([amplitude.accent]))
        .mockResolvedValueOnce(new Float32Array([amplitude.normal]));
      const hook = renderHook(({ active }) => useNotebookPlayback(note, active),
        { initialProps: { active: true } });
      const interval = jest.spyOn(globalThis, "setInterval");
    let pendingStart!: Promise<boolean>;
      act(() => { pendingStart = hook.result.current.start(); });
      expect(hook.result.current.preparing).toBe(true);
      expect(hook.result.current.running).toBe(false);
      expect(hook.result.current.error).toBe("");
      expect(render).toHaveBeenCalledTimes(1);
      expect(render.mock.calls[0][0]).toBe(note.settings?.source);
      expect(renderer.loadAssetPCM).toHaveBeenCalledTimes(3);
      const signal = render.mock.calls[0][1] as AbortSignal;
      expect(signal.aborted).toBe(false);
      expect(mix).not.toHaveBeenCalled();
      expect(renderer.playWebRenderedLoop).not.toHaveBeenCalled();
      expect(interval).not.toHaveBeenCalled();

      if (cancellation === "stop") act(() => { hook.result.current.stop(); });
      else if (cancellation === "inactive") hook.rerender({ active: false });
      else hook.unmount();
      expect(signal.aborted).toBe(true);
      // renderHook retains the last committed result after unmount; it is not
      // evidence of live state. Mounted cancellations must clear preparation.
      if (cancellation !== "unmount") {
        expect(hook.result.current.preparing).toBe(false);
        expect(hook.result.current.running).toBe(false);
      }
      const cancelled = hook.result.current;
      expect(cancelled.rows).toEqual([]);
      expect(cancelled.position).toEqual({ row: 0, progress: 0 });
      expect(cancelled.error).toBe("");

      await act(async () => {
        if (completion === "resolve") delayed.resolve(new Float32Array([amplitude.strong]));
        else delayed.reject(new Error("Cancelled asset decode failed"));
        await pendingStart;
      });
      presentedMs = 5000;
      act(() => { jest.advanceTimersByTime(300); });
      // No late paper publication, progress update or user-visible error.
      expect(hook.result.current).toBe(cancelled);
      expect(hook.result.current.error).toBe("");
      expect(render).toHaveBeenCalledTimes(1);
      expect(renderer.loadAssetPCM).toHaveBeenCalledTimes(3);
      expect(mix).not.toHaveBeenCalled();
      expect(renderer.playWebRenderedLoop).not.toHaveBeenCalled();
      expect(interval).not.toHaveBeenCalled();
      expect(stopOutput).not.toHaveBeenCalled();
      expect(JSON.stringify(note)).toBe(before);
      if (cancellation !== "unmount") hook.unmount();
    });
  });
});

describe.each([
  // The four emitted cells of block [1,2] must stay adjacent, even across
  // paper rows. Phrase rows 0+1 and 2+3 are joined by separate block passes.
  { lineUnit: "measure" as const, count: 10, perRow: 1, order: [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] },
  { lineUnit: "phrase" as const, count: 5, perRow: 4, order: [2, 3, 4, 0, 1] },
])("$lineUnit complex Bar integration", ({ lineUnit, count, perRow, order }) => {
  test("pre-shuffled paper, rendered events and audible row boundaries agree without changing the source", async () => {
    const note = freezeDeep(makeNote(lineUnit, count));
    const before = JSON.stringify(note);
    const hook = renderHook(() => useNotebookPlayback(note, true));
    await act(async () => { await hook.result.current.start(); });

    expect(hook.result.current.error).toBe("");
    expect(hook.result.current.running).toBe(true);
    expect(hook.result.current.preparing).toBe(false);
    const expected = expectPlaybackMatches(note, hook.result.current.rows, order, perRow);
    const randomCalls = random.mock.calls.length;
    expect(randomCalls).toBe(0); // The workspace supplies the already-shuffled sheet; starting never reshuffles.
    // No second shuffle when playback advances or hits a row boundary.
    for (let row = 0; row < count; row++) {
      const start = row ? expected.rowEnds[row - 1] : 0;
      const end = expected.rowEnds[row];
      presentedMs = (start + end) / 2;
      act(() => { jest.advanceTimersByTime(30); });
      expect(hook.result.current.position).toEqual({ row, progress: 0.5 });
      if (row < count - 1) {
        presentedMs = end - 0.001;
        act(() => { jest.advanceTimersByTime(30); });
        expect(hook.result.current.position.row).toBe(row);
        presentedMs = end;
        act(() => { jest.advanceTimersByTime(30); });
        expect(hook.result.current.position).toEqual({ row: row + 1, progress: 0 });
      }
    }
    presentedMs = expected.durationMs;
    act(() => { jest.advanceTimersByTime(30); });
    expect(hook.result.current.position).toEqual({ row: count - 1, progress: 1 });
    expect(hook.result.current.running).toBe(false);
    expect(stopOutput).toHaveBeenCalledTimes(1);
    expect(random).toHaveBeenCalledTimes(randomCalls);
    expect(JSON.stringify(note)).toBe(before);
    hook.unmount();
    expect(stopOutput).toHaveBeenCalledTimes(1);
  });
});

test.each([
  { repair: "add measure rows", lineUnit: "measure", count: 3, nextUnit: "measure", nextCount: 5,
    perRow: 1, order: [1, 2, 3, 4, 0] },
  { repair: "add phrase rows", lineUnit: "phrase", count: 3, nextUnit: "phrase", nextCount: 4,
    perRow: 4, order: [2, 3, 0, 1] },
  { repair: "switch measure to phrase", lineUnit: "measure", count: 4, nextUnit: "phrase", nextCount: 4,
    perRow: 4, order: [2, 3, 0, 1] },
  { repair: "switch phrase to measure", lineUnit: "phrase", count: 6, nextUnit: "measure", nextCount: 6,
    perRow: 1, order: [1, 2, 3, 4, 5, 0] },
] as const)("$repair recovers from invalid notation navigation on the same hook", async ({
  lineUnit, count, nextUnit, nextCount, perRow, order,
}) => {
  const note = freezeDeep(makeNote(lineUnit, count, true));
  const corrected = freezeDeep(makeNote(nextUnit, nextCount));
  const before = JSON.stringify(note);
  const correctedBefore = JSON.stringify(corrected);
  const hook = renderHook(({ document }) => useNotebookPlayback(document, true),
    { initialProps: { document: note } });
  const interval = jest.spyOn(globalThis, "setInterval");
  const clearInterval = jest.spyOn(globalThis, "clearInterval");
  // Reuse the original callback as well as the hook instance: it must read
  // the latest edited document, not the rejected snapshot.
  const start = hook.result.current.start;
  await act(async () => { await start(); });
  expect(hook.result.current.error).toContain("Check navigation signs");
  expect(hook.result.current.running).toBe(false);
  expect(hook.result.current.preparing).toBe(false);
  expect(hook.result.current.rows).toEqual([]);
  expect(render).not.toHaveBeenCalled();
  expect(mix).not.toHaveBeenCalled();
  expect(renderer.loadAssetPCM).not.toHaveBeenCalled();
  expect(renderer.playWebRenderedLoop).not.toHaveBeenCalled();
  expect(stopOutput).not.toHaveBeenCalled();
  expect(random).not.toHaveBeenCalled();
  expect(interval).not.toHaveBeenCalled();

  hook.rerender({ document: corrected });
  await act(async () => { await start(); });
  expect(hook.result.current.error).toBe("");
  expect(hook.result.current.running).toBe(true);
  expect(hook.result.current.preparing).toBe(false);
  const expected = expectPlaybackMatches(corrected, hook.result.current.rows, [...order], perRow);
  expect(stopOutput).not.toHaveBeenCalled();
  expect(interval).toHaveBeenCalledTimes(1);
  const randomCalls = random.mock.calls.length;
  for (let row = 0; row < nextCount; row++) {
    const startMs = row ? expected.rowEnds[row - 1] : 0;
    presentedMs = (startMs + expected.rowEnds[row]) / 2;
    act(() => { jest.advanceTimersByTime(30); });
    expect(hook.result.current.position).toEqual({ row, progress: 0.5 });
  }
  expect(random).toHaveBeenCalledTimes(randomCalls);
  expect(render).toHaveBeenCalledTimes(1);
  expect(mix).toHaveBeenCalledTimes(1);
  expect(renderer.playWebRenderedLoop).toHaveBeenCalledTimes(1);
  expect(interval).toHaveBeenCalledTimes(1);
  hook.unmount();
  expect(stopOutput).toHaveBeenCalledTimes(1);
  expect(clearInterval).toHaveBeenCalledTimes(1);
  expect(clearInterval).toHaveBeenCalledWith(interval.mock.results[0].value);
  expect(JSON.stringify(note)).toBe(before);
  expect(JSON.stringify(corrected)).toBe(correctedBefore);
});

test.each(["measure", "phrase"] as const)("%s stops previous output when restarting with invalid notation navigation", async (lineUnit) => {
  const note = freezeDeep(makeNote(lineUnit, lineUnit === "measure" ? 10 : 5));
  const incomplete = freezeDeep(makeNote(lineUnit, 3, true));
  const before = JSON.stringify(note);
  const incompleteBefore = JSON.stringify(incomplete);
  const hook = renderHook(({ document }) => useNotebookPlayback(document, true),
    { initialProps: { document: note } });
  const interval = jest.spyOn(globalThis, "setInterval");
  const clearInterval = jest.spyOn(globalThis, "clearInterval");
  await act(async () => { await hook.result.current.start(); });
  expect(hook.result.current.error).toBe("");
  expect(hook.result.current.running).toBe(true);
  expect(hook.result.current.preparing).toBe(false);
  expect(render).toHaveBeenCalledTimes(1);
  expect(mix).toHaveBeenCalledTimes(1);
  expect(renderer.playWebRenderedLoop).toHaveBeenCalledTimes(1);
  expect(outputRunning).toBe(true);
  expect(stopOutput).not.toHaveBeenCalled();
  expect(interval).toHaveBeenCalledTimes(1);
  const decodeCalls = jest.mocked(renderer.loadAssetPCM).mock.calls.length;
  const randomCalls = random.mock.calls.length;
  const position = hook.result.current.position;

  hook.rerender({ document: incomplete });
  await act(async () => { await hook.result.current.start(); });
  expect(hook.result.current.error).toContain("Check navigation signs");
  expect(hook.result.current.running).toBe(false);
  expect(hook.result.current.preparing).toBe(false);
  expect(stopOutput).toHaveBeenCalledTimes(1);
  expect(outputRunning).toBe(false);
  expect(clearInterval).toHaveBeenCalledTimes(1);
  expect(clearInterval).toHaveBeenCalledWith(interval.mock.results[0].value);
  // Neither an old presentation timer nor a rejected restart may produce work.
  presentedMs = 1000;
  act(() => { jest.advanceTimersByTime(300); });
  expect(hook.result.current.position).toEqual(position);
  expect(render).toHaveBeenCalledTimes(1);
  expect(mix).toHaveBeenCalledTimes(1);
  expect(renderer.loadAssetPCM).toHaveBeenCalledTimes(decodeCalls);
  expect(renderer.playWebRenderedLoop).toHaveBeenCalledTimes(1);
  expect(random).toHaveBeenCalledTimes(randomCalls);
  expect(interval).toHaveBeenCalledTimes(1);
  hook.unmount();
  expect(stopOutput).toHaveBeenCalledTimes(1);
  expect(clearInterval).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(note)).toBe(before);
  expect(JSON.stringify(incomplete)).toBe(incompleteBefore);
});

describe.each([
  { lineUnit: "measure" as const, count: 10, perRow: 1, order: [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] },
  { lineUnit: "phrase" as const, count: 5, perRow: 4, order: [2, 3, 4, 0, 1] },
])("$lineUnit restart during PCM preparation", ({ lineUnit, count, perRow, order }) => {
  test.each(["resolve", "reject"] as const)("ignores an older decode that completes late (%s)", async (completion) => {
    const previous = freezeDeep(makeNote(lineUnit === "measure" ? "phrase" : "measure",
      lineUnit === "measure" ? 5 : 10));
    const latest = freezeDeep(makeNote(lineUnit, count));
    const previousBefore = JSON.stringify(previous);
    const latestBefore = JSON.stringify(latest);
    const delayed = deferred<Float32Array>();
    // Only the first asset decode is stalled. Both starts still use the real
    // export/schedule/mixer path; the old decoder deliberately ignores abort.
    jest.mocked(renderer.loadAssetPCM).mockReset()
      .mockReturnValueOnce(delayed.promise)
      .mockResolvedValueOnce(new Float32Array([amplitude.accent]))
      .mockResolvedValueOnce(new Float32Array([amplitude.normal]))
      .mockResolvedValueOnce(new Float32Array([amplitude.strong]))
      .mockResolvedValueOnce(new Float32Array([amplitude.accent]))
      .mockResolvedValueOnce(new Float32Array([amplitude.normal]));
    const hook = renderHook(({ document }) => useNotebookPlayback(document, true),
      { initialProps: { document: previous } });
    const interval = jest.spyOn(globalThis, "setInterval");
    const clearInterval = jest.spyOn(globalThis, "clearInterval");
    const start = hook.result.current.start;
    let firstStart!: Promise<boolean>;
    act(() => { firstStart = start(); });
    expect(hook.result.current.preparing).toBe(true);
    expect(hook.result.current.running).toBe(false);
    expect(hook.result.current.rows).toEqual([]);
    expect(render).toHaveBeenCalledTimes(1);
    expect(renderer.loadAssetPCM).toHaveBeenCalledTimes(3);
    expect(mix).not.toHaveBeenCalled();
    expect(renderer.playWebRenderedLoop).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
    const firstSignal = render.mock.calls[0][1] as AbortSignal;
    expect(firstSignal.aborted).toBe(false);

    // Same hook AND original callback; start() must read the edited document.
    hook.rerender({ document: latest });
    expect(hook.result.current.start).toBe(start);
    await act(async () => { await start(); });
    expect(firstSignal.aborted).toBe(true);
    expect(render).toHaveBeenCalledTimes(2);
    expect(render.mock.calls[1][0]).toBe(latest.settings?.source);
    expect((render.mock.calls[1][1] as AbortSignal).aborted).toBe(false);
    expect(renderer.loadAssetPCM).toHaveBeenCalledTimes(6);
    // Two exports entered preparation, but only the winner reached the real
    // mixer. Check its complete PCM and paper against the independent oracle.
    const expected = expectPlaybackMatches(latest, hook.result.current.rows, order, perRow, 2);
    expect(hook.result.current.running).toBe(true);
    expect(hook.result.current.preparing).toBe(false);
    expect(hook.result.current.error).toBe("");
    expect(interval).toHaveBeenCalledTimes(1);
    expect(stopOutput).not.toHaveBeenCalled();

    presentedMs = expected.rowEnds[0] + (expected.rowEnds[1] - expected.rowEnds[0]) / 2;
    act(() => { jest.advanceTimersByTime(30); });
    expect(hook.result.current.position).toEqual({ row: 1, progress: 0.5 });
    const rows = hook.result.current.rows;
    const position = hook.result.current.position;
    const randomCalls = random.mock.calls.length;
    await act(async () => {
      if (completion === "resolve") delayed.resolve(new Float32Array([amplitude.strong]));
      else delayed.reject(new Error("Old asset decode failed"));
      await firstStart;
    });
    expect(hook.result.current.rows).toBe(rows);
    expect(hook.result.current.position).toBe(position);
    expect(hook.result.current.running).toBe(true);
    expect(hook.result.current.preparing).toBe(false);
    expect(hook.result.current.error).toBe("");
    expect(outputRunning).toBe(true);
    expect(stopOutput).not.toHaveBeenCalled();
    expect(clearInterval).not.toHaveBeenCalled();
    expect(interval).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(2);
    expect(mix).toHaveBeenCalledTimes(1);
    expect(renderer.playWebRenderedLoop).toHaveBeenCalledTimes(1);
    expect(renderer.loadAssetPCM).toHaveBeenCalledTimes(6);
    expect(random).toHaveBeenCalledTimes(randomCalls);

    presentedMs = expected.rowEnds[1];
    act(() => { jest.advanceTimersByTime(30); });
    expect(hook.result.current.position).toEqual({ row: 2, progress: 0 });
    hook.unmount();
    expect(stopOutput).toHaveBeenCalledTimes(1);
    expect(clearInterval).toHaveBeenCalledTimes(1);
    expect(clearInterval).toHaveBeenCalledWith(interval.mock.results[0].value);
    expect(JSON.stringify(previous)).toBe(previousBefore);
    expect(JSON.stringify(latest)).toBe(latestBefore);
  });
});

describe.each([
  { lineUnit: "measure" as const, count: 10, perRow: 1, order: [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] },
  { lineUnit: "phrase" as const, count: 5, perRow: 4, order: [2, 3, 4, 0, 1] },
])("$lineUnit restart while output is starting", ({ lineUnit, count, perRow, order }) => {
  describe.each(["isRunning", "presented position"] as const)("waiting for %s", (waitingFor) => {
    test.each(["late readiness", "expired deadline"] as const)("preserves the latest playback after %s", async (completion) => {
      const previous = freezeDeep(makeNote(lineUnit === "measure" ? "phrase" : "measure",
        lineUnit === "measure" ? 5 : 10));
      const latest = freezeDeep(makeNote(lineUnit, count));
      const previousBefore = JSON.stringify(previous);
      const latestBefore = JSON.stringify(latest);
      // Both exports finish real synthesis. Only decoding (the shared fixture)
      // and output readiness are controlled; neither render nor mixer is mocked.
      jest.mocked(renderer.loadAssetPCM)
        .mockResolvedValueOnce(new Float32Array([amplitude.strong]))
        .mockResolvedValueOnce(new Float32Array([amplitude.accent]))
        .mockResolvedValueOnce(new Float32Array([amplitude.normal]));
      let oldRunning = waitingFor !== "isRunning";
      let oldPresentedMs = waitingFor === "presented position" ? 0 : 1;
      const oldStop = jest.fn(() => { oldRunning = false; });
      const oldReady = jest.fn(() => oldRunning);
      const oldPosition = jest.fn(() => oldPresentedMs / 1000);
      jest.mocked(renderer.playWebRenderedLoop).mockReturnValueOnce({
        stop: oldStop, isRunning: oldReady,
        getPresentedPositionSeconds: oldPosition, getPositionSeconds: () => 999,
      });

      // Hold just the 20ms output-start poll. The PCM mixer's yielding timeouts
      // remain real. Wake the stale poll deliberately AFTER the new timer runs,
      // including a wake past its original deadline, without wall-clock sleeps.
      const pollInstalled = deferred<void>();
      const polls: (() => void)[] = [];
      const realSetTimeout = globalThis.setTimeout;
      jest.spyOn(globalThis, "setTimeout").mockImplementation((callback, delay, ...args) => {
        if (delay === 20 && typeof callback === "function") {
          polls.push(() => callback(...args));
          pollInstalled.resolve();
          return 0 as unknown as ReturnType<typeof setTimeout>;
        }
        return realSetTimeout(callback, delay, ...args);
      });
      let now = 0;
      jest.spyOn(performance, "now").mockImplementation(() => now);
      const hook = renderHook(({ document }) => useNotebookPlayback(document, true),
        { initialProps: { document: previous } });
      const interval = jest.spyOn(globalThis, "setInterval");
      const clearInterval = jest.spyOn(globalThis, "clearInterval");
      const start = hook.result.current.start;
      let firstStart!: Promise<void>;
      let firstSettled = false;
      await act(async () => {
        firstStart = start().then(() => { firstSettled = true; });
        await pollInstalled.promise;
      });
      expect(firstSettled).toBe(false);
      expect(polls).toHaveLength(1);
      expect(render).toHaveBeenCalledTimes(1);
      expect(mix).toHaveBeenCalledTimes(1);
      expect(renderer.playWebRenderedLoop).toHaveBeenCalledTimes(1);
      expect(oldReady).toHaveBeenCalled();
      if (waitingFor === "presented position") expect(oldPosition).toHaveReturnedWith(0);
      expect(oldStop).not.toHaveBeenCalled();
      expect(interval).not.toHaveBeenCalled();
      expect(hook.result.current).toMatchObject({
        preparing: true, running: false, error: "", rows: [], position: { row: 0, progress: 0 },
      });
      const oldSignal = render.mock.calls[0][1] as AbortSignal;
      expect(oldSignal.aborted).toBe(false);

      hook.rerender({ document: latest });
      expect(hook.result.current.start).toBe(start);
      await act(async () => { await start(); });
      expect(firstSettled).toBe(false);
      expect(oldSignal.aborted).toBe(true);
      expect(oldStop).toHaveBeenCalledTimes(1);
      expect(stopOutput).not.toHaveBeenCalled();
      expect(render.mock.calls[1][0]).toBe(latest.settings?.source);
      const latestSignal = render.mock.calls[1][1] as AbortSignal;
      expect(latestSignal.aborted).toBe(false);
      // Start 2 reuses the 3 click assets already decoded and cached by start 1.
      expect(renderer.loadAssetPCM).toHaveBeenCalledTimes(3);
      const expected = expectPlaybackMatches(latest, hook.result.current.rows, order, perRow, 2, 2);
      expect(hook.result.current).toMatchObject({ running: true, preparing: false, error: "" });
      expect(interval).toHaveBeenCalledTimes(1);
      expect(interval).toHaveBeenCalledWith(expect.any(Function), 30);

      presentedMs = expected.rowEnds[0] + (expected.rowEnds[1] - expected.rowEnds[0]) / 2;
      act(() => { jest.advanceTimersByTime(30); });
      expect(hook.result.current.position).toEqual({ row: 1, progress: 0.5 });
      const rows = hook.result.current.rows;
      const position = hook.result.current.position;
      const randomCalls = random.mock.calls.length;
      if (completion === "late readiness") {
        // A device can report readiness even after its stop request.
        oldRunning = true;
        oldPresentedMs = 9000;
      } else {
        oldRunning = waitingFor !== "isRunning";
        oldPresentedMs = waitingFor === "presented position" ? 0 : 1;
        now = 6000;
      }
      await act(async () => { polls.shift()!(); await firstStart; });
      expect(firstSettled).toBe(true);
      expect(polls).toHaveLength(0);
      expect(hook.result.current.rows).toBe(rows);
      expect(hook.result.current.position).toBe(position);
      expect(hook.result.current).toMatchObject({ running: true, preparing: false, error: "" });
      expect(outputRunning).toBe(true);
      expect(latestSignal.aborted).toBe(false);
      expect(oldStop).toHaveBeenCalledTimes(1);
      expect(stopOutput).not.toHaveBeenCalled();
      expect(clearInterval).not.toHaveBeenCalled();
      expect(interval).toHaveBeenCalledTimes(1);
      expect(render).toHaveBeenCalledTimes(2);
      expect(mix).toHaveBeenCalledTimes(2);
      expect(renderer.playWebRenderedLoop).toHaveBeenCalledTimes(2);
      expect(random).toHaveBeenCalledTimes(randomCalls);

      // The winning timer still follows its own output, not the stale device.
      presentedMs = expected.rowEnds[1];
      act(() => { jest.advanceTimersByTime(30); });
      expect(hook.result.current.position).toEqual({ row: 2, progress: 0 });
      expect(hook.result.current.error).toBe("");
      expect(stopOutput).not.toHaveBeenCalled();
      hook.unmount();
      expect(oldStop).toHaveBeenCalledTimes(1);
      expect(stopOutput).toHaveBeenCalledTimes(1);
      expect(clearInterval).toHaveBeenCalledTimes(1);
      expect(clearInterval).toHaveBeenCalledWith(interval.mock.results[0].value);
      expect(JSON.stringify(previous)).toBe(previousBefore);
      expect(JSON.stringify(latest)).toBe(latestBefore);
    });
  });
});
