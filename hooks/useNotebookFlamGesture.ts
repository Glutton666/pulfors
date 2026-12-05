import { useCallback, useEffect, useRef, useState } from "react";
import type { StaffPoint } from "@/lib/staff-notebook";
import { flamOffset, flamVerticalOffset, type NotebookFlam } from "@/lib/notebook-percussion";

type Draft = { id: string; flam: NotebookFlam };
type Press = { start: StaffPoint; units: number; biasX: number; biasY: number; activated: boolean; holdOnly?: boolean; timer?: ReturnType<typeof setTimeout> };

export function useNotebookFlamGesture() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const press = useRef<Press | null>(null);
  const cancelPress = useCallback(() => {
    if (press.current?.timer) clearTimeout(press.current.timer);
    press.current = null;
  }, []);
  useEffect(() => cancelPress, [cancelPress]);
  const close = useCallback(() => { cancelPress(); setDraft(null); }, [cancelPress]);
  const begin = (start: StaffPoint, units: number, candidate: Draft, grabGrace: boolean, onHold: () => void, immediately = false, onNoteHold?: () => void) => {
    cancelPress();
    const state: Press = {
      start, units,
      biasX: grabGrace ? candidate.flam.offset : 0,
      biasY: grabGrace ? candidate.flam.verticalOffset ?? 0 : 0,
      activated: immediately,
      holdOnly: !!onNoteHold && !immediately,
    };
    press.current = state;
    if (!immediately) state.timer = setTimeout(() => {
      if (press.current !== state) return;
      state.activated = true;
      onHold();
      if (state.holdOnly) onNoteHold?.();
      else setDraft(candidate);
    }, 470);
  };
  const moveOrEnd = (point: StaffPoint, end: boolean) => {
    const state = press.current;
    if (!state) return false;
    const dx = point.x - state.start.x;
    const dy = point.y - state.start.y;
    const moved = Math.hypot(dx, dy);
    if (state.activated && !state.holdOnly && moved >= 6) {
      setDraft((old) => old && ({
        ...old, flam: {
          ...old.flam,
          offset: Math.abs(dx) >= 6 ? flamOffset(state.biasX + dx * state.units, old.flam.offset) : old.flam.offset,
          verticalOffset: Math.abs(dy) >= 6 ? flamVerticalOffset(state.biasY + dy * state.units) : old.flam.verticalOffset ?? 0,
        },
      }));
    }
    if (end || !state.activated && moved >= 7) cancelPress();
    return state.activated;
  };
  const setOffset = (value: number) => setDraft((old) => old && ({ ...old, flam: { ...old.flam, offset: flamOffset(value, old.flam.offset) } }));
  const setVerticalOffset = (value: number) => setDraft((old) => old && ({
    ...old, flam: { ...old.flam, verticalOffset: flamVerticalOffset(value) },
  }));
  return { draft, begin, close, moveOrEnd, setOffset, setVerticalOffset, open: setDraft };
}
