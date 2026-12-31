/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { Platform } from "react-native";
import { useNoteQueueHandoff, canHandOver, type NoteQueueHandoffParams } from "@/hooks/useNoteQueueHandoff";
import { usePlaybackControl } from "@/hooks/usePlaybackControl";
import { createAudioOutputOwner } from "@/lib/audio-output-owner";
import { createAudioToneSnapshot } from "@/lib/audio-tone-snapshot";
import { applyEntryToEngine } from "@/lib/index.helpers";
import { MetronomeEngine } from "@/lib/metronome-engine";
import { outputDelay } from "@/lib/output-delay";
import type { PracticeEntry } from "@/lib/storage";

const mockRender = jest.fn(async (_params: { measureDurationMs: number }, _signal?: AbortSignal) => new Float32Array([0.1]));
jest.mock("@/lib/audio-renderer", () => ({
  ...jest.requireActual("@/lib/audio-renderer"),
  renderMeasureAbortable: (params: { measureDurationMs: number }, signal?: AbortSignal) => mockRender(params, signal),
  saveRenderedWav: jest.fn(async (_pcm: unknown, name: string) => `file:///${name}`),
  releaseRenderedWav: jest.fn(),
}));
jest.mock("expo-audio", () => ({ createAudioPlayer: jest.fn() }));
jest.mock("@/lib/background-playback-lease", () => ({
  beginBackgroundPlaybackLease: jest.fn(), endBackgroundPlaybackLease: jest.fn(),
  getBackgroundPlaybackLeaseFailure: () => null, releaseDormantBackgroundPlaybackControls: jest.fn(),
}));
jest.mock("@/lib/notification-controls", () => ({
  setSparseNotificationMode: jest.fn(), setSparsePlaybackActive: jest.fn(), isSparsePlaybackActive: jest.fn(() => false),
  registerSparsePlaybackStopper: jest.fn(), stopActiveSparsePlayback: jest.fn(),
}));
jest.mock("@/modules/sparse-metronome/src", () => {
  const listener = () => ({ remove: jest.fn() });
  return {
    isSparseMetronomeAvailable: false, SparseMetronome: {}, addSparseMetronomeErrorListener: listener,
    addSparseMetronomeInterruptionListener: listener, addSparseMetronomeReplacementListener: listener,
    addSparseMetronomeTimingOverrunListener: listener,
  };
});

const item = (id: string, bpm: number, extra: Partial<PracticeEntry> = {}) => ({
  id, label: id, createdAt: 1, bpm, beatsPerMeasure: 2, beatTypes: ["strong", "normal"], beatSubdivisions: {},
  barRepeats: {}, barLoopMode: "once", subdivisionPattern: [], mode: "bar", ...extra,
}) as unknown as PracticeEntry;
const ref = <T,>(current: T) => ({ current });

type FakeOutput = { uri: string; startedAt: number | null; released: boolean; outputDelay?: "usual" | "aligned" };

function setup(queue: PracticeEntry[]) {
  const outputs: FakeOutput[] = [];
  const rendered = (uri: string) => {
    const output = {
      uri, startedAt: null as number | null, released: false, outputDelay: "usual" as "usual" | "aligned",
      player: { isLoaded: true }, stop: jest.fn(), release: () => { output.released = true; },
      playAndConfirm: async () => { output.startedAt = performance.now(); return true; },
    };
    outputs.push(output);
    return output;
  };
  const outputOwner = createAudioOutputOwner({ adapter: { rendered } as never });
  const engine = new MetronomeEngine();
  const volume = ref(0.5);
  const params = {
    engineRef: ref(engine), outputOwner, queue, playMode: "loop", isPlaying: true, queueRef: ref(queue), modeRef: ref("loop"),
    indexRef: ref(0), isPlayingRef: ref(true), shuffledRef: ref([]), shuffledPosRef: ref(0), skipLockedOnlyRef: ref(false),
    canUseStaffNotebookRef: ref(true), denominatorRef: ref(4), soundSetRef: ref("classic"), sampleVolumeRef: ref(1),
    customSoundSetsRef: ref({}), layerSoundSetsRef: ref({}), barModeRef: ref(false), barMetronomeChannelRef: ref("both"),
    getClickPCMs: jest.fn(async () => ({})), getLayerClickPCMsForSchedule: jest.fn(async () => new Map()),
    getSamplePCMs: jest.fn(async () => new Map()), allowsMetronome: () => true,
    captureAudioToneSnapshot: () => createAudioToneSnapshot({ volume: volume.current, defaultSoundSet: "classic" }),
  } as unknown as NoteQueueHandoffParams;
  const handoff = renderHook((props: NoteQueueHandoffParams) => useNoteQueueHandoff(props), { initialProps: params });
  const failures = jest.fn();
  const control = renderHook(() => usePlaybackControl({
    ...params, isPlayingRef: params.isPlayingRef, isPreparingRef: ref(false), preparingCancelledRef: ref(false),
    clearAudioWatchdogRef: ref(jest.fn()), armAudioWatchdogRef: ref(jest.fn()), clearSamplePlayStates: jest.fn(),
    audioRenderLifecycle: { cancel: jest.fn() }, invalidateAudioStartupProbe: jest.fn(), setActiveAudioToneSnapshot: jest.fn(), flushPlaybackVisuals: jest.fn(),
    getPlaybackContext: () => ({ bpm: 120, modeLabel: "Note", activityMode: "note", bpmSource: "note" }),
    showPlayingNotification: jest.fn(), languageRef: ref("en"), practiceSessionRef: ref(null), practiceStartRef: ref(null),
    loggingEnabled: false, capturePlaybackError: failures, stopPlaybackAudio: jest.fn(), setIsPreparing: jest.fn(), setIsPlaying: jest.fn(),
    notifyVoicePlayState: jest.fn(), resetPlaybackVisuals: jest.fn(), showPlaybackStartFailure: jest.fn(),
  } as never));

  /** What the screen does at the end of an item. */
  const changes: { at: number; index: number; seamless: boolean }[] = [];
  engine.setOnMeasureComplete(() => {
    const at = performance.now();
    const next = handoff.result.current.take();
    if (!next) { changes.push({ at, index: -1, seamless: false }); return; }
    const picked = handoff.result.current.selectNext();
    params.indexRef.current = picked.nextIndex;
    applyEntryToEngine(engine, params.queueRef.current[picked.nextIndex], 4);
    engine.buildScheduleOnly();
    const seamless = control.result.current.continueWithHandoff(next, true);
    changes.push({ at, index: picked.nextIndex, seamless });
    if (seamless) void handoff.result.current.prepare();
  });
  const begin = async (active = rendered("first")) => {
    outputOwner.publish(active as never);
    applyEntryToEngine(engine, queue[0], 4);
    engine.buildScheduleOnly();
    engine.setPreRenderedAudio(true);
    engine.start();
    engine.requestStopAfterMeasure();
    await act(async () => { await handoff.result.current.prepare(); });
    return performance.now();
  };
  const run = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
  return { engine, outputs, outputOwner, params, handoff, volume, changes, begin, run, rendered, failures };
}

