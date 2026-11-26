/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useNoteVideoPlayback } from "@/hooks/useNoteVideoPlayback";
jest.mock("react-native", () => ({ ...jest.requireActual("react-native"),
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) } }));
const video = { source: { kind: "youtube" as const, videoId: "abcdefghijk" }, startSeconds: 0, firstBeatSeconds: 1,
  countInMeasures: 0, offsetMs: 0, metronomeVolume: 0.25 };
it("applies saved click balance only inside the owning video dispatch", () => {
  jest.useFakeTimers();
  const hook = renderHook(() => useNoteVideoPlayback());
  const request = { video, ticks: [], durationMs: 1000, beats: 2, beatMs: 500, repeat: false,
    fire: jest.fn(), cue: jest.fn(), silence: jest.fn(), done: jest.fn() };
  act(() => { hook.result.current.begin(request); });
  expect(hook.result.current.getClickGain()).toBe(1);
  hook.result.current.dispatch(() => expect(hook.result.current.getClickGain()).toBe(0.25));
  expect(hook.result.current.getClickGain()).toBe(1);
  act(() => hook.result.current.stop());
  hook.result.current.dispatch(() => expect(hook.result.current.getClickGain()).toBe(1));
  const { metronomeVolume: _, ...legacy } = video;
  act(() => { hook.result.current.begin({ ...request, video: legacy }); });
  hook.result.current.dispatch(() => expect(hook.result.current.getClickGain()).toBe(1));
  hook.unmount();
  jest.useRealTimers();
});
