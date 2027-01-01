/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { Platform } from "react-native";
import { useMediaSetupPreview } from "@/hooks/useMediaSetupPreview";
import type { PracticeEntry } from "@/lib/storage";
import type { NoteVideoAttachment } from "@/lib/note-video";
jest.mock("react-native", () => ({ ...jest.requireActual("react-native"),
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) } }));
const mockBegin = jest.fn((_request: any) => 9), mockStop = jest.fn(), mockOnDriver = jest.fn(), mockOnReading = jest.fn();
jest.mock("@/hooks/useNoteVideoPlayback", () => ({
  useNoteVideoPlayback: () => ({ begin: mockBegin, stop: mockStop, onDriver: mockOnDriver, onReading: mockOnReading, session: null }),
}));
jest.mock("@/lib/storage", () => ({ loadCustomSoundSets: jest.fn(async () => ({})) }));
jest.mock("@/lib/audio-renderer", () => ({
  getWebAudioContext: jest.fn(), loadAssetPCM: jest.fn(async () => new Float32Array(80)),
}));
import { getWebAudioContext, loadAssetPCM } from "@/lib/audio-renderer";
const entry = { id: "entry", bpm: 96, beatsPerMeasure: 2, beatTypes: ["strong", "normal"], beatSubdivisions: {},
  barRepeats: {}, subdivisionPattern: [], barLoopMode: "once", createdAt: 0, label: "Take" } as PracticeEntry;
const video: NoteVideoAttachment = { source: { kind: "youtube", videoId: "abcdefghijk" }, startSeconds: 42,
  firstBeatSeconds: 44, countInMeasures: 2, offsetMs: 0 };
it("previews the real entry schedule with independent gain and stops all owned output", async () => {
  const old = Platform.OS; Object.defineProperty(Platform, "OS", { configurable: true, value: "web" });
  const volumes: { gain: { value: number } }[] = [], voices: { stop: jest.Mock }[] = [];
  (getWebAudioContext as jest.Mock).mockReturnValue({
    resume: jest.fn(async () => {}), destination: {},
    createBuffer: () => ({ getChannelData: () => new Float32Array(80) }),
    createGain: () => { const gain = { gain: { value: -1 }, connect: jest.fn(), disconnect: jest.fn() }; volumes.push(gain); return gain; },
    createBufferSource: () => { const source = { start: jest.fn(), stop: jest.fn(), connect: jest.fn(), disconnect: jest.fn() }; voices.push(source); return source; },
  });
  const hook = renderHook(({ balance }) => useMediaSetupPreview(entry, "classic", 4, 0.8, balance), { initialProps: { balance: 0.25 } });
  await act(async () => { await hook.result.current.start(video); });
  const request = mockBegin.mock.calls[0]?.[0] as any;
  expect(request.video).toBe(video);
  expect(request.beatMs).toBe(625);
  expect(request.ticks).toHaveLength(2);
  act(() => request.fire(request.ticks[0]));
  expect(volumes.at(-1)?.gain.value).toBeCloseTo(0.2);
  hook.rerender({ balance: 0.5 });
  act(() => request.fire(request.ticks[1]));
  expect(volumes.at(-1)?.gain.value).toBeCloseTo(0.4);
  act(() => hook.result.current.stop());
  expect(voices.every(v => v.stop.mock.calls.length > 0)).toBe(true);
  const count = voices.length;
  act(() => request.fire(request.ticks[0]));
  expect(voices).toHaveLength(count);
  hook.unmount();
  Object.defineProperty(Platform, "OS", { configurable: true, value: old });
});
it("prepares the click sounds only once across previews, and again after a failure", async () => {
  const old = Platform.OS; Object.defineProperty(Platform, "OS", { configurable: true, value: "web" });
  const load = loadAssetPCM as jest.Mock;
  load.mockClear().mockRejectedValueOnce(new Error("offline"));
  const hook = renderHook(() => useMediaSetupPreview(entry, "classic", 4, 1, 1));
  await act(async () => { await hook.result.current.start(video); });
  expect(hook.result.current.failed).toBe(true);
  expect(load).toHaveBeenCalledTimes(3);
  const before = mockBegin.mock.calls.length;
  for (let i = 0; i < 3; i++) {
    await act(async () => { await hook.result.current.start(video); });
    act(() => hook.result.current.stop());
  }
  expect(mockBegin).toHaveBeenCalledTimes(before + 3);
  expect(load).toHaveBeenCalledTimes(4);
  hook.unmount();
  Object.defineProperty(Platform, "OS", { configurable: true, value: old });
});
it("cancels audio preparation when the panel closes", async () => {
  const old = Platform.OS; Object.defineProperty(Platform, "OS", { configurable: true, value: "web" });
  const resolvers: ((pcm: Float32Array) => void)[] = [];
  (loadAssetPCM as jest.Mock).mockClear().mockImplementation(() => new Promise(done => { resolvers.push(done); }));
  const before = mockBegin.mock.calls.length;
  const hook = renderHook(() => useMediaSetupPreview(entry, "classic", 4, 1, 1));
  let pending!: Promise<void>;
  await act(async () => { pending = hook.result.current.start(video); await Promise.resolve(); await Promise.resolve(); });
  expect(resolvers).toHaveLength(3);
  hook.unmount();
  // Abort is forwarded to the decoder, so real pending loads reject on close.
  const signal = (loadAssetPCM as jest.Mock).mock.calls.at(-1)?.[1] as AbortSignal | undefined;
  expect(signal?.aborted).toBe(true);
  // The mocked decoder has no abort implementation; resolving it must not start a transport.
  await act(async () => { resolvers.forEach(resolve => resolve(new Float32Array(80))); await pending; });
  expect(mockBegin).toHaveBeenCalledTimes(before);
  Object.defineProperty(Platform, "OS", { configurable: true, value: old });
});
