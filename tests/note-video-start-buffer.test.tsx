/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useNoteVideoPlayback } from "@/hooks/useNoteVideoPlayback";

jest.mock("react-native", () => ({
  ...jest.requireActual("react-native"),
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));

test("queue playback waits for a small initial buffer while click sounds prepare", () => {
  jest.useFakeTimers();
  const hook = renderHook(() => useNoteVideoPlayback());
  const driver = { play: jest.fn(), pause: jest.fn(), seek: jest.fn() };
  const request = {
    video: {
      source: { kind: "youtube" as const, videoId: "abcdefghijk" },
      startSeconds: 0,
      firstBeatSeconds: 1,
      countInMeasures: 0,
      offsetMs: 0,
    },
    waitForOutput: true,
    ticks: [],
    durationMs: 2000,
    beats: 2,
    beatMs: 500,
    repeat: false,
    fire: jest.fn(),
    cue: jest.fn(),
    silence: jest.fn(),
    done: jest.fn(),
  };

  let key = 0;
  act(() => { key = hook.result.current.begin(request); });
  act(() => {
    hook.result.current.onDriver(key, driver);
    hook.result.current.onReading(key, {
      phase: "ready", seconds: 0, duration: 10, rate: 1, bufferedAheadSeconds: 0.2,
    });
  });
  expect(driver.play).not.toHaveBeenCalled();

  act(() => hook.result.current.releaseOutput(key));
  expect(hook.result.current.session?.preparingBuffer).toBe(true);
  expect(driver.play).not.toHaveBeenCalled();

  act(() => {
    hook.result.current.onReading(key, {
      phase: "ready", seconds: 0, duration: 10, rate: 1, bufferedAheadSeconds: 1,
    });
  });
  expect(driver.play).toHaveBeenCalledTimes(1);
  expect(hook.result.current.session?.preparingBuffer).toBe(false);

  act(() => hook.result.current.stop());
  hook.unmount();
  jest.useRealTimers();
});
