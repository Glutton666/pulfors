import { ACCENT_PRESETS, hexToRgb, type ThemeColor, type ThemeMode } from "@/constants/colors";
import { contrastRatio } from "@/lib/color-contrast";

export interface LogoColors {
  /** Deep (night) or pale (day) tint the other colors must stay readable on. Not drawn behind the logo. */
  wall: string;
  letters: string;
  signal: string;
  /** Letter sides that catch the light. */
  lit: string;
  shadedLetters: string;
  shadedSignal: string;
  /** How strongly the pre-rendered shadows darken the background. */
  shadeOpacity: number;
}

type Hsl = [hue: number, saturation: number, lightness: number];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function toHsl(hex: string): Hsl {
  const { r, g, b } = hexToRgb(hex);
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  const lightness = (max + min) / 2;
  if (delta === 0) return [0, 0, lightness];
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  const sector = max === red ? (green - blue) / delta
    : max === green ? (blue - red) / delta + 2
      : (red - green) / delta + 4;
  return [(sector * 60 + 360) % 360, saturation, lightness];
}

function fromHsl(hue: number, saturation: number, lightness: number): string {
  const s = clamp01(saturation);
  const l = clamp01(lightness);
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    const value = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`.toUpperCase();
}

const MIN_CONTRAST = 4;

/** The colors the logo was designed in; every other theme is derived from its accent. */
const BRAND_NIGHT: LogoColors = {
  wall: "#1B4E41",
  letters: "#3BE07F",
  signal: "#D5FAE3",
  lit: "#F4FFF8",
  shadedLetters: "#4A8C6B",
  shadedSignal: "#5F9A7E",
  shadeOpacity: 1,
};

/**
 * Logo colors for an accent. Only lightness moves, so the logo keeps the theme's
 * hue while dark accents stay readable on the wall.
 */
export function logoColors(accent: string, mode: ThemeMode): LogoColors {
  const valid = /^#[0-9a-f]{6}$/i.test(accent) ? accent : ACCENT_PRESETS.pulfors.accent;
  if (mode === "night" && valid.toUpperCase() === ACCENT_PRESETS.pulfors.accent) return BRAND_NIGHT;
  const [hue, saturation, lightness] = toHsl(valid);
  const day = mode === "day";
  const wall = day ? fromHsl(hue, Math.min(0.45, saturation * 0.5), 0.9) : fromHsl(hue, Math.min(0.55, saturation * 0.75), 0.203);
  let level = lightness;
  while (contrastRatio(fromHsl(hue, saturation, level), wall) < MIN_CONTRAST && (day ? level > 0 : level < 1)) {
    level += day ? -0.01 : 0.01;
  }
  const letters = fromHsl(hue, saturation, level);
  return day
    ? {
        wall, letters,
        signal: fromHsl(hue, Math.min(saturation, 0.5), 0.14),
        lit: fromHsl(hue, Math.min(saturation, 0.8), 0.86),
        shadedLetters: fromHsl(hue, saturation * 0.7, level * 0.65),
        shadedSignal: fromHsl(hue, saturation * 0.4, 0.42),
        shadeOpacity: 0.32,
      }
    : {
        wall, letters,
        signal: fromHsl(hue, Math.min(saturation, 0.75), 0.92),
        lit: "#FFFFFF",
        shadedLetters: fromHsl(hue, saturation * 0.55, level * 0.68),
        shadedSignal: fromHsl(hue, saturation * 0.4, 0.6),
        shadeOpacity: 1,
      };
}

/** The accent the user picked, before the day mode darkening applied to controls. */
export function baseAccent(themeColor: ThemeColor, customHex: string): string {
  if (themeColor === "custom") return customHex;
  return (ACCENT_PRESETS[themeColor] ?? ACCENT_PRESETS.pulfors).accent;
}

function toOklab(hex: string): [number, number, number] {
  const { r, g, b } = hexToRgb(hex);
  const linear = [r, g, b].map((value) => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const [lr, lg, lb] = linear;
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Home screen icons ship with the app, so a custom color uses the closest preset. */
export function closestPreset(hex: string): Exclude<ThemeColor, "custom"> {
  const fallback = "pulfors" as const;
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return fallback;
  const target = toOklab(hex);
  let best: Exclude<ThemeColor, "custom"> = fallback;
  let bestDistance = Infinity;
  for (const key of Object.keys(ACCENT_PRESETS) as Exclude<ThemeColor, "custom">[]) {
    const lab = toOklab(ACCENT_PRESETS[key].accent);
    // Hue matters more than lightness when an icon stands in for a color.
    const distance = 0.5 * (lab[0] - target[0]) ** 2 + (lab[1] - target[1]) ** 2 + (lab[2] - target[2]) ** 2;
    if (distance < bestDistance) { best = key; bestDistance = distance; }
  }
  return best;
}
