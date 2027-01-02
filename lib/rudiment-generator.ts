// ============================================================
// 오선노트 이스터에그: 랜덤 루디먼트 출제 규칙
// 널리 쓰이는 일반 루디먼트만 담고, 이어 붙이는 규칙은 직접 정했다.
// 특정 교본의 악보나 악구는 넣지 않는다.
// ============================================================
import { DEFAULT_NOTEBOOK_SETTINGS, type StaffNotebook, type StaffPage, type StaffStamp, type StaffTuplet } from "./staff-notebook";
import { ROW_HEIGHT, STAFF_GAP, STAFF_TOP } from "./staff-notebook-layout";
import { layoutNotebookMusic } from "./notebook-music-layout";
import { NOTEBOOK_LEFT, NOTEBOOK_SPAN } from "./notebook-measures";

export type Hand = "R" | "L";
export type RudimentLevel = 1 | 2 | 3;
export type RudimentMeter = "2/4" | "4/4" | "6/8";
export type RudimentOptions = { seed: number; /** 함께 섞을 난이도. 하나 이상. */ levels: RudimentLevel[]; measures: 4 | 8 | 16; meter: RudimentMeter; bpm: number };

/** 오선노트 제목에 이 단어를 넣으면 출제 창이 열린다. */
const EASTER_EGG_TITLE = "paradiddddddle";
export const isRudimentEasterEggTitle = (title: string) => title.trim().toLowerCase() === EASTER_EGG_TITLE;
export const RUDIMENT_SEED_MAX = 9999;
export const RUDIMENT_BPM = { min: 40, max: 200 };
export const randomRudimentSeed = () => 1 + Math.floor(Math.random() * RUDIMENT_SEED_MAX);

/** 한 타. 길이는 4분음표 = 1이고, 셋잇단·여섯잇단은 적힌 음표의 2/3만큼 걸린다. */
export type RudimentHit = {
  hand: Hand; glyph: "half" | "quarter" | "eighth" | "sixteenth"; dotted?: boolean; accent?: boolean;
  /** 꾸밈음 수. 1은 플램, 2는 드래그이고 항상 반대 손으로 친다. */
  grace?: 1 | 2;
  /** 더블 스트로크 롤의 타수. 악보에는 기둥의 빗금으로 적는다. */
  roll?: number;
  tuplet?: boolean;
};
export type RudimentCell = { id: string; level: RudimentLevel; beats: number; hits: RudimentHit[] };

const written = { half: 2, quarter: 1, eighth: 0.5, sixteenth: 0.25 } as const;
export const hitBeats = (hit: RudimentHit) => written[hit.glyph] * (hit.dotted ? 1.5 : 1) * (hit.tuplet ? 2 / 3 : 1);
export const otherHand = (hand: Hand): Hand => hand === "R" ? "L" : "R";

/**
 * "R> L R R": 대문자는 손, >는 강세, f는 플램, d는 드래그.
 * 길이는 음표 하나하나에 준다: q=4분, e=8분, s=16분, 뒤의 t=잇단음표.
 */
function cell(id: string, level: RudimentLevel, pattern: string, lengths: string): RudimentCell {
  const values = lengths.split(" ");
  const hits = pattern.split(" ").map((token, index): RudimentHit => {
    const length = values[index % values.length];
    return {
      hand: token.includes("R") ? "R" : "L",
      glyph: length[0] === "q" ? "quarter" : length[0] === "e" ? "eighth" : "sixteenth",
      ...(length.includes(".") ? { dotted: true } : {}),
      ...(length.includes("t") ? { tuplet: true } : {}),
      ...(token.includes(">") ? { accent: true } : {}),
      ...(token[0] === "f" ? { grace: 1 as const } : token[0] === "d" ? { grace: 2 as const } : {}),
    };
  });
  return { id, level, hits, beats: Math.round(hits.reduce((sum, hit) => sum + hitBeats(hit), 0) * 1000) / 1000 };
}

