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
  /** The recording waits for the user, or counts in, and starts the queue itself. */
  isCameraHoldingNoteQueue: () => boolean;
  isCameraRecordingNoteQueue: () => boolean;
}

/**
 * How a call, an alarm or lost earphones pause the metronome and bring it back.
 * The note queue keeps its own playing state, so in note mode it has to be the
 * one that stops, and it continues with the item that was playing. A camera
 * recording goes on meanwhile, as it does when the user stops the queue.
 */
export function useInterruptionBridge(params: InterruptionBridgeParams): void {
  const paramsRef = useRef(params);
  paramsRef.current = params;

  useEffect(() => {
    const p = () => paramsRef.current;
    const isMetronomeRunning = () =>
      p().isPreparingRef.current || (p().engineRef.current?.getIsRunning() ?? false);
    const isNoteQueueRunning = () =>
      p().noteModeRef.current && p().noteIsPlayingRef.current && !p().noteVideoSession?.paused;

    let pausedInNoteMode: boolean | null = null;
    let pausedWhileRecording = false;

    registerMetronomeBridge({
      isRunning: () => isNoteQueueRunning() || isMetronomeRunning(),
      pause: () => {
        pausedInNoteMode = p().noteModeRef.current;
        pausedWhileRecording = p().isCameraRecordingNoteQueue();
        if (isNoteQueueRunning()) return p().handleNoteTogglePlayRef.current?.();
        if (isMetronomeRunning()) return p().togglePlayPauseRef.current?.();
      },
      resume: async () => {
        if (isNoteQueueRunning() || isMetronomeRunning()) return;
        // Another mode would start something the user never played.
        if (pausedInNoteMode !== null && pausedInNoteMode !== p().noteModeRef.current) return "skipped";
        if (p().noteModeRef.current && p().isCameraHoldingNoteQueue()) return "skipped";
        // The user ended the recording during the call, and the queue with it.
        if (pausedWhileRecording && !p().isCameraRecordingNoteQueue()) return "skipped";
        if (!p().noteModeRef.current) return p().togglePlayPauseRef.current?.();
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
