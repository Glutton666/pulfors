import { useCallback, useEffect, useRef, useState } from "react";
import type { StaffPoint, StaffStamp } from "@/lib/staff-notebook";
import { beginNoteHold, finishNoteHold, moveNoteHold, type NoteHoldChange, type NoteHoldState } from "@/lib/notebook-note-hold";

export function useNotebookNoteHold(onCommit: (change: NoteHoldChange) => void) {
  const [state, setState] = useState<NoteHoldState | null>(null);
  const current = useRef<NoteHoldState | null>(null);
  const pending = useRef<{ point: StaffPoint; timer: ReturnType<typeof setTimeout> } | null>(null);
  const commit = useRef(onCommit); commit.current = onCommit;
  const publish = (next: NoteHoldState | null) => { current.current = next; setState(next); };
  const cancel = useCallback(() => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null; current.current = null; setState(null);
  }, []);
  useEffect(() => cancel, [cancel]);
  const begin = (stamp: StaffStamp, point: StaffPoint, width: number, height: number, units: number, onHold: () => void) => {
    cancel();
    const timer = setTimeout(() => {
      pending.current = null;
      onHold();
      publish(beginNoteHold(stamp, point, width, height, units));
    }, 470);
    pending.current = { point, timer };
  };
  const moveOrEnd = (point: StaffPoint, end: boolean) => {
    if (pending.current) {
      if (end || Math.hypot(point.x - pending.current.point.x, point.y - pending.current.point.y) >= 7) cancel();
      return false;
    }
    if (!current.current) return false;
    const next = moveNoteHold(current.current, point);
    if (end) {
      const change = finishNoteHold(next);
      cancel();
      if (change) commit.current(change);
    } else publish(next);
    return true;
  };
  const choose = (next: NoteHoldState) => publish(next);
  const apply = () => {
    const change = current.current && finishNoteHold(current.current);
    cancel(); if (change) commit.current(change);
  };
  return { state, begin, cancel, moveOrEnd, choose, apply };
}