/** 롤은 32분음표 더블로 채우고, 이어지는 음표에서 강세로 끝난다. */
function roll(id: string, level: RudimentLevel, strokes: number, body: Pick<RudimentHit, "glyph" | "dotted">, end: Pick<RudimentHit, "glyph" | "dotted">): RudimentCell {
  const hits: RudimentHit[] = [
    { hand: "R", ...body, roll: strokes - 1 },
    { hand: ((strokes - 1) / 2) % 2 ? "L" : "R", ...end, accent: true },
  ];
  return { id, level, hits, beats: hits.reduce((sum, hit) => sum + hitBeats(hit), 0) };
}

/**
 * 단순 박자에서 쓰는 조각. 길이는 늘 정수 박이라 마디를 넘지 않는다.
 * 쉬움(1)과 보통(2)에는 사용자가 정한 기초 독주곡 범위에 나오는 루디먼트 종류만 두고, 나머지는 어려움(3)에 둔다.
 */
export const SIMPLE_CELLS: RudimentCell[] = [
  cell("single-stroke", 1, "R> L R L", "s"),
  cell("double-stroke", 1, "R> R L L", "s"),
  cell("paradiddle", 1, "R> L R R", "s"),
  cell("single-stroke-four", 1, "R L R L>", "st st st e"),
  roll("five-stroke-roll", 1, 5, { glyph: "eighth" }, { glyph: "eighth" }),
  cell("flam", 1, "fR> L", "e"),
  cell("eighths", 1, "R> L", "e"),
  cell("accent-first-eighth", 1, "R> L R", "e s s"),
  cell("accent-last-eighth", 1, "R L R>", "s s e"),
  cell("double-paradiddle", 2, "R> L R> L R R", "st"),
  roll("seven-stroke-roll", 2, 7, { glyph: "eighth", dotted: true }, { glyph: "sixteenth" }),
  roll("nine-stroke-roll", 2, 9, { glyph: "quarter" }, { glyph: "quarter" }),
  roll("thirteen-stroke-roll", 2, 13, { glyph: "quarter", dotted: true }, { glyph: "eighth" }),
  cell("flam-tap", 2, "fR> R fL> L", "s"),
  cell("flam-accent", 2, "fR> L R", "et"),
  cell("flam-paradiddle", 2, "fR> L R R", "s"),
  cell("flamacue", 2, "fR L> R L fR>", "s s s s q"),
  cell("drag-tap", 2, "dR L>", "e"),
  cell("drag-paradiddle", 2, "dR> L R R", "s"),
  cell("single-ratamacue", 2, "dR L R L>", "st st st e"),
  cell("inverted-paradiddle", 3, "R> L L R", "s"),
  cell("triple-paradiddle", 3, "R> L R L R> L R R", "s"),
  cell("paradiddle-diddle", 3, "R> L R R L L", "st"),
  cell("six-stroke-roll", 3, "R> L L R R L>", "st"),
  cell("swiss-army-triplet", 3, "fR> R L", "et"),
  cell("inverted-flam-tap", 3, "fR> L fL> R", "s"),
  cell("pataflafla", 3, "fR> L R fL>", "s"),
  cell("single-flammed-mill", 3, "fR> R L R", "s"),
];

/** 6/8에서 쓰는 조각. 길이는 점4분음표(1.5)의 배수. */
export const COMPOUND_CELLS: RudimentCell[] = [
  cell("single-stroke", 1, "R> L R L R L", "s"),
  cell("double-stroke", 1, "R> R L L R R", "s"),
  cell("double-paradiddle", 1, "R> L R L R R", "s"),
  cell("eighths", 1, "R> L R", "e"),
  cell("quarter-eighth", 1, "R> L", "q e"),
  cell("flam", 1, "fR> L", "q e"),
  cell("doubled-middle", 1, "R> L L R>", "e s s e"),
  cell("open-five-stroke-roll", 1, "R R L L R>", "s s s s e"),
  roll("five-stroke-roll", 2, 5, { glyph: "eighth" }, { glyph: "quarter" }),
  roll("seven-stroke-roll", 2, 7, { glyph: "eighth", dotted: true }, { glyph: "eighth", dotted: true }),
  roll("nine-stroke-roll", 2, 9, { glyph: "quarter" }, { glyph: "eighth" }),
  roll("thirteen-stroke-roll", 2, 13, { glyph: "quarter", dotted: true }, { glyph: "quarter", dotted: true }),
  roll("seventeen-stroke-roll", 2, 17, { glyph: "half" }, { glyph: "quarter" }),
  cell("flam-accent", 2, "fR> L R", "e"),
  cell("flam-tap", 2, "fR> R", "q e"),
  cell("drag-double-paradiddle", 2, "dR> L R L R R", "s"),
  cell("paradiddle-diddle", 3, "R> L R R L L", "s"),
  cell("six-stroke-roll", 3, "R> L L R R L>", "s"),
  cell("swiss-army-triplet", 3, "fR> R L", "e"),
  cell("flam-drag", 3, "fR> L L R", "e s s e"),
  cell("drag-tap-tap", 3, "dR L R>", "e"),
  cell("double-drag-tap", 3, "dR dR L>", "e"),
  cell("flam-double-paradiddle", 3, "fR> L R L R R", "s"),
];

