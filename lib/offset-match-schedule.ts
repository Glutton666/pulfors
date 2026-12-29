import type { MetronomeEngine } from "@/lib/metronome-engine";
import type { DialConfig } from "@/lib/index.helpers";

/** Slow enough that a 200 ms offset is never mistaken for the neighbouring beat. */
export const OFFSET_MATCH_BPM = 80;

export const OFFSET_MATCH_CONFIG: DialConfig = {
  beatsPerMeasure: 4,
  beatTypes: ["strong", "normal", "accent", "normal"],
  beatSubdivisions: {},
  noteSamples: {},
  noteSampleNames: {},
  noteSampleSources: {},
  noteSampleChannels: {},
};

/**
 * Lends the engine a plain 4/4 for matching sound and vibration. Nothing here
 * reaches the saved pattern; the returned function puts the user's back.
 */
export function enterOffsetMatchSchedule(engine: MetronomeEngine): () => void {
  const saved = {
    bpm: engine.getBpm(),
    halfTime: engine.getHalfTime(),
    hapticMode: engine.getHapticMode(),
    beats: engine.getBeatsPerMeasure(),
    beatTypes: engine.getBeatTypes(),
    subdivisions: engine.getAllBeatSubdivisions(),
    repeats: engine.getAllBarRepeats(),
    blocks: engine.getLoopBlocks(),
    blockPlayMode: engine.getBlockPlayMode(),
    barBpms: engine.getBarBpmOverrides(),
  };
  engine.setLoopBlocks([]);
  engine.setAllBarRepeats({});
  engine.setAllBarBpmOverrides({});
  engine.setHalfTime(false);
  engine.setBpm(OFFSET_MATCH_BPM);
  engine.setHapticMode("all");
  return () => {
    engine.setHapticMode(saved.hapticMode);
    engine.setHalfTime(saved.halfTime);
    engine.setBpm(saved.bpm);
    engine.setBeatsPerMeasure(saved.beats);
    engine.setBeatTypes(saved.beatTypes);
    engine.setAllBeatSubdivisions(saved.subdivisions);
    engine.setAllBarRepeats(saved.repeats);
    engine.setLoopBlocks(saved.blocks);
    engine.setBlockPlayMode(saved.blockPlayMode);
    engine.setAllBarBpmOverrides(saved.barBpms);
    engine.buildScheduleOnly();
  };
}
