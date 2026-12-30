/** @jest-environment jsdom */
import { renderHook } from "@testing-library/react";
import { Platform, useWindowDimensions } from "react-native";
import { useScale } from "@/lib/scale";
import { barSideZoom, beatSideLayout, betweenBpmMarks, MIN_MEDIA_BETWEEN_MARKS, type BeatSideInput } from "@/lib/landscape-side-layout";

jest.mock("react-native", () => ({
  Platform: { OS: "web" },
  Dimensions: { get: () => ({ width: 375, height: 812 }) },
  useWindowDimensions: jest.fn(),
}));

function scaleAt(width: number, height: number, platform: string) {
  Object.assign(Platform, { OS: platform });
  jest.mocked(useWindowDimensions).mockReturnValue({ width, height, scale: 1, fontScale: 1 });
  const { result, unmount } = renderHook(() => useScale());
  const S = result.current;
  unmount();
  return S;
}

function side(width: number, height: number, platform = "android", extra: Partial<BeatSideInput> = {}) {
  const S = scaleAt(width, height, platform);
  const isDesktopWeb = S.isWideWebDesktop === true;
  const short = !isDesktopWeb && height < 440;
  const padding = isDesktopWeb ? 32 : S.ms(16, 0.3);
  const innerWidth = Math.min(width, S.contentMaxWidth ?? width) - padding * 2;
  const input: BeatSideInput = {
    S, isDesktopWeb, short, innerWidth, innerHeight: height - (short ? 16 : 64),
    paddingRight: padding, dialSideGap: 22, hasMedia: true, staffNotation: false, ...extra,
  };
  return { S, input, ...beatSideLayout(input) };
}

const SCREENS: [number, number, string][] = [
  [568, 320, "ios"], [667, 375, "ios"], [832, 384, "android"], [932, 430, "ios"],
  [884, 720, "android"], [1024, 768, "ios"], [1280, 800, "android"],
  [1280, 720, "web"], [1693, 791, "web"], [1920, 1080, "web"],
];

describe("beat mode tool column", () => {
  test.each(SCREENS)("leaves the dial its size and never shrinks at %s×%s (%s)", (w, h, os) => {
    const { S, input, width, zoom } = side(w, h, os);
    const oldWidth = input.isDesktopWeb
      ? Math.min((input.innerWidth - 28) * 0.82 / 2.02, w * 0.42, 460)
      : Math.min(input.innerWidth * 3 / 8, S.isTablet ? Math.min(w * 0.38, 420) : Infinity);
    expect(width).toBeGreaterThanOrEqual(Math.floor(oldWidth));
    expect(S.dialSize + 12).toBeLessThanOrEqual(input.innerWidth - width);
    expect(zoom).toBeGreaterThanOrEqual(1);
    expect(zoom).toBeLessThanOrEqual(1.5);
  });

  test.each([[1280, 800, "android"], [1280, 720, "web"], [1693, 791, "web"]])(
    "takes over the empty margins at %s×%s (%s)", (w, h, os) => {
      const { width, zoom } = side(w, h, os);
      expect(width).toBeGreaterThan(550);
      if (os === "web") expect(zoom).toBeGreaterThan(1.2);
    });

  test("stays clear of the mode label on short phones", () => {
    const { input, width } = side(832, 384);
    expect(width).toBeGreaterThan(300);
    expect(832 - input.paddingRight - width).toBeGreaterThanOrEqual(832 / 2 + 66);
  });

  test("keeps a comfortable staff width", () => {
    const wide = side(1693, 791, "web", { staffNotation: true });
    expect(wide.input.innerWidth - 28 - wide.width).toBeGreaterThanOrEqual(640);
    expect(side(832, 384, "android", { staffNotation: true }).width).toBeLessThanOrEqual(302);
  });
});

test("the bar editor grows only where there is room", () => {
  expect(barSideZoom(scaleAt(832, 384, "android"))).toBe(1);
  expect(barSideZoom(scaleAt(384, 832, "android"))).toBe(1);
  expect(barSideZoom(scaleAt(1280, 800, "android"))).toBeGreaterThan(1.2);
  expect(barSideZoom(scaleAt(1693, 791, "web"))).toBeGreaterThan(1.3);
});

test.each(SCREENS.filter(([w]) => w >= 1024))("the media fits between the BPM marks at %s×%s (%s)", (w, h, os) => {
  const { S, input, width, zoom } = side(w, h, os);
  const media = betweenBpmMarks(S, width, zoom, input.short);
  expect(media).toBeGreaterThanOrEqual(MIN_MEDIA_BETWEEN_MARKS);
  expect(media).toBeLessThan(width - 60);
});
