/** @jest-environment jsdom */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook } from "@testing-library/react";
import { usePolygonMode } from "@/hooks/usePolygonMode";
import { ALL_KEYS } from "@/lib/backup/shared";
import { validateProfileBackupData } from "@/lib/backup/profile-validation";
import { POLYGON_LAYERS_KEY, readPolygonSetup } from "@/lib/polygon-layer-storage";

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
async function open() {
  // The app hands over the same functions on every render.
  const params = {
    enabled: false, isPlaying: false, isPreparing: false, engineBeatCallbackRef: { current: null },
    bpm: 120, getClockBpm: () => 120, allPlayersRef: { current: {} },
    getClickPCMs: async () => ({}),
    captureAudioToneSnapshot: () => ({ volume: 1, defaultSoundSet: "classic", tones: {}, defaultTone: { position: { x: 0, y: 0 } }, realtimeGain: 1, outputGain: 1 }),
    recordAudioActivity: () => true, outputOwner: {}, presentPulse: (_type: unknown, show: () => void) => show(),
  } as never;
  const hook = renderHook(() => usePolygonMode(params));
  await settle();
  return hook;
}

beforeEach(async () => { await AsyncStorage.clear(); });

test("polygon layers and speed are still there after the app restarts", async () => {
  const first = await open();
  act(() => first.result.current.handleAddLayer());
  const added = first.result.current.layers[1].id;
  act(() => first.result.current.handleUpdateLayer(added, { sides: 5, volume: 0.4, soundSet: "woodblock" }));
  act(() => first.result.current.handleSetOffset(added, 2, 0.25));
  act(() => first.result.current.handleVertexBeatTypeCycle(added, 3));
  act(() => first.result.current.setPlaybackRate(2));
  const saved = first.result.current.layers;
  first.unmount();
  await settle();

  const second = await open();
  expect(second.result.current.layers).toEqual(saved);
  expect(second.result.current.playbackRate).toBe(2);
});

test("shapes saved before the shape set the meter come back unchanged, first shape first", async () => {
  const layer = (id: string, sides: number) => ({ id, sides, color: "#FF6B6B", soundSet: "classic", role: "high", volume: 1, offsets: Array(sides).fill(0.1), beatTypes: Array(sides).fill("accent") });
  const layers = [layer("a", 4), layer("b", 3), layer("c", 3)];
  await AsyncStorage.setItem(POLYGON_LAYERS_KEY, JSON.stringify({ version: 1, layers, playbackRate: 0.5 }));
  const hook = await open();
  expect(hook.result.current.layers).toEqual(layers);
  expect(hook.result.current.playbackRate).toBe(0.5);
});

test("opening the app does not touch storage, and broken data leaves the default polygon", async () => {
  const write = jest.spyOn(AsyncStorage, "setItem");
  (await open()).unmount();
  await settle();
  expect(write).not.toHaveBeenCalled();
  write.mockRestore();
  await AsyncStorage.setItem(POLYGON_LAYERS_KEY, '{"version":1,"layers":[{"id":"x","sides":900}],"playbackRate":1}');
  const hook = await open();
  expect(hook.result.current.layers).toHaveLength(1);
  expect(hook.result.current.layers[0].sides).toBe(4);
});

test("a layer whose recorded sound is gone comes back with the default sound", () => {
  const layer = { id: "a", sides: 3, color: "#FF6B6B", soundSet: "custom-a", role: "low", volume: 1, offsets: [null, 0.9], beatTypes: ["mute"] };
  const [restored] = readPolygonSetup({ version: 1, layers: [layer], playbackRate: 1 }).layers;
  expect(restored).toMatchObject({ soundSet: "classic", offsets: [0, 0.5], beatTypes: ["mute"] });
});

test("backups carry the polygon and refuse a broken one", () => {
  expect(ALL_KEYS).toContain(POLYGON_LAYERS_KEY);
  expect(() => validateProfileBackupData({ [POLYGON_LAYERS_KEY]: '{"version":1,"layers":[{}],"playbackRate":1}' })).toThrow();
  expect(() => validateProfileBackupData({ [POLYGON_LAYERS_KEY]: '{"version":1,"layers":[],"playbackRate":2}' })).not.toThrow();
});
