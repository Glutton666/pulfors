// ============================================================
// 랜덤 루디먼트 문제를 앱의 스네어 샘플로 들려준다.
// 종이에 적힌 음표를 그대로 읽으므로, 고친 음표와 직접 모은 소스도 적힌 대로 소리 난다.
// 사진과 손으로 그린 부분은 읽을 수 없어 메트로놈만 난다.
// ============================================================
import type { TickInfo } from "./audio-renderer";
import { isMusic, musicalDuration, writtenDuration } from "./notebook-music-layout";
import type { NotebookPlan } from "./notebook-playback-plan";
import { meterLength, notebookSections, type NotebookMeter } from "./notebook-sections";
import type { StaffNotebook, StaffStamp } from "./staff-notebook";
import { rowAt } from "./staff-notebook-layout";

/** 꾸밈음이 본음보다 앞서는 시간(밀리초). */
export const GRACE_LEAD_MS = 30;
/** 샘플마다 크기가 달라, 강세와 작은 타가 또렷이 갈리도록 맞춘 비율. */
const GAIN = { click: 0.4, accent: 1, normal: 0.5, roll: 0.6, ghost: 0.5, grace: 0.6 };

const tick = (time: number, type: "strong" | "accent" | "normal", gain: number, snare: boolean): TickInfo =>
  ({ time, type, gain, beat: 0, subBeat: 0, repeatIteration: 0, barRepeatIteration: 0, ...(snare ? { layerIndex: 1, layerSoundSet: "snare" } : {}) });

/** 메트로놈이 한 번 치는 길이(4분음표 = 1). 6/8은 점4분음표마다 친다. */
const clickBeats = ({ beats, unit }: NotebookMeter) => unit >= 8 && beats % 3 === 0 && beats > 3 ? 12 / unit : 4 / unit;

const flags: Record<string, number> = { eighth: 1, sixteenth: 2, thirty_second: 3 };
/** 기둥의 빗금은 실제로 나눠 치는 타수로 편다. */
const strokes = (stamp: StaffStamp) => stamp.tremolo
  ? Math.max(1, Math.round(writtenDuration(stamp) * 2 ** ((flags[stamp.glyph] ?? 0) + stamp.tremolo))) : 1;

/**
 * 연주 순서(plan)에 맞춰 메트로놈과 문제의 타를 만든다.
 * 첫 음의 꾸밈음은 시작보다 앞(음수 시각)에 놓이고, 되풀이할 때(loop)는 앞 바퀴의 끝에서 난다.
 */
export function rudimentTicks(note: StaffNotebook, plan: NotebookPlan, sound: boolean, loop = false): TickInfo[] {
  const ticks: TickInfo[] = [], beatMs = 60_000 / (note.settings?.bpm ?? 120);
  const regions = new Map<string, { meter: NotebookMeter; hits: { stamp: StaffStamp; at: number; beats: number }[] }>();
  let firstRow = 0;
  notebookSections(note).forEach((sections, pageIndex) => {
    const page = note.pages[pageIndex], count = page.staffCount ?? 7, groups = page.tuplets ?? [];
    const music = (page.stamps ?? []).filter(isMusic).sort((a, b) => a.x - b.x);
    for (const region of sections) {
      let at = 0;
      const hits = music.filter((s) => rowAt(s.y, count) === region.row && s.x >= region.left && s.x < region.right)
        .filter((s, i, all) => !s.chordId || !all.slice(0, i).some((other) => other.chordId === s.chordId))
        .map((stamp) => {
          const beats = musicalDuration(stamp, groups);
          const hit = { stamp, at, beats };
          at += beats;
          return hit;
        });
      regions.set(`${firstRow + region.row}:${region.index}`, { meter: region.meter, hits });
    }
    firstRow += count;
  });
  const rolled = new Set(note.pages.flatMap((p) => p.stamps ?? []).filter((s) => s.tremolo).map((s) => s.id));
  let start = 0;
  for (const chunk of plan.chunks) {
    const length = chunk.endMs - chunk.startMs, region = regions.get(`${chunk.row}:${chunk.measure ?? 0}`);
    const meter = region?.meter ?? note.settings?.notationMeter ?? { beats: 4, unit: 4 as const };
    const step = clickBeats(meter), perBar = Math.round(meterLength(meter) / step);
    for (let i = 0; i * step * beatMs < length - 1; i++)
      ticks.push(tick(start + i * step * beatMs, i % perBar ? "normal" : "strong", GAIN.click, false));
    for (const { stamp, at, beats } of sound ? region?.hits ?? [] : []) {
      if (stamp.glyph.startsWith("rest-") || at * beatMs >= length - 1) continue;
      // 이음줄로 이어진 음은 새로 치지 않는다. 롤의 끝음은 마지막 한 타다.
      if (stamp.tieFrom && !rolled.has(stamp.tieFrom)) continue;
      const time = start + at * beatMs, parts = strokes(stamp);
      const graces = stamp.flam ? stamp.flam.count ?? 1 : 0;
      for (let i = graces; i > 0; i--) {
        const before = tick(time - i * GRACE_LEAD_MS, "normal", GAIN.grace, true);
        ticks.push(before.time < 0 && loop ? { ...before, time: plan.durationMs + before.time } : before);
      }
      for (let i = 0; i < parts; i++) {
        const loud = stamp.role === "strong" && i === 0;
        ticks.push(tick(time + beats * beatMs * i / parts, loud ? "strong" : parts > 1 || stamp.role === "ghost" ? "normal" : "accent",
          loud ? GAIN.accent : stamp.role === "ghost" ? GAIN.ghost : parts > 1 ? GAIN.roll : GAIN.normal, true));
      }
    }
    start += length;
  }
  return ticks.sort((a, b) => a.time - b.time);
}