/** 강세 한 번으로 끝맺는 마지막 조각. 쉬움이 아니면 플램으로 친다. */
const ending = (beats: number, flam: boolean): RudimentCell => ({ id: "ending", level: 1, beats,
  hits: [{ hand: "R", glyph: "quarter", ...(beats === 1.5 ? { dotted: true } : {}), accent: true, ...(flam ? { grace: 1 as const } : {}) }] });

/** 단순 박자에서 너무 빠를 때 쓰는 두 박짜리 한 타. */
const HOLD: RudimentCell = { id: "hold", level: 1, beats: 2, hits: [{ hand: "R", glyph: "half" }] };
const breather = (beats: number): RudimentCell => ({ id: "breather", level: 1, beats,
  hits: [{ hand: "R", glyph: "quarter", ...(beats === 1.5 ? { dotted: true } : {}) }] });

export const METERS: Record<RudimentMeter, { beats: number; unit: 4 | 8; length: number; cells: RudimentCell[]; ending: number; /** 종이 한 줄의 마디 수 */ perRow: 1 | 2 }> = {
  "2/4": { beats: 2, unit: 4, length: 2, cells: SIMPLE_CELLS, ending: 1, perRow: 2 },
  "4/4": { beats: 4, unit: 4, length: 4, cells: SIMPLE_CELLS, ending: 1, perRow: 1 },
  "6/8": { beats: 6, unit: 8, length: 3, cells: COMPOUND_CELLS, ending: 1.5, perRow: 2 },
};

export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 실제로 손이 움직이는 순서. 꾸밈음과 롤의 더블까지 한 타씩 편다. 시작 시각은 꾸밈음도 본음과 같게 본다. */
export function handSequence(hits: RudimentHit[]): { hand: Hand; at: number }[] {
  let at = 0;
  return hits.flatMap((hit) => {
    const start = at, length = hitBeats(hit);
    at += length;
    const graces = Array.from({ length: hit.grace ?? 0 }, () => ({ hand: otherHand(hit.hand), at: start }));
    const strokes = Array.from({ length: hit.roll ?? 1 }, (_, i) => ({
      hand: Math.floor(i / 2) % 2 ? otherHand(hit.hand) : hit.hand, at: start + length * i / (hit.roll ?? 1) }));
    return [...graces, ...strokes];
  });
}

/** 반 박 안쪽으로 이어지는 같은 손 타수의 최댓값. */
export function longestHandRun(hits: RudimentHit[]): number {
  let longest = 0, run = 0;
  const strokes = handSequence(hits);
  strokes.forEach((stroke, i) => {
    const previous = strokes[i - 1];
    run = previous && previous.hand === stroke.hand && stroke.at - previous.at < 0.5 - 1e-6 ? run + 1 : 1;
    longest = Math.max(longest, run);
  });
  return longest;
}
/** 본음만 세면 같은 손은 늘 2타까지다. 꾸밈음을 더하면 플램 파라디들을 좌우로 이어 칠 때 나오는 3타까지 허용하고, 그보다 길면 그 조합은 내지 않는다. */
export const MAX_HAND_RUN = 3;

/**
 * 손이 다시 칠 수 있을 때까지 필요한 시간(밀리초). 직접 쳐 보며 조정할 출발값이다.
 * repeat: 같은 손이 새로 치기까지, rebound: 더블의 두 번째 타까지,
 * raise: 작은 타 뒤에 같은 손으로 강세를 치기까지, grace: 꾸밈음 손이 비어 있어야 하는 시간.
 */
