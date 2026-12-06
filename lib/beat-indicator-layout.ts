export interface ResponsiveBeatDotLayout {
  dotSize: number;
  dotRadiusFromCenter: number;
}

const DOT_SPACING_RATIO = 0.78;
const DOT_EDGE_GAP = 8;

/**
 * Keeps circular beat markers inside the dial and reserves visible space
 * between neighboring markers at every beat count and viewport size.
 */
export function getResponsiveBeatDotLayout(
  preferredDotSize: number,
  dialRadius: number,
  totalBeats: number,
): ResponsiveBeatDotLayout {
  const safeDialRadius = Math.max(0, Number.isFinite(dialRadius) ? dialRadius : 0);
  const safeDotSize = Math.max(0, Number.isFinite(preferredDotSize) ? preferredDotSize : 0);
  const beatCount = Math.max(1, Math.floor(Number.isFinite(totalBeats) ? totalBeats : 1));
  const edgeGap = Math.min(DOT_EDGE_GAP, safeDialRadius);
  const availableRadius = Math.max(0, safeDialRadius - edgeGap);

  const maxDotSizeWithinDial = availableRadius * 2;
  const maxDotSizeForSpacing = beatCount === 1
    ? maxDotSizeWithinDial
    : (
      2 * DOT_SPACING_RATIO * Math.sin(Math.PI / beatCount) * availableRadius
    ) / (
      1 + DOT_SPACING_RATIO * Math.sin(Math.PI / beatCount)
    );
  const dotSize = Math.min(safeDotSize, maxDotSizeWithinDial, maxDotSizeForSpacing);

  return {
    dotSize,
    dotRadiusFromCenter: Math.max(0, safeDialRadius - edgeGap - dotSize / 2),
  };
}
