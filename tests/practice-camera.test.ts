import {
  computeBeatMediaSyncStart,
  getLandscapeMediaAttachment,
  isLandscapeAudioMedia,
  readLandscapeMedia,
} from "@/lib/landscape-media";
import {
  adjustReplayStartOffset,
  canAcquireCameraOwner,
  clampTimelapseInterval,
  computeBeatTapPauseResult,
  computeBeatTapResumeActions,
  computeNoteCountInBeatMs,
  computeReplayExitRestore,
  createReplaySelection,
  evaluateEndHoldProgress,
  formatTimelapseOverlayText,
  getEffectiveReplayClickOffsetMs,
  getTimelapseOutputDurationSec,
  PracticeClickTimeline,
  PracticeStatsTracker,
  resetReplayClickOffset,
  sanitizePracticeCameraSettings,
  shouldAutoResumeBeatTimelapseOnForeground,
  shouldAutoResumeNoteRecordingOnForeground,
  shouldEndNoteRecordingOnQueueFinish,
  shouldSwapLayoutForReplay,
} from "@/lib/practice-camera-state";
import {
  buildReplayClipFromSnapshot,
  CompressedChunkRingBuffer,
  extractWebmClusterPayload,
  extractWebmInitSegment,
} from "@/lib/practice-camera-buffer";
import { TIMELAPSE_END_HOLD_MS } from "@/lib/practice-camera-types";

describe("Beat landscape media parity", () => {
  test("migrates legacy video landscape media safely with countInMeasures=0", () => {
    const parsed = readLandscapeMedia({
      kind: "video",
      source: { kind: "youtube", videoId: "dQw4w9WgXcQ" },
    });
    expect(parsed).toEqual({
      kind: "media",
      attachment: {
        source: { kind: "youtube", videoId: "dQw4w9WgXcQ" },
        startSeconds: 0,
        firstBeatSeconds: 0,
        countInMeasures: 0,
        offsetMs: 0,
      },
    });
  });

  test("accepts full NoteVideoAttachment including audio files and forces countInMeasures=0", () => {
    const parsed = readLandscapeMedia({
      kind: "media",
      attachment: {
        source: {
          kind: "file",
          assetId: "11111111-2222-4333-8444-555555555555.mp3",
          name: "backing.mp3",
          mimeType: "audio/mpeg",
          mediaKind: "audio",
        },
        startSeconds: 12.5,
        firstBeatSeconds: 14,
        countInMeasures: 2,
        offsetMs: -40,
        mediaRate: 0.85,
        metronomeRate: 0.85,
        syncRates: true,
        volume: 0.7,
        metronomeVolume: 0.9,
      },
    });
    expect(parsed?.kind).toBe("media");
    const att = getLandscapeMediaAttachment(parsed);
    expect(att?.countInMeasures).toBe(0);
    expect(att?.startSeconds).toBe(12.5);
    expect(att?.firstBeatSeconds).toBe(14);
    expect(att?.mediaRate).toBe(0.85);
    expect(isLandscapeAudioMedia(parsed)).toBe(true);
  });

  test("preserves existing photo selection", () => {
    const parsed = readLandscapeMedia({
      kind: "photo",
      imageUri: "data:image/png;base64,abc",
    });
    expect(parsed).toEqual({ kind: "photo", imageUri: "data:image/png;base64,abc" });
  });

  test("computes beat media sync start with firstBeat and offset", () => {
    const base = {
      source: { kind: "youtube" as const, videoId: "dQw4w9WgXcQ" },
      startSeconds: 0,
      firstBeatSeconds: 4.0,
      countInMeasures: 0,
      offsetMs: 120,
    };
    expect(computeBeatMediaSyncStart(base)).toEqual({
      seekSeconds: 4.12,
      mediaDelayMs: 0,
    });
    expect(
      computeBeatMediaSyncStart({ ...base, firstBeatSeconds: 0, offsetMs: -150 }),
    ).toEqual({
      seekSeconds: 0,
      mediaDelayMs: 150,
    });
  });
});