export const HAND_LIMITS_MS: Record<RudimentLevel, { repeat: number; rebound: number; raise: number; grace: number }> = {
  1: { repeat: 250, rebound: 130, raise: 300, grace: 250 },
  2: { repeat: 180, rebound: 90, raise: 200, grace: 170 },
  3: { repeat: 125, rebound: 60, raise: 140, grace: 110 },
};
const GRACE_MS = 30;

/** 이 빠르기와 난이도에서 두 손이 실제로 따라갈 수 있는지 한 타씩 확인한다. */
export function handsCanPlay(hits: RudimentHit[], bpm: number, level: RudimentLevel): boolean {
  const limit = HAND_LIMITS_MS[level], beatMs = 60_000 / bpm;
  const last: Partial<Record<Hand, { ms: number; accent: boolean }>> = {};
  let previous: Hand | undefined, run = 0, at = 0;
  const strike = (hand: Hand, ms: number, accent: boolean, kind: "main" | "grace" | "bounce") => {
    run = previous === hand ? run + 1 : 1;
    previous = hand;
    const before = last[hand], gap = before ? ms - before.ms : Infinity;
    last[hand] = { ms, accent };
    // 드래그의 두 번째 꾸밈음은 첫 타의 튐이다.
    if (kind === "bounce") return true;
    const needed = Math.max(kind === "grace" ? limit.grace : run === 2 ? limit.rebound : limit.repeat,
      accent && before && !before.accent ? limit.raise : 0);
    return gap >= needed - 1e-6;
  };
  for (const hit of hits) {
    const start = at * beatMs, length = hitBeats(hit) * beatMs, graces = hit.grace ?? 0, strokes = hit.roll ?? 1;
    for (let i = 0; i < graces; i++)
      if (!strike(otherHand(hit.hand), start - GRACE_MS * (graces - i), false, i ? "bounce" : "grace")) return false;
    for (let i = 0; i < strokes; i++)
      if (!strike(Math.floor(i / 2) % 2 ? otherHand(hit.hand) : hit.hand, start + length * i / strokes, !!hit.accent, "main")) return false;
    at += hitBeats(hit);
  }
  return true;
}

const lead = (hits: RudimentHit[], hand: Hand): RudimentHit[] =>
  hits[0].hand === hand ? hits : hits.map((hit) => ({ ...hit, hand: otherHand(hit.hand) }));

export type RudimentMeasure = { cells: { id: string; hits: RudimentHit[] }[] };

const firstHand = (measures: RudimentMeasure[]) => measures[0].cells[0].hits[0].hand;
/** 좌우를 가리지 않는 모양. 손만 뒤집은 마디나 줄은 같은 글자가 된다. */
export function rudimentShape(measures: RudimentMeasure[]): string {
  const start = firstHand(measures);
  return measures.map((m) => m.cells.flatMap((c) => c.hits).map((hit) =>
    [hit.glyph, hit.dotted ? "." : "", hit.tuplet ? "t" : "", hit.accent ? ">" : "", hit.grace ?? 0, hit.roll ?? 1, hit.hand === start ? "a" : "b"].join("")).join(" ")).join("|");
}

/** 쉬움과 보통에는 같은 모양의 줄을 다시 내지 않고, 어려움이 들어 있으면 한 줄 이상 떨어진 곳에 손만 뒤집은 줄을 낼 수 있다. */
const MIRROR_CHANCE = 0.5;
const DRAWS = 60;

