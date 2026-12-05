/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useNotebookNoteHold } from "../hooks/useNotebookNoteHold";
const stamp = { id: "n", glyph: "quarter", x: 195, y: 102, size: 26 };
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
test("a tap or pre-hold move never opens and cancellation clears delayed work", () => {
  const commit = jest.fn(), hook = renderHook(() => useNotebookNoteHold(commit));
  act(() => hook.result.current.begin(stamp, { x: 195, y: 220 }, 390, 650, 1, jest.fn()));
  act(() => hook.result.current.moveOrEnd({ x: 195, y: 220 }, true));
  act(() => jest.advanceTimersByTime(500));
  expect(hook.result.current.state).toBeNull();
  act(() => hook.result.current.begin(stamp, { x: 195, y: 220 }, 390, 650, 1, jest.fn()));
  act(() => hook.result.current.moveOrEnd({ x: 204, y: 220 }, false));
  act(() => jest.advanceTimersByTime(500));
  expect(hook.result.current.state).toBeNull();
  act(() => hook.result.current.begin(stamp, { x: 195, y: 220 }, 390, 650, 1, jest.fn()));
  hook.unmount();
  act(() => jest.advanceTimersByTime(500));
  expect(commit).not.toHaveBeenCalled();
});
test("continuous drag commits only once and cancellation never commits", () => {
  const commit = jest.fn(), held = jest.fn(), hook = renderHook(() => useNotebookNoteHold(commit));
  const begin = () => {
    act(() => hook.result.current.begin(stamp, { x: 195, y: 220 }, 390, 650, 1, held));
    act(() => jest.advanceTimersByTime(470));
  };
  begin();
  const right = hook.result.current.state!.layout.right;
  const entry = { x: right.x + right.width / 2, y: right.y + right.height / 2 };
  act(() => hook.result.current.moveOrEnd(entry, false));
  const choice = hook.result.current.state!.layout.tremolo[2];
  const point = { x: choice.x + choice.width / 2, y: choice.y + choice.height / 2 };
  act(() => hook.result.current.moveOrEnd(point, true));
  act(() => hook.result.current.moveOrEnd(point, true));
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenCalledWith({ id: stamp.id, patch: { tremolo: 2 } });
  begin();
  act(() => hook.result.current.moveOrEnd(entry, false));
  act(() => hook.result.current.cancel());
  act(() => hook.result.current.moveOrEnd(point, true));
  expect(commit).toHaveBeenCalledTimes(1);
});
