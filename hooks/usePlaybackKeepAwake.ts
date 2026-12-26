import { useEffect } from "react";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { logger } from "@/lib/logger";

const TAG = "metronome-playback";

/** Keeps the screen on while something plays, so the beat stays visible. */
export function usePlaybackKeepAwake(playing: boolean): void {
  useEffect(() => {
    if (!playing) return;
    // Browsers and power saving may refuse; playback itself does not depend on it.
    const activated = activateKeepAwakeAsync(TAG).catch((error) => {
      logger.warn("[keepAwake] screen may turn off during playback:", error);
    });
    return () => {
      void activated.then(() => deactivateKeepAwake(TAG)).catch(() => {});
    };
  }, [playing]);
}
