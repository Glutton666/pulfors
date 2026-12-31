import { ROW_HEIGHT } from "./staff-notebook-layout";
import { DEFAULT_NOTEBOOK_SETTINGS, isNotebook, type StaffNotebook } from "./staff-notebook";
import type { PracticeEntry } from "./storage";

export type NoteQueueNotebook = {
  document: StaffNotebook; rows: number; measures: number; showBarlines?: boolean;
  playbackSource?: "media" | "notebook";
};
export function usesNotebookAudio(entry?: PracticeEntry): entry is PracticeEntry & { queueNotebook: NoteQueueNotebook } {
  return !!entry?.queueNotebook && (entry.queueNotebook.playbackSource
    ? entry.queueNotebook.playbackSource === "notebook" : entry.mode === "notebook");
}
export const NOTE_QUEUE_ROWS = [1, 2, 3, 4, 5, 6] as const;
export const NOTE_QUEUE_MEASURES = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export function readQueueNotebook(value: unknown): NoteQueueNotebook | undefined {
  if (!value || typeof value !== "object") return;
  const { document, rows, measures, showBarlines, playbackSource } = value as NoteQueueNotebook;
  if (showBarlines !== undefined && typeof showBarlines !== "boolean") return;
  if (playbackSource !== undefined && playbackSource !== "media" && playbackSource !== "notebook") return;
  if (!isNotebook(document) || !NOTE_QUEUE_ROWS.some((n) => n === rows) || !NOTE_QUEUE_MEASURES.some((n) => n === measures)) return;
  if (document.pages.length > 100 || document.pages.some((p) =>
    (p.stamps?.length ?? 0) > 8000 || p.strokes.length > 4000 ||
    p.strokes.reduce((count, s) => count + s.points.length, 0) > 100_000)) return;
  const source = document.settings?.source;
  if (source && (!["beat", "bar"].includes(source.mode || "beat") || source.scoreId || source.rhythmDocument ||
    !Number.isFinite(source.bpm) || !Number.isInteger(source.beatsPerMeasure) ||
    source.beatsPerMeasure < 1 || source.beatsPerMeasure > 32 || !Array.isArray(source.beatTypes) ||
    !source.barRepeats || typeof source.barRepeats !== "object" ||
    !source.beatSubdivisions || typeof source.beatSubdivisions !== "object")) return;
  return { document, rows, measures, ...(showBarlines === undefined ? {} : { showBarlines }),
    ...(playbackSource === undefined ? {} : { playbackSource }) };
}

/** Recommendations never rewrite the user's larger saved display request. */
export function notebookQueueRecommendation(width: number, height: number) {
  return {
    rows: Math.max(1, Math.min(6, Math.floor(height / 80))),
    measures: Math.max(1, Math.min(8, Math.floor(width / 140))),
  };
}

export function createQueueNotebook(item: NoteQueueNotebook): PracticeEntry {
  const attachment = readQueueNotebook(JSON.parse(JSON.stringify(item)));
  if (!attachment) throw new Error("INVALID_NOTEBOOK");
  const settings = { ...DEFAULT_NOTEBOOK_SETTINGS, ...attachment.document.settings };
  return {
    id: `queue-notebook:${attachment.document.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    mode: "notebook", label: attachment.document.title, createdAt: Date.now(),
    bpm: settings.bpm, beatsPerMeasure: settings.beatsPerMeasure ?? 1,
    beatTypes: [], beatSubdivisions: {}, barRepeats: {}, barLoopMode: "once", subdivisionPattern: [],
    queueNotebook: attachment,
  };
}

/**
 * High notes of the first row and low notes of the last reach past the paper, so
 * show them in the space left over. Between rows that would show the neighbours.
 */
export function notebookQueueMargins(first: number, visible: number, staffCount: number, height: number) {
  const spare = Math.max(0, Math.min(ROW_HEIGHT / 2, (height - visible * ROW_HEIGHT) / 2));
  return { above: first === 0 ? spare : 0, below: first + visible >= staffCount ? spare : 0 };
}
