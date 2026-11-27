import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { BarRepeat } from "@/components/beat-indicator.types";
import type { BarKeyboardActions } from "@/hooks/useKeyboardShortcuts";
import type { MetronomeEngine } from "@/lib/metronome-engine";
import type { MetronomeSettings } from "@/lib/storage";
import type { DebouncedPersister } from "@/lib/persist";

export const EMPTY_BAR_KEYBOARD_ACTIONS: BarKeyboardActions = {
  selectAdjacent() {}, completeBlock() {}, applySymbol() {}, copy() {}, paste() {},
  toggleRepeatMode() {}, getRepeatMode: () => "count", setRepeatValue() {},
  addLayer() {}, quickSave() {}, openAudio() {},
};

export function createBarKeyboardHelpers(p: {
  barStartBeatRef: MutableRefObject<number | null>;
  beatsPerMeasureRef: MutableRefObject<number>;
  barRepeats: Record<number, BarRepeat>;
  draftRef: MutableRefObject<BarRepeat>;
  setBarStartBeat: Dispatch<SetStateAction<number | null>>;
  handleBarRepeatChange: (beat: number, repeat: BarRepeat) => void;
  handleDeleteBar: (beat: number) => void;
  handleInsertBarAfter: (beat: number) => void;
  handleReorderBar: (from: number, to: number) => void;
}) {
  const setSelected = (beat: number | null) => {
    p.barStartBeatRef.current = beat;
    p.setBarStartBeat(beat);
  };
  return {
    setSelected,
    getRepeat: () => p.barStartBeatRef.current === null ? p.draftRef.current
      : (p.barRepeats[p.barStartBeatRef.current] ?? { type: "count" as const, value: 1 }),
    setRepeat: (repeat: BarRepeat) => {
      if (p.barStartBeatRef.current === null) p.draftRef.current = repeat;
      else p.handleBarRepeatChange(p.barStartBeatRef.current, repeat);
    },
    structureActions: {
      deleteSelected: () => {
        const selected = p.barStartBeatRef.current;
        if (selected === null) return;
        p.handleDeleteBar(selected);
        setSelected(null);
      },
      insertAfterSelected: () => {
        const selected = p.barStartBeatRef.current;
        if (selected === null || p.beatsPerMeasureRef.current >= 16) return;
        p.handleInsertBarAfter(selected);
        setSelected(selected + 1);
      },
      moveSelected: (direction: -1 | 1) => {
        const selected = p.barStartBeatRef.current;
        if (selected === null) return;
        const next = selected + direction;
        if (next < 0 || next >= p.beatsPerMeasureRef.current) return;
        p.handleReorderBar(selected, next);
        setSelected(next);
      },
    },
  };
}

export function createBeatEditingKeyboardActions(p: {
  quickSave: () => void;
  reset: () => void;
  denominatorRef: MutableRefObject<2 | 4 | 8>;
  bpmRef: MutableRefObject<number>;
  engineRef: MutableRefObject<MetronomeEngine | null>;
  setDenominator: Dispatch<SetStateAction<2 | 4 | 8>>;
  persistSettings: DebouncedPersister<MetronomeSettings>;
}) {
  return {
    quickSave: p.quickSave,
    reset: p.reset,
    denominator: (direction: -1 | 1) => {
      const values = [2, 4, 8] as const;
      const index = values.indexOf(p.denominatorRef.current);
      const next = values[Math.max(0, Math.min(values.length - 1, index + direction))];
      if (next === p.denominatorRef.current) return;
      p.denominatorRef.current = next;
      p.setDenominator(next);
      p.engineRef.current?.setBpm(p.bpmRef.current * (4 / next));
      p.persistSettings({ beatDenominator: next });
    },
  };
}
