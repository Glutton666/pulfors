import type { PracticeVideoClip, PracticeVideoNative } from "@/modules/practice-video/src";
import { logger } from "./logger";
import { REPLAY_MAX_SEC } from "./practice-camera-types";

/** One recording file. A joined pair always covers the longest replay. */
export const SEGMENT_SECONDS = REPLAY_MAX_SEC;
const RETRY_MS = 500;
/** An unmounted camera may never answer; do not wait for it forever. */
const STOP_TIMEOUT_MS = 5000;

interface Segment { uri: string; durationMs: number }

export interface NativePracticeRecorderDeps {
  video: PracticeVideoNative;
  /** Starts one recording, or returns null while the camera is not ready. */
  record: (maxSeconds: number) => Promise<string | null> | null;
  stopRecording: () => void;
  deleteFile: (uri: string) => void;
  intervalMs: number;
  maxFrameSize: number;
  onFrames: (added: number) => void;
}

/**
 * Practice recording inside the app. The camera writes back-to-back files of
 * SEGMENT_SECONDS. Each finished file gives its timelapse stills and is then
 * kept only as long as "replay the last minute" may need it, so a long practice
 * does not fill the phone.
 */
export class NativePracticeRecorder {
  private wanted = false;
  private disposed = false;
  private active: { startedAt: number; done: Promise<void> } | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private work: Promise<void> = Promise.resolve();
  private segments: Segment[] = [];
  private stills: string[] = [];
  /** Time from the start of the next file to its first still. */
  private nextStillMs = 0;

  constructor(private readonly deps: NativePracticeRecorderDeps) {}

  resume(): void {
    this.wanted = true;
    this.startSegment();
  }

  /** Resolves once the last file is written and its stills are taken. */
  async pause(): Promise<void> {
    this.wanted = false;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const active = this.active;
    if (active) {
      this.deps.stopRecording();
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        active.done,
        new Promise<void>((resolve) => { timer = setTimeout(resolve, STOP_TIMEOUT_MS); }),
      ]);
      if (timer) clearTimeout(timer);
      if (this.active === active) this.active = null;
    }
    await this.work;
  }

  /** Stills so far, counting the ones the running file will give. */
  frameCount(now = Date.now()): number {
    const pending = this.active ? this.stillsWithin(now - this.active.startedAt) : 0;
    return this.stills.length + pending;
  }

  /** Seconds a replay can show. Call while paused. */
  bufferedSeconds(): number {
    return this.storedMs() / 1000;
  }

  frames(): string[] {
    return this.stills.slice();
  }

  /** One file with at most the last REPLAY_MAX_SEC seconds. Call while paused. */
  async replayClip(): Promise<{ uri: string; durationMs: number } | null> {
    let missingMs = REPLAY_MAX_SEC * 1000;
    const clips: PracticeVideoClip[] = [];
    for (let i = this.segments.length - 1; i >= 0 && missingMs > 0; i -= 1) {
      const { uri, durationMs } = this.segments[i];
      const takenMs = Math.min(durationMs, missingMs);
      clips.unshift({ uri, startMs: durationMs - takenMs, endMs: durationMs });
      missingMs -= takenMs;
    }
    return clips.length > 0 ? this.deps.video.joinClips(clips) : null;
  }

  dispose(): void {
    this.disposed = true;
    void this.pause().finally(() => {
      for (const { uri } of this.segments) this.deps.deleteFile(uri);
      for (const uri of this.stills) this.deps.deleteFile(uri);
      this.segments = [];
      this.stills = [];
    });
  }

  private startSegment(): void {
    if (!this.wanted || this.active) return;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const recording = this.deps.record(SEGMENT_SECONDS);
    if (!recording) {
      this.retryLater();
      return;
    }
    const startedAt = Date.now();
    const active = {
      startedAt,
      done: recording.then((uri) => {
        const current = this.active === active;
        if (current) this.active = null;
        if (uri) {
          this.work = this.work.then(() => this.finishSegment(uri, Date.now() - startedAt));
          if (current) this.startSegment();
        } else if (this.wanted && current) {
          this.retryLater();
        }
      }),
    };
    this.active = active;
  }

  private retryLater(): void {
    this.retry = setTimeout(() => {
      this.retry = null;
      this.startSegment();
    }, RETRY_MS);
  }

  private storedMs(): number {
    return this.segments.reduce((sum, segment) => sum + segment.durationMs, 0);
  }

  private stillsWithin(durationMs: number): number {
    return Math.max(0, Math.ceil((durationMs - this.nextStillMs) / this.deps.intervalMs));
  }

  private async finishSegment(uri: string, elapsedMs: number): Promise<void> {
    if (this.disposed) {
      this.deps.deleteFile(uri);
      return;
    }
    let durationMs = elapsedMs;
    try {
      const result = await this.deps.video.extractFrames(
        uri, this.deps.intervalMs, this.nextStillMs, this.deps.maxFrameSize,
      );
      durationMs = result.durationMs;
      this.stills.push(...result.frames);
      this.deps.onFrames(result.frames.length);
    } catch (error) {
      logger.warn("[practiceCamera] could not take timelapse stills:", error);
    }
    this.nextStillMs += this.stillsWithin(durationMs) * this.deps.intervalMs - durationMs;
    this.segments.push({ uri, durationMs });
    while (this.storedMs() - this.segments[0].durationMs >= REPLAY_MAX_SEC * 1000) {
      this.deps.deleteFile(this.segments.shift()!.uri);
    }
  }
}
