// ============================================================
// 랜덤 루디먼트 "커스텀": 사용자가 모은 소스를 저장하고 섞는다.
// 소스 하나는 오선노트에서 n마디를 떼어 낸 조각이나 잘라 온 사진 한 장이다.
// ============================================================
import AsyncStorage from "@/lib/profile-storage";
import { DEFAULT_NOTEBOOK_SETTINGS, isNotebook, type StaffNotebook, type StaffPage, type StaffStamp } from "./staff-notebook";
import { ROW_HEIGHT, STAFF_GAP, STAFF_TOP, rowAt } from "./staff-notebook-layout";
import { NOTEBOOK_LEFT, NOTEBOOK_SPAN, isManualBar, naturalPaperWidth } from "./notebook-measures";
import { meterLength, notebookSections, type NotebookMeter, type SectionMeasure } from "./notebook-sections";
import { notebookPhotoBounds } from "./notebook-photo-geometry";
import { isNavigationSign } from "./notebook-random";
import { METERS, rudimentNotebook, seededRandom, type RudimentLevel, type RudimentMeter, type RudimentOptions } from "./rudiment-generator";

export type RudimentSource = {
  id: string; label: string; createdAt: number; measures: number; meter: NotebookMeter;
  /** 소스만 담은 종이. 줄 수만큼만 높고, 시작은 늘 첫 줄이다. */
  page: StaffPage;
};
export const MAX_SOURCE_MEASURES = 16;
/** Android 저장소는 한 항목이 2MB를 넘으면 다시 읽지 못할 수 있어 사진은 작게 받는다. */
export const MAX_SOURCE_PHOTO = 700_000;
/** 섞은 노트 한 권에 담는 사진 용량. 넘치면 사진 소스를 더 넣지 않는다. */
export const MAX_MIX_PHOTOS = 1_200_000;
export const RUDIMENT_SOURCE_KEY_PREFIX = "lab_rudiment_source_v1_";

export const meterText = (meter: NotebookMeter) => `${meter.beats}/${meter.unit}`;
export const meterFromText = (text: string): NotebookMeter => {
  const [beats, unit] = text.split("/").map(Number);
  return { beats, unit: unit as NotebookMeter["unit"] };
};

export function isRudimentSource(value: unknown): value is RudimentSource {
  if (!value || typeof value !== "object") return false;
  const source = value as RudimentSource;
  return typeof source.id === "string" && source.id.length > 0 && typeof source.label === "string" && Number.isFinite(source.createdAt) &&
    Number.isInteger(source.measures) && source.measures >= 1 && source.measures <= MAX_SOURCE_MEASURES && !!source.meter &&
    isNotebook({ id: source.id, title: source.label, updatedAt: source.createdAt, pages: [source.page],
      settings: { ...DEFAULT_NOTEBOOK_SETTINGS, notationMeter: source.meter } });
}

// 소스마다 따로 저장한다. 하나가 깨져도 나머지는 읽히고, 사진이 한 항목에 몰리지 않는다.
export async function listRudimentSources(): Promise<RudimentSource[]> {
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(RUDIMENT_SOURCE_KEY_PREFIX));
  const sources: RudimentSource[] = [];
  for (const key of keys) {
    try {
      const value: unknown = JSON.parse((await AsyncStorage.getItem(key)) ?? "null");
      if (isRudimentSource(value)) sources.push(value);
    } catch { /* 읽을 수 없는 소스는 지우지 않고 건너뛴다. */ }
  }
  return sources.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}
export async function saveRudimentSources(sources: RudimentSource[]): Promise<void> {
  if (!sources.every(isRudimentSource)) throw new Error("This source cannot be saved.");
  for (const source of sources) await AsyncStorage.setItem(RUDIMENT_SOURCE_KEY_PREFIX + source.id, JSON.stringify(source));
}
export const deleteRudimentSource = (id: string) => AsyncStorage.removeItem(RUDIMENT_SOURCE_KEY_PREFIX + id);

