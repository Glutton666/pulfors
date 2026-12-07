/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";

jest.mock("react-native", () => ({
  Platform: { OS: "web" },
  AppState: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

const mockRequestWebCameraStream = jest.fn();
const mockStopMediaStream = jest.fn();
const mockCaptureTimelapseFrameFromVideo = jest.fn();
const mockDetectPracticeCameraSupport = jest.fn(() => ({
  supported: true as const,
  mode: "web_mediarecorder" as const,
}));

jest.mock("@/lib/practice-camera-web", () => ({
  detectPracticeCameraSupport: () => mockDetectPracticeCameraSupport(),
  requestWebCameraStream: (...args: unknown[]) => mockRequestWebCameraStream(...args),
  stopMediaStream: (...args: unknown[]) => mockStopMediaStream(...args),
  captureTimelapseFrameFromVideo: (...args: unknown[]) => mockCaptureTimelapseFrameFromVideo(...args),
  pickSupportedVideoMimeType: () => "video/webm",
  encodeTimelapseToWebM: jest.fn().mockResolvedValue(new Blob(["tl"], { type: "video/webm" })),
  saveVideoBlobToDevice: jest.fn().mockResolvedValue({ ok: true }),
  trimVideoBlobToRange: jest.fn(async ({ blob }: { blob: Blob }) => blob),
}));

import { usePracticeCamera } from "@/hooks/usePracticeCamera";
import { DEFAULT_PRACTICE_CAMERA_SETTINGS } from "@/lib/practice-camera-types";

class FakeMediaRecorder {
  state: "inactive" | "recording" | "paused" = "inactive";
  ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: MediaStream, public options?: unknown) {}
  start(_timeslice?: number) {
    this.state = "recording";
  }
  pause() {
    this.state = "paused";
  }
  resume() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.onstop?.();
  }
}

describe("usePracticeCamera lifecycle guarantees", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      writable: true,
      value: jest.fn(() => Promise.resolve()),
    });
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      writable: true,
      value: jest.fn(),
    });
    (global as unknown as { MediaRecorder: typeof FakeMediaRecorder }).MediaRecorder =
      FakeMediaRecorder;
    mockRequestWebCameraStream.mockResolvedValue({
      getTracks: () => [{ stop: jest.fn() }],
    } as unknown as MediaStream);
    mockCaptureTimelapseFrameFromVideo.mockImplementation((vid: unknown) =>
      vid ? "data:image/jpeg;base64,frame" : null,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function createHook(overrides?: { playCountInClick?: jest.Mock; startNoteQueue?: jest.Mock }) {
    return renderHook(() =>
      usePracticeCamera({
        settings: { ...DEFAULT_PRACTICE_CAMERA_SETTINGS, timelapseIntervalSec: 1 },
        isMetronomePlaying: true,
        bpm: 120,
        audioOffsetMs: 0,
        language: "ko",
        landscapeReversed: false,
        setLandscapeReversed: jest.fn(),
        startMetronome: jest.fn(),
        pauseMetronome: jest.fn(),
        resumeMetronomeFromBeatOne: jest.fn(),
        isNoteQueuePlaying: false,
        startNoteQueue: overrides?.startNoteQueue ?? jest.fn(),
        pauseNoteQueueForCamera: jest.fn(),
        playCountInClick: overrides?.playCountInClick,
        getCurrentNoteCountInSpec: () => ({
          beatsPerMeasure: 4,
          denominator: 4,
          effectiveBpm: 120,
          queueIndex: 0,
        }),
      }),
    );
  }

  test("continues capturing timelapse frames after switching to Media view unmounts preview videoElementRef", async () => {
    const { result } = createHook();

    await act(async () => {
      await result.current.openBeatPreview();
    });
    expect(result.current.status).toBe("preview");

    act(() => {
      result.current.startBeatTimelapse();
    });
    expect(result.current.status).toBe("recording");
    expect(result.current.frameCount).toBe(1);

    // Switch to Media view and simulate BeatLandscapeCameraView unmounting (clearing videoElementRef)
    act(() => {
      result.current.toggleBeatViewMode();
      result.current.videoElementRef.current = null;
    });
    expect(result.current.beatViewMode).toBe("media");

    act(() => {
      jest.advanceTimersByTime(3000);
    });
    // Session-owned off-DOM video element kept capturing frames even while Media view was visible
    expect(result.current.frameCount).toBeGreaterThanOrEqual(4);
    expect(result.current.status).toBe("recording");
  });

  test("repeated openNotePreview during active Note recording is a safe no-op that preserves session", async () => {
    const { result } = createHook();

    await act(async () => {
      await result.current.openNotePreview();
    });
    expect(mockRequestWebCameraStream).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.startNoteRecording();
    });
    expect(result.current.status).toBe("recording");
    const originalStream = result.current.liveStream;

    // Pressing Note ON AIR again while recording must NOT reacquire stream or reset status to preview
    await act(async () => {
      await result.current.openNotePreview();
    });
    expect(mockRequestWebCameraStream).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("recording");
    expect(result.current.liveStream).toBe(originalStream);
  });

  test("Note restart while recording plays audible 1-measure count-in clicks before starting queue", async () => {
    const playCountInClick = jest.fn();
    const startNoteQueue = jest.fn();
    const { result } = createHook({ playCountInClick, startNoteQueue });

    await act(async () => {
      await result.current.openNotePreview();
    });
    act(() => {
      result.current.startNoteRecording();
    });
    startNoteQueue.mockClear();

    act(() => {
      result.current.restartNoteQueueWhileRecording();
    });
    expect(result.current.status).toBe("count_in");

    // 4 beats at 120 BPM = 500ms per beat => 2000ms total
    act(() => {
      jest.advanceTimersByTime(2100);
    });

    expect(playCountInClick).toHaveBeenCalledTimes(4);
    expect(playCountInClick).toHaveBeenNthCalledWith(1, 0, true);
    expect(playCountInClick).toHaveBeenNthCalledWith(2, 1, false);
    expect(playCountInClick).toHaveBeenNthCalledWith(3, 2, false);
    expect(playCountInClick).toHaveBeenNthCalledWith(4, 3, false);
    expect(startNoteQueue).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("recording");
  });
});
