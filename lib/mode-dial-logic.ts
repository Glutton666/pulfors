export type ModeSlot =
  | "beat"
  | "bar"
  | "score"
  | "notebook"
  | "note"
  | "practice"
  | "stage"
  | "menu";

export type ModeDialWall = "top" | "right" | "bottom" | "left";

export function shouldRenderModeSwitcherDial({
  practiceBookOpen,
  scoreMode,
  labScoreTab,
}: {
  practiceBookOpen: boolean;
  scoreMode: string | null;
  labScoreTab: string | null;
}): boolean {
  return practiceBookOpen
    || labScoreTab === "notebook"
    || (scoreMode === null && labScoreTab === null);
}

export const MODE_DIAL_FAN_RADIUS = 140;
export const MODE_DIAL_ICON_SIZE = 52;

/** Shared mode-dial header geometry used across all modes. */
export const MODE_HEADER_TOP_PADDING = 8;
export const MODE_HEADER_ROW_HEIGHT = 44;
export const MODE_HEADER_CONTENT_GAP = 4;
export const MODE_HEADER_BASE_HORIZONTAL_PADDING = 24;

/**
 * Computes the Beat mode settings button horizontal edge inset (in dp) across
 * portrait, tablet landscape, and wide phone/desktop landscape viewports:
 * - Portrait: 10% of screen width (clamped to [24, 96]) — clears rounded corners
 *   while leaving ample gap from the centered mode title on 320px–820px screens.
 * - Moderate landscape (aspect <= 1.6, e.g. 4:3 tablets): 6% (clamped to [24, 64]).
 * - Wide landscape (aspect > 1.6, e.g. 20:9 phones / 16:9 desktop): 4% (clamped to [24, 48])
 *   so 10% + side safe-area doesn't push the button over the beat dial.
 */
export function computeBeatSettingsSideInset(
  width: number,
  height: number,
  isLandscape = width > height,
): number {
  const safeWidth = Math.max(0, width);
  if (!isLandscape) {
    return Math.min(96, Math.max(MODE_HEADER_BASE_HORIZONTAL_PADDING, Math.round(safeWidth * 0.1)));
  }
  const aspect = height > 0 ? safeWidth / height : 2;
  if (aspect <= 1.6) {
    return Math.min(64, Math.max(MODE_HEADER_BASE_HORIZONTAL_PADDING, Math.round(safeWidth * 0.06)));
  }
  return Math.min(48, Math.max(MODE_HEADER_BASE_HORIZONTAL_PADDING, Math.round(safeWidth * 0.04)));
}

/**
 * Target top edge spacing for the Beat settings button, scaled to viewport height.
 * Kept compact (5% portrait capped at 44dp, 3% landscape capped at 28dp) so the
 * button stays in the upper header band and never crowds the beat dial dots.
 */
export function computeBeatSettingsTopInset(
  height: number,
  isLandscape = false,
): number {
  const safeHeight = Math.max(0, height);
  if (isLandscape) {
    return Math.min(28, Math.max(12, Math.round(safeHeight * 0.03)));
  }
  return Math.min(44, Math.max(16, Math.round(safeHeight * 0.05)));
}

/** Top offset for mode body content sitting directly below the shared mode header. */
export function modeHeaderBodyTop(topInset: number, measuredHeaderHeight?: number): number {
  const safeTop = Math.max(0, topInset);
  const expectedBottom = safeTop + MODE_HEADER_TOP_PADDING + MODE_HEADER_ROW_HEIGHT;
  const headerBottom =
    measuredHeaderHeight && measuredHeaderHeight > 0
      ? Math.max(measuredHeaderHeight, expectedBottom)
      : expectedBottom;
  return headerBottom + MODE_HEADER_CONTENT_GAP;
}

/**
 * How far above the safe area the fan's centre may sit. The highest readable
 * slots rest about 39dp below the centre and are about 20dp tall above their
 * own middle, so 16dp keeps them (and their lock badge) below a real cutout.
 */
export const MODE_DIAL_ANCHOR_LIFT = 16;

/** Keep the resting icons below real cutouts while the fan hugs the top edge. */
export function fixedModeDialAnchor(
  width: number,
  topInset: number,
  isWeb: boolean,
  safeInsets: { top: number; left: number; right: number } = { top: 0, left: 0, right: 0 },
) {
  const safeTop = Math.max(0, safeInsets.top, isWeb ? 0 : topInset);
  const left = Math.max(0, safeInsets.left);
  const right = Math.max(0, safeInsets.right);
  const center = (left + width - right) / 2;
  const margin = MODE_DIAL_FAN_RADIUS + 8;
  const minX = left + margin;
  const maxX = width - right - margin;
  return {
    x: minX <= maxX ? Math.max(minX, Math.min(maxX, center)) : center,
    // Web body padding is not a hardware inset. Preserve desktop placement.
    y: Math.max(0, safeTop - MODE_DIAL_ANCHOR_LIFT),
  };
}

export const MODE_DIAL_SLOTS: ModeSlot[] = [
  "beat",
  "bar",
  "notebook",
  "note",
  "practice",
  "menu",
];