/** 옮겨 붙인 조각끼리 겹치지 않게 id를 바꾸고, 조각 밖을 가리키는 연결은 지운다. */
function renameIds(page: StaffPage, prefix: string): StaffPage {
  const ids = new Set((page.stamps ?? []).map((s) => s.id));
  const to = (id: string) => prefix + id;
  const link = (id?: string) => id && ids.has(id) ? to(id) : undefined;
  return { ...page,
    strokes: page.strokes.map((s) => ({ ...s, id: to(s.id) })),
    stamps: (page.stamps ?? []).map((stamp) => {
      const { attachTo, tieTo, tieFrom, chordId, split, ...rest } = stamp;
      return { ...rest, id: to(stamp.id),
        ...(link(attachTo) ? { attachTo: link(attachTo) } : {}), ...(link(tieTo) ? { tieTo: link(tieTo) } : {}),
        ...(link(tieFrom) ? { tieFrom: link(tieFrom) } : {}), ...(chordId ? { chordId: to(chordId) } : {}),
        ...(split ? { split: { ...split, sourceId: to(split.sourceId), original: { ...split.original,
          ...(split.original.tieTo ? { tieTo: to(split.original.tieTo) } : {}), ...(split.original.tieFrom ? { tieFrom: to(split.original.tieFrom) } : {}) } } } : {}) };
    }),
    tuplets: (page.tuplets ?? []).map((t) => ({ ...t, id: to(t.id), stampIds: t.stampIds.map(to) })),
  };
}

export type SourceCut = { sources: RudimentSource[]; /** 이음줄이나 잇단음표가 걸쳐 있어 뺀 조각 수 */ linked: number; /** 박자가 중간에 바뀌거나 마디가 모자라 뺀 조각 수 */ uneven: number };

/** 이 노트에 박자가 적혀 있는지. 그리기만 한 노트는 사용자가 박자를 고른다. */
export const notebookHasMeter = (note: StaffNotebook) => !!note.settings?.notationMeter ||
  note.pages.some((page) => page.stamps?.some((s) => s.sectionStart && s.glyph.startsWith("time-")));

/**
 * 노트를 n마디씩 떼어 낸다. 빈 마디는 건너뛰고, 이음줄이나 잇단음표가
 * 조각의 끝을 넘어가면 억지로 끊지 않고 그 조각을 뺀다.
 */
export function cutNotebookSources(note: StaffNotebook, n: number, fallbackMeter: NotebookMeter, now = Date.now()): SourceCut {
  const written = notebookHasMeter(note);
  type Measure = { page: number; region: SectionMeasure; stamps: StaffStamp[]; strokes: StaffPage["strokes"] };
  const measures: Measure[] = [];
  const home = new Map<string, number>();
  notebookSections(note).forEach((regions, pageIndex) => {
    const page = note.pages[pageIndex], count = page.staffCount ?? 7, offset = measures.length;
    regions.forEach((region) => measures.push({ page: pageIndex, region, stamps: [], strokes: [] }));
    const at = (point: { x: number; y: number }) => {
      const row = rowAt(point.y, count);
      let last = offset;
      for (let i = 0; i < regions.length; i++) if (regions[i].row === row) { last = offset + i; if (point.x < regions[i].right) break; }
      return last;
    };
    const byId = new Map((page.stamps ?? []).map((s) => [s.id, s]));
    for (const stamp of page.stamps ?? []) {
      if (stamp.sectionStart || isManualBar(stamp) || isNavigationSign(stamp)) continue;
      const index = at((stamp.attachTo && byId.get(stamp.attachTo)) || stamp);
      home.set(stamp.id, index);
      measures[index].stamps.push(stamp);
    }
    // 그린 선은 자르지 않고, 선의 한가운데가 있는 마디에 통째로 넣는다.
    for (const stroke of page.strokes) {
      if (!stroke.points.length) continue;
      const xs = stroke.points.map((p) => p.x), ys = stroke.points.map((p) => p.y);
      const middle = (v: number[]) => (v.reduce((a, b) => Math.min(a, b)) + v.reduce((a, b) => Math.max(a, b))) / 2;
      measures[at({ x: middle(xs), y: middle(ys) })].strokes.push(stroke);
    }
  });
  const links: [number, number][] = [];
  const join = (ids: (string | undefined)[]) => {
    const places = ids.map((id) => id === undefined ? undefined : home.get(id)).filter((i): i is number => i !== undefined);
    if (places.length > 1) links.push([Math.min(...places), Math.max(...places)]);
  };
  for (const page of note.pages) {
    page.stamps?.forEach((s) => { join([s.id, s.tieTo]); join([s.id, s.tieFrom]); });
    page.tuplets?.forEach((t) => join(t.stampIds));
  }
  const empty = (m: Measure) => !m.stamps.length && !m.strokes.length;
  const sources: RudimentSource[] = [];
  let linked = 0, uneven = 0;
  for (let i = 0; i < measures.length;) {
    if (empty(measures[i])) { i++; continue; }
    const from = i, to = i + n, part = measures.slice(from, to);
    i = to;
    const meter = written ? part[0].region.meter : fallbackMeter;
    if (part.length < n || written && part.some((m) => meterText(m.region.meter) !== meterText(meter))) { uneven++; continue; }
    if (links.some(([a, b]) => a < from && b >= from || a < to && b >= to)) { linked++; continue; }
    sources.push({ id: `${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}_${sources.length}`, createdAt: now + sources.length,
      label: `${note.title} ${from + 1}${n > 1 ? `-${to}` : ""}`.slice(0, 200), measures: n, meter, page: cutPage(note, part) });
  }
  return { sources, linked, uneven };
}

