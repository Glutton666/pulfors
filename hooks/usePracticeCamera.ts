import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import type { BeatType } from "@/lib/metronome-engine";
import {
  DEFAULT_PRACTICE_CAMERA_SETTINGS,
  type NoteCountInSpec,
  type PracticeCameraMode,
  type PracticeCameraPlatformSupport,
  type PracticeCameraSettings,
  type PracticeCameraStatus,
  type PracticeReplaySelection,
  type PracticeSessionStats,
  type PrePauseSnapshot,
  type PreReplaySnapshot,
  PRACTICE_CAMERA_MAX_WIDTH,
} from "@/lib/practice-camera-types";
import {
  adjustReplayStartOffset,
  canAcquireCameraOwner,
  computeBeatTapPauseResult,
  computeBeatTapResumeActions,
  computeNoteCountInBeatMs,
  computeReplayExitRestore,
  createReplaySelection,
  formatTimelapseOverlayText,
  getEffectiveReplayClickOffsetMs,
  PracticeClickTimeline,
  PracticeStatsTracker,
  resetReplayClickOffset,
  shouldAutoResumeBeatTimelapseOnForeground,
  shouldEndNoteRecordingOnQueueFinish,
  shouldSwapLayoutForReplay,
  shouldWarnTimelapseMemory,
} from "@/lib/practice-camera-state";
import {
  buildReplayClipFromSnapshot,
  CompressedChunkRingBuffer,
  type FrozenReplaySnapshot,
} from "@/lib/practice-camera-buffer";
import {
  captureTimelapseFrameFromVideo,
  detectPracticeCameraSupport,
  encodeTimelapseToWebM,
  pickSupportedVideoMimeType,
  requestWebCameraStream,
  saveVideoBlobToDevice,
  stopMediaStream,
  trimVideoBlobToRange,
} from "@/lib/practice-camera-web";
import {
  captureNativeTimelapseFrame,
  requestNativeCameraPermissions,
  saveNativeFileToGallery,
  startNativeVideoRecording,
  stopNativeVideoRecording,
} from "@/lib/practice-camera-native";

export interface UsePracticeCameraParams {
  settings: PracticeCameraSettings;
  isMetronomePlaying: boolean;
  bpm: number;
  audioOffsetMs: number;
  language: string;
  landscapeReversed: boolean;
  setLandscapeReversed: (reversed: boolean) => void;
  startMetronome: () => void;
  pauseMetronome: () => void;
  resumeMetronomeFromBeatOne: () => void;
  isNoteQueuePlaying: boolean;
  /** `startAtPerformanceTime` asks for the first queue beat at that exact moment (count-in hand-off). */
  startNoteQueue: (startAtPerformanceTime?: number) => void;
  pauseNoteQueueForCamera: () => void;
  getCurrentNoteCountInSpec: () => Omit<NoteCountInSpec, "epoch"> | null;
  /**
   * Schedules one count-in click on the metronome's audio clock at a
   * performance.now() time. Returns a cancel function, or null when it could not be scheduled.
   */
  scheduleCountInClick?: (beatIndex: number, isFirst: boolean, atPerformanceTime: number) => (() => void) | null;
}

/** Room before the first count-in click so scheduling never lands in the past. */
const NOTE_COUNT_IN_LEAD_MS = 150;

export interface PendingTimelapseSave {
  frames: string[];
  stats: PracticeSessionStats;
  includeOverlay: boolean;
  overlayText: string;
  encodedBlob: Blob | null;
  encoding: boolean;
  saveError: string | null;
}

export interface PendingNoteSave {
  blob: Blob | null;
  nativeUri?: string | null;
  durationSec: number;
  saveError: string | null;
}

