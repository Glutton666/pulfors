import {
  DEFAULT_PRACTICE_CAMERA_SETTINGS,
  REPLAY_MAX_SEC,
  REPLAY_MIN_SEC,
  TIMELAPSE_END_HOLD_MS,
  TIMELAPSE_MAX_INTERVAL_SEC,
  TIMELAPSE_MIN_INTERVAL_SEC,
  TIMELAPSE_OUTPUT_FPS,
  type PracticeCameraMode,
  type PracticeCameraSettings,
  type PracticeCameraStatus,
  type PracticeClickEvent,
  type PracticeReplaySelection,
  type PracticeSessionStats,
  type PrePauseSnapshot,
  type PreReplaySnapshot,
  PRACTICE_CAMERA_RESOLUTIONS,
  TIMELAPSE_FRAME_ESTIMATE_BYTES,
  TIMELAPSE_MEMORY_WARN_BYTES,
  type PracticeCameraResolution,
} from "./practice-camera-types";

export function clampTimelapseInterval(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_PRACTICE_CAMERA_SETTINGS.timelapseIntervalSec;
  }
  return Math.max(
    TIMELAPSE_MIN_INTERVAL_SEC,
    Math.min(TIMELAPSE_MAX_INTERVAL_SEC, Math.round(value)),
  );
}

export function sanitizePracticeCameraSettings(
  value: unknown,
): PracticeCameraSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_PRACTICE_CAMERA_SETTINGS };
  }
  const raw = value as Record<string, unknown>;
  return {
    facing: raw.facing === "back" ? "back" : "front",
    micEnabled:
      typeof raw.micEnabled === "boolean"
        ? raw.micEnabled
        : DEFAULT_PRACTICE_CAMERA_SETTINGS.micEnabled,
    timelapseIntervalSec: clampTimelapseInterval(raw.timelapseIntervalSec),
    replayClickOverlayDefault:
      typeof raw.replayClickOverlayDefault === "boolean"
        ? raw.replayClickOverlayDefault
        : DEFAULT_PRACTICE_CAMERA_SETTINGS.replayClickOverlayDefault,
    resolution: PRACTICE_CAMERA_RESOLUTIONS.includes(raw.resolution as PracticeCameraResolution)
      ? raw.resolution as PracticeCameraResolution
      : DEFAULT_PRACTICE_CAMERA_SETTINGS.resolution,
    noteRecordMediaEnabled:
      typeof raw.noteRecordMediaEnabled === "boolean"
        ? raw.noteRecordMediaEnabled
        : DEFAULT_PRACTICE_CAMERA_SETTINGS.noteRecordMediaEnabled,
    noteRecordMetronomeEnabled:
      typeof raw.noteRecordMetronomeEnabled === "boolean"
        ? raw.noteRecordMetronomeEnabled
        : DEFAULT_PRACTICE_CAMERA_SETTINGS.noteRecordMetronomeEnabled,
  };
}

/**
 * Resolves independent media & metronome playback rights for Note mode.
 * Outside an active Note ON AIR session, both always remain allowed.
 * During Note ON AIR recording, each source can be independently enabled or disabled
 * (both ON, media-only, metronome-only, or both OFF).
 */
export function resolveNoteRecordingAudioPolicy(
  isNoteCameraActive: boolean,
  settings: Pick<PracticeCameraSettings, "noteRecordMediaEnabled" | "noteRecordMetronomeEnabled">,
): { allowMedia: boolean; allowMetronome: boolean } {
  if (!isNoteCameraActive) {
    return { allowMedia: true, allowMetronome: true };
  }
  return {
    allowMedia: settings.noteRecordMediaEnabled,
    allowMetronome: settings.noteRecordMetronomeEnabled,
  };
}

export function resolveNoteCameraAudioPolicy(
  camera: { owner?: PracticeCameraMode | null; status?: PracticeCameraStatus } | null | undefined,
  settings: Pick<PracticeCameraSettings, "noteRecordMediaEnabled" | "noteRecordMetronomeEnabled">,
): { allowMedia: boolean; allowMetronome: boolean } {
  const active =
    camera?.owner === "note_normal" &&
    (camera.status === "recording" || camera.status === "count_in" || camera.status === "preview");
  return resolveNoteRecordingAudioPolicy(active, settings);
}

/** Estimated stored timelapse frame data, in MB, for a session of `minutes`. */
export function estimateTimelapseMemoryMB(
  resolution: PracticeCameraResolution,
  intervalSec: number,
  minutes = 60,
): number {
  const frames = Math.ceil((minutes * 60) / clampTimelapseInterval(intervalSec));
  return Math.round((frames * TIMELAPSE_FRAME_ESTIMATE_BYTES[resolution]) / (1024 * 1024));
}

