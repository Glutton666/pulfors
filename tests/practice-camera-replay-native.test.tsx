/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";

jest.mock("react-native", () => ({
  Platform: { OS: "android" },
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));
jest.mock("@/lib/audio-session", () => ({
  acquireAudioSession: jest.fn(async () => {}),
  releaseAudioSession: jest.fn(async () => {}),
}));

let mockFinishRecording: ((uri: string) => void) | null = null;
const mockVideo = {
  extractFrames: jest.fn(async () => ({ frames: ["still.jpg"], durationMs: 9000 })),
  joinClips: jest.fn(async () => ({ uri: "joined.mp4", durationMs: 9000 })),
};
jest.mock("@/lib/practice-camera-native", () => ({
  deleteNativeFile: jest.fn(),
  getPracticeVideoNative: () => mockVideo,
  requestNativeCameraPermissions: async () => ({ granted: true }),
  saveNativeFileToGallery: jest.fn(async () => true),
  startNativeVideoRecording: () => new Promise((resolve) => { mockFinishRecording = resolve; }),
  stopNativeVideoRecording: () => mockFinishRecording?.("part.mp4"),
}));
jest.mock("@/lib/practice-camera-web", () => ({
  detectPracticeCameraSupport: () => ({ supported: true, engine: "native_expo_camera" }),
  stopMediaStream: jest.fn(),
}));

import { usePracticeCamera } from "@/hooks/usePracticeCamera";
import { acquireAudioSession, releaseAudioSession } from "@/lib/audio-session";
import { DEFAULT_PRACTICE_CAMERA_SETTINGS } from "@/lib/practice-camera-types";

test("in the app, a replay gets the joined file and its range, and leaving it resumes recording", async () => {
  const { result } = renderHook(() => usePracticeCamera({
    settings: DEFAULT_PRACTICE_CAMERA_SETTINGS,
    isMetronomePlaying: false,
    bpm: 120,
    audioOffsetMs: 0,
    language: "ko",
    startMetronome: jest.fn(),
    pauseMetronome: jest.fn(),
    resumeMetronomeFromBeatOne: jest.fn(),
    isNoteQueuePlaying: false,
    startNoteQueue: jest.fn(),
    pauseNoteQueueForCamera: jest.fn(),
    getCurrentNoteCountInSpec: () => null,
  }));
  await act(async () => { await result.current.openBeatPreview(); });
  // Before the metronome opens its output, not while it does.
  expect(acquireAudioSession).toHaveBeenCalledTimes(1);
  act(() => result.current.startBeatTimelapse());
  await act(async () => {
    result.current.enterBeatReplay();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  expect(result.current.status).toBe("paused_replay");
  expect(result.current.replayUnavailable).toBe(false);
  expect(result.current.replayClipUrl).toBe("joined.mp4");
  const span = result.current.replaySelection!.startOffsetSec;
  expect(result.current.replayTrimRange).toEqual({ trimStartSec: 9 - span, trimEndSec: 9 });

  act(() => result.current.adjustReplayRange(3 - span));
  expect(result.current.replayTrimRange).toEqual({ trimStartSec: 6, trimEndSec: 9 });
  expect(result.current.replayClipUrl).toBe("joined.mp4");

  act(() => result.current.exitReplayWithoutSaving());
  expect(result.current.status).toBe("recording");
  expect(result.current.replayClipUrl).toBeNull();
  expect(acquireAudioSession).toHaveBeenCalledTimes(1);
  act(() => result.current.releaseAllCameraResources());
  expect(releaseAudioSession).toHaveBeenCalledTimes(1);
});