function cutPage(note: StaffNotebook, part: { page: number; region: SectionMeasure; stamps: StaffStamp[]; strokes: StaffPage["strokes"] }[]): StaffPage {
  const rows: (typeof part)[] = [];
  for (const measure of part) {
    const last = rows[rows.length - 1];
    if (last && last[0].page === measure.page && last[0].region.row === measure.region.row) last.push(measure); else rows.push([measure]);
  }
  const layoutScale = Math.min(1, ...rows.map((r) => note.pages[r[0].page].layoutScale ?? 1));
  const right = NOTEBOOK_LEFT + NOTEBOOK_SPAN / layoutScale;
  const out: StaffPage = { id: "source", staffCount: rows.length, measureCounts: rows.map((r) => r.length), layoutScale, strokes: [], stamps: [], tuplets: [] };
  rows.forEach((row, index) => {
    const page = note.pages[row[0].page], left = row[0].region.left, end = row[row.length - 1].region.right;
    // 음표만 있으면 줄을 채우도록 펴고, 그림이나 사진이 있으면 모양이 일그러지지 않게 크기를 그대로 둔다.
    const drawn = row.some((m) => m.strokes.length || m.stamps.some((s) => s.glyph === "photo" || s.glyph === "text"));
    const factor = drawn ? 1 : (right - NOTEBOOK_LEFT) / (end - left);
    const dy = (index - row[0].region.row) * ROW_HEIGHT;
    const x = (value: number) => NOTEBOOK_LEFT + (value - left) * factor;
    for (const measure of row) {
      for (const stamp of measure.stamps) {
        const moved: StaffStamp = { ...stamp, x: x(stamp.x), y: stamp.y + dy };
        // 여러 줄을 덮던 사진은 한 줄에 맞게 줄인다.
        if (stamp.glyph === "photo") {
          const height = notebookPhotoBounds(stamp).height, fit = Math.min(1, (ROW_HEIGHT - 6) / height);
          if (fit < 1) { moved.size = Math.max(4, stamp.size * fit); moved.y = (index + .5) * ROW_HEIGHT; }
        }
        out.stamps!.push(moved);
      }
      out.strokes.push(...measure.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ x: x(p.x), y: p.y + dy })) })));
    }
    // 직접 그은 마디선이 있던 줄은 마디 너비가 제각각이므로 선을 함께 옮긴다. 너비를 지킨 줄도 마디 자리를 선으로 남긴다.
    const bounds = [...row.slice(1).map((m) => m.region.left), ...(x(end) < right - 2 ? [end] : [])];
    const uneven = bounds.some((value, i) => Math.abs(x(value) - (NOTEBOOK_LEFT + (right - NOTEBOOK_LEFT) * (i + 1) / row.length)) > 1);
    if (uneven && row.length > 1) bounds.slice(0, row.length - 1).forEach((value, i) => out.stamps!.push({ id: `bar-${index}-${i}`, glyph: "barline",
      x: x(value), y: index * ROW_HEIGHT + STAFF_TOP + 2 * STAFF_GAP, size: page.stamps?.find(isManualBar)?.size ?? 26 }));
  });
  const ids = new Set(out.stamps!.map((s) => s.id));
  out.tuplets = note.pages.flatMap((p) => p.tuplets ?? []).filter((t) => t.stampIds.every((id) => ids.has(id)));
  return renameIds(out, "");
}