describe("Practice camera settings, ownership, and lifecycle", () => {
  test("sanitizes camera settings with front default, mic ON, and 2s interval clamped to 1..10s", () => {
    expect(sanitizePracticeCameraSettings(null)).toEqual({
      facing: "front",
      micEnabled: true,
      timelapseIntervalSec: 2,
      replayClickOverlayDefault: false,
      resolution: "720p",
      noteRecordMediaEnabled: true,
      noteRecordMetronomeEnabled: true,
    });
    expect(
      sanitizePracticeCameraSettings({
        facing: "back",
        micEnabled: false,
        timelapseIntervalSec: 25,
        replayClickOverlayDefault: true,
      }),
    ).toEqual({
      facing: "back",
      micEnabled: false,
      timelapseIntervalSec: 10,
      replayClickOverlayDefault: true,
      resolution: "720p",
      noteRecordMediaEnabled: true,
      noteRecordMetronomeEnabled: true,
    });
    expect(clampTimelapseInterval(0)).toBe(1);
  });

  test("enforces single camera ownership and rejects reacquisition while active", () => {
    expect(canAcquireCameraOwner(null, "idle", "beat_timelapse")).toBe(true);
    expect(canAcquireCameraOwner("beat_timelapse", "recording", "note_normal")).toBe(false);
    expect(canAcquireCameraOwner("beat_timelapse", "recording", "beat_timelapse")).toBe(false);
    expect(canAcquireCameraOwner("note_normal", "recording", "note_normal")).toBe(false);
    expect(canAcquireCameraOwner("note_normal", "preview", "note_normal")).toBe(false);
    expect(canAcquireCameraOwner("beat_timelapse", "idle", "note_normal")).toBe(true);
    expect(canAcquireCameraOwner("note_normal", "error", "note_normal")).toBe(true);
  });

  test("Beat tap pause/resume restores only previously active items", () => {
    const bothActive = computeBeatTapPauseResult(true, true);
    expect(computeBeatTapResumeActions(bothActive)).toEqual({
      resumeCamera: true,
      resumeMetronome: true,
    });
    const cameraOnly = computeBeatTapPauseResult(true, false);
    expect(computeBeatTapResumeActions(cameraOnly)).toEqual({
      resumeCamera: true,
      resumeMetronome: false,
    });
  });

  test("Beat background auto-resume requires prior recording, permission, and no OS termination", () => {
    expect(
      shouldAutoResumeBeatTimelapseOnForeground({
        status: "paused_background",
        wasRecordingBeforeBackground: true,
        hasCameraPermission: true,
      }),
    ).toBe(true);
    expect(
      shouldAutoResumeBeatTimelapseOnForeground({
        status: "paused_manual",
        wasRecordingBeforeBackground: true,
        hasCameraPermission: true,
      }),
    ).toBe(false);
    expect(
      shouldAutoResumeBeatTimelapseOnForeground({
        status: "paused_background",
        wasRecordingBeforeBackground: true,
        osTerminated: true,
        hasCameraPermission: true,
      }),
    ).toBe(false);
    expect(
      shouldAutoResumeBeatTimelapseOnForeground({
        status: "paused_background",
        wasRecordingBeforeBackground: true,
        hasCameraPermission: false,
      }),
    ).toBe(false);
  });

  test("Note recording never auto-resumes on foreground and distinguishes manual stop vs natural completion", () => {
    expect(shouldAutoResumeNoteRecordingOnForeground()).toBe(false);
    expect(shouldEndNoteRecordingOnQueueFinish("measure_complete")).toBe(true);
    expect(shouldEndNoteRecordingOnQueueFinish("manual")).toBe(false);
    expect(computeNoteCountInBeatMs({ bpm: 120, denominator: 4 })).toBe(500);
    expect(computeNoteCountInBeatMs({ bpm: 120, denominator: 8 })).toBe(250);
    expect(computeNoteCountInBeatMs({ bpm: 120, denominator: 2 })).toBe(1000);
  });
});

