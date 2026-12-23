import { useCallback, useEffect, useRef, useState } from "react";

export const NOTE_NEXT_HOLD_MS = 500;

export type NoteNextKeyPhase = "down" | "up" | "cancel";

/** Short press moves at the end of the pass and long press moves now, unless swapped. */
export function noteNextAction(long: boolean, swapped: boolean): "schedule" | "immediate" {
  return long !== swapped ? "immediate" : "schedule";
}

/**
 * One tap/hold gesture for the next-entry button and its keyboard shortcut.
 * A press belongs to the entry it started on: if the queue advances meanwhile,
 * releasing or holding it does nothing to the following entry.
 */
export function useNoteNextPress(epochRef: { readonly current: number }, run: (long: boolean) => void) {
  const runRef = useRef(run);
  runRef.current = run;
  const [hold, setHold] = useState<{ id: number; epoch: number } | null>(null);
  const holdId = useRef(0);
  const touchEpoch = useRef<number | null>(null);
  const key = useRef<{ epoch: number; timer: ReturnType<typeof setTimeout> } | null>(null);

  const showHold = useCallback(() => setHold({ id: ++holdId.current, epoch: epochRef.current }), [epochRef]);

  const onKey = useCallback((phase: NoteNextKeyPhase) => {
    const current = key.current;
    if (phase === "down") {
      if (current) clearTimeout(current.timer);
      const epoch = epochRef.current;
      key.current = {
        epoch,
        timer: setTimeout(() => {
          key.current = null;
          setHold(null);
          if (epoch === epochRef.current) runRef.current(true);
        }, NOTE_NEXT_HOLD_MS),
      };
      showHold();
      return;
    }
    if (!current) return;
    clearTimeout(current.timer);
    key.current = null;
    setHold(null);
    if (phase === "up" && current.epoch === epochRef.current) runRef.current(false);
  }, [epochRef, showHold]);

  const finishTouch = useCallback((long: boolean) => {
    const startedAt = touchEpoch.current;
    touchEpoch.current = null;
    setHold(null);
    // Assistive-technology activation can arrive without a press-in.
    if (startedAt === null || startedAt === epochRef.current) runRef.current(long);
  }, [epochRef]);

  const onPressIn = useCallback(() => { touchEpoch.current = epochRef.current; showHold(); }, [epochRef, showHold]);
  // RN may deliver press-out after press, so it only hides the gauge.
  const onPressOut = useCallback(() => setHold(null), []);
  const onPress = useCallback(() => finishTouch(false), [finishTouch]);
  const onLongPress = useCallback(() => finishTouch(true), [finishTouch]);

  useEffect(() => () => { if (key.current) clearTimeout(key.current.timer); }, []);

  return {
    holdId: hold && hold.epoch === epochRef.current ? hold.id : null,
    onKey,
    buttonProps: { onPressIn, onPressOut, onPress, onLongPress, delayLongPress: NOTE_NEXT_HOLD_MS },
  };
}

export type NoteNextButtonProps = ReturnType<typeof useNoteNextPress>["buttonProps"];
