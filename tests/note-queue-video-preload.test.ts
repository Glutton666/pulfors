import { selectNoteQueueVideosToPreload } from "@/lib/note-queue-video-preload";
import type { PracticeEntry } from "@/lib/storage";

function makeEntry(id: string, videoId?: string, kind: "file" | "youtube" = "file"): PracticeEntry {
  return {
    id,
    label: id,
    bpm: 100,
    beatsPerMeasure: 4,
    beatTypes: ["strong", "normal", "normal", "normal"],
    beatSubdivisions: {},
    barRepeats: {},
    subdivisionPattern: [],
    barLoopMode: "once",
    createdAt: 0,
    ...(videoId
      ? {
          noteVideo: {
            source: kind === "youtube"
              ? { kind, videoId }
              : { kind, assetId: `${videoId}.mp4`, name: id },
            startSeconds: 5,
            firstBeatSeconds: 5,
            countInMeasures: 0,
            offsetMs: 0,
          },
        }
      : {}),
  };
}

describe("selectNoteQueueVideosToPreload", () => {
  it("preloads all video items before playback when queue has 3 or fewer videos", () => {
    const queue = [
      makeEntry("a", "aaaaaaaaaaa"),
      makeEntry("plain"),
      makeEntry("b", "bbbbbbbbbbb"),
      makeEntry("c", "ccccccccccc"),
    ];
    const slots = selectNoteQueueVideosToPreload({
      queue,
      currentIndex: 0,
      playMode: "once",
      isPlaying: false,
    });
    expect(slots.map((s) => s.entryId)).toEqual(["a", "b", "c"]);
  });

  it("caps idle preloading to 2 items for larger video queues and uses a 3-item sliding window during playback", () => {
    const queue = [
      makeEntry("v1", "11111111111"),
      makeEntry("v2", "22222222222"),
      makeEntry("v3", "33333333333"),
      makeEntry("v4", "44444444444"),
      makeEntry("v5", "55555555555"),
    ];

    const idle = selectNoteQueueVideosToPreload({
      queue,
      currentIndex: 0,
      playMode: "loop",
      isPlaying: false,
    });
    expect(idle.map((s) => s.entryId)).toEqual(["v1", "v2"]);

    const playingMid = selectNoteQueueVideosToPreload({
      queue,
      currentIndex: 2,
      playMode: "loop",
      isPlaying: true,
    });
    expect(playingMid.map((s) => s.entryId)).toEqual(["v3", "v4", "v5"]);

    const playingWrap = selectNoteQueueVideosToPreload({
      queue,
      currentIndex: 4,
      playMode: "loop",
      isPlaying: true,
    });
    expect(playingWrap.map((s) => s.entryId)).toEqual(["v5", "v1", "v2"]);
  });

  it("follows upcoming shuffled order in random mode", () => {
    const queue = [
      makeEntry("v1", "11111111111"),
      makeEntry("v2", "22222222222"),
      makeEntry("v3", "33333333333"),
      makeEntry("v4", "44444444444"),
    ];
    const slots = selectNoteQueueVideosToPreload({
      queue,
      currentIndex: 1,
      playMode: "random",
      isPlaying: true,
      upcomingRandomIndices: [1, 3, 0, 2],
    });
    expect(slots.map((s) => s.entryId)).toEqual(["v2", "v4", "v1"]);
  });

  it("excludes an entry whose attachment is currently open in the editor", () => {
    const queue = [
      makeEntry("v1", "11111111111"),
      makeEntry("v2", "22222222222"),
    ];
    const slots = selectNoteQueueVideosToPreload({
      queue,
      currentIndex: 0,
      playMode: "once",
      isPlaying: false,
      excludeEntryId: "v1",
    });
    expect(slots.map((s) => s.entryId)).toEqual(["v2"]);
  });

  it("never loads a YouTube video out of sight, and keeps only the one being played", () => {
    const queue = [
      makeEntry("y1", "11111111111", "youtube"),
      makeEntry("y2", "22222222222", "youtube"),
      makeEntry("f1", "33333333333"),
    ];
    const select = (isPlaying: boolean) => selectNoteQueueVideosToPreload({
      queue, currentIndex: 0, playMode: "loop", isPlaying,
    }).map((s) => s.entryId);
    expect(select(false)).toEqual(["f1"]);
    expect(select(true)).toEqual(["y1", "f1"]);
  });
});
