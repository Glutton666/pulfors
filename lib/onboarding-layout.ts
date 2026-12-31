/**
 * Sizes for the first-run screens. Every step has to fit without scrolling from
 * a 320×568 phone to a 1280×800 tablet, so the space available, not the device,
 * picks the variant. Scrolling is only a fallback for very large system fonts.
 */
export function onboardingLayout(width: number, height: number) {
  const land = width >= height;
  const tablet = Math.min(width, height) >= 600;
  /** Tablets show the same composition larger instead of leaving it empty. */
  const zoom = !tablet ? 1 : Math.max(1, Math.min(1.45,
    land ? height / 560 : height / 780, land ? width / 860 : 9));
  const short = tablet && height / zoom < 860;
  const port = (max: number) => !land && height <= max;
  const wide = (max: number) => land && height <= max;
  const narrowLand = land && width <= 700;
  const z = (value: number) => Math.round(value * zoom);

  const soundColumns = tablet ? (port(710) ? 3 : 2) : land ? (wide(480) ? 4 : 3) : port(710) ? 3 : 2;
  const ring = tablet ? (land ? 200 : short ? 132 : 220) : land || port(710) ? 84 : 132;
  return {
    land, tablet, zoom, z,
    appPadding: wide(350) ? 0 : land || port(540) ? 4 : 12,
    /** Low screens put a small icon beside the title. */
    iconAbove: !(port(770) || wide(400)),
    showSubtitle: !port(540),
    headTop: wide(350) ? 2 : land ? (tablet ? 14 : 8) : port(770) ? 4 : 16,
    headGap: wide(350) || port(770) ? 4 : 8,
    titleSize: port(540) ? 18 : land || width < 350 ? 20 : 22,
    sideGap: narrowLand ? 12 : 20,
    headFlex: narrowLand ? 0.72 : 1,
    bodyGap: tablet ? (land ? 18 : 20) : wide(350) || port(540) ? 6 : port(710) ? 10 : land ? 12 : 16,
    bodyPadding: wide(350) ? 2 : port(540) ? 4 : land ? 6 : port(710) ? 8 : 12,
    bodyCentered: land || (tablet && !short),
    bodyMaxWidth: tablet || land ? undefined : 560,
    inlineRows: !tablet && (land || port(710)),
    inlineControlFlex: narrowLand ? 1.2 : land ? 1.8 : 1.4,
    beatHeight: tablet ? (short ? 150 : 190) : wide(350) ? 84 : !land && height > 710 ? 150 : 80,
    wordSize: tablet ? 38 : port(710) || wide(480) ? 26 : 30,
    wordStep: tablet ? 55 : port(710) || wide(480) ? 36 : 42,
    wordsHeight: tablet ? 293 : port(540) || wide(350) ? 100 : port(710) ? 130 : wide(480) ? 124 : 228,
    soundColumns,
    soundPlain: soundColumns === 4 || port(710),
    soundHeight: port(540) ? 40 : wide(350) ? 42 : port(710) ? 44 : 46,
    soundFont: narrowLand ? 11 : 12,
    soundPreview: tablet && (land || !short) ? (land ? 200 : 120) : 0,
    ring,
    matchRow: !tablet && (land || port(710)),
    matchPlain: tablet && land,
    offsetHeight: tablet ? 52 : wide(350) ? 42 : 44,
    chipRowGap: wide(350) ? 6 : 10,
    nextHeight: land ? 44 : port(540) ? 46 : 52,
    bottomPadding: port(540) ? 6 : 10,
  };
}

export type OnboardingLayout = ReturnType<typeof onboardingLayout>;
