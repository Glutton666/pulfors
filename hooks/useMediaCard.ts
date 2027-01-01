import { useEffect, useRef } from "react";
import { getAudioLifecycleSnapshot, subscribeAudioLifecycle } from "@/lib/audio-lifecycle";
import { captureBreadcrumb } from "@/lib/error-tracking";
import {
  addMediaCardListener,
  getMediaCard,
  isMediaCardAvailable,
  keepMediaCardPlaying,
  setMediaCardBpmRule,
  updateMediaCard,
} from "@/lib/media-card";
import { dismissNotification } from "@/lib/notification-controls";
import { arePlaybackNotificationsEnabled } from "@/lib/notification-preferences";
import type { Language } from "@/lib/i18n";
import type { PlaybackContext } from "@/lib/playback-context";

const DOUBLE_TAP_MS = 300;
/** Several taps in a row become one tempo change. */
const TEMPO_SETTLE_MS = 400;
/** Lets React commit the new BPM to the refs that playback reads. */
const TEMPO_COMMIT_MS = 50;

type Ref<T> = React.MutableRefObject<T>;

export interface UseMediaCardParams {
  languageRef: Ref<"ko" | "en" | string>;
  getPlaybackContextRef: Ref<() => PlaybackContext>;
  setPlaybackBpmRef: Ref<(bpm: number, context: PlaybackContext) => void>;
  isPlayingRef: Ref<boolean>;
  isPreparingRef: Ref<boolean>;
  togglePlaybackRef: Ref<(() => Promise<boolean | undefined>) | null>;
  noteModeRef: Ref<boolean>;
  handleNoteTogglePlayRef: Ref<(() => void) | null>;
  barStartBeatRef: Ref<number | null>;
  /** Set only while a random bar run is playing. */
  randomBarPreviousModeRef: Ref<unknown>;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Connects the Android media card to the metronome, in both directions. */
export function useMediaCard(params: UseMediaCardParams): void {
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const refreshRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!isMediaCardAvailable()) return;
    const p = () => paramsRef.current;
    const isActive = () => p().isPlayingRef.current || p().isPreparingRef.current;

    let pending: { bpm: number; context: PlaybackContext } | null = null;
    let lastTap: { control: string; at: number } | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let restarting = false;
    let pauseRequested = false;
    let removed = false;

    const publish = (playing: boolean) => {
      if (removed || !arePlaybackNotificationsEnabled()) return;
      const context = p().getPlaybackContextRef.current();
      // While playing, a bar can carry its own BPM. Keep the BPM the playback
      // started with instead of rewriting the card on every bar.
      const shown = playing ? getMediaCard() : null;
      updateMediaCard({
        bpm: pending?.bpm ?? shown?.bpm ?? context.bpm,
        modeLabel: context.modeLabel,
        playing,
        language: p().languageRef.current as Language,
      });
    };
    const refresh = () => {
      if (restarting) return;
      const active = isActive();
      if (active || getMediaCard()) publish(active);
    };
    refreshRef.current = () => {
      const card = getMediaCard();
      // BPM or mode edits made in the app while it is stopped.
      if (card && !card.playing && !isActive() && !pending) publish(false);
    };

    setMediaCardBpmRule((playing) => {
      const { mode } = p().getPlaybackContextRef.current();
      // Queue entries carry their own BPM, so the buttons would do nothing.
      if (mode === "note") return false;
      if (!playing) return true;
      return (mode === "beat" || mode === "bar") && p().randomBarPreviousModeRef.current === null;
    });

    const toggle = async () => {
      const { noteModeRef, handleNoteTogglePlayRef, togglePlaybackRef } = p();
      // The note queue tracks its own playing state, so it must be the one to
      // start and stop.
      if (noteModeRef.current && handleNoteTogglePlayRef.current) handleNoteTogglePlayRef.current();
      else await togglePlaybackRef.current?.();
    };