export function createRudimentExercise(options: RudimentOptions): RudimentMeasure[] {
  const meter = METERS[options.meter];
  const random = seededRandom(options.seed);
  const top = Math.max(...options.levels) as RudimentLevel;
  // 고른 난이도만 쓰되, 쉬움의 기본 조각은 사이를 잇는 데 조금 섞는다.
  const allowed = meter.cells.filter((c) => c.level === 1 || options.levels.includes(c.level));
  const played: RudimentHit[] = [];
  // 앞 조각의 마지막 손 다음은 반대 손으로 시작한다.
  const place = (c: RudimentCell) => {
    const last = played[played.length - 1];
    return { id: c.id, hits: lead(c.hits, last ? otherHand(last.hand) : "R") };
  };
  // 앞 조각과 이은 자리, 그리고 마지막에 올 조각이 정해져 있으면 그 자리까지 함께 확인한다.
  const recent: string[] = [];
  const known = new Map<string, boolean>();
  const fits = (c: RudimentCell, next?: RudimentCell): boolean => {
    // 앞의 여덟 조각과 마지막 손이 같으면 답도 같다.
    const key = `${recent.slice(-8).join()}/${played[played.length - 1]?.hand}/${c.id}/${next?.id}`;
    const before = known.get(key) ?? check(c, next);
    known.set(key, before);
    return before;
  };
  const check = (c: RudimentCell, next?: RudimentCell): boolean => {
    const hits = place(c).hits;
    const joined = [...played.slice(-8), ...hits, ...(next ? lead(next.hits, otherHand(hits[hits.length - 1].hand)) : [])];
    return longestHandRun(joined) <= MAX_HAND_RUN && handsCanPlay(joined, options.bpm, top);
  };
  // 어떤 조각 뒤에도 적어도 이 한 타는 칠 수 있어야 한다.
  const rest = breather(meter.ending);
  let loose = false;
  const pick = (room: number, avoid: (string | undefined)[], next?: RudimentCell): RudimentCell => {
    const possible = allowed.filter((c) => c.beats <= room + 1e-6 && fits(c, (Math.abs(c.beats - room) < 1e-6 ? next : undefined) ?? rest));
    if (loose) {
      // 새 모양이 잘 나오지 않으면 쉬어 가는 타까지 넣어 고른다. 같은 조각을 세 번 잇지는 않는다.
      const [a, b] = recent.slice(-2);
      const pool = [...possible, rest, ...(meter.ending === 1 && room >= 2 ? [HOLD] : [])].filter((c) => fits(c) && !(a === b && a === c.id));
      if (pool.length) return pool[Math.floor(random() * pool.length)];
    }
    // 이을 수 있는 조각이 없을 만큼 빠르면 한 박을 한 타로 쉬어 간다.
    if (!possible.length) return rest;
    // 바로 앞 조각은 꼭 피하고, 변형 마디에서는 주제에 있던 조각도 되도록 피한다.
    const pool = [avoid, avoid.slice(0, 1), []].map((ids) => possible.filter((c) => !ids.includes(c.id))).find((list) => list.length) ?? possible;
    // 고른 난이도의 루디먼트가 더 자주 나오게 한다.
    const weighted = pool.flatMap((c) => options.levels.includes(c.level) ? [c, c, c] : [c]);
    return weighted[Math.floor(random() * weighted.length)];
  };
  const measures: RudimentMeasure[] = [];
  let lastId: string | undefined;
  const save = () => ({ recent: recent.length, hits: played.length, lastId, measures: measures.length });
  const restore = (to: ReturnType<typeof save>) => { recent.length = to.recent; played.length = to.hits; lastId = to.lastId; measures.length = to.measures; };
  const write = (fixed: RudimentCell[] = [], tail?: RudimentCell, vary: RudimentCell[] = []) => {
    const measure: RudimentMeasure = { cells: [] }, used: RudimentCell[] = [];
    let at = 0;
    const room = () => meter.length - (tail?.beats ?? 0) - at;
    const put = (c: RudimentCell) => {
      const placed = place(c);
      recent.push(c.id); measure.cells.push(placed); played.push(...placed.hits); used.push(c); at += c.beats;
    };
    for (const c of fixed) if (fits(c)) put(c);
    while (room() > 1e-6) put(pick(room(), [used[used.length - 1]?.id ?? lastId, ...vary.map((c) => c.id)], tail));
    if (tail) put(tail);
    lastId = used[used.length - 1].id;
    measures.push(measure);
    return used;
  };
  const shapes = new WeakMap<RudimentMeasure, string>();
  const shapeOf = (measure: RudimentMeasure) => {
    const shape = shapes.get(measure) ?? rudimentShape([measure]);
    shapes.set(measure, shape);
    return shape;
  };
  const line = (row: number) => measures.slice(row * meter.perRow, (row + 1) * meter.perRow);
  // 방금 쓴 마디가 앞과 얼마나 겹치는지. 0이면 새 모양이고, 손만 뒤집힌 것이 똑같은 것보다 나쁘다.
  // 세로로 든 휴대폰은 한 줄에 한 마디만 보이므로 마디끼리도 따진다.
  const overlap = () => {
    const at = measures.length - 1, shape = shapeOf(measures[at]);
    let score = 0;
    measures.slice(0, at).forEach((m, i) => {
      if (shapeOf(m) === shape) score = Math.max(score, (firstHand([m]) === firstHand([measures[at]]) ? 1 : 4) + (i === at - 1 ? 2 : 0));
    });
    if (measures.length % meter.perRow) return score;
    const row = measures.length / meter.perRow - 1, now = line(row), whole = rudimentShape(now);
    for (let r = 0; r < row; r++) if (shapeOf(line(r)[0]) === shapeOf(now[0]) && rudimentShape(line(r)) === whole) score = Math.max(score, firstHand(line(r)) === firstHand(now) ? 2 : 7);
    return score;
  };
  /** 새 모양이 나올 때까지 다시 뽑는다. 너무 빨라 조각이 모자라면 가장 덜 겹치는 것을 쓴다. */
  const fresh = (fixed: RudimentCell[] = [], tail?: RudimentCell, vary: RudimentCell[] = []) => {
    const before = save();
    let best: { score: number; cells: RudimentCell[] } | undefined;
    for (let tries = 0; tries < DRAWS; tries++) {
      loose = tries >= DRAWS / 2;
      const cells = write(loose ? [] : fixed, tail, vary), score = overlap();
      loose = false;
      if (!score) return cells;
      if (!best || score <= best.score) best = { score, cells };
      restore(before);
    }
    return write(best!.cells);
  };
  /** 어려움에서만: 바로 앞줄이 아닌 줄을 손만 뒤집어 다시 낸다. 이음매에서 시작할 손이 이미 반대일 때만 쓴다. */
  const written: RudimentCell[][] = [];
  const mirrored = new Set<number>();
  const mirrorLine = (): boolean => {
    if (top < 3 || random() >= MIRROR_CHANCE) return false;
    const start = otherHand(played[played.length - 1].hand), rows = measures.length / meter.perRow;
    const sources = Array.from({ length: rows - 1 }, (_, r) => r).filter((r) => !mirrored.has(r) && firstHand(line(r)) !== start);
    while (sources.length) {
      const row = sources.splice(Math.floor(random() * sources.length), 1)[0];
      const before = save(), cells = written.slice(row * meter.perRow, (row + 1) * meter.perRow);
      if (cells.every((list) => write(list).length === list.length) && rudimentShape(line(rows)) === rudimentShape(line(row))) {
        mirrored.add(row).add(rows); written.push(...cells);
        return true;
      }
      restore(before);
    }
    return false;
  };
  // 네 마디가 한 악구: 제시, 앞머리만 살린 응답, 새 조각, 마무리.
  while (measures.length < options.measures) {
    const start = measures.length, last = start + 4 >= options.measures;
    if (!start || !mirrorLine()) written.push(fresh());
    const theme = written[start];
    if (measures.length === start + 1) written.push(fresh(theme.slice(0, Math.floor(theme.length / 2)), undefined, theme));
    written.push(fresh([], undefined, theme));
    written.push(fresh([], last ? ending(meter.ending, top > 1) : undefined));
  }
  return measures;
}

