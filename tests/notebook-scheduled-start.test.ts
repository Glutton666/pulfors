/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useNotebookPlayback } from "@/hooks/useNotebookPlayback";
import { setMatchedPlayback } from "@/lib/sync/matched-start";
import { getAudioLifecycleSnapshot } from "@/lib/audio-lifecycle";
import { _resetAudioSessionForTests, notifyInterruptionBegin, notifyInterruptionEnd, notifyOutputLost } from "@/lib/audio-session";
import { createStartGate } from "@/lib/sync/start-gate";

const mockLog: string[] = [];
let mockPosition = -1;
const mockBooked = {
  lengthSeconds: 4, play: jest.fn(() => { mockLog.push("play"); }), stop: jest.fn(), endAt: jest.fn(), setVolume: jest.fn(),
  isRunning: () => true, getPositionSeconds: () => mockPosition,
};
const mockBook = jest.fn(async (_at: number, _shift: number) => { mockLog.push("book"); return mockBooked; });
jest.mock("react-native", () => ({
  Platform: { OS: "android" }, AppState: { addEventListener: () => ({ remove: () => {} }) },
}));
jest.mock("@/lib/audio-renderer", () => ({
  getWebAudioContext: () => null, playWebRenderedLoop: jest.fn(), releaseRenderedWav: jest.fn(),
  saveRenderedWav: async () => { mockLog.push("save"); return "file:///n.wav"; },
}));
jest.mock("@/lib/audio-export", () => ({
  getNotebookPatternSchedule: jest.fn(),
  renderNotebookPatternPCM: async () => { mockLog.push("render"); return { pcm: new Float32Array(4) }; },
}));
jest.mock("@/lib/notebook-pattern-output", () => ({
  prepareNotebookPatternOutput: () => ({
    source: {}, continuousClick: false, schedule: { durationMs: 4000 }, plan: { rows: [], chunks: [], chunkEnds: [2000, 4000], durationMs: 4000 },
  }),
}));
jest.mock("@/lib/notebook-playback-plan", () => ({ notebookMeasurePosition: () => ({ row: 0, progress: 0, measure: 0 }) }));
jest.mock("@/lib/sync/clocked-output", () => ({ loadClockedSound: async () => { mockLog.push("load"); return { book: mockBook }; } }));

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
beforeEach(() => { mockLog.length = 0; mockPosition = -1; jest.clearAllMocks(); });
afterEach(() => setMatchedPlayback(null));

test("a notebook is rendered and loaded before anyone chooses the start, then booked with the sound shift", async () => {
  setMatchedPlayback({ soundShiftMs: -40 });
  const { result, unmount } = renderHook(() => useNotebookPlayback(undefined, true));
  const held = createStartGate(() => { mockLog.push("ready"); });
  const complete = jest.fn();
  let started!: Promise<boolean>;
  act(() => { started = result.current.start({} as any, { startAt: held.gate, onComplete: complete }); });
  await settle();
  expect(mockLog).toEqual(["render", "save", "load", "ready"]);
  expect(result.current.preparing).toBe(true);
  const startAt = performance.now() + 200;
  held.open(startAt);
  await settle();
  expect(mockBook).toHaveBeenCalledWith(startAt, -40);
  expect(mockLog.at(-1)).toBe("play");
  mockPosition = 0.1;
  await act(async () => { expect(await started).toBe(true); });
  mockPosition = 4.1;
  await settle();
  expect(complete).toHaveBeenCalledTimes(1);
  unmount();
});

test("a start called off while loading never sounds", async () => {
  const { result, unmount } = renderHook(() => useNotebookPlayback(undefined, true));
  const held = createStartGate(() => {});
  let started!: Promise<boolean>;
  act(() => { started = result.current.start({} as any, { startAt: held.gate }); });
  await settle();
  act(() => { result.current.stop(); });
  held.cancel();
  await act(async () => { expect(await started).toBe(false); });
  expect(mockBook).not.toHaveBeenCalled();
  unmount();
});

describe("calls, alarms and lost earphones", () => {
  const play = async (inQueue: boolean) => {
    _resetAudioSessionForTests();
    mockPosition = 0.1;
    const hook = renderHook(() => useNotebookPlayback(undefined, true, inQueue));
    await act(async () => { expect(await hook.result.current.start({} as any, { startAt: performance.now() })).toBe(true); });
    expect(hook.result.current.running).toBe(true);
    return hook;
  };

  test.each([["a call", notifyInterruptionBegin], ["lost earphones", notifyOutputLost]])("%s stops a sheet played on its own screen for good", async (_name, event) => {
    const { result, unmount } = await play(false);
    act(() => event());
    expect(mockBooked.stop).toHaveBeenCalled();
    expect(result.current.running).toBe(false);
    act(() => notifyInterruptionEnd());
    expect(result.current.running).toBe(false);
    expect(getAudioLifecycleSnapshot().phase).toBe("idle");
    unmount();
  });

  test("the note queue stops its own sheet", async () => {
    const { result, unmount } = await play(true);
    act(() => notifyOutputLost());
    expect(result.current.running).toBe(true);
    unmount();
  });
});
