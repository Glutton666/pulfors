import RawStorage from "@react-native-async-storage/async-storage";
import { ACCENT_PRESETS, DEFAULT_THEME_COLOR, type ThemeColor, type ThemeMode } from "@/constants/colors";
import { PROFILE_REGISTRY_KEY, profileKey } from "@/lib/profile-storage";

export const THEME_KEY = "metronome_theme_color";
export const CUSTOM_HEX_KEY = "metronome_custom_hex";
export const THEME_MODE_KEY = "metronome_theme_mode";
export const ICON_FOLLOWS_THEME_KEY = "metronome_icon_follows_theme";
export const SETTINGS_KEY = "metronome_settings";

/** The default of every release before the logo green. */
const PREVIOUS_DEFAULT: ThemeColor = "gold";

function asThemeColor(value: unknown): ThemeColor | null {
  return value === "custom" || (typeof value === "string" && Object.hasOwn(ACCENT_PRESETS, value))
    ? value as ThemeColor : null;
}

/** New installs get the logo green; people who already used the app keep their color. */
export function resolveSavedThemeColor(saved: string | null, settingsRaw: string | null): ThemeColor {
  const chosen = asThemeColor(saved);
  if (chosen) return chosen;
  if (!settingsRaw) return DEFAULT_THEME_COLOR;
  try {
    const settings = JSON.parse(settingsRaw) as { themeColor?: unknown } | null;
    return asThemeColor(settings?.themeColor) ?? PREVIOUS_DEFAULT;
  } catch {
    return PREVIOUS_DEFAULT;
  }
}

export interface StartupTheme {
  themeColor: ThemeColor;
  customHex: string;
  themeMode: ThemeMode;
}

export const DEFAULT_STARTUP_THEME: StartupTheme = {
  themeColor: DEFAULT_THEME_COLOR,
  customHex: ACCENT_PRESETS.gold.accent,
  themeMode: "night",
};

/**
 * Reads the active profile's theme before profiles are opened, so the loading
 * screen already has its colors. It only reads, and any problem means defaults.
 */
export async function peekStartupTheme(): Promise<StartupTheme> {
  try {
    const raw = await RawStorage.getItem(PROFILE_REGISTRY_KEY);
    const registry = raw ? JSON.parse(raw) as {
      activeId?: string; profiles?: { id: string; storage?: string }[];
    } : null;
    const active = registry?.profiles?.find((profile) => profile.id === registry.activeId);
    // Before the first profile exists, older installs keep their data under plain keys.
    const keyOf = (key: string) => active && active.storage !== "legacy" ? profileKey(active.id, key) : key;
    const [color, hex, mode, settings] = await Promise.all(
      [THEME_KEY, CUSTOM_HEX_KEY, THEME_MODE_KEY, SETTINGS_KEY].map((key) => RawStorage.getItem(keyOf(key))),
    );
    return {
      themeColor: resolveSavedThemeColor(color, settings),
      customHex: hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : DEFAULT_STARTUP_THEME.customHex,
      themeMode: mode === "day" ? "day" : "night",
    };
  } catch {
    return DEFAULT_STARTUP_THEME;
  }
}
