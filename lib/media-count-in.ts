import { useSyncExternalStore } from "react";

/**
 * One measure of clicks before the metronome restarts together with the media
 * shown in landscape. The media view says whether a restart needs it, playback
 * control runs it, and the play buttons show the running count.
 */

/** Time for the first click to be scheduled before it sounds. */
const LEAD_MS = 150;
/** Bar mode has no meter: every row is one beat. */
export const BAR_COUNT_IN_BEATS = 4;

type PrepareMedia = () => boolean;

export interface MediaCountIn {
  /** performance.now() time of the first beat after the count-in. */
  firstBeatAt: number;
  /** Ends the count and silences the clicks that have not sounded yet. */
  finish(): void;
}

let prepareMedia: PrepareMedia | null = null;
let running: MediaCountIn | null = null;
let beat: number | null = null;
const listeners = new Set<() => void>();

function setBeat(next: number | null) {
  if (beat === next) return;
  beat = next;
  listeners.forEach((listener) => listener());
}

/** `prepare` puts the media in place and returns true when the restart needs a count-in. */
export function registerCountInMedia(prepare: PrepareMedia): () => void {
  prepareMedia = prepare;
  return () => { if (prepareMedia === prepare) prepareMedia = null; };
}

export function startMediaCountIn(options: {
  beats: number;
  beatMs: number;
  /** Schedules one click and returns how to cancel it. */
  click(isFirst: boolean, atPerformanceTime: number): (() => void) | null;
}): MediaCountIn | null {
  const { beats, beatMs, click } = options;
  running?.finish();
  if (beats < 1 || !Number.isFinite(beatMs) || beatMs <= 0 || !prepareMedia?.()) return null;
  const startAt = performance.now() + LEAD_MS;
  const pending = Array.from({ length: beats }, (_, index) => {
    const at = startAt + index * beatMs;
    return {
      at,
      cancel: click(index === 0, at),
      timer: setTimeout(() => { if (running === countIn) setBeat(index + 1); }, at - performance.now()),
    };
  });
  const countIn: MediaCountIn = {
    firstBeatAt: startAt + beats * beatMs,
    finish: () => {
      const now = performance.now();
      for (const { at, cancel, timer } of pending) {
        clearTimeout(timer);
        if (at > now) cancel?.();
      }
      pending.length = 0;
      if (running !== countIn) return;
      running = null;
      setBeat(null);
    },
  };
  running = countIn;
  setBeat(0);
  return countIn;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** null when no count-in runs, 0 before its first click, then 1, 2, 3… */
export const useMediaCountInBeat = () => useSyncExternalStore(subscribe, () => beat, () => null);

export const useIsMediaCountIn = () => useSyncExternalStore(subscribe, () => beat !== null, () => false);
