/** @jest-environment jsdom */
import React from "react";
import { act, render, renderHook } from "@testing-library/react";

const mockRecord = jest.fn(() => new Promise<string | null>(() => {}));
jest.mock("react-native", () => ({
  Platform: { OS: "android" },
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));
jest.mock("@/lib/audio-session", () => ({
  acquireAudioSession: jest.fn(async () => {}), releaseAudioSession: jest.fn(async () => {}),
}));
jest.mock("@/lib/practice-camera-native", () => ({
  deleteNativeFile: jest.fn(),
  getPracticeVideoNative: () => null,
  requestNativeCameraPermissions: async () => ({ granted: true }),
  saveNativeFileToGallery: jest.fn(async () => true),
  startNativeVideoRecording: () => mockRecord(),
  stopNativeVideoRecording: jest.fn(),
  NativeCameraPreviewView: ({ mode }: { mode: string }) => <div data-testid="camera">{mode}</div>,
}));
jest.mock("@/lib/practice-camera-web", () => ({
  detectPracticeCameraSupport: () => ({ supported: true, engine: "native_expo_camera" }),
  stopMediaStream: jest.fn(),
}));

import { CAMERA_HANDOVER_MS, NoteRecordingCamera } from "@/components/NoteRecordingCamera";
import { usePracticeCamera } from "@/hooks/usePracticeCamera";
import { DEFAULT_PRACTICE_CAMERA_SETTINGS } from "@/lib/practice-camera-types";

beforeEach(() => { jest.useFakeTimers(); mockRecord.mockClear(); });
afterEach(() => { jest.useRealTimers(); });

it("opens the recording camera only after the angle preview has let go of it", () => {
  const view = render(<NoteRecordingCamera facing="front" />);
  act(() => { jest.advanceTimersByTime(CAMERA_HANDOVER_MS - 1); });
  expect(view.queryByTestId("camera")).toBeNull();
  act(() => { jest.advanceTimersByTime(1); });
  expect(view.getByTestId("camera").textContent).toBe("video");
});

async function startNote() {
  const startNoteQueue = jest.fn();
  const { result } = renderHook(() => usePracticeCamera({
    settings: DEFAULT_PRACTICE_CAMERA_SETTINGS, isMetronomePlaying: false, bpm: 120, audioOffsetMs: 0, language: "ko",
    startMetronome: jest.fn(), pauseMetronome: jest.fn(), resumeMetronomeFromBeatOne: jest.fn(),
    isNoteQueuePlaying: false, startNoteQueue, pauseNoteQueueForCamera: jest.fn(), getCurrentNoteCountInSpec: () => null,
  }));
  await act(async () => { await result.current.openNotePreview(); });
  act(() => result.current.startNoteRecording());
  return { result, startNoteQueue };
}

it("starts the queue once the camera writes, so the video has the first beat", async () => {
  const { result, startNoteQueue } = await startNote();
  act(() => { jest.advanceTimersByTime(900); });
  expect(startNoteQueue).not.toHaveBeenCalled();
  act(() => result.current.onNativeCameraReady());
  act(() => result.current.onNativeCameraReady());
  expect(mockRecord).toHaveBeenCalledTimes(1);
  expect(startNoteQueue).toHaveBeenCalledTimes(1);
  act(() => { jest.advanceTimersByTime(5000); });
  expect(startNoteQueue).toHaveBeenCalledTimes(1);
});

it("does not hold practice back for a camera that never opens", async () => {
  const { startNoteQueue } = await startNote();
  act(() => { jest.advanceTimersByTime(4000); });
  expect(startNoteQueue).toHaveBeenCalledTimes(1);
});
