/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useInterruptionBridge } from "@/hooks/useInterruptionBridge";
import { getAudioLifecycleSnapshot } from "@/lib/audio-lifecycle";
import {
  _resetAudioSessionForTests, notifyInterruptionBegin, notifyInterruptionEnd, notifyOutputLost,
} from "@/lib/audio-session";

function renderBridge(options: { noteMode: boolean; video?: boolean; cameraHolds?: boolean; cameraRecords?: boolean }) {
  const engine = { running: !options.video };
  const noteIsPlayingRef = { current: options.noteMode };
  const params = {
    engineRef: { current: { getIsRunning: () => engine.running } as never },
    isPreparingRef: { current: false },
    togglePlayPauseRef: { current: jest.fn(async () => { engine.running = !engine.running; return true; }) },
    isPlaying: !options.video,
    noteModeRef: { current: options.noteMode },
    noteIsPlayingRef,
    noteIsPlaying: options.noteMode,
    noteCurrentIndexRef: { current: 2 },
    noteVideoSession: options.video ? { paused: false } : null,
    handleNoteTogglePlayRef: { current: jest.fn(() => {
      if (params.noteVideoSession) {
        params.noteVideoSession = { paused: !params.noteVideoSession.paused };
        return;
      }
      noteIsPlayingRef.current = false;
      engine.running = false;
    }) },
    noteStartPlayingEntryRef: { current: jest.fn(async () => { noteIsPlayingRef.current = true; engine.running = true; }) },
    isCameraHoldingNoteQueue: () => options.cameraHolds ?? false,
    isCameraRecordingNoteQueue: () => options.cameraRecords ?? false,
  };
  const hook = renderHook(() => useInterruptionBridge(params));
  return { params, hook, engine };
}
const call = async (run: () => void) => act(async () => { run(); });

beforeEach(() => _resetAudioSessionForTests());

test("a call pauses the note queue itself and goes on with the same item", async () => {
  const { params, hook, engine } = renderBridge({ noteMode: true });
  await call(notifyInterruptionBegin);
  expect(params.handleNoteTogglePlayRef.current).toHaveBeenCalledTimes(1);
  expect(params.togglePlayPauseRef.current).not.toHaveBeenCalled();
  expect(engine.running).toBe(false);
  hook.rerender();
  await call(notifyInterruptionEnd);
  expect(params.noteStartPlayingEntryRef.current).toHaveBeenCalledWith(2);
  expect(engine.running).toBe(true);
});

test("a note video is paused and continued where it was", async () => {
  const { params, hook } = renderBridge({ noteMode: true, video: true });
  await call(notifyInterruptionBegin);
  expect(params.noteVideoSession).toEqual({ paused: true });
  hook.rerender();
  await call(notifyInterruptionEnd);
  expect(params.noteVideoSession).toEqual({ paused: false });
  expect(params.noteStartPlayingEntryRef.current).not.toHaveBeenCalled();
});

test("beat mode uses the play button's own path, and lost earphones do not resume", async () => {
  const { params, engine } = renderBridge({ noteMode: false });
  await call(notifyInterruptionBegin);
  await call(notifyInterruptionEnd);
  expect(params.togglePlayPauseRef.current).toHaveBeenCalledTimes(2);
  await call(notifyOutputLost);
  await call(notifyInterruptionEnd);
  expect(engine.running).toBe(false);
  expect(params.togglePlayPauseRef.current).toHaveBeenCalledTimes(3);
});

test.each([true, false])("nothing starts when the user changed the mode during the call (from note mode: %s)", async (noteMode) => {
  const { params, engine } = renderBridge({ noteMode });
  await call(notifyInterruptionBegin);
  params.noteModeRef.current = !noteMode;
  params.togglePlayPauseRef.current.mockClear();
  await call(notifyInterruptionEnd);
  expect(engine.running).toBe(false);
  expect(params.togglePlayPauseRef.current).not.toHaveBeenCalled();
  expect(params.noteStartPlayingEntryRef.current).not.toHaveBeenCalled();
  expect(getAudioLifecycleSnapshot().phase).toBe("idle");
});

test("the queue stays silent after a call while its recording waits for the user", async () => {
  const options = { noteMode: true, cameraHolds: false };
  const { params, engine } = renderBridge(options);
  await call(notifyInterruptionBegin);
  // Answering the call closes the camera, which then waits for the user.
  Object.assign(options, { cameraHolds: true });
  params.noteIsPlayingRef.current = false;
  await call(notifyInterruptionEnd);
  expect(engine.running).toBe(false);
  expect(params.noteStartPlayingEntryRef.current).not.toHaveBeenCalled();
});

test("lost earphones pause a note video, and nothing brings it back", async () => {
  const { params, hook } = renderBridge({ noteMode: true, video: true });
  await call(notifyOutputLost);
  expect(params.noteVideoSession).toEqual({ paused: true });
  hook.rerender();
  await call(notifyInterruptionEnd);
  expect(params.noteVideoSession).toEqual({ paused: true });
});

test.each([true, false])("after a call the queue goes on only if the recording still runs: %s", async (stillRecords) => {
  const options = { noteMode: true, cameraRecords: true };
  const { params, engine } = renderBridge(options);
  await call(notifyInterruptionBegin);
  options.cameraRecords = stillRecords;
  await call(notifyInterruptionEnd);
  expect(engine.running).toBe(stillRecords);
  expect(params.noteStartPlayingEntryRef.current).toHaveBeenCalledTimes(stillRecords ? 1 : 0);
});
