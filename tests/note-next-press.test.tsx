/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";

import { NOTE_NEXT_HOLD_MS, noteNextAction, useNoteNextPress } from "@/hooks/useNoteNextPress";

describe("note next press", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  function setup() {
    const epoch = { current: 1 };
    const run = jest.fn();
    const view = renderHook(() => useNoteNextPress(epoch, run));
    return { epoch, run, view };
  }

  it("swaps which press length skips immediately", () => {
    expect([noteNextAction(false, false), noteNextAction(true, false)]).toEqual(["schedule", "immediate"]);
    expect([noteNextAction(false, true), noteNextAction(true, true)]).toEqual(["immediate", "schedule"]);
  });

  it("runs one short or long action for a key, matching the touch button", () => {
    const { run, view } = setup();
    act(() => view.result.current.onKey("down"));
    expect(view.result.current.holdId).not.toBeNull();
    act(() => { jest.advanceTimersByTime(NOTE_NEXT_HOLD_MS - 1); view.result.current.onKey("up"); });
    expect(run.mock.calls).toEqual([[false]]);

    act(() => view.result.current.onKey("down"));
    act(() => { jest.advanceTimersByTime(NOTE_NEXT_HOLD_MS); });
    act(() => view.result.current.onKey("up"));
    expect(run.mock.calls).toEqual([[false], [true]]);
    expect(view.result.current.holdId).toBeNull();
  });

  it("drops cancelled presses and presses whose entry already advanced", () => {
    const { epoch, run, view } = setup();
    act(() => view.result.current.onKey("down"));
    act(() => { view.result.current.onKey("cancel"); jest.advanceTimersByTime(NOTE_NEXT_HOLD_MS); });
    act(() => view.result.current.onKey("down"));
    act(() => { epoch.current = 2; jest.advanceTimersByTime(NOTE_NEXT_HOLD_MS); });
    act(() => view.result.current.buttonProps.onPressIn());
    act(() => { epoch.current = 3; view.result.current.buttonProps.onPress(); });
    expect(run).not.toHaveBeenCalled();
    // Assistive activation without press-in still works.
    act(() => view.result.current.buttonProps.onPress());
    expect(run.mock.calls).toEqual([[false]]);
  });
});
