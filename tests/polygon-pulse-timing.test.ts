/** @jest-environment jsdom */
const mockImpact = jest.fn();
jest.mock("expo-haptics", () => ({
  impactAsync: (style: string) => { mockImpact(style); return Promise.resolve(); },
  ImpactFeedbackStyle: { Heavy: "heavy", Light: "light", Soft: "soft" },
}));
const mockSound = jest.fn();
jest.mock("@/lib/audio-output-owner", () => ({ playPolygonAudioOutput: () => () => { mockSound(); return true; } }));
jest.mock("@/hooks/useLeveledPolygonPools", () => ({ useLeveledPolygonPools: () => {} }));

import { act, renderHook } from "@testing-library/react";
import { Platform } from "react-native";
import { usePolygonMode } from "@/hooks/usePolygonMode";
import { MetronomeEngine } from "@/lib/metronome-engine";

const originalOS = Platform.OS;
beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); (Platform as any).OS = "android"; });
afterEach(() => { jest.useRealTimers(); (Platform as any).OS = originalOS; });

type Options = { beats: number; delay?: number; setup?: (e: MetronomeEngine) => void; edit?: (p: ReturnType<typeof usePolygonMode>) => void; late?: (p: ReturnType<typeof usePolygonMode>) => void; ms: number };

/** The real engine drives the real polygon; every time is in ms since playback began. */
function play({ beats, delay = 0, setup, edit, late, ms }: Options) {
  const engine = new MetronomeEngine();
  engine.setBpm(120);
  engine.setBeatsPerMeasure(beats);
  engine.setBeatTypes(Array(beats).fill("normal"));
  engine.setBaseClickMuted(true);
  setup?.(engine);
  const pulse: { current: (() => void) | null } = { current: null };
  engine.setOnBeat(() => pulse.current?.());
  const fixed = {
    enabled: true, isPreparing: false, engineBeatCallbackRef: pulse, bpm: 120, getClockBpm: () => 120,
    allPlayersRef: { current: {} }, getClickPCMs: async () => ({}),
    captureAudioToneSnapshot: () => ({ volume: 1, defaultSoundSet: "classic", tones: {}, defaultTone: { position: { x: 0, y: 0 } }, realtimeGain: 1, outputGain: 1 }),
    recordAudioActivity: () => true, outputOwner: {},
    presentPulse: (type: never, show: () => void) => engine.presentPulse(type, delay, show),
  };
  const hook = renderHook(({ isPlaying }) => usePolygonMode({ ...fixed, isPlaying } as never), { initialProps: { isPlaying: false } });
  if (edit) act(() => edit(hook.result.current));
  if (late) act(() => late(hook.result.current));
  hook.rerender({ isPlaying: true });
  const t0 = performance.now();
  const at = () => performance.now() - t0;
  const felt: number[] = [], styles: string[] = [], heard: number[] = [], drawn: number[] = [];
  mockImpact.mockImplementation((style: string) => { felt.push(at()); styles.push(style); });
  mockSound.mockImplementation(() => { heard.push(at() + delay); });
  let shown = JSON.stringify(hook.result.current.activeVertices);
  act(() => engine.start());
  for (let i = 0; i < ms; i++) {
    act(() => { jest.advanceTimersByTime(1); });
    const next = JSON.stringify(hook.result.current.activeVertices);
    if (next !== shown) { shown = next; drawn.push(at()); }
  }
  engine.stop();
  hook.unmount();
  return { felt, styles, heard, drawn };
}

function near(actual: number[], expected: number[]) {
  expect(actual.map(Math.round)).toHaveLength(expected.length);
  actual.forEach((value, i) => expect(Math.abs(value - expected[i])).toBeLessThanOrEqual(5));
}

const sides = (count: number) => (p: ReturnType<typeof usePolygonMode>) => p.handleUpdateLayer(p.layers[0].id, { sides: count });

test.each([
  ["a triangle", 3], ["a square", 4], ["a pentagon", 5],
])("%s sounds, vibrates and draws one vertex per beat, whatever meter beat mode has", (_name, count) => {
  for (const beats of [1, 13]) {
    const run = play({ beats, ms: 2800, edit: sides(count as number) });
    const times = [0, 500, 1000, 1500, 2000, 2500];
    near(run.heard, times);
    near(run.felt, times);
    near(run.drawn, times);
  }
});

test("vibration and drawing wait until the sound is heard", () => {
  const run = play({ beats: 2, delay: 110, ms: 1980 });
  near(run.heard, [110, 610, 1110, 1610]);
  near(run.felt, [110, 610, 1110, 1610]);
  near(run.drawn, [110, 610, 1110, 1610]);
});

test("the vibration offset moves only the vibration", () => {
  const run = play({ beats: 2, delay: 110, ms: 1980, setup: e => e.setHapticOffsetMs(-40) });
  near(run.felt, [70, 570, 1070, 1570]);
  near(run.drawn, [110, 610, 1110, 1610]);
});

test("a silent vertex does not vibrate, and accents-only leaves plain vertices out", () => {
  const types = (list: string[]) => (p: ReturnType<typeof usePolygonMode>) =>
    p.handleUpdateLayer(p.layers[0].id, { beatTypes: list as never });
  near(play({ beats: 2, ms: 1980, edit: types(["strong", "mute", "normal", "accent"]) }).felt, [0, 1000, 1500]);
  near(play({ beats: 2, ms: 1980, edit: types(["strong", "mute", "normal", "accent"]), setup: e => e.setHapticMode("accent") }).felt, [0, 1500]);
  expect(play({ beats: 2, ms: 1980, setup: e => e.setHapticMode("off") }).felt).toEqual([]);
});

test("vertices of two layers that meet make one vibration with the stronger feel", () => {
  const run = play({ beats: 2, ms: 1980, edit: (p) => {
    p.handleUpdateLayer(p.layers[0].id, { beatTypes: ["normal", "normal", "normal", "normal"] });
    p.handleAddLayer();
  } });
  const separate = new Set(run.heard.map(t => Math.round(t / 20)));
  expect(run.felt).toHaveLength(separate.size);
  expect(run.heard.length).toBeGreaterThan(run.felt.length);
  expect(run.styles[0]).toBe("heavy");
});

test.each([
  [4, 3, 2000], [3, 4, 1500],
])("shapes with %i and %i sides share one bar whose length comes from the first", (first, second, barMs) => {
  const run = play({ beats: 1, ms: barMs - 20, edit: (p) => {
    p.handleUpdateLayer(p.layers[0].id, { sides: first });
    p.handleAddLayer();
  }, late: (p) => p.handleUpdateLayer(p.layers[1].id, { sides: second }) });
  const grid = (count: number) => Array.from({ length: count }, (_, i) => i * barMs / count);
  near(run.heard, [...grid(first), ...grid(second)].sort((a, b) => a - b));
  near(run.felt, [...new Set([...grid(first), ...grid(second)])].sort((a, b) => a - b));
});