export function shouldWarnTimelapseMemory(storedBytes: number): boolean {
  return Number.isFinite(storedBytes) && storedBytes >= TIMELAPSE_MEMORY_WARN_BYTES;
}

/**
 * Single camera ownership check across Beat timelapse and Note normal recording.
 * Rejects re-acquisition while ANY session (including the same owner) is active
 * so repeated ON AIR presses cannot overwrite a live stream or discard footage.
 */
export function canAcquireCameraOwner(
  currentOwner: PracticeCameraMode | null,
  currentStatus: PracticeCameraStatus,
  _requested: PracticeCameraMode,
): boolean {
  return currentOwner === null || currentStatus === "idle" || currentStatus === "error";
}

/**
 * Beat timelapse manual tap pause/resume:
 * - Pausing records which of camera/metronome were active.
 * - Resuming ONLY restores items that were active before the pause.
 */
export function computeBeatTapPauseResult(
  cameraCurrentlyRecording: boolean,
  metronomeCurrentlyPlaying: boolean,
): PrePauseSnapshot {
  return {
    cameraWasRecording: cameraCurrentlyRecording,
    metronomeWasPlaying: metronomeCurrentlyPlaying,
  };
}

export function computeBeatTapResumeActions(snapshot: PrePauseSnapshot): {
  resumeCamera: boolean;
  resumeMetronome: boolean;
} {
  return {
    resumeCamera: snapshot.cameraWasRecording,
    resumeMetronome: snapshot.metronomeWasPlaying,
  };
}

/**
 * Beat timelapse background/foreground policy:
 * - Background pauses capture/buffer while metronome continues.
 * - Foreground auto-resumes ONLY if it was actively recording before backgrounding
 *   and camera permission/hardware is still available.
 */
export function shouldAutoResumeBeatTimelapseOnForeground(params: {
  status: PracticeCameraStatus;
  wasRecordingBeforeBackground: boolean;
  osTerminated?: boolean;
  hasCameraPermission: boolean;
}): boolean {
  if (params.osTerminated) return false;
  if (!params.hasCameraPermission) return false;
  return params.status === "paused_background" && params.wasRecordingBeforeBackground;
}

/**
 * Note normal recording background/foreground policy:
 * - Background pauses BOTH recording and Note queue.
 * - Foreground NEVER auto-resumes; user must manually resume with 1-measure count-in.
 */
export function shouldAutoResumeNoteRecordingOnForeground(): false {
  return false;
}

/**
 * Right-drag 4-second hold tracker for ending Beat timelapse.
 * Ensures idempotent completion and clean cancellation on early release/return/background.
 */
export interface HoldEndProgress {
  active: boolean;
  elapsedMs: number;
  progress: number;
  remainingSeconds: number;
  completed: boolean;
}

export function evaluateEndHoldProgress(
  startedAtMs: number | null,
  nowMs: number,
  alreadyTriggered: boolean,
): HoldEndProgress {
  if (startedAtMs === null || alreadyTriggered) {
    return {
      active: false,
      elapsedMs: 0,
      progress: 0,
      remainingSeconds: Math.ceil(TIMELAPSE_END_HOLD_MS / 1000),
      completed: false,
    };
  }
  const elapsedMs = Math.max(0, nowMs - startedAtMs);
  const progress = Math.min(1, elapsedMs / TIMELAPSE_END_HOLD_MS);
  const remainingMs = Math.max(0, TIMELAPSE_END_HOLD_MS - elapsedMs);
  return {
    active: true,
    elapsedMs,
    progress,
    remainingSeconds: Math.ceil(remainingMs / 1000),
    completed: elapsedMs >= TIMELAPSE_END_HOLD_MS,
  };
}

/**
 * In landscape Beat mode:
 * - When `landscapeReversed === false`: Beat indicator is on the LEFT (larger 3/5), media is on the RIGHT (2/5).
 * - When `landscapeReversed === true`: Media is on the LEFT, Beat indicator is on the RIGHT.
 * Swapping for Replay moves the media/replay panel to the larger Beat-indicator side ONLY if it is not already there.
 */
export function shouldSwapLayoutForReplay(landscapeReversed: boolean): boolean {
  return !landscapeReversed;
}

