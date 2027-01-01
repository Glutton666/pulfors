import { useCallback } from "react";
import type { StaffNotebook } from "@/lib/staff-notebook";
import type { StartTime } from "@/lib/sync/start-gate";
import { useNotebookPlayback } from "./useNotebookPlayback";

type QueueNotebookEvents = {
  ownsEntry: () => boolean;
  complete: () => void;
  interrupt: () => void;
  report: (message: string) => void;
  language: string;
  startAt?: StartTime;
};

export function useNoteQueueNotebookPlayback(stopVideo: () => void) {
  const player = useNotebookPlayback(undefined, true, true);
  const { start, stop } = player;
  const stopQueueMedia = useCallback(() => {
    stopVideo();
    stop();
  }, [stop, stopVideo]);
  const startQueueNotebook = useCallback(async (document: StaffNotebook, events: QueueNotebookEvents) => {
    const started = await start(document, {
      startAt: events.startAt,
      onComplete: () => { if (events.ownsEntry()) events.complete(); },
      onInterrupt: () => { if (events.ownsEntry()) events.interrupt(); },
    });
    if (!started && events.ownsEntry()) {
      events.interrupt();
      events.report(events.language === "ko"
        ? "오선노트를 재생하지 못했어요. 패턴과 악보 길이를 확인하세요."
        : "Could not play the notebook. Check the pattern and score length.");
    }
  }, [start]);
  return {
    startQueueNotebook,
    stopQueueMedia,
    position: player.position,
    measure: player.measure,
    preparing: player.preparing,
    requestStopAfterMeasure: player.requestStopAfterMeasure,
  };
}
