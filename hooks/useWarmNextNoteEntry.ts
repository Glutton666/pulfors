import { useEffect, useRef, type MutableRefObject } from "react";
import { warmNextNoteQueueEntry } from "@/lib/note-queue-helpers";
import type { PracticeEntry } from "@/lib/storage";

/** Adding or moving items while the queue plays can change what comes next, so its samples are warmed
 * again. The start of each entry warms its own next one. */
export function useWarmNextNoteEntry({ queue, isPlaying, indexRef, modeRef, epochRef, shuffledRef, shuffledPosRef, warm }: {
  queue: PracticeEntry[];
  isPlaying: boolean;
  indexRef: MutableRefObject<number>;
  modeRef: MutableRefObject<"once" | "loop" | "random">;
  epochRef: MutableRefObject<number>;
  shuffledRef: MutableRefObject<number[]>;
  shuffledPosRef: MutableRefObject<number>;
  warm: (samples: Record<string, string>) => Promise<unknown>;
}) {
  const latest = useRef({ isPlaying, warm });
  latest.current = { isPlaying, warm };
  useEffect(() => {
    if (!latest.current.isPlaying) return;
    const epoch = epochRef.current;
    warmNextNoteQueueEntry(queue, indexRef.current, modeRef.current, shuffledRef.current[shuffledPosRef.current + 1],
      latest.current.warm, () => epoch === epochRef.current);
  }, [queue, indexRef, modeRef, epochRef, shuffledRef, shuffledPosRef]);
}