/** 루디먼트가 아니라 쉬어 가는 한 타나 평범한 8분음표로 채운 박의 비율. 난이도에 비해 빠르면 커진다. */
export function rudimentPlainShare(options: RudimentOptions): number {
  const cells = createRudimentExercise(options).flatMap((measure) => measure.cells);
  const beats = (list: typeof cells) => list.reduce((sum, c) => sum + c.hits.reduce((all, hit) => all + hitBeats(hit), 0), 0);
  return beats(cells.filter((c) => c.id === "breather" || c.id === "hold" || c.id === "eighths")) / beats(cells);
}

/** 출제 창에서 만든 노트인지. 저장했다 다시 열어도 알아본다. */
export const isRudimentNotebook = (note: StaffNotebook) => !!note.pages[0]?.id.startsWith("rudiment-");

/** 오선노트가 이미 그릴 수 있는 음표, 플램, 빗금, 스티킹만으로 새 노트를 만든다. */
export function rudimentNotebook(options: RudimentOptions, title: string, now = Date.now()): StaffNotebook {
  const meter = METERS[options.meter];
  const measures = createRudimentExercise(options);
  const perRow = meter.perRow;
  const rows = measures.length / perRow;
  const stamps: StaffStamp[] = [], tuplets: StaffTuplet[] = [];
  const prefix = `rudiment-${options.seed}`;
  const size = 26;
  measures.forEach((measure, m) => {
    const row = Math.floor(m / perRow), column = m % perRow;
    const top = row * ROW_HEIGHT + STAFF_TOP;
    const width = NOTEBOOK_SPAN / perRow, left = NOTEBOOK_LEFT + width * column;
    if (m === 0) stamps.push(
      { id: `${prefix}-clef`, glyph: "clef-percussion", x: left + 18, y: top + 2 * STAFF_GAP, size, sectionStart: true },
      { id: `${prefix}-meter`, glyph: `time-${meter.beats}-${meter.unit}`, x: left + 42, y: top + 2 * STAFF_GAP, size, sectionStart: true });
    const head = m === 0 ? 85 : 28;
    let at = 0, n = 0;
    const beats = new Map<number, string[]>();
    measure.cells.forEach((c, cellIndex) => {
      const group: string[] = [];
      c.hits.forEach((hit, h) => {
        const stampId = `${prefix}-${m}-${n++}`, previous = stamps[stamps.length - 1];
        const rolled = h > 0 && !!c.hits[h - 1].roll;
        stamps.push({
          id: stampId, glyph: hit.glyph, x: left + head + (width - head - 24) * at / meter.length,
          y: top + RUDIMENT_STAFF_Y, size,
          ...(hit.dotted ? { dotted: true } : {}),
          ...(hit.accent ? { role: "strong" as const } : {}),
          // 한 타가 32분음표가 되는 빗금 수
          ...(hit.roll ? { tremolo: hit.glyph === "eighth" ? 2 as const : 3 as const, tieTo: `${prefix}-${m}-${n}` } : {}),
          ...(rolled ? { tieFrom: previous.id } : {}),
          sticking: { lines: [hit.hand, ""], size: 14 },
          ...(hit.grace ? { flam: { offset: hit.grace === 2 ? -19 : -21, ...(hit.grace === 2 ? { count: 2 as const } : {}) } } : {}),
        });
        if (hit.tuplet) group.push(stampId);
        if (hit.glyph === "eighth" || hit.glyph === "sixteenth") {
          const beat = Math.floor((at + 1e-6) / (meter.unit === 8 ? 1.5 : 1));
          beats.set(beat, [...(beats.get(beat) ?? []), stampId]);
        }
        at += hitBeats(hit);
      });
      if (group.length) tuplets.push({ id: `${prefix}-tuplet-${m}-${cellIndex}`, stampIds: group, ratio: { actual: group.length, normal: group.length * 2 / 3 } });
    });
    // 한 박 안의 음표를 기둥으로 묶는다. 잇단음표만으로 찬 박은 이미 묶여 있다.
    beats.forEach((ids, beat) => {
      if (ids.length > 1 && !tuplets.some((t) => t.stampIds.length === ids.length && t.stampIds[0] === ids[0]))
        tuplets.push({ id: `${prefix}-beam-${m}-${beat}`, stampIds: ids, ratio: { actual: 1, normal: 1 } });
    });
  });
  const page: StaffPage = { id: `${prefix}-page`, strokes: [], staffCount: rows, stamps, tuplets };
  const note: StaffNotebook = {
    id: `staff_${now}_${options.seed}`, title, updatedAt: now, pages: [page],
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, bpm: options.bpm, showBarlines: true, lineUnit: "measure",
      measuresPerRow: perRow, notationMeter: { beats: meter.beats, unit: meter.unit },
      beatsPerMeasure: options.meter === "6/8" ? 3 : meter.beats, rowsPerPage: rows, autoScale: true, follow: true },
  };
  return layoutNotebookMusic(note, { allowCrowded: true }).note;
}
/** 오선에서 스네어를 적는 칸(위에서 잰 거리). */
export const RUDIMENT_STAFF_Y = STAFF_GAP * 2.5;
