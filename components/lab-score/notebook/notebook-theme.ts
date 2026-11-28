type NotebookThemeColors = {
  background: string;
  surface: string;
  surfaceLight: string;
  accent: string;
  accentDim: string;
  accentMuted: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  danger: string;
  white?: string;
  scrim?: string;
};

type StyleRecord = Record<string, unknown>;

function parseColor(value: string) {
  const match = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return null;
  const hex = match[1].length === 3
    ? match[1].split("").map((part) => part + part).join("")
    : match[1];
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  if (delta) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue = (hue * 60 + 360) % 360;
  }
  const saturation = max === 0 ? 0 : delta / max;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { hue, saturation, luminance };
}

function themedColor(property: string, value: unknown, colors: NotebookThemeColors) {
  if (typeof value !== "string") return value;
  const lower = value.toLowerCase();
  const isNight = (parseColor(colors.background)?.luminance ?? 1) < 0.5;
  if (property === "shadowColor") return colors.background;
  if (lower.startsWith("rgba(") || lower.startsWith("hsla(")) {
    if (property === "backgroundColor" && /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,/.test(lower)) return colors.scrim ?? value;
    return value;
  }
  const parsed = parseColor(lower);
  if (!parsed) return value;
  const { hue, saturation, luminance } = parsed;
  const warm = hue >= 18 && hue <= 62 && saturation > 0.12;
  const red = (hue <= 18 || hue >= 345) && saturation > 0.18;

  if (property === "backgroundColor") {
    if (red && luminance > 0.55) return colors.surfaceLight;
    if (warm && luminance > 0.48) return colors.accentDim;
    if (warm && luminance <= 0.48) return colors.accent;
    if (luminance > 0.88) return colors.surface;
    if (luminance > 0.35) return colors.surfaceLight;
    return colors.surfaceLight;
  }
  if (property === "borderColor" || property === "borderBottomColor" || property === "borderRightColor") {
    if (red) return colors.danger;
    return warm ? colors.accentMuted : colors.border;
  }
  if (property === "color") {
    if (red) return colors.danger;
    if (warm) return colors.accent;
    if (luminance > 0.88) return isNight ? colors.background : colors.text;
    return luminance < 0.32 ? colors.text : colors.textSecondary;
  }
  return value;
}

const paperPreviewSurfaces = new Set([
  "categoryIconFrame", "staffPositionPicker", "noteheadOption", "meterChoice", "unitChoice",
  "preview", "glyph", "accessibleChoice",
]);

function transformStyle(value: unknown, colors: NotebookThemeColors, styleKey?: string): unknown {
  if (Array.isArray(value)) return value.map((entry) => transformStyle(entry, colors, styleKey));
  if (!value || typeof value !== "object") return value;
  const result: StyleRecord = {};
  for (const [key, child] of Object.entries(value as StyleRecord)) {
    if (key === "backgroundColor" && paperPreviewSurfaces.has(styleKey ?? "")) {
      result[key] = colors.white ?? "#ffffff";
    } else {
      result[key] = ["backgroundColor", "color", "borderColor", "borderBottomColor", "borderRightColor", "borderTopColor", "borderLeftColor", "shadowColor"].includes(key)
        ? themedColor(key, child, colors)
        : transformStyle(child, colors, key);
    }
  }
  return result;
}

/** Recolors only UI styles; score paper and notation renderers intentionally do not use this. */
export function themeNotebookStyles<T extends Record<string, unknown>>(styles: T, colors: NotebookThemeColors): T {
  return transformStyle(styles, colors) as T;
}

export function notebookAccentContrast(colors: NotebookThemeColors) {
  return (parseColor(colors.background)?.luminance ?? 1) < 0.5 ? colors.background : colors.text;
}

