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

type Options = { beats: number; delay?: number; setup?: (e: MetronomeEngine) => void; edit?: (p: ReturnType<typeof usePolygonMode>) => void; ms: number };

/** The real engine drives the real polygon; every time is in ms since playback began. */
function play({ beats, delay = 0, setup, edit, ms }: Options) {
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
    beatsPerMeasure: beats, allPlayersRef: { current: {} }, getClickPCMs: async () => ({}),
    captureAudioToneSnapshot: () => ({ volume: 1, defaultSoundSet: "classic", tones: {}, defaultTone: { position: { x: 0, y: 0 } }, realtimeGain: 1, outputGain: 1 }),
    recordAudioActivity: () => true, outputOwner: {},
    presentPulse: (type: never, show: () => void) => engine.presentPulse(type, delay, show),
  };
  const hook = renderHook(({ isPlaying }) => usePolygonMode({ ...fixed, isPlaying } as never), { initialProps: { isPlaying: false } });
  if (edit) act(() => edit(hook.result.current));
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

test.each([
  ["a square in a one-beat bar", 1, [0, 125, 250, 375, 500, 625, 750, 875]],
  ["a square in a four-beat bar", 4, [0, 500]],
])("%s vibrates and draws on each vertex", (_name, beats, times) => {
  const run = play({ beats: beats as number, ms: 980 });
  near(run.heard, times as number[]);
  near(run.felt, times as number[]);
  near(run.drawn, times as number[]);
});

test("vibration and drawing wait until the sound is heard", () => {
  const run = play({ beats: 2, delay: 110, ms: 980 });
  near(run.heard, [110, 360, 610, 860]);
  near(run.felt, [110, 360, 610, 860]);
  near(run.drawn, [110, 360, 610, 860]);
});

test("the vibration offset moves only the vibration", () => {
  const run = play({ beats: 2, delay: 110, ms: 980, setup: e => e.setHapticOffsetMs(-40) });
  near(run.felt, [70, 320, 570, 820]);
  near(run.drawn, [110, 360, 610, 860]);
});

test("a silent vertex does not vibrate, and accents-only leaves plain vertices out", () => {
  const types = (list: string[]) => (p: ReturnType<typeof usePolygonMode>) =>
    p.handleUpdateLayer(p.layers[0].id, { beatTypes: list as never });
  near(play({ beats: 2, ms: 980, edit: types(["strong", "mute", "normal", "accent"]) }).felt, [0, 500, 750]);
  near(play({ beats: 2, ms: 980, edit: types(["strong", "mute", "normal", "accent"]), setup: e => e.setHapticMode("accent") }).felt, [0, 750]);
  expect(play({ beats: 2, ms: 980, setup: e => e.setHapticMode("off") }).felt).toEqual([]);
});

test("vertices of two layers that meet make one vibration with the stronger feel", () => {
  const run = play({ beats: 2, ms: 980, edit: (p) => {
    p.handleUpdateLayer(p.layers[0].id, { beatTypes: ["normal", "normal", "normal", "normal"] });
    p.handleAddLayer();
  } });
  const separate = new Set(run.heard.map(t => Math.round(t / 20)));
  expect(run.felt).toHaveLength(separate.size);
  expect(run.heard.length).toBeGreaterThan(run.felt.length);
  expect(run.styles[0]).toBe("heavy");
});
