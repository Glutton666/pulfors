import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import type { ThemeColor } from "@/constants/colors";
import { closestPreset } from "@/lib/brand-theme";
import { logger } from "@/lib/logger";
import appLeft from "@/modules/app-left/src";

interface AlternateAppIconsModule {
  supportsAlternateIcons: boolean;
  getAppIconName(): string | null;
  setAlternateAppIcon(name: string | null): Promise<string | null>;
}

// Builds made before the icons were added do not have the module.
const nativeIcons = Platform.OS === "web"
  ? null : requireOptionalNativeModule<AlternateAppIconsModule>("ExpoAlternateAppIcons");

export const supportsThemedAppIcon = !!nativeIcons?.supportsAlternateIcons;

/** Icon name from app.json, or null for the logo green icon the app is installed with. */
export function appIconFor(themeColor: ThemeColor, customHex: string, followsTheme: boolean): string | null {
  if (!followsTheme) return null;
  const preset = themeColor === "custom" ? closestPreset(customHex) : themeColor;
  return preset === "pulfors" ? null : preset[0].toUpperCase() + preset.slice(1);
}

let wanted: string | null | undefined;
let changedByUser = false;

let inUse = false;

/** While something plays, the camera records or a room is open, the app must stay open off screen too. */
export function setAppInUse(value: boolean): void {
  inUse = value;
}

/** Remembers the icon that fits the theme; `applyAppIcon` switches to it at a quiet moment. */
export function wantAppIcon(name: string | null): void {
  if (wanted !== undefined && wanted !== name) changedByUser = true;
  wanted = name;
}

/**
 * Android closes the app's screen when its icon is swapped, so it waits until the
 * person has gone somewhere else and nothing is playing or recording. iOS only
 * allows it in the foreground and announces every change, so there it runs when
 * the user finishes choosing, and never for a theme they did not just change.
 */
export async function applyAppIcon(moment: "left-app" | "finished-choosing"): Promise<void> {
  if (!nativeIcons?.supportsAlternateIcons || wanted === undefined) return;
  if (moment !== (Platform.OS === "ios" ? "finished-choosing" : "left-app")) return;
  if (Platform.OS === "ios" && !changedByUser) return;
  changedByUser = false;
  try {
    if (nativeIcons.getAppIconName() === wanted) return;
    if (Platform.OS === "android" && (inUse || !(await appLeft?.confirm()) || inUse)) return;
    await nativeIcons.setAlternateAppIcon(wanted);
  } catch (error) {
    logger.warn("App icon change failed:", error);
  }
}
