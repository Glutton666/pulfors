import { logoBannerHeight } from "./brand/logo-banner-layout";

export interface AppPreparationLayout {
  roomy: boolean;
  bannerHeight: number;
  contentMaxWidth: number;
  statusFontSize: number;
  statusBottom: number;
}

/**
 * Responsive geometry for the app's first-load surface.
 * Phone sizing deliberately follows the established dimensions; roomy tablet
 * and browser viewports get a larger logo, status label, and text column.
 */
export function getAppPreparationLayout(
  width: number,
  height: number,
  safeTop = 0,
  safeBottom = 0,
): AppPreparationLayout {
  const minDimension = Math.min(width, height);
  const roomy = height >= 400 && (minDimension >= 600 || width >= 900);

  if (!roomy) {
    return {
      roomy: false,
      bannerHeight: logoBannerHeight(width, Math.min(200, height * 0.45)),
      contentMaxWidth: 420,
      statusFontSize: 13,
      statusBottom: Math.max(safeBottom, 24),
    };
  }

  const usableHeight = Math.max(0, height - safeTop - safeBottom);
  return {
    roomy: true,
    bannerHeight: logoBannerHeight(width, Math.min(260, usableHeight * 0.4)),
    contentMaxWidth: Math.min(560, width * 0.78),
    statusFontSize: 18,
    statusBottom: Math.max(safeBottom, 24),
  };
}
