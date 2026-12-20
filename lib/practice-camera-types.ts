import type { BeatType } from "./metronome-engine";

export type PracticeCameraFacing = "front" | "back";

export interface PracticeCameraSettings {
  /** Front camera by default; changeable only in Settings. */
  facing: PracticeCameraFacing;
  /** Default ON for normal recording & recent replay. Timelapse output is always silent. */
  micEnabled: boolean;
  /** Timelapse capture interval in seconds: default 2, valid range 1..10. */
  timelapseIntervalSec: number;
  /** Default OFF; user-enabled earphone click overlay in recent replay. */
  replayClickOverlayDefault: boolean;
  /** Camera and timelapse frame resolution. Higher uses more memory and heat. */
  resolution: PracticeCameraResolution;
  /** Play attached media (video/audio) during Note mode ON AIR recording. Default ON. */
  noteRecordMediaEnabled: boolean;
  /** Play metronome clicks during Note mode ON AIR recording. Default ON. */
  noteRecordMetronomeEnabled: boolean;
}

export type PracticeCameraResolution = "480p" | "720p" | "1080p";
export const PRACTICE_CAMERA_RESOLUTIONS: readonly PracticeCameraResolution[] = ["480p", "720p", "1080p"];
/** Longest frame side for each resolution (16:9). */
export const PRACTICE_CAMERA_MAX_WIDTH: Record<PracticeCameraResolution, number> = {
  "480p": 854,
  "720p": 1280,
  "1080p": 1920,
};
/**
 * Rough in-memory size of one stored timelapse frame (JPEG q0.85 as a data URL).
 * Used only for user-facing estimates; real size depends on the scene.
 */
export const TIMELAPSE_FRAME_ESTIMATE_BYTES: Record<PracticeCameraResolution, number> = {
  "480p": 60_000,
  "720p": 140_000,
  "1080p": 300_000,
};
/** Above this much stored frame data, warn that a phone browser may stall or close the tab. */
export const TIMELAPSE_MEMORY_WARN_BYTES = 300 * 1024 * 1024;

export const DEFAULT_PRACTICE_CAMERA_SETTINGS: PracticeCameraSettings = {
  facing: "front",
  micEnabled: true,
  timelapseIntervalSec: 2,
  replayClickOverlayDefault: false,
  resolution: "720p",
  noteRecordMediaEnabled: true,
  noteRecordMetronomeEnabled: true,
};

export const TIMELAPSE_OUTPUT_FPS = 30 as const;
export const TIMELAPSE_MIN_INTERVAL_SEC = 1;
export const TIMELAPSE_MAX_INTERVAL_SEC = 10;
export const REPLAY_MIN_SEC = 1;
export const REPLAY_MAX_SEC = 60;
export const TIMELAPSE_END_HOLD_MS = 4000;

export type PracticeCameraMode = "beat_timelapse" | "note_normal";

export type PracticeCameraStatus =
  | "idle"
  | "preview"
  | "recording"
  | "paused_manual"
  | "paused_background"
  | "paused_replay"
  | "count_in"
  | "saving"
  | "error";

export type PracticeCameraPlatformSupport =
  | { supported: true; engine: "web_mediarecorder" | "native_expo_camera" }
  | { supported: false; reason: "native_dev_build_required" | "browser_unsupported" };

export interface PracticeClickEvent {
  /** Monotonic timestamp in ms (performance.now / Date.now synced to session clock). */
  timestampMs: number;
  beatIndex: number;
  beatType: BeatType;
  bpm: number;
  soundSet: string;
}

export interface PracticeSessionStats {
  startedAtMs: number;
  endedAtMs: number;
  /** Active metronome/practice duration in ms (excludes count-in, pauses, replay). */
  activePracticeMs: number;
  /** Total time camera was actively capturing (excludes background/manual pauses/replay). */
  captureActiveMs: number;
  /** Actual played minimum BPM (null if metronome never played). */
  minBpm: number | null;
  /** Actual played maximum BPM (null if metronome never played). */
  maxBpm: number | null;
  /** Number of timelapse frames captured (for 30FPS output length calculation). */
  frameCount: number;
  outputFps: typeof TIMELAPSE_OUTPUT_FPS;
}

export interface PracticeReplaySelection {
  /** Fixed end timestamp (ms) locked at the moment left-drag began. */
  fixedEndMs: number;
  /** How many seconds before fixedEndMs the selected clip starts (1..60). */
  startOffsetSec: number;
  /** Maximum available buffered seconds at the time replay entered. */
  maxAvailableSec: number;
  /** Whether historical click overlay is enabled (default OFF). */
  clickOverlayEnabled: boolean;
  /** Capture-time audio offset in ms (applied once, never doubled). */
  baseOffsetMs: number;
  /** Additional user-tuned offset in replay in ms (resettable to 0). */
  replayOffsetMs: number;
}

export interface PrePauseSnapshot {
  cameraWasRecording: boolean;
  metronomeWasPlaying: boolean;
}

export interface PreReplaySnapshot {
  cameraWasRecording: boolean;
  metronomeWasPlaying: boolean;
  previousLandscapeReversed: boolean;
  previousViewMode: "camera" | "media";
}

export interface NoteCountInSpec {
  beatsPerMeasure: number;
  denominator: 2 | 4 | 8;
  effectiveBpm: number;
  queueIndex: number;
  epoch: number;
}
