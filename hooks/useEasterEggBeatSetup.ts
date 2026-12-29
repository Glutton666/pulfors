import { useCallback, useRef, type MutableRefObject } from "react";
import type { BeatType, MetronomeEngine } from "@/lib/metronome-engine";
import type { DialConfig } from "@/lib/index.helpers";

type BeatSetup = Pick<DialConfig, "beatsPerMeasure" | "beatTypes" | "beatSubdivisions">;

interface Params extends BeatSetup {
  engineRef: MutableRefObject<MetronomeEngine | null>;
  dialConfigRef: MutableRefObject<DialConfig>;
  barModeRef: MutableRefObject<boolean>;
  setBeatsPerMeasure: (beats: number) => void;
  setBeatTypes: (types: BeatType[]) => void;
  setBeatSubdivisions: (subdivisions: Record<string, BeatType[]>) => void;
}

/**
 * The BPM quiz replaces the beat-mode dial with a single beat. This keeps the
 * user's own dial while a round runs and brings it back when the round ends.
 */
export function useEasterEggBeatSetup(params: Params) {
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const savedRef = useRef<BeatSetup | null>(null);

  const apply = useCallback((setup: BeatSetup) => {
    const p = paramsRef.current;
    Object.assign(p.dialConfigRef.current, setup);
    // In bar mode the screen and the engine belong to the bars.
    if (p.barModeRef.current) return;
    p.setBeatsPerMeasure(setup.beatsPerMeasure);
    p.setBeatTypes(setup.beatTypes);
    p.setBeatSubdivisions(setup.beatSubdivisions);
    const engine = p.engineRef.current;
    engine?.setBeatsPerMeasure(setup.beatsPerMeasure);
    engine?.setBeatTypes(setup.beatTypes);
    engine?.setAllBeatSubdivisions(setup.beatSubdivisions);
  }, []);

  const showQuizBeat = useCallback((beatTypes: BeatType[]) => {
    const { beatsPerMeasure, beatTypes: types, beatSubdivisions } = paramsRef.current;
    // A second call must not save the quiz's own beat as the user's dial.
    savedRef.current ??= { beatsPerMeasure, beatTypes: types, beatSubdivisions };
    apply({ beatsPerMeasure: 1, beatTypes, beatSubdivisions: {} });
  }, [apply]);

  const restoreBeats = useCallback(() => {
    const saved = savedRef.current;
    savedRef.current = null;
    if (saved) apply(saved);
  }, [apply]);

  return { showQuizBeat, restoreBeats };
}
