import { createQueueNotebook, readQueueNotebook, notebookQueueRecommendation, usesNotebookAudio } from "../lib/note-queue-notebook";
import { DEFAULT_NOTEBOOK_SETTINGS, type StaffNotebook } from "../lib/staff-notebook";
import { audioAssetKey, collectAudioUrisFromEntry, remapEntryAudioUris, sanitizePracticeEntry } from "../lib/backup/shared";
import { sanitizeDeepLinkEntry } from "../lib/deep-link-import";
import { prepareNotebookPatternOutput } from "../lib/notebook-pattern-output";
import { getNotebookPatternSchedule } from "../lib/audio-export";
import { notebookMeasurePosition } from "../lib/notebook-playback-plan";
import type { PracticeEntry } from "../lib/storage";

const bar: PracticeEntry = {
  id: "bar", label: "Bar 3/4", createdAt: 1, mode: "bar", bpm: 120,
  beatsPerMeasure: 3, beatTypes: ["strong", "normal", "mute"], beatSubdivisions: { "1": ["normal", "normal"] },
  barRepeats: { 0: { type: "count", value: 2, meterNumerator: 3, meterDenominator: 4 } },
  loopBlocks: [{ startBeat: 0, endBeat: 0, type: "count", value: 2 }],
  barLoopMode: "loop", subdivisionPattern: [],
  noteSamples: { "1-0": "file:///training/sound.wav" },
};
const createDocument = (): StaffNotebook => ({
  id: "original", title: "Two rows", updatedAt: 1,
  pages: [{ id: "p0", staffCount: 2, strokes: [], stamps: [{ id: "object", glyph: "quarter", x: 100, y: 102, size: 26 }] }],
  settings: { ...DEFAULT_NOTEBOOK_SETTINGS, bpm: 120, notationMeter: { beats: 2, unit: 4 }, measuresPerRow: 2, source: bar },
});

test.each(["media", "notebook"] as const)("attached Bar retains its playback choice through backup and shared links: %s", (playbackSource) => {
  const queueNotebook = { document: createDocument(), rows: 2, measures: 3, playbackSource };
  const item = { ...bar, queueNotebook };
  const queue = { ...bar, mode: "note" as const, noteQueueEntries: [item] };
  const restored = sanitizePracticeEntry(JSON.parse(JSON.stringify(queue)))!.noteQueueEntries![0];
  const linked = sanitizeDeepLinkEntry(queue)!.noteQueueEntries![0];
  for (const result of [restored, linked]) {
    expect(result.mode).toBe("bar");
    expect(result.queueNotebook).toMatchObject({ rows: 2, measures: 3, playbackSource });
    expect(usesNotebookAudio(result)).toBe(playbackSource === "notebook");
  }
  expect(usesNotebookAudio(bar)).toBe(false);
  expect(usesNotebookAudio(undefined)).toBe(false);
  expect(usesNotebookAudio({ ...item, mode: "notebook" })).toBe(playbackSource === "notebook");
  expect(readQueueNotebook({ ...queueNotebook, playbackSource: "both" })).toBeUndefined();
  expect(readQueueNotebook({ ...queueNotebook, playbackSource: undefined })?.playbackSource).toBeUndefined();
});

test("queue notebook is a snapshot with independent display settings", () => {
  const document = createDocument();
  const item = createQueueNotebook({ document, rows: 3, measures: 2 });
  document.pages[0].stamps![0].x = 300;
  expect(item.queueNotebook).toMatchObject({ rows: 3, measures: 2, document: { id: "original" } });
  expect(item.queueNotebook?.document.pages[0].stamps?.[0].x).toBe(100);
  expect(readQueueNotebook({ ...item.queueNotebook, measures: 9 })).toBeUndefined();
});

test("display recommendations change with available media area but larger requests and barline preferences survive", () => {
  expect(notebookQueueRecommendation(360, 640)).toEqual({ rows: 6, measures: 2 });
  expect(notebookQueueRecommendation(360, 240)).toEqual({ rows: 3, measures: 2 });
  expect(notebookQueueRecommendation(800, 180)).toEqual({ rows: 2, measures: 5 });
  expect(notebookQueueRecommendation(400, 180)).toEqual({ rows: 2, measures: 2 });
  const item = { document: createDocument(), rows: 6, measures: 8, showBarlines: false };
  expect(readQueueNotebook(JSON.parse(JSON.stringify(item)))).toMatchObject({ rows: 6, measures: 8, showBarlines: false });
  expect(readQueueNotebook({ ...item, showBarlines: "no" })).toBeUndefined();
});

test("notation timeline crosses the last measure of every row and continues onto another page", () => {
  const doc = createDocument();
  doc.pages.push({ id: "second-page", staffCount: 2, strokes: [], stamps: [] });
  const { plan } = prepareNotebookPatternOutput(doc, true, getNotebookPatternSchedule);
  expect(notebookMeasurePosition(plan, 3999)).toMatchObject({ row: 1, measure: 1 });
  expect(notebookMeasurePosition(plan, 4000)).toMatchObject({ row: 2, measure: 0 });
  expect(notebookMeasurePosition(plan, 7999)).toMatchObject({ row: 3, measure: 1 });
});

test("shared queues keep the notebook and can relocate its Bar sample", () => {
  const item = createQueueNotebook({ document: createDocument(), rows: 2, measures: 4 });
  const queue: PracticeEntry = { ...bar, mode: "note", noteSamples: undefined, noteQueueEntries: [item] };
  const restored = sanitizePracticeEntry(JSON.parse(JSON.stringify(queue)))!;
  expect(restored.noteQueueEntries?.[0]?.queueNotebook?.measures).toBe(4);
  expect([...collectAudioUrisFromEntry(restored).values()]).toContain("file:///training/sound.wav");
  const moved = remapEntryAudioUris(restored, new Map([[audioAssetKey("file:///training/sound.wav"), "file:///restored/sound.wav"]]));
  expect(moved.noteQueueEntries?.[0].queueNotebook?.document.settings?.source?.noteSamples?.["1-0"]).toBe("file:///restored/sound.wav");
  const link = sanitizeDeepLinkEntry(queue)!;
  expect(link.noteQueueEntries?.[0].queueNotebook?.document.settings?.source?.noteSamples).toEqual({});
});

test("a finite queue item uses its own notation clock and retains the stored Bar schedule", () => {
  const doc = createDocument();
  const { plan, schedule, continuousClick } = prepareNotebookPatternOutput(doc, true, getNotebookPatternSchedule);
  expect(continuousClick).toBe(false);
  const original = getNotebookPatternSchedule(bar);
  expect(schedule.ticks.filter((tick) => tick.time < Math.min(original.durationMs, schedule.durationMs))).toEqual(
    original.ticks.filter((tick) => tick.time < schedule.durationMs),
  );
  expect(plan.durationMs).toBe(4000);
  expect(notebookMeasurePosition(plan, 2000).row).toBe(1);
});