    const commitPendingBpm = () => {
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = null;
      if (!pending) return;
      p().setPlaybackBpmRef.current(pending.bpm, pending.context);
      pending = null;
    };

    const restartAtPendingBpm = async () => {
      settleTimer = null;
      if (removed || !pending) return;
      if (restarting || p().isPreparingRef.current) {
        settleTimer = setTimeout(() => void restartAtPendingBpm(), TEMPO_SETTLE_MS);
        return;
      }
      if (!p().isPlayingRef.current) {
        commitPendingBpm();
        refresh();
        return;
      }
      restarting = true;
      pauseRequested = false;
      const edited = pending.context;
      await keepMediaCardPlaying(async () => {
        await toggle();
        commitPendingBpm();
        await wait(TEMPO_COMMIT_MS);
        if (pauseRequested || removed || isActive()) return;
        // Continue with the bar whose tempo was changed, not with the next one
        // that may have begun meanwhile: it can have a BPM of its own. The toggle
        // reads this ref before it first waits, so the user's own start bar is kept.
        const { barStartBeatRef } = p();
        const ownStart = barStartBeatRef.current;
        if (edited.mode === "bar" && edited.activeBarIndex !== undefined) {
          barStartBeatRef.current = edited.activeBarIndex;
        }
        const starting = toggle();
        barStartBeatRef.current = ownStart;
        await starting;
      }).finally(() => { restarting = false; });
      refresh();
    };

    const changeBpm = (control: "BPM_DOWN" | "BPM_UP") => {
      const context = pending?.context ?? p().getPlaybackContextRef.current();
      const sign = control === "BPM_DOWN" ? -1 : 1;
      // One tap is 1 BPM; a quick second tap tops it up to 5.
      const isDoubleTap = lastTap?.control === control && Date.now() - lastTap.at <= DOUBLE_TAP_MS;
      lastTap = isDoubleTap ? null : { control, at: Date.now() };
      // The card keeps the BPM of the first bar, which another bar may not share.
      const shown = isActive() && context.mode !== "bar" ? getMediaCard()?.bpm : undefined;
      const base = pending?.bpm ?? shown ?? context.bpm;
      const bpm = Math.max(20, Math.min(300, base + sign * (isDoubleTap ? 4 : 1)));
      pending = { bpm, context };
      const active = isActive() || restarting;
      publish(active);
      if (!active) {
        commitPendingBpm();
        return;
      }
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => void restartAtPendingBpm(), TEMPO_SETTLE_MS);
    };

    const handle = async (control: string) => {
      if (control === "BPM_DOWN" || control === "BPM_UP") {
        changeBpm(control);
      } else if (control === "PAUSE") {
        pauseRequested = true;
        if (isActive()) await toggle();
        commitPendingBpm();
        refresh();
      } else if (control === "PLAY") {
        pauseRequested = false;
        if (!isActive() && !restarting) await toggle();
        // A start that could not happen must not leave the card on "playing".
        refresh();
      } else if (control === "DISMISS" && !isActive()) {
        await dismissNotification();
      }
    };

    const sub = addMediaCardListener((control) => {
      handle(control).catch((e) => captureBreadcrumb({
        category: "notification", message: "재생 카드 버튼 처리 에러", level: "warning", data: { error: String(e) },
      }));
    });
    // Every start, failure, timer end and interruption passes through the
    // lifecycle. Wait a turn: the refs are set right after the phase changes.
    const unsubscribe = subscribeAudioLifecycle(() => queueMicrotask(() => {
      if (removed) return;
      const { phase } = getAudioLifecycleSnapshot();
      if (phase === "interrupted" || phase === "recoveryFailed") {
        if (getMediaCard()) publish(false);
      } else refresh();
    }));

    return () => {
      removed = true;
      if (settleTimer) clearTimeout(settleTimer);
      sub.remove();
      unsubscribe();
      setMediaCardBpmRule(null);
      refreshRef.current = () => {};
    };
  }, []);

  useEffect(() => { refreshRef.current(); });
}
