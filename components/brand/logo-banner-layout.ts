export const LOGO_BANNER_UNITS_HIGH = 412;
/** The artwork is this many times wider than high; wider strips would stretch past it. */
export const LOGO_BANNER_MAX_RATIO = 8;
const LOGO_UNITS_WIDE = 1040;

/** Height that shows the whole logo with a stretch of signal after it. */
export function logoBannerHeight(width: number, maxHeight: number): number {
  return Math.round(Math.max(
    width / LOGO_BANNER_MAX_RATIO,
    Math.min(maxHeight, width * LOGO_BANNER_UNITS_HIGH / LOGO_UNITS_WIDE),
  ));
}
