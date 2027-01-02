import { DEFAULT_NOTEBOOK_SETTINGS, type StaffNotebook } from "./staff-notebook";
import { buildNotebookNotationPlan, notebookChunkEnds, type NotebookPlan } from "./notebook-playback-plan";
import { followNotebookSigns } from "./notebook-navigation";
import { measuresInRow } from "./notebook-music-layout";
import type { PracticeEntry } from "./storage";
import type { getNotebookPatternSchedule } from "./audio-export";
import { isRudimentNotebook } from "./rudiment-generator";
import { countInTicks, rudimentTicks } from "./rudiment-sound";
import { notebookSections } from "./notebook-sections";

/** 예비박 동안 종이는 첫 마디에 머문다. */
function countIntoPlan(plan: NotebookPlan, ms: number) {
  plan.chunks = [{ ...plan.chunks[0], startMs: 0, endMs: ms }, ...plan.chunks];
  plan.positionRows = [plan.chunks[0].row, ...(plan.positionRows ?? plan.rowEnds.map((_, row) => row))];
  plan.rowEnds = [ms, ...plan.rowEnds.map((end) => end + ms)];
  plan.durationMs += ms;
  plan.chunkEnds = notebookChunkEnds(plan.chunks);
}

export function prepareNotebookPatternOutput(
  snapshot: StaffNotebook, finite: boolean, getSchedule: typeof getNotebookPatternSchedule,
  /** 노트에서 직접 재생할 때만. 연습 목록과 내보내기에는 예비박을 넣지 않는다. */
  practice?: { loop: boolean },
) {
  const settings = { ...DEFAULT_NOTEBOOK_SETTINGS, ...snapshot.settings };
  const exercise = isRudimentNotebook(snapshot) && !settings.source;
  const continuousClick = !finite && !exercise && !settings.source && !settings.followSymbols;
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
  if (exercise) {
    const ticks = rudimentTicks({ ...snapshot, settings }, plan, settings.exerciseSound !== false, practice?.loop);
    const count = practice && settings.countIn ? countInTicks(notebookSections(snapshot)[0][0].meter, settings.bpm) : undefined;
    if (count) countIntoPlan(plan, count.durationMs);
    // 예비박이 없으면 첫 꾸밈음이 들어갈 만큼만 늦게 시작한다. 이어 붙는 재생은 박이 밀리지 않게 그 꾸밈음을 뺀다.
    const lead = count?.durationMs ?? (finite ? 0 : Math.max(0, -(ticks[0]?.time ?? 0)));
    return { source, plan, continuousClick, schedule: { durationMs: count ? plan.durationMs : plan.durationMs + lead,
      ticks: [...(count?.ticks ?? []), ...ticks.map((t) => ({ ...t, time: t.time + lead })).filter((t) => t.time >= 0)] } };
  }
  const passes = Math.ceil(plan.durationMs / audio.durationMs);
  // Use the saved pattern's time independently of paper boundaries. The
  // notation clock controls the finite item's end; it never restarts the click.
  const durationMs = continuousClick ? passes * audio.durationMs : plan.durationMs;
  const ticks = Array.from({ length: passes }, (_, pass) =>
    audio.ticks.map((tick) => ({ ...tick, time: tick.time + pass * audio.durationMs }))
      .filter((tick) => tick.time < durationMs)).flat();
  return { source, plan, continuousClick, schedule: { ticks, durationMs } };
}