/** 잘라 온 사진 한 장을 한 줄짜리 소스로 만든다. */
export function photoSource(photo: { imageUri: string; aspectRatio: number }, measures: number, meter: NotebookMeter, label: string, now = Date.now()): RudimentSource {
  const ratio = Math.max(0.1, Math.min(10, photo.aspectRatio));
  const width = Math.min(NOTEBOOK_SPAN, (ROW_HEIGHT - 6) * ratio), height = width / ratio;
  return { id: `${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}_photo`, createdAt: now, label, measures, meter,
    page: { id: "source", staffCount: 1, strokes: [], tuplets: [], layoutScale: 1,
      // 사진은 마디로 나눌 수 없어 한 칸에 두고, 재생할 길이만 마디 수만큼 적는다.
      measureCounts: [1],
      stamps: [{ id: "photo", glyph: "photo", x: NOTEBOOK_LEFT + width / 2, y: ROW_HEIGHT / 2, size: Math.max(width, height),
        imageUri: photo.imageUri, imageAspectRatio: ratio, durationBeats: Math.min(128, measures * meterLength(meter)) }] } };
}

const photoSize = (source: RudimentSource) => (source.page.stamps ?? []).reduce((sum, s) => sum + (s.imageUri?.length ?? 0), 0);
/** 손 표시가 있는 소스의 첫 손과 마지막 손. 사진이나 그림은 알 수 없다. */
function hands(source: RudimentSource) {
  const notes = (source.page.stamps ?? []).filter((s) => s.sticking).sort((a, b) => rowAt(a.y, 200) - rowAt(b.y, 200) || a.x - b.x);
  const hand = (s?: StaffStamp) => s && /^[RL]$/.test(s.sticking!.lines[0]) ? s.sticking!.lines[0] : undefined;
  return { first: hand(notes[0]), last: hand(notes[notes.length - 1]) };
}

export type SourceMixOptions = { seed: number; measures: number; meter: string; bpm: number };

/** 모든 소스가 고루 나오게 섞는다. 같은 소스와 번호면 늘 같은 순서다. */
export function mixRudimentSources(all: RudimentSource[], options: SourceMixOptions): RudimentSource[] {
  const pool = all.filter((s) => meterText(s.meter) === options.meter && s.measures <= options.measures);
  const random = seededRandom(options.seed);
  const sizes = [...new Set(pool.map((s) => s.measures))];
  // 남은 마디를 소스 길이만으로 얼마나 채울 수 있는지 미리 구한다.
  const reach: number[] = [0];
  for (let room = 1; room <= options.measures; room++) reach[room] = Math.max(0, ...sizes.filter((n) => n <= room).map((n) => n + reach[room - n]));
  const used = new Map<string, number>(), result: RudimentSource[] = [];
  let room = options.measures, photos = 0;
  while (room > 0) {
    const last = result[result.length - 1];
    let choices = pool.filter((s) => s.measures <= room && photos + photoSize(s) <= MAX_MIX_PHOTOS);
    if (!choices.length) break;
    const narrow = (keep: (s: RudimentSource) => boolean) => { const next = choices.filter(keep); if (next.length) choices = next; };
    narrow((s) => s.measures + reach[room - s.measures] === reach[room]);
    if (last) narrow((s) => s.id !== last.id);
    const fewest = Math.min(...choices.map((s) => used.get(s.id) ?? 0));
    narrow((s) => (used.get(s.id) ?? 0) === fewest);
    // 앞 소스가 끝난 손과 다른 손으로 시작하는 소스가 있으면 먼저 고른다.
    const hand = last && hands(last).last;
    if (hand) narrow((s) => hands(s).first !== hand);
    const picked = choices[Math.floor(random() * choices.length)];
    result.push(picked);
    used.set(picked.id, (used.get(picked.id) ?? 0) + 1);
    room -= picked.measures;
    photos += photoSize(picked);
  }
  return result;
}