describe("note queue handoff", () => {
  const os = Platform.OS;
  beforeEach(() => {
    jest.useFakeTimers();
    mockRender.mockClear();
    (Platform as { OS: string }).OS = "android";
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    (Platform as { OS: string }).OS = os;
  });

  it("starts each item exactly when the one before ends, over several items", async () => {
    const s = setup([item("a", 120), item("b", 60), item("c", 240)]);
    const from = await s.begin();
    await s.run(4700);
    // a: 1000 ms, b: 2000 ms, c: 500 ms, then a again.
    expect(s.changes.slice(0, 4).map(c => [c.index, c.seamless])).toEqual([[1, true], [2, true], [0, true], [1, true]]);
    const starts = s.outputs.slice(1, 5).map(o => o.startedAt! - from);
    [1000, 3000, 3500, 4500].forEach((expected, i) => expect(Math.abs(starts[i] - expected)).toBeLessThanOrEqual(6));
    expect(s.failures).not.toHaveBeenCalled();
    expect(s.outputs[0].released).toBe(true);
    s.engine.stop();
  });

  it("prepares the sound again when the volume changes, and never plays the old one", async () => {
    const s = setup([item("a", 60), item("b", 60)]);
    await s.begin();
    await s.run(300);
    s.volume.current = 0.2;
    await act(async () => { await s.handoff.result.current.prepare(); });
    expect(s.outputs[1].released).toBe(true);
    s.volume.current = 0.9;
    await s.run(1900);
    expect(s.changes[0].index).toBe(-1);
    expect(s.outputs.slice(1).every(o => o.startedAt === null && o.released)).toBe(true);
  });

  it("follows a queue edited during playback", async () => {
    const s = setup([item("a", 60), item("b", 60), item("c", 30)]);
    await s.begin();
    const queue = [s.params.queueRef.current[0], s.params.queueRef.current[2]];
    s.params.queueRef.current = queue;
    s.handoff.rerender({ ...s.params, queue });
    await s.run(2100);
    expect(s.changes[0]).toMatchObject({ index: 1, seamless: true });
    expect(mockRender.mock.calls[1][0].measureDurationMs).toBe(4000);
    s.engine.stop();
  });

  it("discards the prepared item when playback stops", async () => {
    const s = setup([item("a", 60), item("b", 60)]);
    await s.begin();
    s.params.isPlayingRef.current = false;
    s.engine.stop();
    s.handoff.rerender({ ...s.params, isPlaying: false });
    await s.run(3000);
    expect(s.outputs[1]).toMatchObject({ released: true, startedAt: null });
    expect(s.outputOwner.snapshot().handoff).toBeNull();
  });

  it("draws a new random round once and plays what was prepared", async () => {
    const s = setup([item("a", 120), item("b", 60), item("c", 30)]);
    s.params.modeRef.current = "random";
    s.params.shuffledRef.current = [1, 2, 0];
    s.params.shuffledPosRef.current = 2;
    await s.begin();
    const first = s.handoff.result.current.selectNext();
    for (let i = 0; i < 20; i++) expect(s.handoff.result.current.selectNext()).toBe(first);
    expect(mockRender.mock.calls[0][0].measureDurationMs).toBe(first.nextIndex === 1 ? 2000 : 4000);
  });

  it("starts early by the phone's delay when the running item was heard exactly on time", async () => {
    jest.spyOn(outputDelay, "getRemembered").mockReturnValue(110);
    const s = setup([item("a", 60), item("b", 60)]);
    const from = await s.begin(Object.assign(s.rendered("first"), { outputDelay: "aligned" as const }));
    await s.run(2100);
    expect(Math.abs(s.outputs[1].startedAt! - from - 1890)).toBeLessThanOrEqual(6);
    expect(s.outputs[1].outputDelay).toBe("aligned");
    expect(Math.abs(s.engine.getMeasureStartTime() - from - 2000)).toBeLessThanOrEqual(6);
    s.engine.stop();
  });

  it("leaves notebooks, videos and random bars to the ordinary start", () => {
    expect(canHandOver(item("a", 60))).toBe(true);
    expect(canHandOver(item("a", 60, { blockPlayMode: "random" }))).toBe(false);
    expect(canHandOver(undefined)).toBe(false);
  });
});
