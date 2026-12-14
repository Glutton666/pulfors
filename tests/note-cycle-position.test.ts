import { getAdjacentCycleEnds, getCycleBoundaryDistances } from "@/lib/note-cycle-position";

describe("media end distance to cycle boundaries", () => {
  it("reports signed-side distances to the previous and next cycle edges", () => {
    expect(getCycleBoundaryDistances(7000, 2580)).toEqual({
      positionMs: 1840,
      previousMs: 1840,
      nextMs: 740,
      aligned: false,
    });
  });

  it("reports zero to the next boundary when the chosen end is exactly aligned", () => {
    expect(getCycleBoundaryDistances(5160, 2580)).toEqual({
      positionMs: 0,
      previousMs: 2580,
      nextMs: 0,
      aligned: true,
    });
  });

  it("rejects invalid cycle times", () => {
    expect(getCycleBoundaryDistances(-1, 1000)).toBeNull();
    expect(getCycleBoundaryDistances(500, 0)).toBeNull();
  });
});

describe("adjacent cycle end stepper", () => {
  it("steps one cycle backward or forward when already on a cycle boundary", () => {
    expect(getAdjacentCycleEnds({
      mediaSeconds: 5,
      firstBeatSeconds: 0,
      cycleDurationMs: 1000,
      startSeconds: 0,
      maxSeconds: 60,
    })).toEqual({ previousSeconds: 4, nextSeconds: 6 });

    expect(getAdjacentCycleEnds({
      mediaSeconds: 4,
      firstBeatSeconds: 0,
      cycleDurationMs: 1000,
      startSeconds: 0,
      maxSeconds: 60,
    })).toEqual({ previousSeconds: 3, nextSeconds: 5 });

    expect(getAdjacentCycleEnds({
      mediaSeconds: 6,
      firstBeatSeconds: 0,
      cycleDurationMs: 1000,
      startSeconds: 0,
      maxSeconds: 60,
    })).toEqual({ previousSeconds: 5, nextSeconds: 7 });
  });

  it("snaps off-boundary times to surrounding cycle ends and then steps continuously", () => {
    // 7 beats @ 100 BPM = 4.2s per cycle, first beat at 2.5s
    expect(getAdjacentCycleEnds({
      mediaSeconds: 17.0,
      firstBeatSeconds: 2.5,
      cycleDurationMs: 4200,
      startSeconds: 0,
      maxSeconds: 30,
    })).toEqual({ previousSeconds: 15.1, nextSeconds: 19.3 });

    expect(getAdjacentCycleEnds({
      mediaSeconds: 19.3,
      firstBeatSeconds: 2.5,
      cycleDurationMs: 4200,
      startSeconds: 0,
      maxSeconds: 30,
    })).toEqual({ previousSeconds: 15.1, nextSeconds: 23.5 });

    expect(getAdjacentCycleEnds({
      mediaSeconds: 15.1,
      firstBeatSeconds: 2.5,
      cycleDurationMs: 4200,
      startSeconds: 0,
      maxSeconds: 30,
    })).toEqual({ previousSeconds: 10.9, nextSeconds: 19.3 });
  });

  it("continues stepping across millisecond-rounded repeating-decimal cycle boundaries", () => {
    const cycleDurationMs = (5 * 60000) / 70; // 4285.7142857... ms
    // 3rd cycle end formatted to ms: 2.5 + 3 * 4.2857142857 = 15.3571428... -> 15.357
    expect(getAdjacentCycleEnds({
      mediaSeconds: 15.357,
      firstBeatSeconds: 2.5,
      cycleDurationMs,
      startSeconds: 0,
      maxSeconds: 30,
    })).toEqual({ previousSeconds: 11.071, nextSeconds: 19.643 });
  });

  it("respects start, first-cycle, and media duration bounds", () => {
    // At cycle 1 end (6.7s), there is no earlier completed cycle
    expect(getAdjacentCycleEnds({
      mediaSeconds: 6.7,
      firstBeatSeconds: 2.5,
      cycleDurationMs: 4200,
      startSeconds: 0,
      maxSeconds: 30,
    })).toEqual({ previousSeconds: null, nextSeconds: 10.9 });

    // Near media duration (30s), next cycle (31.9s) is disallowed
    expect(getAdjacentCycleEnds({
      mediaSeconds: 27.7,
      firstBeatSeconds: 2.5,
      cycleDurationMs: 4200,
      startSeconds: 0,
      maxSeconds: 30,
    })).toEqual({ previousSeconds: 23.5, nextSeconds: null });

    // Previous cycle <= startSeconds is disallowed
    expect(getAdjacentCycleEnds({
      mediaSeconds: 15.1,
      firstBeatSeconds: 2.5,
      cycleDurationMs: 4200,
      startSeconds: 11,
      maxSeconds: 30,
    })).toEqual({ previousSeconds: null, nextSeconds: 19.3 });
  });

  it("accounts for independent media/metronome speed ratios", () => {
    // speedRatio = 2 -> 4.2s musical cycle takes 2.1s of media time
    expect(getAdjacentCycleEnds({
      mediaSeconds: 6.7,
      firstBeatSeconds: 2.5,
      cycleDurationMs: 4200,
      speedRatio: 2,
      startSeconds: 0,
      maxSeconds: 30,
    })).toEqual({ previousSeconds: 4.6, nextSeconds: 8.8 });
  });
});
