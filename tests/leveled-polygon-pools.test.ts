/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { Platform } from "react-native";
import { useLeveledPolygonPools } from "@/hooks/useLeveledPolygonPools";
import { applyAudioToneSnapshot, createAudioToneSnapshot } from "@/lib/audio-tone-snapshot";
import { limitLinkedPCM } from "@/lib/metronome-tone-dsp";
import { levelSoundFilePCM } from "@/lib/metronome-volume";

const mockSave = jest.fn(async (_pcm: Float32Array, name: string) => `file:///cache/${name}`);
const mockRelease = jest.fn();
jest.mock("@/lib/audio-renderer", () => ({
  getRenderSampleRate: () => 44_100,
  saveRenderedWav: (pcm: Float32Array, name: string) => mockSave(pcm, name),
  releaseRenderedWav: (uri: string) => mockRelease(uri),
}));
jest.mock("@/lib/pcm-loader", () => ({ loadPCM: jest.fn(async () => Float32Array.from({ length: 700 }, (_, i) => 0.9 * Math.sin(i / 4) * Math.exp(-i / 200))) }));
jest.mock("@/lib/pcm-cache", () => ({ getDecodedPCM: (_key: string, load: (s?: AbortSignal) => unknown) => load() }));
jest.mock("@/lib/metronome-engine", () => ({
  soundSets: { classic: { strong: 1, high: 2, low: 3 }, sine: { strong: 4, high: 5, low: 6 } },
}));

const makePool = () => Object.fromEntries(["strong", "high", "low"].flatMap(role =>
  ["A", "B", "C", "D"].map(slot => [`${role}${slot}`, { replace: jest.fn(), pause: jest.fn() }])));
const lastSource = (player: any) => player.replace.mock.calls.at(-1)?.[0];

const originalOS = Platform.OS;
beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); (Platform as any).OS = "android"; });
afterEach(() => { jest.useRealTimers(); (Platform as any).OS = originalOS; });

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(500); });
const setup = (volume: number) => {
  const pools = { classic: makePool(), sine: makePool() } as any;
  const poolsRef = { current: pools };
  const view = renderHook(
    (props: { enabled: boolean; playing: boolean; volume: number; layers: { soundSet: string }[] }) =>
      useLeveledPolygonPools(props.enabled, props.volume, props.layers, poolsRef as any, props.playing),
    { initialProps: { enabled: true, playing: false, volume, layers: [{ soundSet: "classic" }] } },
  );
  return { pools, ...view };
};

test("makes its files once for every volume up to 100%", async () => {
  const { pools, rerender } = setup(0.3);
  await settle();
  expect(lastSource(pools.classic.strongA).uri).toMatch(/^file:/);
  rerender({ enabled: true, playing: false, volume: 1, layers: [{ soundSet: "classic" }] });
  await settle();
  expect(mockSave).toHaveBeenCalledTimes(3);
});

test("leaves the bundled files alone on the web", async () => {
  (Platform as any).OS = "web";
  const web = setup(2);
  await settle();
  expect(web.pools.classic.strongA.replace).not.toHaveBeenCalled();
});

test("switches every player to the leveled files, and back when polygon mode closes", async () => {
  const { pools, rerender } = setup(2);
  await settle();
  for (const player of Object.values(pools.classic)) expect(lastSource(player).uri).toMatch(/^file:/);
  expect(pools.sine.strongA.replace).not.toHaveBeenCalled();
  expect(mockSave).toHaveBeenCalledTimes(3);

  rerender({ enabled: false, playing: false, volume: 2, layers: [{ soundSet: "classic" }] });
  expect(lastSource(pools.classic.strongD)).toBe(1);
  expect(lastSource(pools.classic.highA)).toBe(2);
  expect(lastSource(pools.classic.lowB)).toBe(3);
  expect(mockRelease).toHaveBeenCalledTimes(3);
});

test("boosts a pool that was released and remade while idle once playback starts", async () => {
  const { pools, rerender } = setup(2);
  await settle();
  const remade = pools.classic = makePool() as any;
  rerender({ enabled: true, playing: true, volume: 2, layers: [{ soundSet: "classic" }] });
  await settle();
  expect(lastSource(remade.strongA).uri).toMatch(/^file:/);
  expect(mockRelease).toHaveBeenCalledTimes(3);
});

test("follows added layers and volume changes without leaving files behind", async () => {
  const { rerender, pools, unmount } = setup(1.5);
  await settle();
  const layers = [{ soundSet: "classic" }, { soundSet: "sine" }];
  rerender({ enabled: true, playing: false, volume: 1.5, layers });
  await settle();
  expect(mockSave).toHaveBeenCalledTimes(6);
  expect(lastSource(pools.sine.lowA).uri).toMatch(/^file:/);

  for (const volume of [1.6, 1.7, 1.8]) rerender({ enabled: true, playing: false, volume, layers });
  await settle();
  expect(mockSave).toHaveBeenCalledTimes(12);
  unmount();
  expect(mockRelease).toHaveBeenCalledTimes(12);
  expect(lastSource(pools.sine.strongA)).toBe(4);
});

test.each([0.5, 1, 1.5, 2])("a leveled file matches what the other modes play at volume %s", volume => {
  const pcm = Float32Array.from({ length: 700 }, (_, i) => 0.9 * Math.sin(i / 4) * Math.exp(-i / 200));
  const energy = (x: Float32Array) => 10 * Math.log10(x.reduce((sum, v) => sum + v * v, 0));
  const snapshot = createAudioToneSnapshot({ volume, defaultSoundSet: "classic" });
  const other = limitLinkedPCM(
    (applyAudioToneSnapshot(pcm, snapshot) as Float32Array).map(v => v * snapshot.renderGain), snapshot.ceiling,
  ) as Float32Array;
  const leveled = levelSoundFilePCM(pcm, Math.max(0, volume - 1), 44_100);
  expect(Math.abs(energy(leveled) - energy(other))).toBeLessThan(0.7);
  expect(energy(leveled)).toBeGreaterThan(energy(pcm) + 2);
  expect(Math.max(...leveled.map(Math.abs))).toBeLessThanOrEqual(0.98);
});
