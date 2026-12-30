import { Platform } from "react-native";

/**
 * React Native hands expired timers to JS once per screen frame on both platforms,
 * even a zero-delay one, so a timer is up to one 60 Hz frame late. Browsers do not.
 */
export const NATIVE_FRAME_MS = Platform.OS === "web" ? 0 : 17;
