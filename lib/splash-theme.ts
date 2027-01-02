import { ACCENT_PRESETS, type ThemeColor, type ThemeMode } from "@/constants/colors";
import { closestPreset } from "@/lib/brand-theme";
import { logger } from "@/lib/logger";
import splashTheme from "@/modules/splash-theme/src";

export type SplashPreset = Exclude<ThemeColor, "custom">;

export const SPLASH_PRESETS = Object.keys(ACCENT_PRESETS) as SplashPreset[];

/** Android remembers this name across updates, so it must not change. */
export function splashStyleName(preset: SplashPreset, mode: ThemeMode): string {
  return `pulfors_splash_${preset}_${mode}`;
}

/**
 * The system draws the splash before any app code runs, from styles that ship
 * with the app. A custom color therefore uses the closest preset.
 */
export async function applySplashTheme(themeColor: ThemeColor, customHex: string, mode: ThemeMode): Promise<void> {
  if (!splashTheme) return;
  try {
    await splashTheme.setStyle(splashStyleName(themeColor === "custom" ? closestPreset(customHex) : themeColor, mode));
  } catch (error) {
    logger.warn("Splash theme change failed:", error);
  }
}
