import { useEffect, useRef, type RefObject } from "react";
import { registerMetronomeBridge, setPlaybackWatched } from "@/lib/audio-session";
import type { MetronomeEngine } from "@/lib/metronome-engine";

interface InterruptionBridgeParams {
  engineRef: RefObject<MetronomeEngine | null>;
  isPreparingRef: RefObject<boolean>;
  togglePlayPauseRef: RefObject<(() => Promise<boolean | void>) | null>;
  isPlaying: boolean;
  noteModeRef: RefObject<boolean>;
  noteIsPlayingRef: RefObject<boolean>;
  noteIsPlaying: boolean;
  noteCurrentIndexRef: RefObject<number>;
  noteVideoSession: { paused: boolean } | null;
  handleNoteTogglePlayRef: RefObject<(() => void) | null>;
  noteStartPlayingEntryRef: RefObject<(index: number) => Promise<void>>;
  /** The camera pauses and resumes the queue itself while it records. */
  isCameraDrivingNoteQueue: () => boolean;
  /** The recording waits for the user, or counts in, and starts the queue itself. */
  isCameraHoldingNoteQueue: () => boolean;
}

/**
 * How a call, an alarm or lost earphones pause the metronome and bring it back.
 * The note queue keeps its own playing state, so in note mode it has to be the
 * one that stops, and it continues with the item that was playing.
 */
export function useInterruptionBridge(params: InterruptionBridgeParams): void {
  const paramsRef = useRef(params);
  paramsRef.current = params;

  useEffect(() => {
    const p = () => paramsRef.current;
    const isMetronomeRunning = () =>
      p().isPreparingRef.current || (p().engineRef.current?.getIsRunning() ?? false);
    const ownsNoteQueue = () => p().noteModeRef.current && !p().isCameraDrivingNoteQueue();
    const isNoteQueueRunning = () =>
      ownsNoteQueue() && p().noteIsPlayingRef.current && !p().noteVideoSession?.paused;

    let pausedInNoteMode: boolean | null = null;

    registerMetronomeBridge({
      isRunning: () => isNoteQueueRunning() || isMetronomeRunning(),
      pause: () => {
        pausedInNoteMode = p().noteModeRef.current;
        if (isNoteQueueRunning()) return p().handleNoteTogglePlayRef.current?.();
        if (isMetronomeRunning()) return p().togglePlayPauseRef.current?.();
      },
      resume: async () => {
        if (isNoteQueueRunning() || isMetronomeRunning()) return;
        // Another mode would start something the user never played.
        if (pausedInNoteMode !== null && pausedInNoteMode !== p().noteModeRef.current) return "skipped";
        if (p().noteModeRef.current && p().isCameraHoldingNoteQueue()) return "skipped";
        if (!ownsNoteQueue()) return p().togglePlayPauseRef.current?.();
        // A paused video keeps its place.
        if (p().noteVideoSession?.paused) return p().handleNoteTogglePlayRef.current?.();
        await p().noteStartPlayingEntryRef.current(p().noteCurrentIndexRef.current);
        return p().noteIsPlayingRef.current;
      },
    });
    return () => { registerMetronomeBridge(null); };
  }, []);

  const playing = params.isPlaying || (params.noteIsPlaying && !params.noteVideoSession?.paused);
  useEffect(() => { setPlaybackWatched("metronome", playing); }, [playing]);
  useEffect(() => () => setPlaybackWatched("metronome", false), []);
}