/**
 * Pointer movement -> logical scroll direction for each wall.
 *
 * A positive scroll position moves the next slot toward the dial centre. The
 * signs are intentionally kept here with the slot math rather than beside
 * gesture code so a wall-specific input adapter cannot silently invert mode
 * selection at a screen edge.
 */
export const MODE_DIAL_SWIPE_SIGN: Record<ModeDialWall, 1 | -1> = {
  top: -1,
  right: -1,
  bottom: 1,
  left: 1,
};

export interface ModeDialSession {
  selectedIndex: number;
  scrollPosition: number;
}

/** Build the canonical starting point for a newly opened dial session. */
export function modeDialSessionForMode(
  mode: ModeSlot,
  slots: readonly ModeSlot[] = MODE_DIAL_SLOTS,
): ModeDialSession {
  const index = Math.max(0, slots.indexOf(mode));
  return { selectedIndex: index, scrollPosition: index };
}

export function wrapModeDialPosition(
  value: number,
  count = MODE_DIAL_SLOTS.length,
): number {
  return ((value % count) + count) % count;
}

export function snapModeDialPosition(
  value: number,
  count = MODE_DIAL_SLOTS.length,
): number {
  return ((Math.round(wrapModeDialPosition(value, count)) % count) + count) % count;
}

/**
 * Returns the equivalent integer slot nearest to a wrapped visual position.
 * The canonical snapped index remains suitable for state, while this value
 * prevents a spring from travelling across the whole dial at its wrap seam.
 */
export function nearestModeDialSnapTarget(
  value: number,
  count = MODE_DIAL_SLOTS.length,
): number {
  const snapped = snapModeDialPosition(value, count);
  return snapped + Math.round((value - snapped) / count) * count;
}

/**
 * Returns the equivalent visual position for a tapped slot using the shortest
 * path from the current dial position.
 *
 * The tie-break intentionally mirrors DialIconSlot's circular offset math:
 * when an even-slot dial has an icon exactly three slots away, it follows the
 * side where that icon is actually rendered instead of always forcing a
 * positive ("forward") turn.
 */
export function shortestModeDialTarget(
  currentPosition: number,
  targetIndex: number,
  count = MODE_DIAL_SLOTS.length,
): number {
  const target = snapModeDialPosition(targetIndex, count);
  const rawDelta = target - currentPosition;
  const visualDelta = rawDelta - Math.round(rawDelta / count) * count;
  return currentPosition + visualDelta;
}

/**
 * Direction used by the content transition.
 *
 * "right" means the selected content enters from the right and settles left;
 * "left" is its mirror image. It is derived from the same shortest-path
 * target used by the dial, including the 4→0 and 0→4 wrap seams.
 */
export function modeDialTransitionDirection(
  currentPosition: number,
  targetIndex: number,
  count = MODE_DIAL_SLOTS.length,
): "left" | "right" {
  return shortestModeDialTarget(currentPosition, targetIndex, count) < currentPosition
    ? "left"
    : "right";
}

/**
 * Coordinates asynchronous mode work with React's independently committed
 * renders. A committed earlier synchronous mode (for example stage) is still
 * recognised while a newer async request (for example note) is loading.
 */
export function createModeTransitionCoordinator() {
  let generation = 0;
  const expectedCommits = new Map<ModeSlot, number>();
  const activeTokens = new Set<number>();
  return {
    begin(): number {
      generation += 1;
      activeTokens.add(generation);
      return generation;
    },
    isCurrent(token: number): boolean {
      return token === generation && activeTokens.has(token);
    },
    /** Mark a state write that is explicitly owned by a dial transition. */
    expectModeCommit(mode: ModeSlot, token: number): void {
      if (this.isCurrent(token)) expectedCommits.set(mode, token);
    },
    /** Acknowledge a React commit caused by a tagged mode transition. */
    acknowledgeModeCommit(mode: ModeSlot): boolean {
      if (expectedCommits.has(mode)) {
        expectedCommits.delete(mode);
        return true;
      }
      // No pending requests means this is the initial render or an already
      // settled mode update. It cannot invalidate anything.
      if (activeTokens.size === 0) return true;

      // A different UI path changed the mode while async work was pending.
      generation += 1;
      expectedCommits.clear();
      activeTokens.clear();
      return false;
    },
    /** Clear an async transition after all of its work settles. */
    finish(token: number): void {
      activeTokens.delete(token);
      for (const [mode, owner] of expectedCommits) {
        if (owner === token) expectedCommits.delete(mode);
      }
    },
    /** A non-dial writer wins immediately, even if it selects the same mode. */
    invalidateForExternalModeChange(): void {
      if (activeTokens.size === 0) return;
      generation += 1;
      expectedCommits.clear();
      activeTokens.clear();
    },
  };
}

/** Optional guards must not block direct, non-dial note-mode entry. */
export function modeTransitionMayApply(isCurrentTransition?: () => boolean): boolean {
  return !isCurrentTransition || isCurrentTransition();
}

/** Stage overlays, rather than replaces, the core content mode. */
export function stageExitRevealMode(
  coreMode: "beat" | "bar" | "note" | "score",
): ModeSlot {
  return coreMode;
}
