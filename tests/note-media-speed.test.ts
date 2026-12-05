import { createNoteMediaClock, effectiveNoteMetronomeRate, isNoteMediaRate, noteMediaBpm, parseNoteMediaPercent, readNoteMediaClock } from "../lib/note-media-speed";
import { readNoteVideo } from "../lib/note-video";

const config = { firstBeatSeconds: 10, offsetMs: 0 };
describe("note attachment speed", () => {
  it("preserves legacy media-clock synchronization", () => {
    expect(effectiveNoteMetronomeRate({}, 1.25)).toBe(1.25);
    expect(readNoteMediaClock(createNoteMediaClock(), 11000, 1.25, config)).toBe(1000);
  });
  it("keeps unsynchronized metronome at its own rate", () => {
    const clock = createNoteMediaClock();
    expect(readNoteMediaClock(clock, 10500, 0.5, { ...config, syncRates: false, metronomeRate: 1 })).toBe(1000);
    expect(readNoteMediaClock(createNoteMediaClock(), 11000, 1, { ...config, syncRates: false, metronomeRate: 0.5 })).toBe(500);
  });
  it("scales every bar proportionally without mutating its source", () => {
    const bpms = [80, 100, 120];
    expect(bpms.map(bpm => noteMediaBpm(bpm, { syncRates: false, metronomeRate: 0.9 }))).toEqual([72, 90, 108]);
    expect(bpms).toEqual([80, 100, 120]);
  });
  it("preserves musical phase across an independent YouTube rate change", () => {
    const clock = createNoteMediaClock(), speed = { ...config, syncRates: false, metronomeRate: 1 };
    expect(readNoteMediaClock(clock, 11000, 1, speed)).toBe(1000);
    expect(readNoteMediaClock(clock, 11000, 0.5, speed)).toBe(1000);
    expect(readNoteMediaClock(clock, 11500, 0.5, speed)).toBe(2000);
    expect(readNoteMediaClock(clock, 10500, 0.5, speed, true)).toBe(1000);
  });
  it("expresses click offset in real milliseconds at either rate", () => {
    expect(readNoteMediaClock(createNoteMediaClock(), 10100, 0.5,
      { ...config, offsetMs: 200, syncRates: true })).toBe(0);
  });
  it("reanchors a synchronized pre-roll rate change without changing the first beat", () => {
    const clock = createNoteMediaClock(), speed = { ...config, offsetMs: 200 };
    readNoteMediaClock(clock, 9500, 1, speed);
    expect(readNoteMediaClock(clock, 10100, 0.5, speed)).toBe(0);
  });
  it("accepts decimal percentages without silently saving invalid input", () => {
    expect(parseNoteMediaPercent("99.5")).toBe(0.995);
    expect(parseNoteMediaPercent("90,5")).toBe(0.905);
    expect(parseNoteMediaPercent("")).toBeNull();
    expect(parseNoteMediaPercent("24.9")).toBeNull();
    expect(parseNoteMediaPercent("401")).toBeNull();
    expect(parseNoteMediaPercent("NaN")).toBeNull();
  });
  it("validates and retains per-attachment settings", () => {
    const video = { source: { kind: "youtube", videoId: "abcdefghijk" }, startSeconds: 0,
      firstBeatSeconds: 0, countInMeasures: 0, offsetMs: 0 };
    expect(readNoteVideo(video)?.syncRates).toBeUndefined();
    expect(readNoteVideo({ ...video, mediaRate: 0.9, metronomeRate: 0.995, syncRates: false }))
      .toMatchObject({ mediaRate: 0.9, metronomeRate: 0.995, syncRates: false });
    expect(readNoteVideo({ ...video, mediaRate: NaN })).toBeUndefined();
    expect(readNoteVideo({ ...video, syncRates: "false" })).toBeUndefined();
    expect(isNoteMediaRate(0)).toBe(false);
    expect(isNoteMediaRate(4.01)).toBe(false);
  });
});