export function createReplaySelection(params: {
  fixedEndMs: number;
  availableSec: number;
  initialSpanSec?: number;
  baseOffsetMs: number;
  defaultClickOverlay?: boolean;
}): PracticeReplaySelection {
  const maxAvailableSec = Math.max(
    REPLAY_MIN_SEC,
    Math.min(REPLAY_MAX_SEC, Math.floor(params.availableSec)),
  );
  const initial = params.initialSpanSec ?? Math.min(10, maxAvailableSec);
  const startOffsetSec = Math.max(
    REPLAY_MIN_SEC,
    Math.min(maxAvailableSec, Math.round(initial)),
  );
  return {
    fixedEndMs: params.fixedEndMs,
    startOffsetSec,
    maxAvailableSec,
    clickOverlayEnabled: params.defaultClickOverlay ?? false,
    baseOffsetMs: Number.isFinite(params.baseOffsetMs) ? params.baseOffsetMs : 0,
    replayOffsetMs: 0,
  };
}

/**
 * +/- knob drag in Replay:
 * - Dragging LEFT increases `startOffsetSec` (goes further back in time, up to maxAvailableSec <= 60s).
 * - Dragging RIGHT decreases `startOffsetSec` (moves closer to fixedEndMs, down to 1s).
 */
export function adjustReplayStartOffset(
  selection: PracticeReplaySelection,
  deltaSec: number,
): PracticeReplaySelection {
  const next = Math.max(
    REPLAY_MIN_SEC,
    Math.min(selection.maxAvailableSec, Math.round(selection.startOffsetSec + deltaSec)),
  );
  if (next === selection.startOffsetSec) return selection;
  return { ...selection, startOffsetSec: next };
}

/**
 * Effective click overlay offset in ms.
 * Applies capture-time `baseOffsetMs` once plus user's incremental `replayOffsetMs`.
 */
export function getEffectiveReplayClickOffsetMs(
  selection: Pick<PracticeReplaySelection, "baseOffsetMs" | "replayOffsetMs">,
): number {
  return Math.round(selection.baseOffsetMs + selection.replayOffsetMs);
}

export function resetReplayClickOffset(
  selection: PracticeReplaySelection,
): PracticeReplaySelection {
  return { ...selection, replayOffsetMs: 0 };
}

export function computeReplayExitRestore(snapshot: PreReplaySnapshot): {
  restoreLandscapeReversed: boolean;
  restoreViewMode: "camera" | "media";
  resumeCamera: boolean;
  resumeMetronomeFromBeatOne: boolean;
} {
  return {
    restoreLandscapeReversed: snapshot.previousLandscapeReversed,
    restoreViewMode: snapshot.previousViewMode,
    resumeCamera: snapshot.cameraWasRecording,
    resumeMetronomeFromBeatOne: snapshot.metronomeWasPlaying,
  };
}

/**
 * Tracks active practice time (excluding pauses, count-in, replay),
 * capture active time, frame count, and played BPM min/max.
 */
export class PracticeStatsTracker {
  private startedAtMs: number;
  private activePracticeMs = 0;
  private practiceSegmentStartMs: number | null = null;
  private captureActiveMs = 0;
  private captureSegmentStartMs: number | null = null;
  private minBpm: number | null = null;
  private maxBpm: number | null = null;
  private frameCount = 0;

  constructor(startedAtMs: number) {
    this.startedAtMs = startedAtMs;
  }

  startPractice(nowMs: number, bpm: number): void {
    if (this.practiceSegmentStartMs === null) {
      this.practiceSegmentStartMs = nowMs;
    }
    this.recordBpm(bpm);
  }

  pausePractice(nowMs: number): void {
    if (this.practiceSegmentStartMs !== null) {
      this.activePracticeMs += Math.max(0, nowMs - this.practiceSegmentStartMs);
      this.practiceSegmentStartMs = null;
    }
  }

  startCapture(nowMs: number): void {
    if (this.captureSegmentStartMs === null) {
      this.captureSegmentStartMs = nowMs;
    }
  }

  pauseCapture(nowMs: number): void {
    if (this.captureSegmentStartMs !== null) {
      this.captureActiveMs += Math.max(0, nowMs - this.captureSegmentStartMs);
      this.captureSegmentStartMs = null;
    }
  }

  recordBpm(bpm: number): void {
    if (!Number.isFinite(bpm) || bpm <= 0) return;
    const rounded = Math.round(bpm);
    this.minBpm = this.minBpm === null ? rounded : Math.min(this.minBpm, rounded);
    this.maxBpm = this.maxBpm === null ? rounded : Math.max(this.maxBpm, rounded);
  }

  recordTimelapseFrame(): void {
    this.frameCount += 1;
  }

