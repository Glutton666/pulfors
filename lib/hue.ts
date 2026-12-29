import { hexToRgb } from "@/constants/colors";

/** 0..1 along the hue bar for a color; greys sit at the start. */
export function hueRatioOf(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const spread = max - Math.min(r, g, b);
  if (!spread || !Number.isFinite(spread)) return 0;
  const sixth = max === r ? (g - b) / spread : max === g ? 2 + (b - r) / spread : 4 + (r - g) / spread;
  return ((sixth / 6) % 1 + 1) % 1;
}

/** The fully saturated color at 0..1 along the hue bar. */
export function hueToHex(ratio: number): string {
  const at = Math.max(0, Math.min(1, ratio)) * 12;
  const channel = (shift: number) => {
    const k = (shift + at) % 12;
    return Math.round(255 * (0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[channel(0), channel(8), channel(4)].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}