export function usePracticeCamera({
  settings = DEFAULT_PRACTICE_CAMERA_SETTINGS,
  isMetronomePlaying,
  bpm,
  audioOffsetMs,
  language,
  landscapeReversed,
  setLandscapeReversed,
  startMetronome,
  pauseMetronome,
  resumeMetronomeFromBeatOne,
  isNoteQueuePlaying,
  startNoteQueue,
  pauseNoteQueueForCamera,
  getCurrentNoteCountInSpec,
  scheduleCountInClick,
}: UsePracticeCameraParams) {
  const [owner, setOwner] = useState<PracticeCameraMode | null>(null);
  const [status, setStatus] = useState<PracticeCameraStatus>("idle");
  const [beatViewMode, setBeatViewMode] = useState<"camera" | "media">("media");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [platformSupport] = useState<PracticeCameraPlatformSupport>(() =>
    detectPracticeCameraSupport(),
  );
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [frameCount, setFrameCount] = useState(0);
  /** Stored timelapse frames are large enough that a phone browser may stall or close the tab. */
  const [timelapseMemoryWarning, setTimelapseMemoryWarning] = useState(false);
  const timelapseFrameBytesRef = useRef(0);

  // Beat replay state
  const [replaySelection, setReplaySelection] = useState<PracticeReplaySelection | null>(null);
  const [replayClipUrl, setReplayClipUrl] = useState<string | null>(null);
  const [replayTrimRange, setReplayTrimRange] = useState<{
    trimStartSec: number;
    trimEndSec: number;
  } | null>(null);
  const [replaySavePromptVisible, setReplaySavePromptVisible] = useState(false);
  const [replaySaveError, setReplaySaveError] = useState<string | null>(null);

  // Pending saves (preserved on failure/cancel)
  const [pendingTimelapseSave, setPendingTimelapseSave] = useState<PendingTimelapseSave | null>(
    null,
  );
  const [pendingNoteSave, setPendingNoteSave] = useState<PendingNoteSave | null>(null);

  // Note count-in state
  const [noteCountInBeat, setNoteCountInBeat] = useState<number | null>(null);

  // Refs for stable async/timer access
  const ownerRef = useRef<PracticeCameraMode | null>(null);
  ownerRef.current = owner;
  const statusRef = useRef<PracticeCameraStatus>("idle");
  statusRef.current = status;
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  // Session-owned off-DOM video element so timelapse capture continues when
  // BeatLandscapeCameraView unmounts (e.g., while viewing Media in Beat mode).
  const captureVideoElRef = useRef<HTMLVideoElement | null>(null);
  const nativeCameraRef = useRef<any>(null);
  const nativeCaptureBusyRef = useRef(false);
  const nativeVideoPromiseRef = useRef<Promise<string | null> | null>(null);
  const nativeVideoRecordingRef = useRef(false);
  const ringBufferRef = useRef<CompressedChunkRingBuffer>(new CompressedChunkRingBuffer());
  const frozenReplayRef = useRef<FrozenReplaySnapshot | null>(null);
  const replayBlobRef = useRef<Blob | null>(null);
  const replayTrimRangeRef = useRef<{ trimStartSec: number; trimEndSec: number } | null>(null);
  const clickTimelineRef = useRef<PracticeClickTimeline>(new PracticeClickTimeline());
  const statsTrackerRef = useRef<PracticeStatsTracker | null>(null);
  const timelapseFramesRef = useRef<string[]>([]);
  const timelapseTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const noteChunksRef = useRef<Blob[]>([]);
  const noteStartedAtRef = useRef<number>(0);

  const prePauseSnapshotRef = useRef<PrePauseSnapshot>({
    cameraWasRecording: false,
    metronomeWasPlaying: false,
  });
  const preReplaySnapshotRef = useRef<PreReplaySnapshot | null>(null);
  const wasRecordingBeforeBgRef = useRef(false);
  const countInEpochRef = useRef(0);
  const countInTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const countInClickCancelsRef = useRef<Array<() => void>>([]);
  /** True while a count-in has already handed the queue a scheduled start. */
  const countInQueueScheduledRef = useRef(false);
  // Callers pass fresh closures each render; a ref keeps cancelNoteCountIn stable.
  const pauseNoteQueueForCameraRef = useRef(pauseNoteQueueForCamera);
  pauseNoteQueueForCameraRef.current = pauseNoteQueueForCamera;
  const isMetronomePlayingRef = useRef(isMetronomePlaying);
  isMetronomePlayingRef.current = isMetronomePlaying;
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  const landscapeReversedRef = useRef(landscapeReversed);
  landscapeReversedRef.current = landscapeReversed;
  const beatViewModeRef = useRef(beatViewMode);
  beatViewModeRef.current = beatViewMode;
  const isNoteQueuePlayingRef = useRef(isNoteQueuePlaying);
  isNoteQueuePlayingRef.current = isNoteQueuePlaying;

  // Keep practice stats synced with metronome playing & BPM changes (even in background)
  useEffect(() => {
    const tracker = statsTrackerRef.current;
    if (!tracker) return;
    if (status === "paused_replay" || status === "count_in") {
      tracker.pausePractice(Date.now());
      return;
    }
    if (isMetronomePlaying) {
      tracker.startPractice(Date.now(), bpm);
    } else {
      tracker.pausePractice(Date.now());
    }
  }, [isMetronomePlaying, bpm, status]);

  const clearTimers = useCallback(() => {
    if (timelapseTimerRef.current) {
      clearInterval(timelapseTimerRef.current);
      timelapseTimerRef.current = null;
    }
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  }, []);

  const cancelNoteCountIn = useCallback(() => {
    countInEpochRef.current += 1;
    for (const id of countInTimersRef.current) clearTimeout(id);
    countInTimersRef.current = [];
    for (const cancel of countInClickCancelsRef.current) {
      try { cancel(); } catch { /* already played */ }
    }
    countInClickCancelsRef.current = [];
    // The queue was already scheduled to start after this count-in: stop it too.
    const queueScheduled = countInQueueScheduledRef.current;
    countInQueueScheduledRef.current = false;
    if (queueScheduled) pauseNoteQueueForCameraRef.current();
    setNoteCountInBeat(null);
  }, []);

  const stopRecorderAndStream = useCallback(() => {
    clearTimers();
    if (recorderRef.current) {
      try {
        if (recorderRef.current.state !== "inactive") recorderRef.current.stop();
      } catch {
        /* ignore */
      }
      recorderRef.current = null;
    }
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (captureVideoElRef.current) {
      try {
        captureVideoElRef.current.pause();
        captureVideoElRef.current.srcObject = null;
      } catch {
        /* ignore */
      }
      captureVideoElRef.current = null;
    }
    setLiveStream(null);
  }, [clearTimers]);

  const revokeReplayUrl = useCallback(() => {
    setReplayClipUrl((prev) => {
      if (prev && typeof URL !== "undefined") {
        try {
          URL.revokeObjectURL(prev);
        } catch {
          /* ignore */
        }
      }
      return null;
    });
  }, []);

  const releaseAllCameraResources = useCallback(() => {
    cancelNoteCountIn();
    stopRecorderAndStream();
    revokeReplayUrl();
    ringBufferRef.current.clear();
    clickTimelineRef.current.clear();
    frozenReplayRef.current = null;
    replayBlobRef.current = null;
    timelapseFramesRef.current = [];
    timelapseFrameBytesRef.current = 0;
    setTimelapseMemoryWarning(false);
    noteChunksRef.current = [];
    statsTrackerRef.current = null;
    preReplaySnapshotRef.current = null;
    wasRecordingBeforeBgRef.current = false;
    setReplaySelection(null);
    setReplaySavePromptVisible(false);
    setReplaySaveError(null);
    setElapsedSec(0);
    setFrameCount(0);
    setOwner(null);
    setStatus("idle");
    setBeatViewMode("media");
    setErrorMessage(null);
  }, [cancelNoteCountIn, stopRecorderAndStream, revokeReplayUrl]);

  useEffect(() => {
    return () => {
      releaseAllCameraResources();
    };
  }, [releaseAllCameraResources]);

  const startContinuousRingRecorder = useCallback((stream: MediaStream) => {
    if (typeof MediaRecorder === "undefined") return;
    const mimeType = pickSupportedVideoMimeType();
    ringBufferRef.current.setMimeType(mimeType);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 4_000_000,
    });
    let lastChunkAt = Date.now();
    recorder.ondataavailable = (ev) => {
      const now = Date.now();
      if (ev.data && ev.data.size > 0) {
        ringBufferRef.current.pushChunk(ev.data, lastChunkAt, now);
      }
      lastChunkAt = now;
    };
    // Continuous encoding with 1-second timeslice: never stops/restarts the recorder.
    recorder.start(1000);
    recorderRef.current = recorder;
  }, []);

  const startTimelapseFrameInterval = useCallback(() => {
    if (timelapseTimerRef.current) clearInterval(timelapseTimerRef.current);
    const intervalMs = Math.max(1, Math.min(10, settings.timelapseIntervalSec)) * 1000;
    const isNativeCam = platformSupport.supported && platformSupport.engine === "native_expo_camera";
    const captureOne = () => {
      if (statusRef.current !== "recording") return;
      if (isNativeCam) {
        if (nativeCaptureBusyRef.current) return;
        nativeCaptureBusyRef.current = true;
        void captureNativeTimelapseFrame(nativeCameraRef)
          .then((uri) => {
            if (!uri || statusRef.current !== "recording") return;
            timelapseFramesRef.current.push(uri);
            statsTrackerRef.current?.recordTimelapseFrame();
            setFrameCount(timelapseFramesRef.current.length);
          })
          .finally(() => {
            nativeCaptureBusyRef.current = false;
          });
        return;
      }
      const sourceVideo = captureVideoElRef.current ?? videoElementRef.current;
      const frame = captureTimelapseFrameFromVideo(sourceVideo, PRACTICE_CAMERA_MAX_WIDTH[settings.resolution]);
      if (frame) {
        timelapseFramesRef.current.push(frame);
        timelapseFrameBytesRef.current += frame.length;
        if (shouldWarnTimelapseMemory(timelapseFrameBytesRef.current)) setTimelapseMemoryWarning(true);
        statsTrackerRef.current?.recordTimelapseFrame();
        setFrameCount(timelapseFramesRef.current.length);
      }
    };
    if (isNativeCam) {
      // Allow BeatLandscapeCameraView's CameraView to mount & open before first capture.
      setTimeout(captureOne, 450);
    } else {
      captureOne();
    }
    timelapseTimerRef.current = setInterval(captureOne, intervalMs);
  }, [platformSupport, settings.timelapseIntervalSec, settings.resolution]);

  const onNativeCameraReady = useCallback(() => {
    if (
      ownerRef.current === "note_normal" &&
      statusRef.current === "recording" &&
      !nativeVideoRecordingRef.current
    ) {
      const recPromise = startNativeVideoRecording(nativeCameraRef);
      if (recPromise) {
        nativeVideoRecordingRef.current = true;
        nativeVideoPromiseRef.current = recPromise;
      }
    }
  }, []);

  const acquirePreviewStream = useCallback(
    async (mode: PracticeCameraMode): Promise<boolean> => {
      if (!canAcquireCameraOwner(ownerRef.current, statusRef.current, mode)) {
        return false;
      }
      setErrorMessage(null);
      if (!platformSupport.supported) {
        setOwner(mode);
        setStatus("error");
        setErrorMessage(platformSupport.reason);
        return false;
      }
      if (platformSupport.engine === "native_expo_camera") {
        try {
          const perm = await requestNativeCameraPermissions(settings.micEnabled);
          if (!perm.granted) {
            setOwner(mode);
            setStatus("error");
            setErrorMessage("permission_denied");
            return false;
          }
          setOwner(mode);
          setStatus("preview");
          if (mode === "beat_timelapse") setBeatViewMode("camera");
          return true;
        } catch (err) {
          setOwner(mode);
          setStatus("error");
          setErrorMessage(String(err));
          return false;
        }
      }
      try {
        const stream = await requestWebCameraStream({
          facing: settings.facing,
          micEnabled: settings.micEnabled,
          maxWidth: PRACTICE_CAMERA_MAX_WIDTH[settings.resolution],
        });
        streamRef.current = stream;
        if (Platform.OS === "web" && typeof document !== "undefined") {
          const capVideo = document.createElement("video");
          capVideo.muted = true;
          capVideo.playsInline = true;
          capVideo.autoplay = true;
          capVideo.srcObject = stream;
          try {
            const playRes = capVideo.play?.();
            if (playRes && typeof playRes.catch === "function") {
              void playRes.catch(() => {});
            }
          } catch {
            /* ignore */
          }
          captureVideoElRef.current = capVideo;
        }
        setLiveStream(stream);
        setOwner(mode);
        setStatus("preview");
        if (mode === "beat_timelapse") setBeatViewMode("camera");
        return true;
      } catch (err) {
        const name = (err as { name?: string })?.name ?? "";
        setOwner(mode);
        setStatus("error");
        setErrorMessage(
          name === "NotAllowedError" || name === "PermissionDeniedError"
            ? "permission_denied"
            : String(err),
        );
        return false;
      }
    },
    [platformSupport, settings.facing, settings.micEnabled],
  );

  // ── Beat Landscape Timelapse ────────────────────────────────────────────────

  const openBeatPreview = useCallback(async () => {
    await acquirePreviewStream("beat_timelapse");
  }, [acquirePreviewStream]);

  const cancelPreview = useCallback(() => {
    releaseAllCameraResources();
  }, [releaseAllCameraResources]);

  const startBeatTimelapse = useCallback(() => {
    const isNativeCam = platformSupport.supported && platformSupport.engine === "native_expo_camera";
    if (
      ownerRef.current !== "beat_timelapse" ||
      statusRef.current !== "preview" ||
      (!isNativeCam && !streamRef.current)
    ) {
      return;
    }
    const now = Date.now();
    ringBufferRef.current.clear();
    clickTimelineRef.current.clear();
    timelapseFramesRef.current = [];
    timelapseFrameBytesRef.current = 0;
    setTimelapseMemoryWarning(false);
    setFrameCount(0);
    setElapsedSec(0);

    const tracker = new PracticeStatsTracker(now);
    tracker.startCapture(now);
    if (isMetronomePlayingRef.current) {
      tracker.startPractice(now, bpmRef.current);
    }
    statsTrackerRef.current = tracker;

    if (streamRef.current) {
      startContinuousRingRecorder(streamRef.current);
    }
    setStatus("recording");
    statusRef.current = "recording";
    setBeatViewMode("camera");
    startTimelapseFrameInterval();

    if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    elapsedTimerRef.current = setInterval(() => {
      if (statusRef.current === "recording") {
        setElapsedSec((prev) => prev + 1);
      }
    }, 1000);

    // Starting capture also starts metronome if not already playing (no double-start).
    if (!isMetronomePlayingRef.current) {
      startMetronome();
    }
  }, [startContinuousRingRecorder, startTimelapseFrameInterval, startMetronome]);

  const toggleBeatViewMode = useCallback(() => {
    setBeatViewMode((prev) => (prev === "camera" ? "media" : "camera"));
  }, []);

  const tapBeatCamera = useCallback(() => {
    if (ownerRef.current !== "beat_timelapse") return;
    const now = Date.now();
    if (statusRef.current === "recording") {
      prePauseSnapshotRef.current = computeBeatTapPauseResult(
        true,
        isMetronomePlayingRef.current,
      );
      statsTrackerRef.current?.pauseCapture(now);
      statsTrackerRef.current?.pausePractice(now);
      if (timelapseTimerRef.current) {
        clearInterval(timelapseTimerRef.current);
        timelapseTimerRef.current = null;
      }
      try {
        if (recorderRef.current?.state === "recording") recorderRef.current.pause();
      } catch {
        /* ignore */
      }
      if (isMetronomePlayingRef.current) pauseMetronome();
      setStatus("paused_manual");
    } else if (statusRef.current === "paused_manual") {
      const actions = computeBeatTapResumeActions(prePauseSnapshotRef.current);
      if (actions.resumeCamera) {
        statsTrackerRef.current?.startCapture(now);
        try {
          if (recorderRef.current?.state === "paused") recorderRef.current.resume();
        } catch {
          /* ignore */
        }
        setStatus("recording");
        statusRef.current = "recording";
        startTimelapseFrameInterval();
      }
      if (actions.resumeMetronome && !isMetronomePlayingRef.current) {
        startMetronome();
      }
    }
  }, [pauseMetronome, startMetronome, startTimelapseFrameInterval]);

  const rebuildReplayClipUrl = useCallback(
    (selection: PracticeReplaySelection) => {
      const frozen = frozenReplayRef.current;
      if (!frozen) return;
      const built = buildReplayClipFromSnapshot(frozen, selection.startOffsetSec);
      replayBlobRef.current = built.blob;
      const nextTrim = built.blob
        ? { trimStartSec: built.trimStartSec, trimEndSec: built.trimEndSec }
        : null;
      replayTrimRangeRef.current = nextTrim;
      setReplayTrimRange(nextTrim);
      revokeReplayUrl();
      if (built.blob && typeof URL !== "undefined") {
        setReplayClipUrl(URL.createObjectURL(built.blob));
      }
    },
    [revokeReplayUrl],
  );

  const enterBeatReplay = useCallback(() => {
    if (
      ownerRef.current !== "beat_timelapse" ||
      (statusRef.current !== "recording" && statusRef.current !== "paused_manual")
    ) {
      return;
    }
    const now = Date.now();
    const wasRecording = statusRef.current === "recording";
    const wasMetronomePlaying = isMetronomePlayingRef.current;

    preReplaySnapshotRef.current = {
      cameraWasRecording: wasRecording,
      metronomeWasPlaying: wasMetronomePlaying,
      previousLandscapeReversed: landscapeReversedRef.current,
      previousViewMode: beatViewModeRef.current,
    };

    statsTrackerRef.current?.pauseCapture(now);
    statsTrackerRef.current?.pausePractice(now);
    if (timelapseTimerRef.current) {
      clearInterval(timelapseTimerRef.current);
      timelapseTimerRef.current = null;
    }
    try {
      if (recorderRef.current?.state === "recording") recorderRef.current.pause();
    } catch {
      /* ignore */
    }
    if (wasMetronomePlaying) pauseMetronome();

    const frozen = ringBufferRef.current.freezeSnapshot(now);
    frozenReplayRef.current = frozen;

    const selection = createReplaySelection({
      fixedEndMs: now,
      availableSec: Math.max(1, frozen.availableSec),
      baseOffsetMs: audioOffsetMs,
      defaultClickOverlay: settings.replayClickOverlayDefault,
    });
    setReplaySelection(selection);
    setReplaySaveError(null);
    setReplaySavePromptVisible(false);
    setStatus("paused_replay");

    // Swap layout to larger Beat-indicator side unless already there.
    if (shouldSwapLayoutForReplay(landscapeReversedRef.current)) {
      setLandscapeReversed(true);
    }

    rebuildReplayClipUrl(selection);
  }, [
    audioOffsetMs,
    pauseMetronome,
    rebuildReplayClipUrl,
    setLandscapeReversed,
    settings.replayClickOverlayDefault,
  ]);

  const adjustReplayRange = useCallback(
    (deltaSec: number) => {
      setReplaySelection((prev) => {
        if (!prev) return prev;
        const next = adjustReplayStartOffset(prev, deltaSec);
        if (next !== prev) rebuildReplayClipUrl(next);
        return next;
      });
    },
    [rebuildReplayClipUrl],
  );

  const toggleReplayClickOverlay = useCallback(() => {
    setReplaySelection((prev) =>
      prev ? { ...prev, clickOverlayEnabled: !prev.clickOverlayEnabled } : prev,
    );
  }, []);

  const adjustReplayClickOffset = useCallback((deltaMs: number) => {
    setReplaySelection((prev) =>
      prev
        ? {
            ...prev,
            replayOffsetMs: Math.max(-500, Math.min(500, prev.replayOffsetMs + deltaMs)),
          }
        : prev,
    );
  }, []);

  const handleResetReplayClickOffset = useCallback(() => {
    setReplaySelection((prev) => (prev ? resetReplayClickOffset(prev) : prev));
  }, []);

  const restoreAfterReplay = useCallback(() => {
    const snap = preReplaySnapshotRef.current;
    preReplaySnapshotRef.current = null;
    frozenReplayRef.current = null;
    replayBlobRef.current = null;
    replayTrimRangeRef.current = null;
    revokeReplayUrl();
    setReplayTrimRange(null);
    setReplaySelection(null);
    setReplaySavePromptVisible(false);
    setReplaySaveError(null);

    if (!snap) {
      setStatus("paused_manual");
      return;
    }
    const restore = computeReplayExitRestore(snap);
    setLandscapeReversed(restore.restoreLandscapeReversed);
    setBeatViewMode(restore.restoreViewMode);
    const now = Date.now();
    if (restore.resumeCamera) {
      statsTrackerRef.current?.startCapture(now);
      try {
        if (recorderRef.current?.state === "paused") recorderRef.current.resume();
      } catch {
        /* ignore */
      }
      setStatus("recording");
      statusRef.current = "recording";
      startTimelapseFrameInterval();
    } else {
      setStatus("paused_manual");
    }
    if (restore.resumeMetronomeFromBeatOne) {
      resumeMetronomeFromBeatOne();
    }
  }, [
    resumeMetronomeFromBeatOne,
    revokeReplayUrl,
    setLandscapeReversed,
    startTimelapseFrameInterval,
  ]);

  const confirmReplaySave = useCallback(async () => {
    const blob = replayBlobRef.current;
    if (!blob) {
      setReplaySaveError("No recorded replay clip available.");
      return;
    }
    const trim = replayTrimRangeRef.current;
    const exportBlob = trim
      ? await trimVideoBlobToRange({
          blob,
          trimStartSec: trim.trimStartSec,
          trimEndSec: trim.trimEndSec,
          mimeType: blob.type || "video/webm",
        })
      : blob;
    const filename = `pulfors-replay-${Date.now()}.webm`;
    const result = await saveVideoBlobToDevice(exportBlob, filename);
    if (!result.ok) {
      // Preserve clip on save failure so user can retry or exit without saving.
      setReplaySaveError(result.error);
      return;
    }
    restoreAfterReplay();
  }, [restoreAfterReplay]);

  const finishBeatTimelapse = useCallback(() => {
    if (ownerRef.current !== "beat_timelapse" || statusRef.current === "saving") return;
    const now = Date.now();
    const tracker = statsTrackerRef.current;
    tracker?.pauseCapture(now);
    const stats = tracker
      ? tracker.snapshot(now)
      : {
          startedAtMs: now,
          endedAtMs: now,
          activePracticeMs: 0,
          captureActiveMs: 0,
          minBpm: null,
          maxBpm: null,
          frameCount: timelapseFramesRef.current.length,
          outputFps: 30 as const,
        };
    const frames = timelapseFramesRef.current.slice();
    // Ending timelapse does NOT stop metronome!
    stopRecorderAndStream();
    ringBufferRef.current.clear();
    setStatus("saving");
    setPendingTimelapseSave({
      frames,
      stats,
      includeOverlay: true,
      overlayText: formatTimelapseOverlayText(stats, language),
      encodedBlob: null,
      encoding: false,
      saveError: null,
    });
  }, [language, stopRecorderAndStream]);

  const toggleTimelapseOverlay = useCallback(() => {
    setPendingTimelapseSave((prev) =>
      prev ? { ...prev, includeOverlay: !prev.includeOverlay, encodedBlob: null } : prev,
    );
  }, []);

  const exportAndSaveTimelapse = useCallback(async () => {
    if (!pendingTimelapseSave || pendingTimelapseSave.encoding) return;
    setPendingTimelapseSave((prev) =>
      prev ? { ...prev, encoding: true, saveError: null } : prev,
    );
    try {
      if (platformSupport.supported && platformSupport.engine === "native_expo_camera") {
        const frames = pendingTimelapseSave.frames;
        let savedAny = false;
        for (const uri of frames) {
          if (await saveNativeFileToGallery(uri)) savedAny = true;
        }
        if (!savedAny && frames.length > 0) {
          setPendingTimelapseSave((prev) =>
            prev ? { ...prev, encoding: false, saveError: "permission_denied" } : prev,
          );
          return;
        }
        setPendingTimelapseSave(null);
        releaseAllCameraResources();
        return;
      }
      const blob =
        pendingTimelapseSave.encodedBlob ??
        (await encodeTimelapseToWebM({
          frames: pendingTimelapseSave.frames,
          overlayText: pendingTimelapseSave.overlayText,
          includeOverlay: pendingTimelapseSave.includeOverlay,
        }));
      const res = await saveVideoBlobToDevice(blob, `pulfors-timelapse-${Date.now()}.webm`);
      if (!res.ok) {
        setPendingTimelapseSave((prev) =>
          prev ? { ...prev, encodedBlob: blob, encoding: false, saveError: res.error } : prev,
        );
        return;
      }
      setPendingTimelapseSave(null);
      releaseAllCameraResources();
    } catch (err) {
      setPendingTimelapseSave((prev) =>
        prev ? { ...prev, encoding: false, saveError: String(err) } : prev,
      );
    }
  }, [pendingTimelapseSave, releaseAllCameraResources]);

  const discardPendingTimelapse = useCallback(() => {
    setPendingTimelapseSave(null);
    releaseAllCameraResources();
  }, [releaseAllCameraResources]);

  const recordBeatClick = useCallback(
    (beatIndex: number, beatType: BeatType, clickBpm: number, soundSet: string) => {
      if (ownerRef.current !== "beat_timelapse") return;
      const now = Date.now();
      statsTrackerRef.current?.recordBpm(clickBpm);
      clickTimelineRef.current.record({
        timestampMs: now,
        beatIndex,
        beatType,
        bpm: clickBpm,
        soundSet,
      });
    },
    [],
  );

  // ── Note Mode Normal Video Recording ────────────────────────────────────────

  const openNotePreview = useCallback(async () => {
    await acquirePreviewStream("note_normal");
  }, [acquirePreviewStream]);

  const startNoteRecording = useCallback(() => {
    const isNativeCam = platformSupport.supported && platformSupport.engine === "native_expo_camera";
    if (
      ownerRef.current !== "note_normal" ||
      statusRef.current !== "preview" ||
      (!isNativeCam && !streamRef.current)
    ) {
      return;
    }
    noteStartedAtRef.current = Date.now();
    if (isNativeCam) {
      nativeVideoRecordingRef.current = false;
      nativeVideoPromiseRef.current = null;
      setElapsedSec(0);
      setStatus("recording");
      statusRef.current = "recording";
      if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = setInterval(() => {
        if (statusRef.current === "recording") {
          setElapsedSec((prev) => prev + 1);
        }
      }, 1000);
      if (!isNoteQueuePlayingRef.current) {
        startNoteQueue();
      }
      // Fallback start in case CameraView was already ready before this tick.
      setTimeout(() => {
        if (
          ownerRef.current === "note_normal" &&
          statusRef.current === "recording" &&
          !nativeVideoRecordingRef.current
        ) {
          const recPromise = startNativeVideoRecording(nativeCameraRef);
          if (recPromise) {
            nativeVideoRecordingRef.current = true;
            nativeVideoPromiseRef.current = recPromise;
          }
        }
      }, 350);
      return;
    }
    if (typeof MediaRecorder === "undefined" || !streamRef.current) return;
    const mimeType = pickSupportedVideoMimeType();
    noteChunksRef.current = [];
    const recorder = new MediaRecorder(streamRef.current, {
      mimeType,
      videoBitsPerSecond: 4_000_000,
    });
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) noteChunksRef.current.push(ev.data);
    };
    recorder.start(1000);
    recorderRef.current = recorder;
    setElapsedSec(0);
    setStatus("recording");
    statusRef.current = "recording";
    if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    elapsedTimerRef.current = setInterval(() => {
      if (statusRef.current === "recording") {
        setElapsedSec((prev) => prev + 1);
      }
    }, 1000);
    // Starting Note recording also starts the current Note queue.
    if (!isNoteQueuePlayingRef.current) {
      startNoteQueue();
    }
  }, [platformSupport, startNoteQueue]);

  /**
   * Plays a one-measure count-in, then hands off to the queue. Clicks and the
   * queue's first beat are all placed on the audio clock up front, so the gap
   * from the last count-in click to beat one is exactly one beat. Timers here
   * only drive the on-screen counter and the recorder state.
   */
  const runNoteCountIn = useCallback(
    (onReady: () => void, startQueue: boolean) => {
      cancelNoteCountIn();
      const spec = getCurrentNoteCountInSpec();
      if (!spec || spec.beatsPerMeasure <= 0) {
        if (startQueue) startNoteQueue();
        onReady();
        return;
      }
      const epoch = ++countInEpochRef.current;
      const beatMs = computeNoteCountInBeatMs({
        bpm: spec.effectiveBpm,
        denominator: spec.denominator,
      });
      setStatus("count_in");
      statusRef.current = "count_in";
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const countInStart = now + NOTE_COUNT_IN_LEAD_MS;
      const firstBeatAt = countInStart + spec.beatsPerMeasure * beatMs;
      for (let i = 0; i < spec.beatsPerMeasure; i += 1) {
        const at = countInStart + i * beatMs;
        const cancel = scheduleCountInClick?.(i, i === 0, at);
        if (cancel) countInClickCancelsRef.current.push(cancel);
        const id = setTimeout(() => {
          if (countInEpochRef.current !== epoch) return;
          setNoteCountInBeat(i + 1);
        }, Math.max(0, Math.round(at - now)));
        countInTimersRef.current.push(id);
      }
      if (startQueue) {
        // Prepare now; the queue's first beat waits for the scheduled time.
        countInQueueScheduledRef.current = true;
        startNoteQueue(firstBeatAt);
      }
      const doneId = setTimeout(() => {
        if (countInEpochRef.current !== epoch) return;
        countInQueueScheduledRef.current = false;
        countInClickCancelsRef.current = [];
        setNoteCountInBeat(null);
        onReady();
      }, Math.max(0, Math.round(firstBeatAt - now)));
      countInTimersRef.current.push(doneId);
    },
    [cancelNoteCountIn, getCurrentNoteCountInSpec, scheduleCountInClick, startNoteQueue],
  );

  const resumeNoteRecordingWithCountIn = useCallback(() => {
    if (ownerRef.current !== "note_normal") return;
    runNoteCountIn(() => {
      try {
        if (recorderRef.current?.state === "paused") recorderRef.current.resume();
      } catch {
        /* ignore */
      }
      setStatus("recording");
      statusRef.current = "recording";
    }, !isNoteQueuePlayingRef.current);
  }, [runNoteCountIn]);

  const restartNoteQueueWhileRecording = useCallback(() => {
    if (ownerRef.current !== "note_normal" || statusRef.current !== "recording") {
      startNoteQueue();
      return;
    }
    runNoteCountIn(() => {
      setStatus("recording");
      statusRef.current = "recording";
    }, true);
  }, [runNoteCountIn, startNoteQueue]);

  const stopNoteRecording = useCallback(() => {
    if (ownerRef.current !== "note_normal") return;
    cancelNoteCountIn();
    clearTimers();
    const durationSec = Math.max(1, Math.round((Date.now() - noteStartedAtRef.current) / 1000));
    if (platformSupport.supported && platformSupport.engine === "native_expo_camera") {
      const pendingPromise = nativeVideoPromiseRef.current;
      nativeVideoRecordingRef.current = false;
      nativeVideoPromiseRef.current = null;
      stopNativeVideoRecording(nativeCameraRef);
      const finishNative = (uri: string | null) => {
        setStatus("saving");
        setPendingNoteSave({
          blob: null,
          nativeUri: uri,
          durationSec,
          saveError: uri ? null : "Recording file unavailable.",
        });
      };
      if (pendingPromise) {
        void pendingPromise.then(finishNative);
      } else {
        finishNative(null);
      }
      return;
    }
    const rec = recorderRef.current;
    const finalize = () => {
      const mimeType = rec?.mimeType || "video/webm";
      const blob = new Blob(noteChunksRef.current, { type: mimeType });
      stopMediaStream(streamRef.current);
      streamRef.current = null;
      setLiveStream(null);
      recorderRef.current = null;
      setStatus("saving");
      setPendingNoteSave({ blob, durationSec, saveError: null });
    };
    if (rec && rec.state !== "inactive") {
      rec.onstop = finalize;
      try {
        rec.stop();
      } catch {
        finalize();
      }
    } else {
      finalize();
    }
  }, [cancelNoteCountIn, clearTimers, platformSupport]);

  const onNoteQueueFinished = useCallback(
    (endReason: "manual" | "measure_complete") => {
      if (ownerRef.current !== "note_normal") return;
      if (shouldEndNoteRecordingOnQueueFinish(endReason)) {
        stopNoteRecording();
      }
      // On manual queue stop, Note recording continues uninterrupted!
    },
    [stopNoteRecording],
  );

  const savePendingNoteVideo = useCallback(async () => {
    if (!pendingNoteSave) return;
    if (platformSupport.supported && platformSupport.engine === "native_expo_camera") {
      if (!pendingNoteSave.nativeUri) {
        setPendingNoteSave((prev) =>
          prev ? { ...prev, saveError: "Recording file unavailable." } : prev,
        );
        return;
      }
      const saved = await saveNativeFileToGallery(pendingNoteSave.nativeUri);
      if (!saved) {
        setPendingNoteSave((prev) =>
          prev ? { ...prev, saveError: "permission_denied" } : prev,
        );
        return;
      }
      setPendingNoteSave(null);
      releaseAllCameraResources();
      return;
    }
    if (!pendingNoteSave.blob) return;
    const res = await saveVideoBlobToDevice(
      pendingNoteSave.blob,
      `pulfors-note-${Date.now()}.webm`,
    );
    if (!res.ok) {
      setPendingNoteSave((prev) => (prev ? { ...prev, saveError: res.error } : prev));
      return;
    }
    setPendingNoteSave(null);
    releaseAllCameraResources();
  }, [pendingNoteSave, platformSupport, releaseAllCameraResources]);

  const discardPendingNoteVideo = useCallback(() => {
    setPendingNoteSave(null);
    releaseAllCameraResources();
  }, [releaseAllCameraResources]);

  // ── AppState / visibilitychange lifecycle ───────────────────────────────────
  useEffect(() => {
    const handleBackground = () => {
      const currentOwner = ownerRef.current;
      const currentStatus = statusRef.current;
      if (!currentOwner || currentStatus === "idle" || currentStatus === "saving") return;

      if (currentOwner === "beat_timelapse") {
        // Background pauses capture & buffer, while metronome keeps playing!
        wasRecordingBeforeBgRef.current = currentStatus === "recording";
        if (currentStatus === "recording") {
          statsTrackerRef.current?.pauseCapture(Date.now());
          if (timelapseTimerRef.current) {
            clearInterval(timelapseTimerRef.current);
            timelapseTimerRef.current = null;
          }
          try {
            if (recorderRef.current?.state === "recording") recorderRef.current.pause();
          } catch {
            /* ignore */
          }
          setStatus("paused_background");
        }
      } else if (currentOwner === "note_normal") {
        // Background pauses BOTH Note recording AND Note queue; cancels any pending count-in.
        cancelNoteCountIn();
        if (currentStatus === "recording" || currentStatus === "count_in") {
          try {
            if (recorderRef.current?.state === "recording") recorderRef.current.pause();
          } catch {
            /* ignore */
          }
          if (isNoteQueuePlayingRef.current) pauseNoteQueueForCamera();
          setStatus("paused_background");
        }
      }
    };

    const handleForeground = () => {
      const currentOwner = ownerRef.current;
      const currentStatus = statusRef.current;
      if (currentOwner === "beat_timelapse") {
        const hasLiveStream =
          !!streamRef.current &&
          streamRef.current.getTracks().some((tr) => tr.readyState === "live");
        const canAutoResume = shouldAutoResumeBeatTimelapseOnForeground({
          status: currentStatus,
          wasRecordingBeforeBackground: wasRecordingBeforeBgRef.current,
          hasCameraPermission: hasLiveStream,
        });
        if (canAutoResume) {
          wasRecordingBeforeBgRef.current = false;
          statsTrackerRef.current?.startCapture(Date.now());
          try {
            if (recorderRef.current?.state === "paused") recorderRef.current.resume();
          } catch {
            /* ignore */
          }
          setStatus("recording");
          statusRef.current = "recording";
          startTimelapseFrameInterval();
        } else if (currentStatus === "paused_background" && wasRecordingBeforeBgRef.current && !hasLiveStream) {
          wasRecordingBeforeBgRef.current = false;
          setStatus("paused_manual");
          setErrorMessage("resume_failed");
        }
      }
      // Note normal recording NEVER auto-resumes on foreground.
    };

    const appSub = AppState?.addEventListener?.("change", (next) => {
      if (next === "active") handleForeground();
      else handleBackground();
    });
    let visHandler: (() => void) | undefined;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      visHandler = () => {
        if (document.visibilityState === "visible") handleForeground();
        else handleBackground();
      };
      document.addEventListener("visibilitychange", visHandler);
    }
    return () => {
      appSub.remove();
      if (visHandler && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", visHandler);
      }
    };
  }, [cancelNoteCountIn, pauseNoteQueueForCamera, startTimelapseFrameInterval]);

  const getReplayClickEvents = useCallback(() => {
    if (!replaySelection || !replaySelection.clickOverlayEnabled) return [];
    const windowEndMs = replaySelection.fixedEndMs;
    const windowStartMs = windowEndMs - replaySelection.startOffsetSec * 1000;
    const effectiveOffsetMs = getEffectiveReplayClickOffsetMs(replaySelection);
    return clickTimelineRef.current.getEventsForWindow(
      windowStartMs,
      windowEndMs,
      effectiveOffsetMs,
    );
  }, [replaySelection]);

  return {
    owner,
    status,
    beatViewMode,
    errorMessage,
    platformSupport,
    liveStream,
    videoElementRef,
    nativeCameraRef,
    onNativeCameraReady,
    elapsedSec,
    frameCount,
    timelapseMemoryWarning,
    replaySelection,
    replayClipUrl,
    replayTrimRange,
    replaySavePromptVisible,
    setReplaySavePromptVisible,
    replaySaveError,
    pendingTimelapseSave,
    pendingNoteSave,
    noteCountInBeat,
    // Beat actions
    openBeatPreview,
    cancelPreview,
    startBeatTimelapse,
    toggleBeatViewMode,
    tapBeatCamera,
    enterBeatReplay,
    adjustReplayRange,
    toggleReplayClickOverlay,
    adjustReplayClickOffset,
    resetReplayClickOffset: handleResetReplayClickOffset,
    confirmReplaySave,
    exitReplayWithoutSaving: restoreAfterReplay,
    finishBeatTimelapse,
    toggleTimelapseOverlay,
    exportAndSaveTimelapse,
    discardPendingTimelapse,
    recordBeatClick,
    getReplayClickEvents,
    // Note actions
    openNotePreview,
    startNoteRecording,
    resumeNoteRecordingWithCountIn,
    restartNoteQueueWhileRecording,
    stopNoteRecording,
    onNoteQueueFinished,
    savePendingNoteVideo,
    discardPendingNoteVideo,
    cancelNoteCountIn,
    releaseAllCameraResources,
  };
}
