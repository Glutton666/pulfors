import { useEffect } from "react";
import { AppState } from "react-native";
import { applySplashTheme } from "@/lib/splash-theme";
import { useTheme } from "@/contexts/ThemeContext";
import { appIconFor, applyAppIcon, supportsThemedAppIcon, wantAppIcon } from "@/lib/app-icon";

/** Keeps the home screen icon and the system splash in the theme color. Renders nothing. */
export function AppIconSync() {
  const { themeColor, customHex, themeMode, iconFollowsTheme, themeLoaded } = useTheme();
  useEffect(() => {
    if (themeLoaded) wantAppIcon(appIconFor(themeColor, customHex, iconFollowsTheme));
  }, [themeColor, customHex, iconFollowsTheme, themeLoaded]);
  useEffect(() => {
    if (themeLoaded) void applySplashTheme(themeColor, customHex, themeMode);
  }, [themeColor, customHex, themeMode, themeLoaded]);
  useEffect(() => {
    if (!supportsThemedAppIcon) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") void applyAppIcon("left-app");
    });
    return () => sub.remove();
  }, []);
  return null;
}
