import { Platform } from "react-native";
import { logger } from "@/lib/logger";
import type { AudioInterruptionsNative } from "@/modules/audio-interruptions/src";

function loadNative(): AudioInterruptionsNative | null {
  if (Platform.OS === "web") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("@/modules/audio-interruptions/src") as typeof import("@/modules/audio-interruptions/src")).default;
  } catch {
    return null;
  }
}

/**
 * Reports real interruptions: calls and alarms, on iOS also Siri. On Android it
 * also reports earphones that are unplugged or disconnected. Returns an
 * unsubscribe function, or null when this app build cannot detect them.
 */
export function watchAudioInterruptions(
  onBegin: () => void,
  onEnd: () => void,
  onOutputLost?: () => void,
): (() => void) | null {
  const native = loadNative();
  if (!native) return null;
  try {
    const subscription = native.addListener("onInterruption", ({ type }) => {
      logger.info(`[audioInterruption] ${type}`);
      if (type === "began") onBegin();
      else if (type === "outputLost") onOutputLost?.();
      else onEnd();
    });
    native.start();
    return () => {
      subscription.remove();
      native.stop();
    };
  } catch (error) {
    logger.warn("[audioInterruption] native watch failed:", error);
    return null;
  }
}
