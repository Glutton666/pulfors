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

  function createHook(overrides?: { scheduleCountInClick?: jest.Mock; startNoteQueue?: jest.Mock; pauseNoteQueueForCamera?: jest.Mock }) {
    return renderHook(() =>
      usePracticeCamera({
        settings: { ...DEFAULT_PRACTICE_CAMERA_SETTINGS, timelapseIntervalSec: 1 },
        isMetronomePlaying: true,
        bpm: 120,
        audioOffsetMs: 0,
        language: "ko",
        startMetronome: jest.fn(),
        pauseMetronome: jest.fn(),
        resumeMetronomeFromBeatOne: jest.fn(),
        isNoteQueuePlaying: false,
        startNoteQueue: overrides?.startNoteQueue ?? jest.fn(),
        pauseNoteQueueForCamera: overrides?.pauseNoteQueueForCamera ?? jest.fn(),
        scheduleCountInClick: overrides?.scheduleCountInClick,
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

  test("an open Beat preview starts recording when the metronome starts, and only then", async () => {
    const startMetronome = jest.fn();
    const params = (isMetronomePlaying: boolean) => ({
      settings: DEFAULT_PRACTICE_CAMERA_SETTINGS,
      isMetronomePlaying,
      bpm: 120,
      audioOffsetMs: 0,
      language: "ko",
      startMetronome,
      pauseMetronome: jest.fn(),
      resumeMetronomeFromBeatOne: jest.fn(),
      isNoteQueuePlaying: false,
      startNoteQueue: jest.fn(),
      pauseNoteQueueForCamera: jest.fn(),
      getCurrentNoteCountInSpec: () => null,
    });
    const { result, rerender } = renderHook((props: ReturnType<typeof params>) => usePracticeCamera(props), {
      initialProps: params(false),
    });

    // Without a preview the metronome records nothing.
    rerender(params(true));
    expect(result.current.status).toBe("idle");

    // Opening the preview while it already plays waits for a tap or the next start.
    await act(async () => { await result.current.openBeatPreview(); });
    rerender(params(true));
    expect(result.current.status).toBe("preview");
    rerender(params(false));
    expect(result.current.status).toBe("preview");

    rerender(params(true));
    expect(result.current.status).toBe("recording");
    expect(startMetronome).not.toHaveBeenCalled();
    act(() => result.current.releaseAllCameraResources());

    // A Note preview has its own start button.
    rerender(params(false));
    await act(async () => { await result.current.openNotePreview(); });
    rerender(params(true));
    expect(result.current.status).toBe("preview");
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

  test("Note restart schedules the count-in and the queue's first beat on one clock", async () => {
    const cancels: jest.Mock[] = [];
    const scheduleCountInClick = jest.fn(() => { const cancel = jest.fn(); cancels.push(cancel); return cancel; });
    const startNoteQueue = jest.fn();
    const { result } = createHook({ scheduleCountInClick, startNoteQueue });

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

    // All four clicks are scheduled up front, one beat (500 ms at 120 BPM) apart.
    expect(scheduleCountInClick).toHaveBeenCalledTimes(4);
    const times = scheduleCountInClick.mock.calls.map((call) => (call as unknown as [number, boolean, number])[2]);
    expect(scheduleCountInClick.mock.calls.map((call) => (call as unknown as [number, boolean])[1])).toEqual([true, false, false, false]);
    times.slice(1).forEach((time, i) => expect(time - times[i]).toBeCloseTo(500, 6));
    // The queue is asked to start exactly one beat after the last click.
    expect(startNoteQueue).toHaveBeenCalledTimes(1);
    expect((startNoteQueue.mock.calls[0] as unknown as [number])[0] - times[3]).toBeCloseTo(500, 6);

    act(() => {
      jest.advanceTimersByTime(2300);
    });
    expect(startNoteQueue).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("recording");
    expect(cancels.every((cancel) => cancel.mock.calls.length === 0)).toBe(true);
  });

  test("stopping during the count-in cancels scheduled clicks and the pending queue start", async () => {
    const cancels: jest.Mock[] = [];
    const scheduleCountInClick = jest.fn(() => { const cancel = jest.fn(); cancels.push(cancel); return cancel; });
    const pauseNoteQueueForCamera = jest.fn();
    const { result } = createHook({ scheduleCountInClick, pauseNoteQueueForCamera });

    await act(async () => {
      await result.current.openNotePreview();
    });
    act(() => {
      result.current.startNoteRecording();
    });
    act(() => {
      result.current.restartNoteQueueWhileRecording();
    });
    pauseNoteQueueForCamera.mockClear();
    act(() => {
      jest.advanceTimersByTime(700);
      result.current.stopNoteRecording();
    });
    expect(cancels).toHaveLength(4);
    expect(cancels.every((cancel) => cancel.mock.calls.length === 1)).toBe(true);
    expect(pauseNoteQueueForCamera).toHaveBeenCalled();
  });

  test("the recorded time leaves out the time away from the app", async () => {
    const { result } = createHook({});
    await act(async () => { await result.current.openNotePreview(); });
    act(() => { result.current.startNoteRecording(); jest.advanceTimersByTime(10_000); });
    const appState = jest.requireMock("react-native").AppState.addEventListener as jest.Mock;
    const change = appState.mock.calls[appState.mock.calls.length - 1][1] as (state: string) => void;
    act(() => { change("background"); jest.advanceTimersByTime(60_000); change("active"); });
    act(() => { result.current.resumeNoteRecordingWithCountIn(); });
    act(() => { jest.advanceTimersByTime(2300); });
    expect(result.current.status).toBe("recording");
    act(() => { jest.advanceTimersByTime(5000); result.current.stopNoteRecording(); });
    expect(result.current.pendingNoteSave?.durationSec).toBeGreaterThanOrEqual(15);
    expect(result.current.pendingNoteSave?.durationSec).toBeLessThanOrEqual(18);
  });
});