describe("Right-drag 4s end hold, Replay window, and historical click offset", () => {
  test("evaluates 4-second right-drag hold and prevents duplicate trigger", () => {
    const mid = evaluateEndHoldProgress(1000, 3000, false);
    expect(mid.active).toBe(true);
    expect(mid.progress).toBeCloseTo(0.5);
    expect(mid.remainingSeconds).toBe(2);
    expect(mid.completed).toBe(false);

    const done = evaluateEndHoldProgress(1000, 1000 + TIMELAPSE_END_HOLD_MS, false);
    expect(done.completed).toBe(true);
    expect(done.remainingSeconds).toBe(0);

    const duplicate = evaluateEndHoldProgress(1000, 1000 + TIMELAPSE_END_HOLD_MS + 500, true);
    expect(duplicate.active).toBe(false);
    expect(duplicate.completed).toBe(false);
  });

  test("manages Replay bounds (1-60s), layout swap, offset without double-apply, and exit restore", () => {
    expect(shouldSwapLayoutForReplay(false)).toBe(true);
    expect(shouldSwapLayoutForReplay(true)).toBe(false);

    let sel = createReplaySelection({
      fixedEndMs: 100_000,
      availableSec: 45,
      baseOffsetMs: -30,
      defaultClickOverlay: false,
    });
    expect(sel.clickOverlayEnabled).toBe(false);
    expect(sel.maxAvailableSec).toBe(45);
    expect(getEffectiveReplayClickOffsetMs(sel)).toBe(-30);

    sel = adjustReplayStartOffset(sel, 50);
    expect(sel.startOffsetSec).toBe(45);
    sel = adjustReplayStartOffset(sel, -100);
    expect(sel.startOffsetSec).toBe(1);

    const adjusted = { ...sel, replayOffsetMs: 20 };
    expect(getEffectiveReplayClickOffsetMs(adjusted)).toBe(-10);
    expect(getEffectiveReplayClickOffsetMs(resetReplayClickOffset(adjusted))).toBe(-30);

    const restore = computeReplayExitRestore({
      cameraWasRecording: true,
      metronomeWasPlaying: true,
      previousLandscapeReversed: false,
      previousViewMode: "camera",
    });
    expect(restore).toEqual({
      restoreLandscapeReversed: false,
      restoreViewMode: "camera",
      resumeCamera: true,
      resumeMetronomeFromBeatOne: true,
    });
  });

  test("maps historical click events to replay window with tempo changes and pauses", () => {
    const timeline = new PracticeClickTimeline();
    timeline.record({ timestampMs: 10_000, beatIndex: 0, beatType: "accent", bpm: 100, soundSet: "classic" });
    timeline.record({ timestampMs: 10_600, beatIndex: 1, beatType: "normal", bpm: 100, soundSet: "classic" });
    // Pause gap, then faster tempo
    timeline.record({ timestampMs: 14_000, beatIndex: 0, beatType: "strong", bpm: 140, soundSet: "wood" });

    const events = timeline.getEventsForWindow(10_000, 15_000, -20);
    expect(events).toHaveLength(2);
    expect(events[0].relativeMs).toBe(580);
    expect(events[1].beatType).toBe("strong");
    expect(events[1].bpm).toBe(140);
    expect(events[1].relativeMs).toBe(3980);
  });
});

