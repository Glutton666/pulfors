import { Dimensions, Platform, useWindowDimensions } from "react-native";
import { useContext, useMemo } from "react";
import { ScaleZoomContext, zoomScale } from "@/lib/scale-zoom";

const BASE_WIDTH = 375;
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get("window");

const IS_TABLET = Math.min(SCREEN_WIDTH, SCREEN_HEIGHT) >= 600;

const scale = IS_TABLET
  ? Math.min(SCREEN_WIDTH / BASE_WIDTH, 2.2)
  : Math.min(SCREEN_WIDTH / BASE_WIDTH, 1.6);

const moderateScale = (size: number, factor = 0.5) =>
  size + (scale - 1) * size * factor;

const CONTENT_MAX_WIDTH = IS_TABLET ? 560 : undefined;

export interface ScaleValues {
  ms: (size: number, factor?: number) => number;
  screenWidth: number;
  screenHeight: number;
  minDim: number;
  maxDim: number;
  isTablet: boolean;
  isLandscape: boolean;
  isWideWebDesktop?: boolean;
  isCompactPortrait?: boolean;
  scale: number;
  dialSize: number;
  dialRadius: number;
  dotRadiusFromCenter: number;
  dotSize: number;
  contentMaxWidth: number | undefined;
  /** How much the surrounding column enlarges its controls (1 = normal). */
  zoom?: number;
}

const WEB_INSET_VERT = Platform.OS === "web" ? 101 : 0;

