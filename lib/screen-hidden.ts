import { AppState, Platform } from "react-native";

/**
 * The phone's screen is off or another app is in front. Android then mounts
 * nothing, but React Native keeps every screen change it is given until the
 * app is back: beat mode at 86 BPM with the screen off grew by 4 to 5 MB a
 * minute. So changes that repeat with the beat or a clock are not sent while
 * this is true.
 *
 * The web draws (or pauses) its own frames, so it is never held back here.
 */
export function isScreenHidden(): boolean {
  return Platform.OS !== "web" && AppState?.currentState === "background";
}
