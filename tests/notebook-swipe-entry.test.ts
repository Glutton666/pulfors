import {
  SWIPE, advanceSwipePitchAtEdge, durationSpacing, finishSwipeEntry, moveSwipeEntry, rememberSwipeEntry, startSwipeEntry, staffStepAt, staffStepY,
  roleOrigin, durationOrigin, swipePreviewLayout, swipeDurations, swipeCancelPoint, swipeDurationBackY, swipeRoles,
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

  it.each([1, 2, 8, 40, 160])("ignores sideways drift during an upward pitch drag with %s move events", (samples) => {
    let s = begin();
    for (let i = 1; i <= samples; i++) {
      s = moveSwipeEntry(s, { x: start.x + 29 * i / samples, y: start.y - 160 * i / samples });
      expect(s.stage).toBe("pitch");
    }
    s = moveSwipeEntry(s, { x: start.x + 29, y: start.y - 190 });
    expect(s.stage).toBe("pitch");
    // A new, clearly horizontal turn must work even after a long vertical drag.
    s = moveSwipeEntry(s, { x: start.x + 59, y: start.y - 188 });
    expect(s.stage).toBe("role");
    // Horizontal role selection must not count its incidental upward drift.
    s = moveSwipeEntry(s, { x: s.last.x + SWIPE.roleSlot, y: s.last.y - 4 });
    expect(s.stage).toBe("role");
    s = moveSwipeEntry(s, { x: s.last.x, y: s.last.y - 30 });
    expect(s.stage).toBe("duration");
  });

  it("ignores horizontal drift while lowering pitch, then allows a right turn from the new position", () => {
    let s = path(begin(), [[94, 530], [80, 570], [64, 610], [49, 650]]);
    expect(s.stage).toBe("pitch");
    expect(s.pitch).toBe(SWIPE.maxPitch);
    s = moveSwipeEntry(s, { x: 79, y: 652 });
    expect(s.stage).toBe("role");
  });

  it("requires a new upward turn after role selection instead of accumulated diagonal drift", () => {
    let s = path(begin(), [[130, 500]]);
    for (let i = 1; i <= 10; i++) {
      s = moveSwipeEntry(s, { x: 130 + 11 * i, y: 500 - 3 * i });
      expect(s.stage).toBe("role");
    }
    s = moveSwipeEntry(s, { x: 240, y: 440 });
    expect(s.stage).toBe("duration");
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

  it.each([0, 1, 2, 3])("returns below 32nd to role selection, keeping role %s and pitch", (role) => {
    const d = toDuration(role, -24);
    const y = swipeDurationBackY(d);
    const shortest = moveSwipeEntry(d, { x: d.origin.x, y: y - 1 });
    expect(shortest.stage).toBe("duration");
    expect(shortest.glyph).toBe(swipeDurations[0]);
    const back = moveSwipeEntry(shortest, { x: d.origin.x, y: y + 1 });
    expect(back.stage).toBe("role");
    expect(back.role).toBe(d.role);
    expect(back.pitch).toBe(d.pitch);
    expect(back.stack).toBe(false);
    expect(back.cancelHovered).toBe(false);
    const rolePoint = { x: back.origin.x + role * SWIPE.roleSlot, y: back.origin.y };
    const ready = moveSwipeEntry(back, rolePoint);
    const again = moveSwipeEntry(ready, { x: rolePoint.x, y: rolePoint.y - SWIPE.enter - 1 });
    expect(again.stage).toBe("duration");
  });

  it("a deliberate left drag during pitch cancels instead of pinning a chord", () => {
    const s = path(begin(4), [[start.x, start.y - 48], [start.x - SWIPE.enter - 2, start.y - 48]]);
    expect(s.cancelHovered).toBe(true);
    expect(s.pinned).toEqual([]);
    expect(finishSwipeEntry(s)).toBeNull();
    const restored = moveSwipeEntry(s, { x: start.x, y: start.y - 48 });
    expect(restored.cancelHovered).toBe(false);
    expect(finishSwipeEntry(restored)).not.toBeNull();
  });

  it.each([
    { width: 320, top: 0, bottom: 512 }, { width: 390, top: 0, bottom: 788 }, { width: 844, top: 0, bottom: 334 },
  ])("a straight move from any duration reaches the cancel area at $width", (bounds) => {
    for (const glyph of swipeDurations) {
      let s = startSwipeEntry({ ...remembered, glyph }, 4, start, bounds);
      s = path(s, [[start.x + SWIPE.enter, start.y]]);
      s = path(s, [[s.origin.x, s.origin.y], [s.origin.x, s.origin.y - SWIPE.enter]]);
      expect(s.stage).toBe("duration");
      s = path(s, [[s.origin.x, s.origin.y]]);
      const from = { ...s.origin }, to = swipeCancelPoint(s);
      for (let i = 1; i <= 20; i++) {
        s = moveSwipeEntry(s, { x: from.x + (to.x - from.x) * i / 20, y: from.y + (to.y - from.y) * i / 20 });
        expect(s.stage).toBe("duration");
      }
      expect(s.cancelHovered).toBe(true);
      expect(finishSwipeEntry(s)).toBeNull();
    }
  });

  it("going straight to the cancel area, without touching the length column first, cancels", () => {
    const bounds = { width: 384, top: 100, bottom: 732 };
    let s = startSwipeEntry(remembered, 4, { x: 87, y: 764 }, bounds);
    s = moveSwipeEntry(s, { x: 87 + SWIPE.enter, y: 764 });
    s = moveSwipeEntry(s, s.origin);
    s = moveSwipeEntry(s, { x: s.origin.x, y: s.origin.y - SWIPE.enter });
    expect(s.stage).toBe("duration");
    expect(s.settling).toBe(true);
    const from = { ...s.last }, to = swipeCancelPoint(s);
    for (let i = 1; i <= 20; i++) s = moveSwipeEntry(s, { x: from.x + (to.x - from.x) * i / 20, y: from.y + (to.y - from.y) * i / 20 });
    expect(s.cancelHovered).toBe(true);
    expect(finishSwipeEntry(s)).toBeNull();
  });

  it("the right end of the role row cancels and the left end returns to pitch", () => {
    const s = path(begin(), [[start.x + SWIPE.enter, start.y]]);
    expect(finishSwipeEntry(moveSwipeEntry(s, {
      x: s.origin.x + 4 * SWIPE.roleSlot, y: s.origin.y,
    }))).toBeNull();
    expect(moveSwipeEntry(s, {
      x: s.origin.x - SWIPE.roleSlot, y: s.origin.y,
    }).stage).toBe("pitch");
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

describe("bounded swipe input", () => {
  it.each([
    { width: 320, top: 80, bottom: 552 },
    { width: 568, top: 70, bottom: 304 },
    { width: 1024, top: 80, bottom: 768 },
  ])("keeps back reachable and returns to the fixed role row at $width", (bounds) => {
    for (const glyph of swipeDurations) for (const [roleIndex, role] of swipeRoles.entries()) {
      let s = startSwipeEntry({ ...remembered, glyph }, 2, start, bounds);
      s = moveSwipeEntry(s, { x: start.x + SWIPE.enter + 1, y: start.y });
      s = moveSwipeEntry(s, s.origin);
      const rolePoint = { x: s.origin.x + roleIndex * SWIPE.roleSlot, y: s.origin.y };
      s = moveSwipeEntry(s, rolePoint);
      s = moveSwipeEntry(s, { x: rolePoint.x, y: rolePoint.y - SWIPE.enter - 1 });
      expect(s.stage).toBe("duration");
      s = moveSwipeEntry(s, s.origin);
      const backY = swipeDurationBackY(s) + 13;
      expect(backY).toBeLessThan(bounds.bottom);
      const back = moveSwipeEntry(s, { x: s.origin.x, y: backY });
      expect(back.stage).toBe("role");
      expect(back.origin).toEqual(roleOrigin(start, bounds));
      expect(back.pitch).toBe(2);
      expect(back.role).toBe(role);
      expect(back.settling).toBe(true);
      s = moveSwipeEntry(back, rolePoint);
      expect(s.stage).toBe("role");
      expect(s.settling).toBe(false);
      s = moveSwipeEntry(s, { x: rolePoint.x, y: rolePoint.y - SWIPE.enter - 1 });
      expect(s.stage).toBe("duration");
    }
  });

  it.each([
    { width: 390, top: 80, bottom: 820 },
    { width: 568, top: 70, bottom: 304 },
    { width: 1024, top: 80, bottom: 768 },
  ])("keeps every choice fixed after pitch travel, backtracking and different remembered durations ($width)", (bounds) => {
    const points = [{ x: 70, y: bounds.bottom - 30 }, { x: 200, y: bounds.top + 20 }];
    expect(roleOrigin(points[0], bounds)).toEqual(roleOrigin(points[1], bounds));
    const positions = swipeDurations.map((_, i) => {
      const spacing = durationSpacing(0, points[0].y, bounds);
      return durationOrigin(points[0], 0, spacing, bounds).y - i * spacing;
    });
    for (const point of points) {
      for (let base = 0; base < swipeDurations.length; base++) {
        const spacing = durationSpacing(base, point.y, bounds);
        const origin = durationOrigin(point, base, spacing, bounds);
        expect(origin.x).toBe(bounds.width / 2);
        expect(swipeDurations.map((_, i) => origin.y - (i - base) * spacing)).toEqual(positions);
      }
    }
    let s = startSwipeEntry(remembered, 4, points[0], bounds);
    s = moveSwipeEntry(s, { x: points[0].x, y: bounds.top + 30 });
    s = moveSwipeEntry(s, { x: points[0].x + 30, y: bounds.top + 30 });
    const firstOrigin = s.origin;
    expect(s.stage).toBe("role");
    s = moveSwipeEntry(s, s.origin);
    s = moveSwipeEntry(s, { x: s.origin.x - SWIPE.back - 1, y: s.origin.y });
    expect(s.stage).toBe("pitch");
    s = moveSwipeEntry(s, { x: s.last.x, y: s.last.y - 70 });
    s = moveSwipeEntry(s, { x: s.last.x + 30, y: s.last.y });
    expect(s.stage).toBe("role");
    expect(s.origin).toEqual(firstOrigin);
  });

  it("anchors the preview and status directly above the drawer, not the window top", () => {
    const anchor = { x: 96, y: 730 };
    const layout = swipePreviewLayout(390, 80, 820, anchor);
    expect(layout.staffY).toBeGreaterThan(500);
    expect(layout.summaryY + 42).toBeLessThanOrEqual(anchor.y);
    expect(anchor.y - layout.summaryY - 42).toBeLessThanOrEqual(16);
    const raised = swipePreviewLayout(390, 80, 820, { ...anchor, y: 500 });
    expect(raised.staffY - layout.staffY).toBe(-230);
    expect(raised.summaryY - layout.summaryY).toBe(-230);
  });

  it("can reverse pitch immediately after reaching either limit, without dead travel", () => {
    const high = moveSwipeEntry(begin(), { x: start.x, y: -500 });
    expect(moveSwipeEntry(high, { x: start.x, y: -488 }).pitch).toBe(SWIPE.minPitch + 1);
    const low = moveSwipeEntry(begin(), { x: start.x, y: 1500 });
    expect(moveSwipeEntry(low, { x: start.x, y: 1488 }).pitch).toBe(SWIPE.maxPitch - 1);
  });

  it("holds at an edge to cover the full range, stops on reversal, and does not drift on a fresh press", () => {
    const fresh = startSwipeEntry(remembered, 4, { x: 90, y: 810 }, { width: 390, top: 80, bottom: 820 });
    expect(advanceSwipePitchAtEdge(fresh)).toBe(fresh);
    let low = moveSwipeEntry(fresh, { x: 90, y: 816 });
    for (let i = 0; i < 20; i++) low = advanceSwipePitchAtEdge(low);
    expect(low.pitch).toBe(SWIPE.maxPitch);
    const reverse = moveSwipeEntry(low, { x: 90, y: 804 });
    expect(reverse.pitch).toBe(SWIPE.maxPitch - 1);
    expect(advanceSwipePitchAtEdge(reverse)).toBe(reverse);
    const inRole = moveSwipeEntry(low, { x: 120, y: 816 });
    expect(advanceSwipePitchAtEdge(inRole)).toBe(inRole);
  });

  it.each([{ width: 320, top: 80, bottom: 552 }, { width: 568, top: 70, bottom: 304 }])(
    "keeps role, duration, dot, stack and pitch preview in the available $width layout", (bounds) => {
      const fixed = swipePreviewLayout(bounds.width, bounds.top, bounds.bottom);
      expect(fixed.staffY + fixed.staffHeight).toBeLessThanOrEqual(bounds.bottom);
      expect(fixed.summaryY).toBeGreaterThanOrEqual(bounds.top);
      for (const point of [{ x: 4, y: bounds.top }, { x: bounds.width - 4, y: bounds.bottom }]) {
        const role = roleOrigin(point, bounds);
        expect(role.x - SWIPE.back).toBeGreaterThanOrEqual(0);
        expect(role.x + SWIPE.roleSlot * 3 + 15).toBeLessThan(bounds.width);
        expect(role.y - SWIPE.enter).toBeGreaterThanOrEqual(bounds.top);
        for (let base = 0; base < swipeDurations.length; base++) {
          const step = durationSpacing(base, point.y, bounds);
          const origin = durationOrigin(point, base, step, bounds);
          expect(origin.x - SWIPE.dot - 44).toBeGreaterThanOrEqual(0);
          expect(origin.x + SWIPE.stack + 44).toBeLessThanOrEqual(bounds.width);
          for (let i = 0; i < swipeDurations.length; i++) {
            const y = origin.y - (i - base) * step;
            expect(y - 15).toBeGreaterThanOrEqual(bounds.top);
            expect(y + 15).toBeLessThanOrEqual(bounds.bottom);
          }
        }
      }
    },
  );

  it("moving continuously to a relocated duration column never changes dot, pitch, or role", () => {
    const bounds = { width: 320, top: 80, bottom: 552 };
    let s = startSwipeEntry(remembered, 12, { x: 220, y: 530 }, bounds);
    s = moveSwipeEntry(s, { x: 250, y: 530 });
    expect(s.settling).toBe(true);
    s = moveSwipeEntry(s, s.origin);
    s = moveSwipeEntry(s, { x: s.origin.x + SWIPE.roleSlot, y: s.origin.y });
    const role = s.role;
    s = moveSwipeEntry(s, { x: s.last.x, y: s.origin.y - SWIPE.enter });
    expect(s.stage).toBe("duration");
    const destination = s.origin;
    const from = s.last;
    for (let i = 1; i <= 20; i++) s = moveSwipeEntry(s, {
      x: from.x + (destination.x - from.x) * i / 20, y: from.y + (destination.y - from.y) * i / 20,
    });
    expect(s.settling).toBe(false);
    expect(s.role).toBe(role);
    expect(s.pitch).toBe(12);
    expect(s.dotted).toBe(false);
    expect(s.stack).toBe(false);
  });
});

describe("duration spacing", () => {
  it("uses the whole bounded screen, not the remaining distance below the finger", () => {
    const bounds = { width: 390, top: 80, bottom: 820 };
    expect(durationSpacing(3, 808, bounds)).toBe(56);
    expect(durationSpacing(3, 200, bounds)).toBe(56);
    const spacing = durationSpacing(3, 808, bounds);
    const origin = durationOrigin({ x: 180, y: 808 }, 3, spacing, bounds);
    for (let i = 0; i < swipeDurations.length; i++) {
      const y = origin.y - (i - 3) * spacing;
      expect(y - 27).toBeGreaterThanOrEqual(bounds.top + SWIPE.headerHeight);
      expect(y + 27).toBeLessThanOrEqual(bounds.bottom - 36);
    }
  });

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