  snapshot(nowMs: number): PracticeSessionStats {
    const activePracticeMs =
      this.activePracticeMs +
      (this.practiceSegmentStartMs !== null
        ? Math.max(0, nowMs - this.practiceSegmentStartMs)
        : 0);
    const captureActiveMs =
      this.captureActiveMs +
      (this.captureSegmentStartMs !== null
        ? Math.max(0, nowMs - this.captureSegmentStartMs)
        : 0);
    return {
      startedAtMs: this.startedAtMs,
      endedAtMs: Math.max(this.startedAtMs, nowMs),
      activePracticeMs,
      captureActiveMs,
      minBpm: this.minBpm,
      maxBpm: this.maxBpm,
      frameCount: this.frameCount,
      outputFps: TIMELAPSE_OUTPUT_FPS,
    };
  }
}

export function getTimelapseOutputDurationSec(stats: PracticeSessionStats): number {
  return stats.frameCount / stats.outputFps;
}

function formatClockHHMM(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatTimelapseOverlayText(
  stats: PracticeSessionStats,
  language: string,
): string {
  const timeRange = `${formatClockHHMM(stats.startedAtMs)}~${formatClockHHMM(stats.endedAtMs)}`;
  const practiceMin = Math.max(0, Math.round(stats.activePracticeMs / 60000));
  const practiceSec = Math.max(0, Math.round(stats.activePracticeMs / 1000));
  const durationText =
    practiceMin >= 1
      ? language === "ko"
        ? `연습 ${practiceMin}분`
        : `Practice ${practiceMin}m`
      : language === "ko"
        ? `연습 ${practiceSec}초`
        : `Practice ${practiceSec}s`;
  const bpmText =
    stats.minBpm !== null && stats.maxBpm !== null
      ? stats.minBpm === stats.maxBpm
        ? `${stats.minBpm} BPM`
        : `${stats.minBpm}~${stats.maxBpm} BPM`
      : language === "ko"
        ? "BPM 기록 없음"
        : "No BPM";
  return `${timeRange} · ${durationText} · ${bpmText}`;
}

/**
 * Stores historical metronome click events during capture so recent replay
 * can align earphone click overlays to actual played tempo, accents, and pauses.
 */
export class PracticeClickTimeline {
  private events: PracticeClickEvent[] = [];
  private readonly maxRetentionMs: number;

  constructor(maxRetentionMs = (REPLAY_MAX_SEC + 15) * 1000) {
    this.maxRetentionMs = maxRetentionMs;
  }

  record(event: PracticeClickEvent): void {
    this.events.push(event);
    const cutoff = event.timestampMs - this.maxRetentionMs;
    if (this.events.length > 64 && this.events[0].timestampMs < cutoff) {
      this.events = this.events.filter((e) => e.timestampMs >= cutoff);
    }
  }

  /**
   * Returns click events mapped to relative milliseconds `[0, windowDurationMs]`
   * for a replay clip spanning `[windowStartMs, windowEndMs]`.
   */
  getEventsForWindow(
    windowStartMs: number,
    windowEndMs: number,
    effectiveOffsetMs: number,
  ): Array<PracticeClickEvent & { relativeMs: number }> {
    const durationMs = Math.max(0, windowEndMs - windowStartMs);
    const result: Array<PracticeClickEvent & { relativeMs: number }> = [];
    for (const ev of this.events) {
      const relativeMs = ev.timestampMs - windowStartMs + effectiveOffsetMs;
      if (relativeMs >= 0 && relativeMs <= durationMs) {
        result.push({ ...ev, relativeMs });
      }
    }
    return result;
  }

  clear(): void {
    this.events = [];
  }

  size(): number {
    return this.events.length;
  }
}

/**
 * Computes effective Note queue count-in beat interval (ms) for 1-measure count-in
 * on Note recording resume or queue restart while recording.
 */
export function computeNoteCountInBeatMs(params: {
  bpm: number;
  denominator: 2 | 4 | 8;
}): number {
  const safeBpm = Math.max(20, Math.min(300, params.bpm || 120));
  const denomScale = params.denominator === 8 ? 0.5 : params.denominator === 2 ? 2 : 1;
  return (60000 / safeBpm) * denomScale;
}

/**
 * Evaluates what should happen to Note normal recording when the Note queue ends.
 * - Natural completion ("measure_complete"): ends recording.
 * - Manual stop ("manual"): keeps recording running!
 */
export function shouldEndNoteRecordingOnQueueFinish(
  endReason: "manual" | "measure_complete",
): boolean {
  return endReason === "measure_complete";
}
