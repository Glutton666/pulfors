import {
  SWIPE, durationSpacing, finishSwipeEntry, moveSwipeEntry, rememberSwipeEntry, startSwipeEntry, staffStepAt, staffStepY,
  type SwipeEntryState, type SwipeRemembered,
} from "../lib/notebook-swipe-entry";

const remembered: SwipeRemembered = { glyph: "quarter", role: "normal", dotted: false };
const start = { x: 100, y: 500 };
const path = (state: SwipeEntryState, points: [number, number][]) =>
  points.reduce((s, [x, y]) => moveSwipeEntry(s, { x, y }), state);
const begin = (pitch = 4) => startSwipeEntry(remembered, pitch, start);
/** Pitch → role (S at entry) → duration, with the finger now at the duration origin. */
const toDuration = (roleSteps = 0, pitchDy = 0) => {
  const roleX = start.x + SWIPE.enter;
  const y = start.y + pitchDy;
  return path(begin(), [[start.x, y], [roleX, y], [roleX + roleSteps * SWIPE.roleSlot, y], [roleX + roleSteps * SWIPE.roleSlot, y - SWIPE.enter]]);
};

describe("notebook swipe entry", () => {
  it("a tap enters the remembered note at the followed pitch and advances", () => {
    expect(finishSwipeEntry(begin(2))).toEqual({ glyph: "quarter", role: "normal", dotted: false, pitches: [2], finish: "advance" });
  });

  it("dragging up raises the pitch one staff step per step distance", () => {
    const s = path(begin(4), [[start.x, start.y - SWIPE.pitchStep * 3]]);
    expect(s.pitch).toBe(1);
    expect(finishSwipeEntry(s)!.pitches).toEqual([1]);
  });

  it("clamps the pitch to the ledger range", () => {
    expect(path(begin(4), [[start.x, start.y - 1000]]).pitch).toBe(SWIPE.minPitch);
    expect(path(begin(4), [[start.x, start.y + 1000]]).pitch).toBe(SWIPE.maxPitch);
  });

  it("orders roles S, A, N, M from the entry point and returns to pitch when far left", () => {
    const roleX = start.x + SWIPE.enter;
    const inRole = path(begin(), [[roleX, start.y]]);
    expect(inRole.stage).toBe("role");
    expect(inRole.role).toBe("strong");
    expect(path(inRole, [[roleX + SWIPE.roleSlot, start.y]]).role).toBe("normal");
    expect(path(inRole, [[roleX + SWIPE.roleSlot * 2, start.y]]).role).toBe("ghost");
    expect(path(inRole, [[roleX + SWIPE.roleSlot * 3, start.y]]).role).toBe("rest");
    // The cancel zone sits on the way back; passing through it only cancels on release.
    const back = path(inRole, [[roleX - SWIPE.back - 30, start.y]]);
    expect(back.stage).toBe("pitch");
    // Continuing left after going back does not pin a chord note.
    expect(path(back, [[roleX - SWIPE.back - 90, start.y]]).pinned).toEqual([]);
  });

  it("chooses a longer value moving up and a shorter one moving down from the remembered length", () => {
    const d = toDuration(1);
    expect(d.stage).toBe("duration");
    expect(d.glyph).toBe("quarter");
    expect(path(d, [[d.origin.x, d.origin.y - SWIPE.durationStep]]).glyph).toBe("half");
    expect(path(d, [[d.origin.x, d.origin.y + SWIPE.durationStep * 2]]).glyph).toBe("sixteenth");
  });

  it("a left push toggles the dot once per push, and the far right zone stacks", () => {
    const d = toDuration(1);
    const dotted = path(d, [[d.origin.x - SWIPE.dot, d.origin.y], [d.origin.x - SWIPE.dot - 10, d.origin.y]]);
    expect(dotted.dotted).toBe(true);
    const twice = path(dotted, [[d.origin.x, d.origin.y], [d.origin.x - SWIPE.dot, d.origin.y]]);
    expect(twice.dotted).toBe(false);
    const stacked = path(dotted, [[d.origin.x + SWIPE.stack, d.origin.y]]);
    expect(finishSwipeEntry(stacked)).toEqual({ glyph: "quarter", role: "normal", dotted: true, pitches: [4], finish: "stack" });
  });

  it("left flicks during pitch pin chord notes, primary first", () => {
    const up = start.y - SWIPE.pitchStep * 4;
    const s = path(begin(4), [
      [start.x - SWIPE.pin, up], [start.x, up],
      [start.x, start.y + SWIPE.pitchStep * 4],
    ]);
    expect(s.pinned).toEqual([0]);
    expect(finishSwipeEntry(s)!.pitches).toEqual([8, 0]);
  });

  it("M enters a rest without pitch that never stacks, and is not remembered as the role", () => {
    const d = toDuration(3);
    const s = path(d, [[d.origin.x + SWIPE.stack + 10, d.origin.y]]);
    const result = finishSwipeEntry(s)!;
    expect(result).toEqual({ glyph: "rest-quarter", role: "normal", dotted: false, pitches: [], finish: "advance" });
    expect(rememberSwipeEntry({ glyph: "eighth", role: "ghost", dotted: true }, result)).toEqual({ glyph: "quarter", role: "ghost", dotted: false });
  });

  it("coming back to the start after the pitch stage cancels, but not during pitch", () => {
    expect(finishSwipeEntry(path(begin(), [[start.x, start.y - 60], [start.x, start.y]]))).not.toBeNull();
    const d = toDuration(1);
    expect(finishSwipeEntry(path(d, [[start.x, start.y]]))).toBeNull();
  });

  it("maps staff steps to paper y and back", () => {
    expect(staffStepY(155, 78, 12, 4)).toBe(155 + 78 + 24);
    expect(staffStepAt(155 + 78 + 24, 155, 78, 12)).toBe(4);
    expect(staffStepAt(155 + 78 - 600, 155, 78, 12)).toBe(SWIPE.minPitch);
  });
});

describe("duration spacing", () => {
  it("shrinks so the shortest and longest values stay on screen, within limits", () => {
    expect(durationSpacing(3, 500)).toBe(SWIPE.durationStep);
    expect(durationSpacing(3, 500, { top: 0, bottom: 2000 })).toBe(SWIPE.durationStep);
    // quarter (index 3) needs three steps below: (bottom - y - 14) / 3
    expect(durationSpacing(3, 780, { top: 0, bottom: 860 })).toBe(22);
    expect(durationSpacing(3, 840, { top: 0, bottom: 860 })).toBe(SWIPE.minDurationStep);
    expect(durationSpacing(0, 840, { top: 0, bottom: 860 })).toBe(SWIPE.durationStep);
  });

  it("a duration stage entered near the bottom uses the shorter spacing", () => {
    const s0 = startSwipeEntry(remembered, 4, { x: 100, y: 820 }, { top: 0, bottom: 900 });
    const d = [[100 + SWIPE.enter, 820], [100 + SWIPE.enter, 820 - SWIPE.enter]].reduce((s, [x, y]) => moveSwipeEntry(s, { x, y }), s0);
    expect(d.stage).toBe("duration");
    expect(d.durationStep).toBe(Math.floor((900 - (820 - SWIPE.enter) - 14) / 3));
    expect(moveSwipeEntry(d, { x: d.origin.x, y: d.origin.y + d.durationStep * 3 }).glyph).toBe("thirty_second");
  });
});