/** 고른 난이도의 랜덤 루디먼트와 내 소스를 반씩 번갈아 놓는다. 6/8, 2/4, 4/4가 아닌 박자는 내 소스만으로 채운다. */
export function mixWithRudiments(all: RudimentSource[], options: SourceMixOptions, levels: RudimentLevel[]): RudimentSource[] {
  if (!levels.length || !Object.hasOwn(METERS, options.meter)) return mixRudimentSources(all, options);
  const half = mixRudimentSources(all, { ...options, measures: options.measures / 2 });
  // 절반보다 긴 소스뿐이면 그 소스를 먼저 넣고 남은 자리를 채운다.
  const own = half.length ? half : mixRudimentSources(all, options).slice(0, 1);
  if (!own.length) return [];
  const room = options.measures - own.reduce((sum, s) => sum + s.measures, 0);
  const exercise = rudimentNotebook({ seed: options.seed, levels, meter: options.meter as RudimentMeter, bpm: options.bpm, measures: options.measures as RudimentOptions["measures"] }, "", 0);
  const made = cutNotebookSources(exercise, 1, METERS[options.meter as RudimentMeter], 0).sources.slice(0, room);
  return own.flatMap((source, i) => [...made.slice(Math.floor(made.length * i / own.length), Math.floor(made.length * (i + 1) / own.length)), source]);
}

/** 섞은 소스를 차례로 쌓아 새 오선노트로 만든다. */
export function sourceMixNotebook(mix: RudimentSource[], options: SourceMixOptions, title: string, now = Date.now()): StaffNotebook {
  const meter = meterFromText(options.meter), quarters = meterLength(meter);
  const layoutScale = Math.min(1, ...mix.map((s) => s.page.layoutScale ?? 1));
  const page: StaffPage = { id: `rudiment-custom-${options.seed}`, staffCount: 0, measureCounts: [], layoutScale, strokes: [], stamps: [], tuplets: [] };
  mix.forEach((source, index) => {
    const part = renameIds(source.page, `${index}-`), rows = part.staffCount ?? 1, dy = page.staffCount! * ROW_HEIGHT;
    const wide = (NOTEBOOK_SPAN / layoutScale) / (naturalPaperWidth(part) - NOTEBOOK_LEFT - 38);
    // 더 촘촘한 소스와 섞이면 종이가 넓어진다. 음표는 펴고, 한 줄에 한 마디인 그림은 그대로 둔다.
    // 선은 모양을 지키도록 통째로 옮긴다.
    const drawn = part.strokes.length > 0 || part.stamps!.some((s) => s.glyph === "photo" || s.glyph === "text");
    const x = (value: number) => NOTEBOOK_LEFT + (value - NOTEBOOK_LEFT) * (drawn && !part.measureCounts?.some((n) => n > 1) ? 1 : wide);
    page.stamps!.push(...part.stamps!.map((s) => ({ ...s, x: x(s.x), y: s.y + dy })));
    page.strokes.push(...part.strokes.map((s) => {
      const xs = s.points.map((p) => p.x), middle = (xs.reduce((a, b) => Math.min(a, b)) + xs.reduce((a, b) => Math.max(a, b))) / 2;
      return { ...s, points: s.points.map((p) => ({ x: p.x + x(middle) - middle, y: p.y + dy })) };
    }));
    page.tuplets!.push(...part.tuplets!);
    page.measureCounts!.push(...(part.measureCounts ?? Array<number>(rows).fill(1)));
    page.staffCount! += rows;
  });
  return { id: `staff_${now}_${options.seed}`, title, updatedAt: now, pages: [page],
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, bpm: options.bpm, showBarlines: true, lineUnit: "measure", measuresPerRow: 1,
      notationMeter: meter, beatsPerMeasure: Number.isInteger(quarters) && quarters <= 12 ? quarters : 1, rowsPerPage: page.staffCount, follow: true } };
}
