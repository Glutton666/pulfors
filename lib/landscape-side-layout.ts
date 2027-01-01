import type { ScaleValues } from "@/lib/scale";

/** Widest the tool column gets, so its controls stay within one glance on very wide windows. */
const SIDE_MAX_WIDTH = 760;
const STAFF_MIN_WIDTH = 640;
const MAX_ZOOM = 1.5;
/** Half of the centred mode label with its touch area, plus a gap. */
const MODE_LABEL_CLEARANCE = 76;

export interface BeatSideInput {
  S: ScaleValues;
  isDesktopWeb: boolean;
  /** Phones on their side: the column may start beside the mode label instead of below it. */
  short: boolean;
  /** Width and height between the screen's own paddings, below the mode label. */
  innerWidth: number;
  innerHeight: number;
  paddingRight: number;
  /** Room the timer tab needs left of the dial. */
  dialSideGap: number;
  hasMedia: boolean;
  staffNotation: boolean;
}

export interface BeatSideLayout {
  width: number;
  zoom: number;
}

/** Height of the rhythm cells, tempo name and BPM control at their normal size. */
function controlsHeight(S: ScaleValues, short: boolean, staffNotation: boolean, gap: number): number {
  const cells = (staffNotation ? 72 : Math.min(30, S.ms(28, 0.5))) + S.ms(6, 0.3) * 2;
  const tempo = S.ms(14, 0.3) * 1.35;
  const slider = short
    ? S.ms(40, 0.4) + S.ms(10, 0.3) * 1.3 + S.ms(15, 0.3)
    : S.ms(46, 0.4) + S.ms(10, 0.3) * 2.6 + S.ms(26, 0.3) + S.ms(6, 0.3) + 15;
  const hint = short ? 0 : 15 + gap;
  return cells + tempo + slider + hint + gap * 2;
}

/**
 * Beat mode on its side: the dial keeps its size, and the empty space around it
 * goes to the tool column. The controls grow with the column as far as the
 * height allows, leaving the media about half of it.
 */
export function beatSideLayout(input: BeatSideInput): BeatSideLayout {
  const { S, isDesktopWeb, short, innerWidth, innerHeight } = input;
  const columnGap = isDesktopWeb ? 28 : 12;
  const dialMargin = Math.max(isDesktopWeb ? 24 : 8, input.dialSideGap);
  // Never narrower than the even 5:3 split it replaces.
  const splitWidth = isDesktopWeb
    ? Math.min((innerWidth - 28) * 0.82 / 2.02, S.screenWidth * 0.42, 460)
    : Math.min(innerWidth * 3 / 8, S.isTablet ? Math.min(S.screenWidth * 0.38, 420) : Infinity);
  // Staff notation fills its column, so it only gives up what it has beyond a comfortable width.
  const dialColumn = input.staffNotation
    ? Math.min(innerWidth - columnGap - splitWidth, STAFF_MIN_WIDTH)
    : S.dialSize + 12 + dialMargin * 2;
  let width = Math.min(
    innerWidth - columnGap - dialColumn,
    Math.max(420, innerHeight),
    SIDE_MAX_WIDTH,
  );
  if (short) {
    width = Math.min(width, S.screenWidth / 2 - MODE_LABEL_CLEARANCE - input.paddingRight);
  }
  width = Math.round(Math.max(width, splitWidth));

  const share = input.hasMedia ? 0.52 : 0.85;
  const natural = controlsHeight(S, short, input.staffNotation, isDesktopWeb ? 14 : 6);
  const zoom = Math.max(1, Math.min(MAX_ZOOM, width / splitWidth, innerHeight * share / natural));
  return { width, zoom: Math.round(zoom * 100) / 100 };
}

/**
 * Polygon on its side: the shape gets the larger part, its controls the rest.
 * Null below 520 px of height, where the phone layout already does this.
 */
export function polygonSideLayout(S: ScaleValues): BeatSideLayout | null {
  if (!S.isLandscape || S.screenHeight < 520) return null;
  const width = Math.round(Math.min(560, S.screenWidth * 0.4));
  return { width, zoom: Math.round(Math.max(1, Math.min(MAX_ZOOM, width / 380)) * 100) / 100 };
}

/** Drum pads on tablets and wide windows: as large as four rows allow. */
export function drumPadSize(S: ScaleValues, input: { columns: number; rows: number; gap: number; reservedHeight: number }): number {
  const { columns, rows, gap, reservedHeight } = input;
  const base = Math.floor((Math.min(360, S.ms(280, 0.4)) - gap * (columns - 1)) / columns);
  if (!S.isTablet) return base;
  const byHeight = (S.screenHeight * 0.88 - reservedHeight - gap * (rows - 1)) / rows;
  const byWidth = (S.screenWidth - 64 - gap * (columns - 1)) / columns;
  return Math.max(base, Math.floor(Math.min(150, byHeight, byWidth)));
}

/** Narrower than this, the media keeps the whole column. */
export const MIN_MEDIA_BETWEEN_MARKS = 230;

/** Width between the BPM control's − and + marks, where the media above it fits. */
export function betweenBpmMarks(S: ScaleValues, columnWidth: number, zoom: number, short: boolean): number {
  // Card padding, row padding and the mark itself, as drawn by BpmSlider in landscape.
  const edge = S.ms(short ? 12 : 16, 0.3) + S.ms(8, 0.3) + S.ms(18, 0.4);
  return Math.round(columnWidth - edge * zoom * 2);
}

/** Height of the bar editor at its normal size, and the least its media slot needs. */
const BAR_EDITOR_HEIGHT = 205;
export const BAR_SLOT_MIN_HEIGHT = 84;
/** Half of the mode label as drawn, plus a gap. */
const MODE_LABEL_HALF_WIDTH = 40;
/** The free strip beside the mode label, above the bar workspace and below the status bar. */
const MAX_BAR_LIFT = 60;

/**
 * Bar mode on a phone on its side: the media slot and the whole editor are
 * taller than the room below the mode label, and the sound row at the bottom
 * was cut off. The column then starts higher, beside the label, and gets as
 * narrow as it must to stay clear of it.
 */
export function barSideLift(input: {
  /** Height and right edge of the workspace below the mode label. */
  workspaceHeight: number;
  rightEdge: number;
  /** Centre of the mode label. */
  labelCenter: number;
  zoom: number;
}): { lift: number; maxWidth?: number } {
  if (input.workspaceHeight <= 0) return { lift: 0 };
  const missing = BAR_SLOT_MIN_HEIGHT + BAR_EDITOR_HEIGHT * input.zoom + 8 - input.workspaceHeight;
  if (missing <= 0) return { lift: 0 };
  return {
    lift: Math.min(MAX_BAR_LIFT, Math.ceil(missing)),
    maxWidth: Math.floor(input.rightEdge - input.labelCenter - MODE_LABEL_HALF_WIDTH),
  };
}

/**
 * Bar mode on its side: the editor keeps its phone size on any screen, so on
 * tall ones nearly all the room goes to the media. Grow the editor instead,
 * to at most two fifths of the height. Phones stay as they are.
 */
export function barSideZoom(S: ScaleValues): number {
  if (!S.isLandscape) return 1;
  const EDITOR_WIDTH = 400;
  const columnWidth = (Math.min(S.screenWidth, S.contentMaxWidth ?? S.screenWidth) - 32) / 2.15;
  const zoom = Math.min(MAX_ZOOM, columnWidth / EDITOR_WIDTH, (S.screenHeight - 80) * 0.42 / BAR_EDITOR_HEIGHT);
  return Math.round(Math.max(1, zoom) * 100) / 100;
}
