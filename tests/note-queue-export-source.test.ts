import { renderEntryAllPassesPCM, getNotebookPatternSchedule } from "@/lib/audio-export";
import { getRenderSampleRate } from "@/lib/audio-renderer";
import { DEFAULT_NOTEBOOK_SETTINGS } from "@/lib/staff-notebook";
import { prepareNotebookPatternOutput } from "@/lib/notebook-pattern-output";
import type { NoteQueueNotebook } from "@/lib/note-queue-notebook";
import type { PracticeEntry } from "@/lib/storage";

jest.mock("@/lib/audio-renderer", () => ({
  ...jest.requireActual("@/lib/audio-renderer"),
  loadAssetPCM: async () => Float32Array.from([.5, .25, 0]),
}));

const beat: PracticeEntry = {
  id: "beat", label: "240 BPM", createdAt: 1, mode: "beat", bpm: 240,
  beatsPerMeasure: 3, beatTypes: ["strong", "mute", "normal"], beatSubdivisions: {}, barRepeats: {},
  subdivisionPattern: [], barLoopMode: "once",
};
const attachment: NoteQueueNotebook = {
  rows: 1, measures: 1,
  document: { id: "sheet", title: "84 BPM", updatedAt: 1,
    pages: [{ id: "p0", staffCount: 1, strokes: [], stamps: [] }],
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, bpm: 84, measuresPerRow: 1,
      notationMeter: { beats: 2, unit: 4 },
      source: { ...beat, bpm: 84, beatsPerMeasure: 2, beatTypes: ["normal", "strong"] } } },
};

test.each([undefined, "media", "notebook"] as const)("queue export uses the chosen audio, not attachment presence: %s", async (playbackSource) => {
  const item = { ...beat, queueNotebook: { ...attachment, playbackSource } };
  const queue: PracticeEntry = { ...beat, mode: "note", noteQueueEntries: [item] };
  const actual = await renderEntryAllPassesPCM(queue);
  const original = await renderEntryAllPassesPCM({ ...queue, noteQueueEntries: [beat] });
  if (playbackSource !== "notebook") {
    expect(actual).toEqual(original);
  } else {
    const plan = prepareNotebookPatternOutput(attachment.document, true, getNotebookPatternSchedule);
    expect(plan.source.bpm).toBe(84);
    expect(actual.length).toBe(Math.ceil(plan.schedule.durationMs / 1000 * getRenderSampleRate()));
    expect(actual.length).not.toBe(original.length);
  }
  expect(item.bpm).toBe(240);
  expect(item.beatTypes).toEqual(["strong", "mute", "normal"]);
});
