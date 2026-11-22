import { DEFAULT_NOTEBOOK_SETTINGS, type StaffNotebook } from "./staff-notebook";
import { buildNotebookNotationPlan, notebookChunkEnds } from "./notebook-playback-plan";
import { followNotebookSigns } from "./notebook-navigation";
import { measuresInRow } from "./notebook-music-layout";
import type { PracticeEntry } from "./storage";
import type { getNotebookPatternSchedule } from "./audio-export";

export function prepareNotebookPatternOutput(
  snapshot: StaffNotebook, finite: boolean, getSchedule: typeof getNotebookPatternSchedule,
) {
  const settings = { ...DEFAULT_NOTEBOOK_SETTINGS, ...snapshot.settings };
  const continuousClick = !finite && !settings.source && !settings.followSymbols;
  const base = buildNotebookNotationPlan({ ...snapshot, settings });
  const plan = settings.followSymbols ? followNotebookSigns(snapshot, base, measuresInRow(settings)) : base;
  plan.chunkEnds = notebookChunkEnds(plan.chunks);
  const beats = settings.beatsPerMeasure ?? 1;
  const source: PracticeEntry = settings.source
    ? (settings.source.bpm === settings.bpm ? settings.source : { ...settings.source, bpm: settings.bpm })
    : {
    id: "notebook-click", label: `${beats}/4`, createdAt: 0, mode: "beat",
    bpm: settings.bpm, beatsPerMeasure: beats, beatTypes: Array.from({ length: beats }, (_, i) => beats > 1 && i === 0 ? "accent" : "normal"),
    beatSubdivisions: {}, barRepeats: {}, barLoopMode: "once", subdivisionPattern: [],
  };
  if (source.scoreId || source.rhythmDocument || source.mode && !["beat", "bar"].includes(source.mode))
    throw new Error("UNSUPPORTED_PATTERN");
  const audio = getSchedule(source);
  if (!(audio.durationMs > 0)) throw new Error("EMPTY_PATTERN");
  const passes = Math.ceil(plan.durationMs / audio.durationMs);
  // Use the saved pattern's time independently of paper boundaries. The
  // notation clock controls the finite item's end; it never restarts the click.
  const durationMs = continuousClick ? passes * audio.durationMs : plan.durationMs;
  const ticks = Array.from({ length: passes }, (_, pass) =>
    audio.ticks.map((tick) => ({ ...tick, time: tick.time + pass * audio.durationMs }))
      .filter((tick) => tick.time < durationMs)).flat();
  return { source, plan, continuousClick, schedule: { ticks, durationMs } };
}
