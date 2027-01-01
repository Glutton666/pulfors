import { existsSync, readFileSync } from "node:fs";
import { ACCENT_PRESETS, type ThemeColor } from "../constants/colors";
import { baseAccent, closestPreset, logoColors } from "../lib/brand-theme";
import { contrastRatio } from "../lib/color-contrast";
import { appIconFor } from "../lib/app-icon";

const presets = Object.keys(ACCENT_PRESETS) as Exclude<ThemeColor, "custom">[];

test.each(["night", "day"] as const)("the logo stays readable in every theme color: %s", (mode) => {
  for (const accent of [...presets.map((key) => ACCENT_PRESETS[key].accent), "#000000", "#FFFFFF", "#0000FF", "#FFFF00"]) {
    const colors = logoColors(accent, mode);
    expect(contrastRatio(colors.letters, colors.wall)).toBeGreaterThanOrEqual(3.9);
    expect(contrastRatio(colors.signal, colors.wall)).toBeGreaterThan(4.5);
  }
});

test("the logo green keeps the colors the logo was designed in", () => {
  expect(logoColors(baseAccent("pulfors", "#123456"), "night").letters).toBe("#3BE07F");
});

test("a broken custom color falls back instead of throwing", () => {
  expect(logoColors("nope", "night")).toEqual(logoColors("#3BE07F", "night"));
  expect(closestPreset("nope")).toBe("pulfors");
});

test("custom colors use the closest bundled icon", () => {
  for (const key of presets) expect(closestPreset(ACCENT_PRESETS[key].accent)).toBe(key);
  expect(closestPreset("#3060FF")).toBe("blue");
  expect(closestPreset("#FF2010")).toBe("red");
  expect(appIconFor("custom", "#D0A040", true)).toBe("Gold");
  expect(appIconFor("blue", "", true)).toBe("Blue");
  expect(appIconFor("blue", "", false)).toBeNull();
  expect(appIconFor("pulfors", "", true)).toBeNull();
});

test("app.json bundles an icon for every theme color", () => {
  const { expo } = JSON.parse(readFileSync("app.json", "utf8"));
  const plugin = expo.plugins.find((entry: unknown) => Array.isArray(entry) && entry[0] === "expo-alternate-app-icons");
  const icons = plugin[1] as { name: string; ios: string; android: Record<string, string> }[];
  expect(icons.map((icon) => icon.name).sort()).toEqual(
    presets.map((key) => appIconFor(key, "", true)).filter(Boolean).sort());
  for (const icon of icons) for (const file of [icon.ios, ...Object.values(icon.android)]) expect(existsSync(file)).toBe(true);
});
