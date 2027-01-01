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
  TIMELAPSE_OUTPUT_FPS,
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
  deleteNativeFile,
  getPracticeVideoNative,
  requestNativeCameraPermissions,
  saveNativeFileToGallery,
  startNativeVideoRecording,
  stopNativeVideoRecording,
} from "@/lib/practice-camera-native";
import { NativePracticeRecorder } from "@/lib/practice-camera-recorder";
import { NoteVideoRecorder } from "@/lib/note-video-recorder";
import { logger } from "@/lib/logger";
import { acquireAudioSession, releaseAudioSession } from "@/lib/audio-session";

export interface UsePracticeCameraParams {
  settings: PracticeCameraSettings;
  isMetronomePlaying: boolean;
  bpm: number;
  audioOffsetMs: number;
  language: string;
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

const AUDIO_SESSION_CALLER = "practiceCamera";

/** Room before the first count-in click so scheduling never lands in the past. */
const NOTE_COUNT_IN_LEAD_MS = 150;
/** Longest wait for the camera before the queue starts without it. */
const NOTE_CAMERA_WAIT_MS = 4000;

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
  /** The app could not prepare the recent recording. */
  const [replayUnavailable, setReplayUnavailable] = useState(false);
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
  const nativeRecorderRef = useRef<NativePracticeRecorder | null>(null);
  const enteringReplayRef = useRef(false);
  const audioAcquiredRef = useRef(false);
  /** File joined for the replay that is open now. */
  const nativeReplayRef = useRef<{ uri: string; durationMs: number } | null>(null);
  const noteVideoRecorderRef = useRef<NoteVideoRecorder | null>(null);
  /** Set while the queue waits for the camera, so the video has its first beat. */
  const noteCameraWaitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  /** When the app left the screen; that time is not in the recording. */
  const notePausedAtRef = useRef<number | null>(null);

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
    if (noteCameraWaitRef.current) {
      clearTimeout(noteCameraWaitRef.current);
      noteCameraWaitRef.current = null;
    }
  }, []);

  /** Stops adding to the timelapse and the replay; the session stays open. */
  const pauseTimelapseCapture = useCallback((): Promise<void> => {
    if (timelapseTimerRef.current) {
      clearInterval(timelapseTimerRef.current);
      timelapseTimerRef.current = null;
    }
    try {
      if (recorderRef.current?.state === "recording") recorderRef.current.pause();
    } catch {
      /* ignore */
    }
    return nativeRecorderRef.current?.pause() ?? Promise.resolve();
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

  const discardNativeReplay = useCallback(() => {
    if (nativeReplayRef.current) deleteNativeFile(nativeReplayRef.current.uri);
    nativeReplayRef.current = null;
    setReplayUnavailable(false);
  }, []);

  const releaseCameraAudio = useCallback(() => {
    if (!audioAcquiredRef.current) return;
    audioAcquiredRef.current = false;
    void releaseAudioSession(AUDIO_SESSION_CALLER);
  }, []);

  const releaseAllCameraResources = useCallback(() => {
    cancelNoteCountIn();
    stopRecorderAndStream();
    revokeReplayUrl();
    if (nativeRecorderRef.current) {
      nativeRecorderRef.current.dispose();
      nativeRecorderRef.current = null;
    }
    noteVideoRecorderRef.current?.discard();
    noteVideoRecorderRef.current = null;
    releaseCameraAudio();
    discardNativeReplay();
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
  }, [cancelNoteCountIn, stopRecorderAndStream, revokeReplayUrl, discardNativeReplay, releaseCameraAudio]);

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
    const nativeRecorder = nativeRecorderRef.current;
    if (nativeRecorder) {
      nativeRecorder.resume();
      timelapseTimerRef.current = setInterval(() => setFrameCount(nativeRecorder.frameCount()), 1000);
      return;
    }
    const captureOne = () => {
      if (statusRef.current !== "recording") return;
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
    captureOne();
    timelapseTimerRef.current = setInterval(captureOne, intervalMs);
  }, [settings.timelapseIntervalSec, settings.resolution]);

  /** Starts the queue that waited for the camera. */
  const startWaitingNoteQueue = useCallback(() => {
    if (!noteCameraWaitRef.current) return;
    clearTimeout(noteCameraWaitRef.current);
    noteCameraWaitRef.current = null;
    noteStartedAtRef.current = Date.now();
    notePausedAtRef.current = null;
    setElapsedSec(0);
    if (!isNoteQueuePlayingRef.current) startNoteQueue();
  }, [startNoteQueue]);

  const onNativeCameraReady = useCallback(() => {
    if (ownerRef.current !== "note_normal") return;
    if (statusRef.current !== "recording" && statusRef.current !== "count_in") return;
    if (noteVideoRecorderRef.current?.start()) startWaitingNoteQueue();
  }, [startWaitingNoteQueue]);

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
        if (mode === "beat_timelapse" && !getPracticeVideoNative()) {
          setOwner(mode);
          setStatus("error");
          setErrorMessage("native_dev_build_required");
          return false;
        }
        try {
          const perm = await requestNativeCameraPermissions(settings.micEnabled);
          if (!perm.granted) {
            setOwner(mode);
            setStatus("error");
            setErrorMessage("permission_denied");
            return false;
          }
          if (mode === "beat_timelapse" && settings.micEnabled) {
            // Recording must not take the metronome's audio session away.
            // Switched here, not when recording starts: by then the metronome
            // is opening its own output, and the switch could silence it.
            audioAcquiredRef.current = true;
            void acquireAudioSession(AUDIO_SESSION_CALLER, "recording");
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

    const video = isNativeCam ? getPracticeVideoNative() : null;
    if (video) {
      nativeRecorderRef.current = new NativePracticeRecorder({
        video,
        record: (maxSeconds) => startNativeVideoRecording(nativeCameraRef, maxSeconds),
        stopRecording: () => stopNativeVideoRecording(nativeCameraRef),
        deleteFile: deleteNativeFile,
        intervalMs: Math.max(1, Math.min(10, settings.timelapseIntervalSec)) * 1000,
        maxFrameSize: PRACTICE_CAMERA_MAX_WIDTH[settings.resolution],
        onFrames: (added) => {
          for (let i = 0; i < added; i += 1) tracker.recordTimelapseFrame();
        },
      });
    }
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
  }, [
    platformSupport, settings.resolution, settings.timelapseIntervalSec,
    startContinuousRingRecorder, startTimelapseFrameInterval, startMetronome,
  ]);

  // The open preview waits for the metronome, whatever starts it: the play
  // button, the stopwatch, the timer or a TOT start.
  const metronomeWasPlayingRef = useRef(isMetronomePlaying);
  useEffect(() => {
    const started = isMetronomePlaying && !metronomeWasPlayingRef.current;
    metronomeWasPlayingRef.current = isMetronomePlaying;
    if (started) startBeatTimelapse();
  }, [isMetronomePlaying, startBeatTimelapse]);

  const toggleBeatViewMode = useCallback(() => {
    setBeatViewMode((prev) => (prev === "camera" ? "media" : "camera"));
  }, []);

  const tapBeatCamera = useCallback(() => {
    if (ownerRef.current !== "beat_timelapse" || enteringReplayRef.current) return;
    const now = Date.now();
    if (statusRef.current === "recording") {
      prePauseSnapshotRef.current = computeBeatTapPauseResult(
        true,
        isMetronomePlayingRef.current,
      );
      statsTrackerRef.current?.pauseCapture(now);
      statsTrackerRef.current?.pausePractice(now);
      void pauseTimelapseCapture();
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
  }, [pauseMetronome, pauseTimelapseCapture, startMetronome, startTimelapseFrameInterval]);

  const rebuildReplayClipUrl = useCallback(
    (selection: PracticeReplaySelection) => {
      if (nativeRecorderRef.current) {
        const clip = nativeReplayRef.current;
        const endSec = (clip?.durationMs ?? 0) / 1000;
        const trim = clip
          ? { trimStartSec: Math.max(0, endSec - selection.startOffsetSec), trimEndSec: endSec }
          : null;
        replayTrimRangeRef.current = trim;
        setReplayTrimRange(trim);
        setReplayClipUrl(clip?.uri ?? null);
        return;
      }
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
      ownerRef.current !== "beat_timelapse" || enteringReplayRef.current ||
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
      previousViewMode: beatViewModeRef.current,
    };

    statsTrackerRef.current?.pauseCapture(now);
    statsTrackerRef.current?.pausePractice(now);
    const nativeRecorder = nativeRecorderRef.current;
    const captureStopped = pauseTimelapseCapture();
    if (wasMetronomePlaying) pauseMetronome();

    const openReplay = (availableSec: number) => {
      const selection = createReplaySelection({
        fixedEndMs: now,
        availableSec: Math.max(1, availableSec),
        baseOffsetMs: audioOffsetMs,
        defaultClickOverlay: settings.replayClickOverlayDefault,
      });
      setReplaySelection(selection);
      setReplaySaveError(null);
      setReplaySavePromptVisible(false);
      setStatus("paused_replay");

      rebuildReplayClipUrl(selection);
    };

    if (!nativeRecorder) {
      const frozen = ringBufferRef.current.freezeSnapshot(now);
      frozenReplayRef.current = frozen;
      openReplay(frozen.availableSec);
      return;
    }

    // The replay takes the place of the camera view, and removing the camera
    // before it has closed its file would lose the last seconds.
    const session = preReplaySnapshotRef.current;
    enteringReplayRef.current = true;
    void (async () => {
      await captureStopped;
      enteringReplayRef.current = false;
      if (preReplaySnapshotRef.current !== session) return;
      if (statusRef.current !== "recording" && statusRef.current !== "paused_manual") {
        preReplaySnapshotRef.current = null;
        return;
      }
      discardNativeReplay();
      openReplay(nativeRecorder.bufferedSeconds());
      const clip = await nativeRecorder.replayClip().catch((error) => {
        logger.warn("[practiceCamera] could not prepare the replay:", error);
        return null;
      });
      if (preReplaySnapshotRef.current !== session) {
        if (clip) deleteNativeFile(clip.uri);
        return;
      }
      nativeReplayRef.current = clip;
      setReplayUnavailable(!clip);
      if (!clip) return;
      const available = Math.max(1, Math.floor(clip.durationMs / 1000));
      setReplaySelection((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          maxAvailableSec: Math.min(prev.maxAvailableSec, available),
          startOffsetSec: Math.min(prev.startOffsetSec, available),
        };
        rebuildReplayClipUrl(next);
        return next;
      });
    })();
  }, [
    audioOffsetMs,
    discardNativeReplay,
    pauseMetronome,
    pauseTimelapseCapture,
    rebuildReplayClipUrl,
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
    discardNativeReplay();
    setReplayTrimRange(null);
    setReplaySelection(null);
    setReplaySavePromptVisible(false);
    setReplaySaveError(null);

    if (!snap) {
      setStatus("paused_manual");
      return;
    }
    const restore = computeReplayExitRestore(snap);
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
    discardNativeReplay,
    resumeMetronomeFromBeatOne,
    revokeReplayUrl,
    startTimelapseFrameInterval,
  ]);

  const confirmReplaySave = useCallback(async () => {
    if (nativeRecorderRef.current) {
      const clip = nativeReplayRef.current;
      const range = replayTrimRangeRef.current;
      const video = getPracticeVideoNative();
      if (!clip || !range || !video) {
        setReplaySaveError("No recorded replay clip available.");
        return;
      }
      try {
        const cut = await video.joinClips([
          { uri: clip.uri, startMs: range.trimStartSec * 1000, endMs: range.trimEndSec * 1000 },
        ]);
        const saved = await saveNativeFileToGallery(cut.uri);
        deleteNativeFile(cut.uri);
        if (saved) restoreAfterReplay();
        else setReplaySaveError("permission_denied");
      } catch (error) {
        setReplaySaveError(String(error));
      }
      return;
    }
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

  const finishBeatTimelapse = useCallback(async () => {
    if (ownerRef.current !== "beat_timelapse" || statusRef.current === "saving") return;
    const nativeRecorder = nativeRecorderRef.current;
    const now = Date.now();
    const tracker = statsTrackerRef.current;
    tracker?.pauseCapture(now);
    if (nativeRecorder) {
      setStatus("saving");
      statusRef.current = "saving";
      await pauseTimelapseCapture();
      releaseCameraAudio();
      if (nativeRecorderRef.current !== nativeRecorder) return;
    }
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
    const frames = nativeRecorder?.frames() ?? timelapseFramesRef.current.slice();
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
  }, [language, pauseTimelapseCapture, releaseCameraAudio, stopRecorderAndStream]);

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
        const video = getPracticeVideoNative();
        if (!video) throw new Error("native_dev_build_required");
        const uri = await video.encodeFrames(
          pendingTimelapseSave.frames,
          TIMELAPSE_OUTPUT_FPS,
          pendingTimelapseSave.includeOverlay ? pendingTimelapseSave.overlayText : null,
        );
        const saved = await saveNativeFileToGallery(uri);
        deleteNativeFile(uri);
        if (!saved) {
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
    notePausedAtRef.current = null;
    if (isNativeCam) {
      noteVideoRecorderRef.current = new NoteVideoRecorder({
        video: getPracticeVideoNative(),
        record: () => startNativeVideoRecording(nativeCameraRef),
        stopRecording: () => stopNativeVideoRecording(nativeCameraRef),
        deleteFile: deleteNativeFile,
      });
      setElapsedSec(0);
      setStatus("recording");
      statusRef.current = "recording";
      if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = setInterval(() => {
        if (statusRef.current === "recording") {
          setElapsedSec((prev) => prev + 1);
        }
      }, 1000);
      // The queue starts from onNativeCameraReady. A camera that never answers must not block practice.
      if (noteCameraWaitRef.current) clearTimeout(noteCameraWaitRef.current);
      noteCameraWaitRef.current = setTimeout(() => {
        noteVideoRecorderRef.current?.start();
        startWaitingNoteQueue();
      }, NOTE_CAMERA_WAIT_MS);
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
  }, [platformSupport, startNoteQueue, startWaitingNoteQueue]);

  /**
   * Plays a one-measure count-in, then hands off to the queue. Clicks and the
   * queue's first beat are all placed on the audio clock up front, so the gap
   * from the last count-in click to beat one is exactly one beat. Timers here
   * only drive the on-screen counter and the recorder state.
   */
  const runNoteCountIn = useCallback(
    (onReady: () => void, startQueue: boolean) => {
      cancelNoteCountIn();
      if (noteCameraWaitRef.current) {
        clearTimeout(noteCameraWaitRef.current);
        noteCameraWaitRef.current = null;
      }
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
      // The camera closed its file in the background; go on in a new one.
      noteVideoRecorderRef.current?.start();
      if (notePausedAtRef.current !== null) {
        noteStartedAtRef.current += Date.now() - notePausedAtRef.current;
        notePausedAtRef.current = null;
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
    const durationSec = Math.max(1, Math.round(((notePausedAtRef.current ?? Date.now()) - noteStartedAtRef.current) / 1000));
    if (platformSupport.supported && platformSupport.engine === "native_expo_camera") {
      const recorder = noteVideoRecorderRef.current;
      if (!recorder) return; // Already closing its file.
      noteVideoRecorderRef.current = null;
      void recorder.finish().then((uri) => {
        setStatus("saving");
        setPendingNoteSave({
          blob: null,
          nativeUri: uri,
          durationSec,
          saveError: uri ? null : "Recording file unavailable.",
        });
      });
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
          void pauseTimelapseCapture();
          setStatus("paused_background");
        }
      } else if (currentOwner === "note_normal") {
        // Background pauses BOTH Note recording AND Note queue; cancels any pending count-in.
        cancelNoteCountIn();
        if (noteCameraWaitRef.current) {
          clearTimeout(noteCameraWaitRef.current);
          noteCameraWaitRef.current = null;
        }
        if (currentStatus === "recording" || currentStatus === "count_in") {
          try {
            if (recorderRef.current?.state === "recording") recorderRef.current.pause();
          } catch {
            /* ignore */
          }
          if (isNoteQueuePlayingRef.current) pauseNoteQueueForCamera();
          notePausedAtRef.current ??= Date.now();
          setStatus("paused_background");
        }
      }
    };

    const handleForeground = () => {
      const currentOwner = ownerRef.current;
      const currentStatus = statusRef.current;
      if (currentOwner === "beat_timelapse") {
        // Inside the app the camera view reopens the camera by itself.
        const hasLiveStream = !!nativeRecorderRef.current || (
          !!streamRef.current &&
          streamRef.current.getTracks().some((tr) => tr.readyState === "live"));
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
  }, [cancelNoteCountIn, pauseNoteQueueForCamera, pauseTimelapseCapture, startTimelapseFrameInterval]);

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
    replayUnavailable,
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
