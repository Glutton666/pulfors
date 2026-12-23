/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useNotificationBridge } from "@/hooks/useNotificationBridge";

let press: (action: string) => void;
const mockUpdate = jest.fn();
jest.mock("@/lib/notification-controls", () => ({
  addNotificationActionListener: (callback: (action: string) => void) => {
    press = callback;
    return { remove: jest.fn() };
  },
  isSparsePlaybackActive: () => false,
  updateNotificationBpm: (...args: unknown[]) => mockUpdate(...args),
}));
jest.mock("@/lib/error-tracking", () => ({ captureBreadcrumb: jest.fn() }));

afterEach(() => jest.useRealTimers());

test("BPM buttons apply without waiting for a timer; a quick second tap makes ±5", async () => {
  jest.useFakeTimers();
  let bpm = 120;
  renderHook(() => useNotificationBridge({
    engineRef: { current: null },
    languageRef: { current: "ko" },
    getPlaybackContextRef: { current: () => ({ bpm, modeLabel: "Beat" }) as never },
    setPlaybackBpmRef: { current: (next: number) => { bpm = next; } },
    stopRenderedAudio: jest.fn(),
    isPlayingRef: { current: false },
    isPreparingRef: { current: false },
    togglePlaybackRef: { current: null },
  }));

  await act(async () => press("BPM_UP"));
  expect(bpm).toBe(121);
  await act(async () => press("BPM_UP"));
  expect(bpm).toBe(125);
  expect(mockUpdate).toHaveBeenLastCalledWith(125, "Beat", false, "ko");

  jest.setSystemTime(Date.now() + 1000);
  await act(async () => press("BPM_DOWN"));
  expect(bpm).toBe(124);
});
