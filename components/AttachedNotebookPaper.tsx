import React, { useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { NoteQueueNotebook } from "@/lib/note-queue-notebook";
import { buildNotebookNotationPlan, notebookMeasurePosition } from "@/lib/notebook-playback-plan";
import { followNotebookSigns } from "@/lib/notebook-navigation";
import { measuresInRow } from "@/lib/notebook-measures";
import { NoteQueueNotebookPaper } from "./NoteQueueNotebook";
import { useVideoText } from "./NoteVideoControls";

export type NotebookAudioClock = { startMs: number; elapsedMs: number };

/** Display-only follower: the existing queue or media session remains the audio owner. */
export function AttachedNotebookPaper({ item, bpm, readClock, mediaTimeMs }: {
  item: NoteQueueNotebook;
  bpm: number;
  readClock?: () => NotebookAudioClock | null;
  mediaTimeMs?: number;
}) {
  const tr = useVideoText();
  const [time, setTime] = useState(0);
  const timeline = useMemo(() => {
    try {
      const note = { ...item.document, settings: { ...item.document.settings!, bpm } };
      const base = buildNotebookNotationPlan(note);
      return { plan: note.settings.followSymbols ? followNotebookSigns(note, base, measuresInRow(note.settings)) : base };
    } catch {
      return { plan: null };
    }
  }, [item.document, bpm]);
  useEffect(() => {
    if (mediaTimeMs !== undefined || !readClock) return;
    let origin: number | null = null;
    const update = () => {
      const current = readClock();
      if (!current) return;
      origin ??= current.startMs;
      setTime(Math.max(0, current.startMs - origin + current.elapsedMs));
    };
    update();
    const timer = setInterval(update, 30);
    return () => clearInterval(timer);
  }, [readClock, mediaTimeMs !== undefined]);
  if (!timeline.plan) return <View style={{ flex: 1 }}>
    <Text accessibilityRole="alert">{tr("오선노트 진행을 계산하지 못했어요. 기보 박자와 이동 기호를 확인하세요.", "Cannot follow this notebook. Check notation meter and navigation marks.")}</Text>
  </View>;
  const position = notebookMeasurePosition(timeline.plan, Math.max(0, mediaTimeMs ?? time));
  return <NoteQueueNotebookPaper item={item} row={position.row} measure={position.measure} />;
}
