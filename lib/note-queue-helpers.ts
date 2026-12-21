import { createPracticeEntry, type PracticeEntry } from "@/lib/storage";
import { captureBreadcrumb } from "@/lib/error-tracking";

/** Legacy Beat entries often contain `barLoopMode: "once"`, but Beat is continuous. */
export function noteQueueEntryRepeats(entry: PracticeEntry): boolean {
  return entry.mode === "beat" || ((entry.mode ?? "bar") === "bar" && entry.barLoopMode === "loop");
}

/** Warm the next known item without changing the current audio owner or sample map. */
export function warmNextNoteQueueEntry(
  queue: PracticeEntry[], index: number, mode: "once" | "loop" | "random", shuffledNext: number | undefined,
  warm: (samples: Record<string, string>) => Promise<unknown>, isCurrent: () => boolean,
) {
  const next = mode === "random" ? shuffledNext ?? -1 : mode === "loop" ? (index + 1) % queue.length : index + 1;
  const samples = queue[next]?.noteSamples;
  if (!samples || !Object.keys(samples).length) return;
  void warm(samples).catch((error) => {
    if (isCurrent()) captureBreadcrumb({
      category: "sample.preload", message: "Next Note queue PCM warm-up failed",
      level: "warning", data: { error: String(error) },
    });
  });
}

/**
 * Creates independent, persistence-safe snapshots for a saved Note-mode queue.
 * Explicit shallow copies keep later edits from mutating the saved queue entry.
 */
export function serializeNoteQueueEntries(queue: PracticeEntry[]): PracticeEntry[] {
  return queue.map((entry) => ({
    ...entry,
    ...(entry.mode === "beat" ? { barLoopMode: "loop" as const } : {}),
    beatTypes: [...entry.beatTypes],
    beatSubdivisions: { ...entry.beatSubdivisions },
    barRepeats: { ...entry.barRepeats },
    subdivisionPattern: [...entry.subdivisionPattern],
    noteVideo: entry.noteVideo ? { ...entry.noteVideo, source: { ...entry.noteVideo.source } } : undefined,
    noteSamples: entry.noteSamples ? { ...entry.noteSamples } : undefined,
    noteSampleNames: entry.noteSampleNames ? { ...entry.noteSampleNames } : undefined,
    noteSampleSources: entry.noteSampleSources ? { ...entry.noteSampleSources } : undefined,
    noteSampleChannels: entry.noteSampleChannels ? { ...entry.noteSampleChannels } : undefined,
    noteSampleVolumes: entry.noteSampleVolumes ? { ...entry.noteSampleVolumes } : undefined,
    loopBlocks: entry.loopBlocks ? [...entry.loopBlocks] : undefined,
  }));
}

export function resolveNextNoteQueueIndex(
  mode: "once" | "loop" | "random",
  current: number,
  length: number,
  shuffledIndices: number[],
  shuffledPos: number,
  createShuffledIndices: (n: number) => number[],
): { nextIndex: number; shuffledIndices: number[]; shuffledPos: number } {
  if (mode === "once") {
    const nextIndex = current < 0 ? 0 : (current + 1 < length ? current + 1 : -1);
    return { nextIndex, shuffledIndices, shuffledPos };
  }
  if (mode === "loop") {
    const nextIndex = current < 0 ? 0 : (current + 1) % length;
    return { nextIndex, shuffledIndices, shuffledPos };
  }
  let indices = shuffledIndices;
  let position = shuffledPos + 1;
  if (current < 0 || indices.length !== length || position >= indices.length) {
    indices = createShuffledIndices(length);
    position = 0;
  }
  return { nextIndex: indices[position] ?? -1, shuffledIndices: indices, shuffledPos: position };
}

export function buildNotePracticeBookEntry(
  queue: PracticeEntry[],
  playMode: "once" | "loop" | "random",
  username: string,
): PracticeEntry {
  const firstEntry = queue[0];
  const now = new Date();
  const label = `Note ${queue.length} items ${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`;
  return createPracticeEntry(label, {
    mode: "note" as const,
    bpm: firstEntry.bpm,
    beatsPerMeasure: firstEntry.beatsPerMeasure,
    beatTypes: [...firstEntry.beatTypes],
    beatSubdivisions: {},
    barRepeats: {},
    barLoopMode: "once",
    subdivisionPattern: firstEntry.subdivisionPattern || ["accent"],
    noteQueueEntryIds: queue.map((e) => e.id),
    notePlayMode: playMode,
    noteQueueEntries: serializeNoteQueueEntries(queue),
  }, username);
}

export function parseSampleTimingFragment(sampleUri: string): {
  uri: string;
  startMs: number;
  durationMs: number;
} {
  const hashParts = sampleUri.split("#t=")[1];
  let startMs = 0;
  let endMs = 0;
  if (hashParts) {
    const parts = hashParts.split(",").map(Number);
    if (!isNaN(parts[0])) startMs = parts[0];
    if (parts.length > 1 && !isNaN(parts[1])) endMs = parts[1];
  }
  return { uri: sampleUri, startMs, durationMs: endMs > startMs ? endMs - startMs : 0 };
}