describe("PracticeStatsTracker and CompressedChunkRingBuffer", () => {
  test("separates active practice time, capture time, 30FPS output length, and min/max BPM", () => {
    const tracker = new PracticeStatsTracker(1_000_000);
    tracker.startCapture(1_000_000);
    tracker.startPractice(1_000_000, 96);
    tracker.recordTimelapseFrame();
    tracker.recordTimelapseFrame();
    tracker.recordBpm(124);
    // Pause capture during background while metronome continues practicing
    tracker.pauseCapture(1_060_000);
    // Pause practice during replay
    tracker.pausePractice(1_120_000);
    for (let i = 0; i < 28; i += 1) tracker.recordTimelapseFrame();

    const stats = tracker.snapshot(1_180_000);
    expect(stats.activePracticeMs).toBe(120_000);
    expect(stats.captureActiveMs).toBe(60_000);
    expect(stats.minBpm).toBe(96);
    expect(stats.maxBpm).toBe(124);
    expect(getTimelapseOutputDurationSec(stats)).toBeCloseTo(1.0);
    expect(formatTimelapseOverlayText(stats, "ko")).toContain("연습 2분");
    expect(formatTimelapseOverlayText(stats, "ko")).toContain("96~124 BPM");
    expect(formatTimelapseOverlayText(stats, "en")).toContain("Practice 2m");
  });

  test("extracts pure WebM EBML init header and trims replay to selected clusters without opening footage", async () => {
    // EBML header bytes (0x1A 0x45 0xDF 0xA3 ...) followed by Cluster 0 (0x1F 0x43 0xB6 0x75)
    const ebmlHeader = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    const cluster0 = new Uint8Array([0x1f, 0x43, 0xb6, 0x75, 0x01, 0x00, 0xaa, 0xaa]);
    const chunk0Bytes = new Uint8Array([...ebmlHeader, ...cluster0]);
    const cluster1 = new Uint8Array([0x1f, 0x43, 0xb6, 0x75, 0x02, 0x00, 0xbb, 0xbb]);
    const cluster2 = new Uint8Array([0x1f, 0x43, 0xb6, 0x75, 0x03, 0x00, 0xcc, 0xcc]);

    expect(Array.from(extractWebmInitSegment(chunk0Bytes) ?? [])).toEqual(Array.from(ebmlHeader));
    expect(Array.from(extractWebmClusterPayload(chunk0Bytes) ?? [])).toEqual(Array.from(cluster0));

    const buf = new CompressedChunkRingBuffer({ maxDurationMs: 10_000, mimeType: "video/webm" });
    buf.pushChunk(new Blob([chunk0Bytes], { type: "video/webm" }), 0, 1000, chunk0Bytes);
    buf.pushChunk(new Blob([cluster1], { type: "video/webm" }), 1000, 2000, cluster1);
    buf.pushChunk(new Blob([cluster2], { type: "video/webm" }), 2000, 3000, cluster2);

    const frozen = buf.freezeSnapshot(3000);
    // Clearing buffer after freeze does not affect immutable replay snapshot
    buf.clear();

    // Request only the last 1 second [2000..3000]
    const clip = buildReplayClipFromSnapshot(frozen, 1);
    expect(clip.blob).not.toBeNull();
    expect(clip.clusterTrimmed).toBe(true);
    expect(clip.trimStartSec).toBe(0);
    expect(clip.trimEndSec).toBe(1);
    // Result must be strictly [ebmlHeader + cluster2], NEVER containing cluster0's opening footage (0xaa)
    expect(clip.byteSize).toBe(ebmlHeader.length + cluster2.length);
  });
});

describe("practice camera resolution", () => {
  const { sanitizePracticeCameraSettings, estimateTimelapseMemoryMB, shouldWarnTimelapseMemory } = jest.requireActual("../lib/practice-camera-state") as typeof import("../lib/practice-camera-state");
  test("defaults to 720p and rejects unknown values", () => {
    expect(sanitizePracticeCameraSettings({}).resolution).toBe("720p");
    expect(sanitizePracticeCameraSettings({ resolution: "4k" }).resolution).toBe("720p");
    expect(sanitizePracticeCameraSettings({ resolution: "1080p" }).resolution).toBe("1080p");
  });
  test("memory estimate grows with resolution and shrinks with longer intervals", () => {
    expect(estimateTimelapseMemoryMB("480p", 2)).toBeLessThan(estimateTimelapseMemoryMB("720p", 2));
    expect(estimateTimelapseMemoryMB("720p", 2)).toBeLessThan(estimateTimelapseMemoryMB("1080p", 2));
    expect(estimateTimelapseMemoryMB("1080p", 10)).toBeLessThan(estimateTimelapseMemoryMB("1080p", 2));
  });
  test("warns only past the stored-frame threshold", () => {
    expect(shouldWarnTimelapseMemory(10 * 1024 * 1024)).toBe(false);
    expect(shouldWarnTimelapseMemory(400 * 1024 * 1024)).toBe(true);
    expect(shouldWarnTimelapseMemory(Number.NaN)).toBe(false);
  });
});
