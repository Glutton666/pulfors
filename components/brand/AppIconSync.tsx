import { useEffect } from "react";
import { AppState } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { appIconFor, applyAppIcon, supportsThemedAppIcon, wantAppIcon } from "@/lib/app-icon";

/** Keeps the home screen icon in the theme color. Renders nothing. */
export function AppIconSync() {
  const { themeColor, customHex, iconFollowsTheme, themeLoaded } = useTheme();
  useEffect(() => {
    if (themeLoaded) wantAppIcon(appIconFor(themeColor, customHex, iconFollowsTheme));
  }, [themeColor, customHex, iconFollowsTheme, themeLoaded]);
  useEffect(() => {
    if (!supportsThemedAppIcon) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") void applyAppIcon("left-app");
    });
    return () => sub.remove();
  }, []);
  return null;
}
