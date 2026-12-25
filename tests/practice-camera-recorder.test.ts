import { NativePracticeRecorder, SEGMENT_SECONDS } from "@/lib/practice-camera-recorder";

/** A camera whose files are as long as the time between start and stop. */
function createCamera(options: { intervalMs?: number; readyAfter?: number } = {}) {
  let resolveFile: ((uri: string | null) => void) | null = null;
  let startedAt = 0;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let count = 0;
  let refusals = options.readyAfter ?? 0;
  const lengths = new Map<string, number>();
  const deleted: string[] = [];
  const frames: { uri: string; atMs: number }[] = [];
  const joins: { uri: string; startMs: number; endMs: number }[][] = [];
  const finish = () => {
    if (!resolveFile) return;
    clearTimeout(limit);
    const uri = `file:///part-${++count}.mp4`;
    lengths.set(uri, Date.now() - startedAt);
    const resolve = resolveFile;
    resolveFile = null;
    resolve(uri);
  };
  const recorder = new NativePracticeRecorder({
    intervalMs: options.intervalMs ?? 2000,
    maxFrameSize: 1280,
    onFrames: () => {},
    deleteFile: (uri) => { deleted.push(uri); },
    stopRecording: finish,
    record: (maxSeconds) => {
      if (refusals > 0) { refusals -= 1; return null; }
      startedAt = Date.now();
      limit = setTimeout(finish, maxSeconds * 1000);
      return new Promise((resolve) => { resolveFile = resolve; });
    },
    video: {
      extractFrames: async (uri, intervalMs, offsetMs) => {
        const durationMs = lengths.get(uri)!;
        const uris: string[] = [];
        for (let at = offsetMs; at < durationMs; at += intervalMs) {
          frames.push({ uri, atMs: at });
          uris.push(`${uri}@${at}`);
        }
        return { frames: uris, durationMs };
      },
      encodeFrames: async () => "file:///timelapse.mp4",
      joinClips: async (clips) => {
        joins.push(clips);
        return { uri: "file:///replay.mp4", durationMs: clips.reduce((sum, clip) => sum + clip.endMs - clip.startMs, 0) };
      },
    },
  });
  return { recorder, deleted, frames, joins };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("a practice longer than one file keeps an even still interval", async () => {
  const { recorder, frames } = createCamera({ intervalMs: 7000 });
  recorder.resume();
  await jest.advanceTimersByTimeAsync((SEGMENT_SECONDS + 30) * 1000);
  await recorder.pause();
  // 90 s at one still per 7 s: 0, 7, ... 84.
  expect(recorder.frames()).toHaveLength(13);
  const second = frames.filter(({ uri }) => uri.endsWith("part-2.mp4")).map(({ atMs }) => atMs);
  expect(second[0]).toBe(3000);
});

test("the replay covers exactly the last minute across two files", async () => {
  const { recorder, joins } = createCamera();
  recorder.resume();
  await jest.advanceTimersByTimeAsync((SEGMENT_SECONDS + 15) * 1000);
  await recorder.pause();
  expect(await recorder.replayClip()).toEqual({ uri: "file:///replay.mp4", durationMs: 60_000 });
  expect(joins[0]).toEqual([
    { uri: "file:///part-1.mp4", startMs: 15_000, endMs: 60_000 },
    { uri: "file:///part-2.mp4", startMs: 0, endMs: 15_000 },
  ]);
});

test("a long practice does not keep old video files", async () => {
  const { recorder, deleted } = createCamera();
  recorder.resume();
  await jest.advanceTimersByTimeAsync(SEGMENT_SECONDS * 5 * 1000 + 1000);
  await recorder.pause();
  expect(deleted).toEqual([1, 2, 3, 4].map((part) => `file:///part-${part}.mp4`));
  expect(recorder.bufferedSeconds()).toBeGreaterThanOrEqual(60);
});

test("waits for a camera that is still opening", async () => {
  const { recorder } = createCamera({ readyAfter: 3 });
  recorder.resume();
  await jest.advanceTimersByTimeAsync(10_000);
  await recorder.pause();
  expect(recorder.bufferedSeconds()).toBeGreaterThan(8);
});

test("pausing leaves the pause out and resuming continues the timelapse", async () => {
  const { recorder } = createCamera({ intervalMs: 1000 });
  recorder.resume();
  await jest.advanceTimersByTimeAsync(5000);
  await recorder.pause();
  await jest.advanceTimersByTimeAsync(30_000);
  recorder.resume();
  await jest.advanceTimersByTimeAsync(5000);
  await recorder.pause();
  expect(recorder.frames()).toHaveLength(10);
  expect(recorder.bufferedSeconds()).toBe(10);
});

test("closing the camera removes every temporary file", async () => {
  const { recorder, deleted } = createCamera({ intervalMs: 1000 });
  recorder.resume();
  await jest.advanceTimersByTimeAsync(3000);
  await recorder.pause();
  recorder.dispose();
  await jest.advanceTimersByTimeAsync(0);
  expect(deleted).toHaveLength(4);
});
