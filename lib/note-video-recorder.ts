import type { PracticeVideoNative } from "@/modules/practice-video/src";
import { logger } from "./logger";

export interface NoteVideoRecorderDeps {
  video: Pick<PracticeVideoNative, "joinClips"> | null;
  /** Starts one recording, or returns null while there is no camera. */
  record: () => Promise<string | null> | null;
  stopRecording: () => void;
  deleteFile: (uri: string) => void;
}

/**
 * Note mode recording inside the app. The camera closes its file when the app
 * leaves the screen, so one session can be several files; they become one at the end.
 */
export class NoteVideoRecorder {
  private active: Promise<string | null> | null = null;
  private readonly parts: Promise<string | null>[] = [];

  constructor(private readonly deps: NoteVideoRecorderDeps) {}

  /** True while a file is being written; false when the camera is not there yet. */
  start(): boolean {
    if (this.active) return true;
    const recording = this.deps.record();
    if (!recording) return false;
    this.active = recording;
    this.parts.push(recording);
    void recording.then(() => { if (this.active === recording) this.active = null; });
    return true;
  }

  async finish(): Promise<string | null> {
    if (this.active) this.deps.stopRecording();
    const uris = (await Promise.all(this.parts)).filter((uri): uri is string => !!uri);
    if (uris.length < 2 || !this.deps.video) return uris[0] ?? null;
    try {
      const { uri } = await this.deps.video.joinClips(
        uris.map((part) => ({ uri: part, startMs: 0, endMs: 86_400_000 })));
      for (const part of uris) this.deps.deleteFile(part);
      return uri;
    } catch (error) {
      logger.warn("[noteVideoRecorder] could not join the recording:", error);
      return uris[0];
    }
  }

  discard(): void {
    if (this.active) this.deps.stopRecording();
    for (const part of this.parts) void part.then((uri) => { if (uri) this.deps.deleteFile(uri); });
  }
}
