import { requireOptionalNativeModule } from "expo-modules-core";

export interface PracticeVideoClip {
  uri: string;
  startMs: number;
  /** Clamped to the end of the file. */
  endMs: number;
}

export interface PracticeVideoNative {
  /**
   * Upright JPEG stills at `offsetMs`, `offsetMs + intervalMs`, ... of a video
   * file. `maxSize` limits the longer side in pixels.
   */
  extractFrames(uri: string, intervalMs: number, offsetMs: number, maxSize: number):
    Promise<{ frames: string[]; durationMs: number }>;
  /** Encodes stills into one silent H.264 MP4; `overlayText` is burned in. */
  encodeFrames(frames: string[], fps: number, overlayText: string | null): Promise<string>;
  /** Joins parts of recordings made with the same camera settings into one MP4. */
  joinClips(clips: PracticeVideoClip[]): Promise<{ uri: string; durationMs: number }>;
}

/** Null on web and in app builds made before this module existed. */
export default requireOptionalNativeModule<PracticeVideoNative>("PracticeVideo");
