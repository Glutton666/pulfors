import { useCallback, useRef, type MutableRefObject } from "react";
import type { BarConfig } from "@/lib/bar-config-helpers";

/**
 * Playing a queue item loads it into the shared bar profile and tempo. This keeps
 * what Bar and Beat mode held before, so that leaving Note mode gives it back.
 */
export function usePreNoteProfile({ barConfigRef, bpmRef, updateBpmRef }: {
  barConfigRef: MutableRefObject<BarConfig>;
  bpmRef: MutableRefObject<number>;
  updateBpmRef: MutableRefObject<(bpm: number) => void>;
}) {
  const kept = useRef<{ bar: BarConfig; bpm: number } | null>(null);
  const keep = useCallback(() => {
    kept.current ??= { bar: { ...barConfigRef.current }, bpm: bpmRef.current };
  }, [barConfigRef, bpmRef]);
  const forget = useCallback(() => { kept.current = null; }, []);
  const restore = useCallback(() => {
    if (!kept.current) return false;
    barConfigRef.current = kept.current.bar;
    updateBpmRef.current(kept.current.bpm);
    kept.current = null;
    return true;
  }, [barConfigRef, updateBpmRef]);
  return useRef({ keep, forget, restore }).current;
}
