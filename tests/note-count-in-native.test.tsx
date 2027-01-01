/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";

let mockClick: ((beat: number, accent: boolean, at: number) => (() => void) | null) | undefined;
jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("@/hooks/usePracticeCamera", () => ({
  usePracticeCamera: (params: { scheduleCountInClick: typeof mockClick }) => { mockClick = params.scheduleCountInClick; return {}; },
}));
jest.mock("@/lib/storage", () => ({ loadSettings: async () => ({}) }));
jest.mock("@/lib/practice-camera-web", () => ({ schedulePracticeCameraCountInClick: () => null }));

import { useMetronomePracticeCamera } from "@/hooks/useMetronomePracticeCamera";

it("the camera count-in is heard in the app, on its beats, and can be called off", () => {
  jest.useFakeTimers();
  const emitVideoCountIn = jest.fn();
  renderHook(() => useMetronomePracticeCamera({ engineRef: { current: { emitVideoCountIn } } } as any));
  const now = performance.now();
  act(() => { mockClick!(0, true, now + 150); });
  const cancel = mockClick!(1, false, now + 650);
  mockClick!(2, false, now + 1150);
  jest.advanceTimersByTime(149);
  expect(emitVideoCountIn).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(emitVideoCountIn.mock.calls).toEqual([[0]]);
  cancel!();
  jest.advanceTimersByTime(1000);
  expect(emitVideoCountIn.mock.calls).toEqual([[0], [1]]);
  jest.useRealTimers();
});
