import {
  buildEvenBeatMarkers,
  clampHubSizeRatio,
  computeHubDiameter,
  computeHubMotionImageLayout,
  computeNewBeatPlacement,
  computeTimelineTimeFromX,
  hitTestTimelineControl,
  hitTestTimelineSlots,
  isUnsupportedStreamingVideoUrl,
  resolveBeatSegment,
  sampleFilmstripFrames,
  sampleHubMotionFrame,
  type HubMotionFrame,
  type HubMotionSet,
} from "@/lib/hub-motion";

function makeFrames(count: number, stepMs = 100): HubMotionFrame[] {
  return Array.from({ length: count }, (_, i) => ({
    timeMs: i * stepMs,
    uri: `frame://${i * stepMs}`,
  }));
}

describe("hub-motion beat segment resolution", () => {
  it("supports continuous start-to-next-start markers and mirrors beat 1→2 span on the last beat", () => {
    const markers = {
      "0": { startMs: 0 },
      "1": { startMs: 1000 },
      "2": { startMs: 2000 },
      "3": { startMs: 3000 },
    };
    expect(resolveBeatSegment(markers, 0, 5000)).toEqual({ startMs: 0, endMs: 1000 });
    expect(resolveBeatSegment(markers, 1, 5000)).toEqual({ startMs: 1000, endMs: 2000 });
    expect(resolveBeatSegment(markers, 2, 5000)).toEqual({ startMs: 2000, endMs: 3000 });
    // Last beat mirrors beat 1→2 span (1000ms) -> 3000..4000, not 3000..5000
    expect(resolveBeatSegment(markers, 3, 5000)).toEqual({ startMs: 3000, endMs: 4000 });
  });

  it("supports explicit start→end markers and leaves unassigned beats empty (null)", () => {
    const markers = {
      "0": { startMs: 0, endMs: 600 },
      "1": { startMs: 1200, endMs: 1800 },
    };
    expect(resolveBeatSegment(markers, 0, 4000)).toEqual({ startMs: 0, endMs: 600 });
    expect(resolveBeatSegment(markers, 1, 4000)).toEqual({ startMs: 1200, endMs: 1800 });
    expect(resolveBeatSegment(markers, 2, 4000)).toBeNull();
    expect(resolveBeatSegment(markers, 3, 4000)).toBeNull();
  });
});

describe("sampleHubMotionFrame", () => {
  const baseSet: HubMotionSet = {
    beatCount: 4,
    sourceKind: "gif",
    sourceLabel: "demo.gif",
    durationMs: 4000,
    fps: 10,
    frames: makeFrames(41, 100), // 0..4000ms every 100ms
    markers: {
      "0": { startMs: 0 },
      "1": { startMs: 1000 },
    },
    timingMode: "stretch",
    idleMode: "loop",
    updatedAt: 1,
  };

  it("stretches a 1000ms segment across the current beat in stretch mode", () => {
    const mid = sampleHubMotionFrame(baseSet, {
      isPlaying: true,
      beatIndex: 0,
      beatProgress: 0.5,
      beatDurationMs: 500,
      idleElapsedMs: 0,
    });
    expect(mid?.timeMs).toBe(500);
  });

  it("plays at natural speed and clamps at segment end in jump mode", () => {
    const jumpSet: HubMotionSet = { ...baseSet, timingMode: "jump" };
    // 50% of a 500ms beat = 250ms elapsed -> 200ms frame
    const mid = sampleHubMotionFrame(jumpSet, {
      isPlaying: true,
      beatIndex: 0,
      beatProgress: 0.5,
      beatDurationMs: 500,
      idleElapsedMs: 0,
    });
    expect(mid?.timeMs).toBe(200);
  });

  it("returns null on unassigned beats", () => {
    const unassigned = sampleHubMotionFrame(baseSet, {
      isPlaying: true,
      beatIndex: 2,
      beatProgress: 0.3,
      beatDurationMs: 500,
      idleElapsedMs: 0,
    });
    expect(unassigned).toBeNull();
  });

  it("supports both looping and empty idle states when stopped", () => {
    const looped = sampleHubMotionFrame(baseSet, {
      isPlaying: false,
      beatIndex: 0,
      beatProgress: 0,
      beatDurationMs: 500,
      idleElapsedMs: 4300, // wraps 4000ms -> 300ms
    });
    expect(looped?.timeMs).toBe(300);

    const emptyIdle = sampleHubMotionFrame(
      { ...baseSet, idleMode: "empty" },
      {
        isPlaying: false,
        beatIndex: 0,
        beatProgress: 0,
        beatDurationMs: 500,
        idleElapsedMs: 500,
      },
    );
    expect(emptyIdle).toBeNull();
  });

  it("supports 1-beat repeating clips and custom idle sub-ranges", () => {
    const oneBeatSet: HubMotionSet = {
      ...baseSet,
      beatCount: 1,
      markers: { "0": { startMs: 0 } },
      idleMode: "loop",
      idleStartMs: 1000,
      idleEndMs: 2000,
    };
    expect(resolveBeatSegment(oneBeatSet.markers, 0, oneBeatSet.durationMs)).toEqual({
      startMs: 0,
      endMs: 4000,
    });
    const playingMid = sampleHubMotionFrame(oneBeatSet, {
      isPlaying: true,
      beatIndex: 0,
      beatProgress: 0.5,
      beatDurationMs: 500,
      idleElapsedMs: 0,
    });
    expect(playingMid?.timeMs).toBe(2000);

    const idleMid = sampleHubMotionFrame(oneBeatSet, {
      isPlaying: false,
      beatIndex: 0,
      beatProgress: 0,
      beatDurationMs: 500,
      idleElapsedMs: 1300, // wraps within [1000, 2000] -> 1300ms
    });
    expect(idleMid?.timeMs).toBe(1300);
  });

  it("flags unsupported streaming video URLs", () => {
    expect(isUnsupportedStreamingVideoUrl("https://youtu.be/abc123")).toBe(true);
    expect(isUnsupportedStreamingVideoUrl("https://example.com/loop.mp4")).toBe(false);
  });
});

