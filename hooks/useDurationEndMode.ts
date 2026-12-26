import { useEffect, useRef, type MutableRefObject } from "react";
import {
  setDefaultDurationEndMode,
  type DurationEndMode,
  type MetronomeEngine,
} from "@/lib/metronome-engine";

/**
 * Applies the "timer stop" setting to time-based repeats in bar mode and
 * returns a ref to it for the beat-mode timer.
 */
export function useDurationEndMode(
  engineRef: MutableRefObject<MetronomeEngine | null>,
  mode: DurationEndMode,
  isPlaying: boolean,
) {
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
    setDefaultDurationEndMode(mode);
    // A running pass already has its audio rendered, so wait for a stop.
    if (!isPlaying) engineRef.current?.setDurationEndMode(mode);
  }, [engineRef, mode, isPlaying]);
  return modeRef;
}