export function useScale(): ScaleValues {
  const { width, height } = useWindowDimensions();
  const zoom = useContext(ScaleZoomContext);

  return useMemo(() => {
    const minDim = Math.min(width, height);
    const maxDim = Math.max(width, height);
    const isTablet = minDim >= 600;
    const isLandscape = width > height;
    const isWeb = Platform.OS === "web";
    // A landscape phone or a short browser window should keep the existing
    // compact layout. Only genuinely roomy browser viewports get the desktop
    // composition; both dimensions are live values so zoom/resize falls back.
    const isWideWebDesktop = isWeb && isLandscape && width >= 1100 && height >= 650;

    const safeH = height - WEB_INSET_VERT;
    const paddingVert = isLandscape ? 16 : 24;
    const availH = safeH - paddingVert;
    const aspectRatio = height / Math.max(1, width);
    // Short or near-square portrait viewports (e.g. foldable inner screens, split-screen,
    // or mobile browsers with tall chrome) lack vertical room for full-size stacked controls.
    const isCompactPortrait =
      !isLandscape && (availH < 560 || (aspectRatio < 1.32 && availH < 720));

    const scaleBase = isLandscape
      ? minDim
      : isCompactPortrait
        ? Math.min(width, Math.max(360, height * 0.72))
        : width;
    const maxScale = isWideWebDesktop
      ? 1.35
      : isTablet
        ? (isWeb ? 4.5 : 2.4)
        : 1.6;
    const s = Math.min(scaleBase / BASE_WIDTH, maxScale);

    const ms = (size: number, factor = 0.5): number =>
      size + (s - 1) * size * factor;

    let contentMaxWidth: number | undefined;
    if (isTablet) {
      if (isWeb) {
        contentMaxWidth = isWideWebDesktop
          ? Math.min(Math.max(560, width - 64), 1600)
          : Math.min(Math.max(560, width - 48), 1400);
      } else {
        contentMaxWidth = Math.min(Math.max(560, width - 48), 1400);
      }
    }

    let dialSize: number;
    if (isWideWebDesktop) {
      // Leave room for the beat controls and rhythm editor beneath the dial,
      // especially on a 720px-tall laptop viewport.
      dialSize = Math.min(
        520,
        width * 0.34,
        Math.max(240, (availH - 72) * 0.78),
      );
    } else if (isTablet) {
      const maxDial = isWeb ? Math.min(minDim * 0.82, 560) : 520;
      if (isLandscape) {
        // The tablet workspace is split 5:3 between the practice dial and
        // secondary tools. Size the dial against its real column, reserving
        // room for the adjacent mode buttons, as well as safe vertical space.
        const tabletContentWidth = Math.min(width, contentMaxWidth ?? width);
        const contentHorizontalPadding = ms(16, 0.3) * 2;
        const primaryColumnWidth =
          (tabletContentWidth - contentHorizontalPadding) * 5 / 8;
        const widthAvailableForDial = primaryColumnWidth - 60;
        dialSize = Math.min(
          widthAvailableForDial,
          maxDial,
          availH * 0.76,
        );
      } else {
        // Portrait tablets stack the dial above BPM controls. Keep a fixed
        // width allowance for the screen gutters and grow within the vertical
        // room left for the lower controls.
        const tabletContentWidth = Math.min(width, contentMaxWidth ?? width);
        const portraitControlWidth = tabletContentWidth - 64;
        const fixedMiddle = 56;
        if (isCompactPortrait) {
          // Reserve ~176px from real viewport height for compact SubdivisionBar + tempoLabel + compact BpmSlider
          // so the dial fills the remaining space generously without dead margins or overlap.
          const compactDialH = height - 176;
          dialSize = Math.min(
            portraitControlWidth,
            compactDialH,
            height * 0.64,
          );
        } else {
          const dialAreaH = (availH - fixedMiddle) * 5 / 7;
          dialSize = Math.min(
            portraitControlWidth,
            ms(380),
            dialAreaH,
            height * 0.54,
          );
        }
      }
    } else if (isLandscape) {
      const padH = ms(16, 0.3) * 2;
      const leftColW = (width - padH) * 5 / 8;
      const modeBtnSpace = 52;
      const maxByWidth = leftColW - modeBtnSpace;
      // Mid-size landscape viewports (for example a 1004×451 tablet window)
      // have enough width for a more substantial dial, but are not classified
      // as tablets by the short-edge threshold. Grow only once the short edge
      // can support it; very short phone landscapes retain the compact dial.
      const roomyLandscape = minDim >= 400;
      dialSize = Math.min(
        availH - 10,
        maxByWidth,
        ms(roomyLandscape ? 320 : 280),
        height * (roomyLandscape ? 0.78 : 0.7)
      );
    } else {
      // Portrait is the primary interaction surface. Keep only the space that
      // is actually needed by hints/controls and let the dial consume almost
      // the full available width instead of surrounding it with dead space.
      const fixedMiddle = 56;
      const flexArea = availH - fixedMiddle;
      if (isCompactPortrait) {
        // Reserve ~176px from real viewport height for compact lower controls and let the dial use the rest.
        const compactDialH = height - 176;
        dialSize = Math.min(
          width - 20,
          compactDialH,
          height * 0.64,
        );
      } else {
        const dialAreaH = flexArea * 5 / 7;
        dialSize = Math.min(
          width - 16,
          ms(350),
          dialAreaH,
          height * 0.49
        );
      }
    }
    dialSize = Math.max(dialSize, 120);

    const dialRadius = dialSize / 2;
    const dotRadiusFromCenter = dialRadius - ms(30, 0.4);
    const dotSize = isTablet ? Math.max(ms(46, 0.4), dialSize * 0.115) : ms(36, 0.4);

    const values: ScaleValues = {
      ms,
      screenWidth: width,
      screenHeight: height,
      minDim,
      maxDim,
      isTablet,
      isLandscape,
      isWideWebDesktop,
      isCompactPortrait,
      scale: s,
      dialSize,
      dialRadius,
      dotRadiusFromCenter,
      dotSize,
      contentMaxWidth,
    };
    return zoomScale(values, zoom);
  }, [width, height, zoom]);
}

export { scale, moderateScale, SCREEN_WIDTH, SCREEN_HEIGHT, IS_TABLET, CONTENT_MAX_WIDTH };