describe("hub-motion timeline helpers", () => {
  it("samples evenly distributed filmstrip frames across the full clip", () => {
    const frames = makeFrames(41, 100); // 0..4000ms
    const strip = sampleFilmstripFrames(frames, 5);
    expect(strip.map((f) => f.timeMs)).toEqual([0, 1000, 2000, 3000, 4000]);
  });

  it("maps timeline X coordinates to clamped timestamps", () => {
    expect(computeTimelineTimeFromX(0, 200, 4000)).toBe(0);
    expect(computeTimelineTimeFromX(100, 200, 4000)).toBe(2000);
    expect(computeTimelineTimeFromX(250, 200, 4000)).toBe(4000);
    expect(computeTimelineTimeFromX(-20, 200, 4000)).toBe(0);
  });

  it("hit-tests active segment start/end handles vs track scrub", () => {
    const seg = { startMs: 1000, endMs: 3000 };
    // trackWidth=200, duration=4000 -> startX=50, endX=150
    expect(hitTestTimelineControl(52, 200, 4000, seg)).toBe("start");
    expect(hitTestTimelineControl(148, 200, 4000, seg)).toBe("end");
    expect(hitTestTimelineControl(100, 200, 4000, seg)).toBe("scrub");
    expect(hitTestTimelineControl(10, 200, 4000, seg)).toBe("scrub");
  });

  it("builds evenly distributed beat slices and supports tapping another slice directly on the timeline", () => {
    const markers = buildEvenBeatMarkers(4, 4000);
    expect(markers).toEqual({
      "0": { startMs: 0, endMs: 1000 },
      "1": { startMs: 1000, endMs: 2000 },
      "2": { startMs: 2000, endMs: 3000 },
      "3": { startMs: 3000, endMs: 4000 },
    });

    const slots = [
      { id: "beat-0", segment: { startMs: 0, endMs: 1000 } },
      { id: "beat-1", segment: { startMs: 1000, endMs: 2000 } },
      { id: "beat-2", segment: { startMs: 2000, endMs: 3000 } },
    ];
    // Active is beat-0 (0..50px on 200px track); tapping at 75px (1500ms) selects beat-1
    expect(
      hitTestTimelineSlots(75, 200, 4000, slots[0].segment, "beat-0", slots),
    ).toEqual({ kind: "select", slotId: "beat-1" });
    // Tapping at 180px (3600ms, empty tail) scrubs playhead
    expect(
      hitTestTimelineSlots(180, 200, 4000, slots[0].segment, "beat-0", slots),
    ).toEqual({ kind: "scrub" });
  });

  it("places a newly tapped unassigned beat right after the previous beat or at playhead", () => {
    const markers = { "0": { startMs: 0, endMs: 1000 } };
    // Beat 1 chains right after beat 0's end (1000..2000)
    expect(computeNewBeatPlacement(markers, 1, 4, 4000, 2500)).toEqual({
      startMs: 1000,
      endMs: 2000,
    });
    // Beat 2 has no beat 1, so it starts at playhead (2500..3500)
    expect(computeNewBeatPlacement(markers, 2, 4, 4000, 2500)).toEqual({
      startMs: 2500,
      endMs: 3500,
    });
  });

  it("computes cover-fit crop layout and clamps pan so no empty edges show", () => {
    // 16:9 frame (400x200) inside a 100x100 circular hub at 1x zoom -> width=200, height=100, maxPanX=50, maxPanY=0
    const wide = computeHubMotionImageLayout(100, 400, 200, 1, 1.5, 1.5);
    expect(wide.width).toBe(200);
    expect(wide.height).toBe(100);
    expect(wide.translateX).toBe(50);
    expect(wide.translateY).toBe(0);

    // At 2x zoom -> width=400, height=200, maxPanX=150, maxPanY=50
    const zoomed = computeHubMotionImageLayout(100, 400, 200, 2, -0.5, 1);
    expect(zoomed.translateX).toBe(-75);
    expect(zoomed.translateY).toBe(50);
  });

  it("computes hub diameter as a ratio capped strictly inside the beat dots", () => {
    expect(clampHubSizeRatio(0.1)).toBe(0.4);
    expect(clampHubSizeRatio(1.5)).toBe(1.0);

    // dotRadiusFromCenter=120, dotSize=40 -> inner edge at 100px; with 4px gap -> maxSafeDiameter=192px
    const maxDiam = computeHubDiameter(120, 40, 1.0, 4);
    expect(maxDiam).toBe(192);
    expect(maxDiam / 2).toBeLessThan(120 - 40 / 2);

    const halfDiam = computeHubDiameter(120, 40, 0.5, 4);
    expect(halfDiam).toBe(96);
  });
});
