import { useRef, useEffect } from "react";
import {
  addNotificationActionListener,
  isPlayButtonShown,
  isSparsePlaybackActive,
  updateNotificationBpm,
} from "@/lib/notification-controls";
import { captureBreadcrumb } from "@/lib/error-tracking";
import type { MetronomeEngine } from "@/lib/metronome-engine";
import type { PlaybackContext } from "@/lib/playback-context";

const DOUBLE_TAP_MS = 300;

interface UseNotificationBridgeParams {
  engineRef: React.MutableRefObject<MetronomeEngine | null>;
  languageRef: React.MutableRefObject<"ko" | "en" | string>;
  getPlaybackContextRef: React.MutableRefObject<() => PlaybackContext>;
  setPlaybackBpmRef: React.MutableRefObject<(bpm: number, context: PlaybackContext) => void>;
  stopRenderedAudio: () => void;
  isPlayingRef: React.MutableRefObject<boolean>;
  isPreparingRef: React.MutableRefObject<boolean>;
  togglePlaybackRef: React.MutableRefObject<(() => Promise<boolean | undefined>) | null>;
  noteModeRef: React.MutableRefObject<boolean>;
  handleNoteTogglePlayRef: React.MutableRefObject<(() => void) | null>;
}

/**
 * Listens to lock-screen / notification-center media control actions
 * (TOGGLE_PLAY, BPM_UP, BPM_DOWN) and applies them to the engine.
 *
 * Extracted from useMetronomeScreen to keep notification-bridge logic isolated.
 * The hook has no return value — it is a pure side-effect registration.
 */
export function useNotificationBridge(params: UseNotificationBridgeParams): void {
  const {
    engineRef, languageRef, getPlaybackContextRef, setPlaybackBpmRef,
    stopRenderedAudio, togglePlaybackRef, isPlayingRef, isPreparingRef,
    noteModeRef, handleNoteTogglePlayRef,
  } = params;

  const lastBpmTapRef = useRef<{ direction: string; at: number; bpm: number } | null>(null);

  useEffect(() => {
    const sub = addNotificationActionListener((actionId) => {
      const handleAsync = async () => {
        if (actionId === "TOGGLE_PLAY") {
          // The button still says Play while a start is in progress. Pressing
          // it again means "play", so it must not cancel that start.
          if (isPreparingRef.current && isPlayButtonShown()) return;
          // The note queue tracks its own playing state. Toggling only the
          // metronome under it leaves the queue "playing" after a pause.
          if (noteModeRef.current && handleNoteTogglePlayRef.current) {
            handleNoteTogglePlayRef.current();
            return;
          }
          // Keep notification controls on the same lifecycle path as the main
          // control so pause/resume remains one accurately timed session.
          await togglePlaybackRef.current?.();
          return;
        }

        if (actionId === "BPM_DOWN" || actionId === "BPM_UP") {
          if (isPlayingRef.current || isPreparingRef.current || isSparsePlaybackActive()) {
            lastBpmTapRef.current = null;
            return;
          }
          // No timers here: they are paused while the app is backgrounded.
          // Each tap applies at once; a quick second tap tops it up to ±5.
          const sign = actionId === "BPM_DOWN" ? -1 : 1;
          const previous = lastBpmTapRef.current;
          const isDoubleTap = previous?.direction === actionId &&
            Date.now() - previous.at <= DOUBLE_TAP_MS;
          const playback = getPlaybackContextRef.current();
          const requested = isDoubleTap ? previous.bpm + sign * 4 : playback.bpm + sign;
          const newBpm = Math.max(20, Math.min(300, requested));
          lastBpmTapRef.current = isDoubleTap
            ? null
            : { direction: actionId, at: Date.now(), bpm: newBpm };
          setPlaybackBpmRef.current(newBpm, playback);
          const isPlaying = engineRef.current?.getIsRunning() ?? false;
          if (isPlaying) stopRenderedAudio();
          updateNotificationBpm(
            newBpm,
            playback.modeLabel,
            isPlaying,
            languageRef.current as "ko" | "en" | undefined,
          );
        }
      };
      handleAsync().catch((e) => captureBreadcrumb({ category: "notification", message: "알림 버튼 핸들러 에러", level: "warning", data: { error: String(e) } }));
    });
    return () => {
      sub.remove();
    };
  }, []);
}
