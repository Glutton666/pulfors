import type { StaffNotebook, StaffPage, StaffStamp, StaffTuplet, StaffStroke } from "./staff-notebook";
import { ROW_HEIGHT, rowAt } from "./staff-notebook-layout";
import { measuresInRow, naturalPaperWidth, notebookMeasureRegions } from "./notebook-music-layout";
import { isManualBar, notebookStampMeasure } from "./notebook-measures";
import { buildNotebookNotationPlan } from "./notebook-playback-plan";
import { followNotebookSigns } from "./notebook-navigation";

export const isNavigationSign = (s: StaffStamp) => /^(repeat_start|repeat_end|repeat_both|volta1|volta2|segno|coda|da_capo|dal_segno|dal_segno_coda|da_capo_coda|fine)$/.test(s.glyph);
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state / 4294967296; };
}
function shuffle<T>(items: T[], rng: () => number) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
function shuffleGroupsWithoutNeighbors<T extends { identity: number }>(items: T[], rng: () => number) {
  const remaining = [...items], result: T[] = [];
  while (remaining.length) {
    const prior = result.at(-1)?.identity;
    const eligible = remaining.filter((item) => item.identity !== prior);
    const choices = eligible.length ? eligible : remaining;
    const counts = new Map<number, number>();
    choices.forEach((item) => counts.set(item.identity, (counts.get(item.identity) ?? 0) + 1));
    const mostCommon = Math.max(...counts.values());
    const candidates = choices.map((item) => ({ item }))
      .filter(({ item }) => counts.get(item.identity) === mostCommon);
    const selected = candidates[Math.floor(rng() * candidates.length)] ?? candidates[0];
    result.push(selected.item);
    remaining.splice(remaining.indexOf(selected.item), 1);
  }
  return result;
}
type Packet = { stamps: StaffStamp[]; strokes: StaffStroke[]; groups: StaffTuplet[]; left: number; width: number; y: number; origin: number; measureCount: number };

function duplicatePacketGroup(group: Packet[], copyIndex: number, tuplets: StaffTuplet[]) {
  const stamps = group.flatMap((packet) => packet.stamps);
  const idMap = new Map(stamps.map((stamp) => [stamp.id, `random-copy-${copyIndex}-${stamp.id}`]));
  const copiedTuplets = tuplets.filter((tuplet) => tuplet.stampIds.every((id) => idMap.has(id)))
    .map((tuplet) => ({ ...tuplet, id: `random-copy-${copyIndex}-${tuplet.id}`,
      stampIds: tuplet.stampIds.map((id) => idMap.get(id)!) }));
  const copyStamp = (stamp: StaffStamp): StaffStamp => ({
    ...stamp,
    id: idMap.get(stamp.id)!,
    ...(stamp.attachTo ? { attachTo: idMap.get(stamp.attachTo) ?? stamp.attachTo } : {}),
    ...(stamp.tieTo ? { tieTo: idMap.get(stamp.tieTo) ?? stamp.tieTo } : {}),
    ...(stamp.tieFrom ? { tieFrom: idMap.get(stamp.tieFrom) ?? stamp.tieFrom } : {}),
    ...(stamp.chordId ? { chordId: `random-copy-${copyIndex}-${stamp.chordId}` } : {}),
    ...(stamp.split ? { split: { ...stamp.split, sourceId: idMap.get(stamp.split.sourceId) ?? stamp.split.sourceId,
      original: { ...stamp.split.original,
        ...(stamp.split.original.tieTo ? { tieTo: idMap.get(stamp.split.original.tieTo) ?? stamp.split.original.tieTo } : {}),
        ...(stamp.split.original.tieFrom ? { tieFrom: idMap.get(stamp.split.original.tieFrom) ?? stamp.split.original.tieFrom } : {}) } } } : {}),
  });
  return {
    packets: group.map((packet) => ({
      ...packet,
      stamps: packet.stamps.filter((stamp) => !isNavigationSign(stamp)).map(copyStamp),
      strokes: packet.strokes.map((stroke) => ({ ...stroke, id: `random-copy-${copyIndex}-${stroke.id}` })),
      groups: packet.groups.filter((tuplet) => copiedTuplets.some((copy) => copy.id === `random-copy-${copyIndex}-${tuplet.id}`))
        .map((tuplet) => copiedTuplets.find((copy) => copy.id === `random-copy-${copyIndex}-${tuplet.id}`)!),
    })),
    tuplets: copiedTuplets,
  };
}

function validate(note: StaffNotebook) {
  const perRow = measuresInRow(note.settings);
  const base = buildNotebookNotationPlan(note, 1);
  followNotebookSigns(note, base, perRow);
}
/** Stable for a seed. The original notebook is never mutated or used as a shuffle buffer. */
export function randomizeNotebook(note: StaffNotebook): StaffNotebook {
  if (!note.settings?.random) return note;
  const settings = note.settings, perRow = measuresInRow(settings), rowMode = settings.randomUnit !== "measure";
  const rng = seeded(settings.randomSeed ?? 1);
  const packets: Packet[] = [];
  note.pages.forEach((page) => {
    const regions = notebookMeasureRegions(page, settings);
    const regionsToUse = rowMode ? Array.from({ length: page.staffCount ?? 7 }, (_, row) => ({ row, index: 0, left: 38, right: naturalPaperWidth(page) - 38 })) : regions;
    regionsToUse.forEach((r) => {
      const stamps = (page.stamps ?? []).filter((s) => rowAt(s.y, page.staffCount ?? 7) === r.row &&
        (rowMode || !isManualBar(s) && notebookStampMeasure(page, s, settings) === r.index));
      const ids = new Set(stamps.map((s) => s.id));
      packets.push({ stamps, strokes: page.strokes.filter((s) => {
        const p = s.points[0]; return p && rowAt(p.y, page.staffCount ?? 7) === r.row && (rowMode || p.x >= r.left && p.x < r.right);
      }), groups: (page.tuplets ?? []).filter((g) => g.stampIds.every((id) => ids.has(id))), left: r.left, width: r.right - r.left, y: r.row * ROW_HEIGHT, origin: packets.length, measureCount: page.measureCounts?.[r.row] ?? perRow });
    });
  });
  const allGroups = note.pages.flatMap((p) => p.tuplets ?? []);
  const packetOf = new Map(packets.flatMap((p, i) => p.stamps.map((s) => [s.id, i] as const)));
  const signs = packets.flatMap((p, index) => p.stamps.filter(isNavigationSign).sort((a, b) => a.x - b.x).map((s) => ({ stamp: s, index })));
  if (signs.length) validate(note);
  const spans: [number, number][] = [];
  const stack: number[] = [];
  const pairStack: number[] = [], signPairs: [number, number][] = [];
  signs.forEach(({ stamp: s, index }, signIndex) => {
    if (s.glyph === "repeat_start") stack.push(index);
    if (s.glyph === "repeat_start") pairStack.push(signIndex);
    if (s.glyph === "repeat_end" || s.glyph === "repeat_both") {
      spans.push([stack.pop() ?? 0, index]); signPairs.push([pairStack.pop() ?? -1, signIndex]);
      if (s.glyph === "repeat_both") { stack.push(Math.min(packets.length - 1, index + 1)); pairStack.push(signIndex); }
    }
    if (/^(da_capo|dal_segno)/.test(s.glyph)) {
      const target = s.glyph.startsWith("dal_segno") ? signs.find((x) => x.stamp.glyph === "segno")?.index ?? 0 : 0;
      spans.push([target, index]);
      if (s.glyph.endsWith("_coda")) {
        const coda = signs.filter((x) => x.stamp.glyph === "coda").map((x) => x.index);
        if (coda.length) spans.push([Math.min(target, ...coda), Math.max(index, ...coda)]);
      }
    }
  });
  // Alternative endings belong to the same protected repeat block.
  for (const first of signs.filter((s) => s.stamp.glyph === "volta1")) {
    const pair = spans.filter(([start, end]) => start <= first.index && end >= first.index).sort((a, b) => a[1] - b[1])[0];
    const second = pair && signs.find((s) => s.stamp.glyph === "volta2" && s.index >= pair[1] && s.index <= pair[1] + 1);
    if (pair && second) pair[1] = Math.min(packets.length - 1, second.index + pair[1] - first.index);
  }
  const atomicSpans: [number, number][] = allGroups.flatMap((g) => {
    const positions = g.stampIds.map((id) => packetOf.get(id)).filter((n): n is number => n !== undefined);
    return positions.length ? [[Math.min(...positions), Math.max(...positions)] as [number, number]] : [];
  });
  for (const packet of packets) for (const s of packet.stamps) if (s.tieTo && packetOf.has(s.tieTo))
    atomicSpans.push([Math.min(packetOf.get(s.id)!, packetOf.get(s.tieTo)!), Math.max(packetOf.get(s.id)!, packetOf.get(s.tieTo)!)]);
  const protectedSpans = [...atomicSpans, ...(!settings.randomSigns ? spans : [])];
  protectedSpans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const span of protectedSpans) {
    const last = merged.at(-1);
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]); else merged.push([...span]);
  }
  const blocks: Packet[][] = [];
  for (let i = 0; i < packets.length;) {
    const span = merged.find(([start]) => start === i);
    const end = span?.[1] ?? i;
    let block = packets.slice(i, end + 1);
    if (span && settings.randomInside && !settings.randomSigns) {
      // Signs define control-flow boundaries. Only unsigned interiors are permuted.
      const parts: { items: Packet[]; fixed: boolean }[] = [];
      for (let at = i; at <= end;) {
        const inner = protectedSpans.filter(([a, b]) => a === at && (a > i || b < end) && b <= end).sort((a, b) => b[1] - a[1])[0];
        const last = inner?.[1] ?? at;
        const items = packets.slice(at, last + 1);
        const fixed = !inner && items.some((p) => p.stamps.some(isNavigationSign));
        parts.push({ items, fixed }); at = last + 1;
      }
      const reordered = shuffle(parts.filter((p) => !p.fixed).map((p) => p.items), rng);
      let cursor = 0;
      block = parts.flatMap((p) => p.fixed ? p.items : reordered[cursor++]);
    }
    blocks.push(block); i = end + 1;
  }
  const groupSize = settings.randomGroupSize ?? 1;
  const playGroups: { packets: Packet[]; identity: number }[] = [];
  let pending: Packet[] = [];
  blocks.forEach((block) => {
    if (pending.length && pending.length + block.length > groupSize) {
      playGroups.push({ packets: pending, identity: playGroups.length });
      pending = [];
    }
    pending.push(...block);
    if (pending.length >= groupSize) {
      playGroups.push({ packets: pending, identity: playGroups.length });
      pending = [];
    }
  });
  if (pending.length) playGroups.push({ packets: pending, identity: playGroups.length });
  const duplicated: typeof playGroups = [];
  const duplicateCount = settings.randomDuplicateGroups ?? 0;
  const copiesPerGroup = new Map<number, number>();
  if (!settings.randomAllowConsecutive && duplicateCount) {
    const maxCopies = Math.ceil((playGroups.length + duplicateCount) / 2) - 1;
    if (maxCopies < 0 || duplicateCount > playGroups.length * maxCopies)
      throw new Error("RANDOM_CONSECUTIVE_UNAVAILABLE");
  }
  for (let copy = 0; copy < duplicateCount && playGroups.length; copy++) {
    let candidates = playGroups.map((_, index) => index);
    if (!settings.randomAllowConsecutive) {
      const maxCopies = Math.ceil((playGroups.length + duplicateCount) / 2) - 1;
      candidates = candidates.filter((index) => (copiesPerGroup.get(index) ?? 0) < maxCopies);
    }
    const selected = candidates[Math.floor(rng() * candidates.length)] ?? 0;
    duplicated.push({ packets: playGroups[selected].packets, identity: selected });
    copiesPerGroup.set(selected, (copiesPerGroup.get(selected) ?? 0) + 1);
  }
  const arrangedGroups = settings.randomAllowConsecutive
    ? shuffle([...playGroups, ...duplicated], rng)
    : shuffleGroupsWithoutNeighbors([...playGroups, ...duplicated], rng);
  const extraTuplets: StaffTuplet[] = [];
  const order = arrangedGroups.flatMap((group) => {
    const duplicateIndex = duplicated.findIndex((copy) => copy === group);
    if (duplicateIndex < 0) return group.packets;
    // Each duplicate gets its own number: copies of the same group must never share stamp ids.
    const copy = duplicatePacketGroup(group.packets, duplicateIndex + 1, allGroups);
    extraTuplets.push(...copy.tuplets);
    return copy.packets;
  });
  const outputGroups = [...allGroups, ...extraTuplets];
  const build = (signDestinations?: number[]): StaffNotebook => {
    // In measure mode the boundaries belong to the destination grid, not to
    // shuffled content. Build targets from the original geometry before clearing.
    const pages: StaffPage[] = note.pages.map((p) => ({ ...p, measureCounts: [...(p.measureCounts ?? Array(p.staffCount ?? 7).fill(perRow))],
      stamps: rowMode ? [] as StaffStamp[] : (p.stamps ?? []).filter(isManualBar).map((s) => ({ ...s })),
      strokes: [] as StaffStroke[], tuplets: [] as StaffTuplet[] }));
    const targets: { page: StaffPage; row: number; measure: number; left: number; width: number }[] = [];
    pages.forEach((p, pi) => {
      const rs = rowMode ? Array.from({ length: p.staffCount ?? 7 }, (_, row) => ({ row, index: 0, left: 38, right: naturalPaperWidth(p) - 38 })) : notebookMeasureRegions(note.pages[pi], settings);
      rs.forEach((r) => targets.push({ page: p, row: r.row, measure: r.index, left: r.left, width: r.right - r.left }));
    });
    const rowsPerPage = settings.rowsPerPage ?? 7;
    const unitsPerRow = rowMode ? 1 : perRow;
    let generatedPage = 0;
    while (targets.length < order.length) {
      const staffCount = Math.max(1, Math.min(rowsPerPage, Math.ceil((order.length - targets.length) / unitsPerRow)));
      const p: StaffPage = { id: `${note.id}:random:${settings.randomSeed ?? 1}:${++generatedPage}`,
        staffCount, measureCounts: Array(staffCount).fill(perRow), stamps: [], strokes: [], tuplets: [] };
      pages.push(p);
      const addedRegions = rowMode
        ? Array.from({ length: staffCount }, (_, row) => ({ row, index: 0, left: 38, right: naturalPaperWidth(p) }))
        : notebookMeasureRegions(p, settings);
      addedRegions.forEach((region) => targets.push({ page: p, row: region.row, measure: region.index, left: region.left, width: region.right - region.left }));
    }
    order.forEach((packet, index) => {
      const target = targets[index], factor = target.width / packet.width;
      if (rowMode) target.page.measureCounts![target.row] = packet.measureCount;
      const point = (x: number, y: number) => ({ x: target.left + (x - packet.left) * factor, y: y - packet.y + target.row * ROW_HEIGHT });
      target.page.stamps!.push(...packet.stamps.filter((s) => !settings.randomSigns || !isNavigationSign(s)).map((s) => ({ ...s, ...point(s.x, s.y), measure: rowMode ? s.measure : target.measure })));
      target.page.strokes.push(...packet.strokes.map((s) => ({ ...s, points: s.points.map((p) => point(p.x, p.y)) })));
    });
    if (signDestinations) signs.forEach(({ stamp }, i) => {
      const t = targets[signDestinations[i]], startSign = /^(repeat_start|segno|coda|volta)/.test(stamp.glyph);
      t.page.stamps!.push({ ...stamp, x: t.left + t.width * (startSign ? .06 : .9), y: t.row * ROW_HEIGHT + 102, measure: rowMode ? startSign ? 0 : perRow - 1 : t.measure });
    });
    pages.forEach((p) => { p.stamps = (p.stamps ?? []).map((s) => ({ ...s, measure: notebookStampMeasure(p, s, settings) })); });
    for (const group of outputGroups) {
      const page = pages.find((p) => group.stampIds.every((id) => (p.stamps ?? []).some((s) => s.id === id)));
      if (!page) throw new Error("RANDOM_GROUP_PAGE_BOUNDARY");
      page.tuplets!.push(group);
    }
    pages.forEach((p) => { const s = (p.stamps ?? []).filter((s) => !s.generated).at(-1); p.anchor = s ? { x: s.x, y: s.y } : undefined; });
    const owner = note.lastNote && pages.find((p) => (p.stamps ?? []).some((s) => s.id === note.lastNote!.stampId));
    return { ...note, pages, lastNote: owner && note.lastNote ? { ...note.lastNote, pageId: owner.id } : undefined };
  };
  if (!settings.randomSigns || !signs.length) { const result = build(); if (signs.length) validate(result); return result; }
  // Shuffle sign locations independently of music, preserving valid control flow.
  for (let attempt = 0; attempt < 128; attempt++) {
    const destinations = signs.map(() => Math.floor(rng() * packets.length));
    const pairs = signPairs.map(([a, b]) => [a < 0 ? 0 : destinations[a], destinations[b]]);
    if (pairs.some(([a, b]) => a > b) || pairs.some(([a, b], i) => pairs.slice(i + 1).some(([c, d]) => a < c && c <= b && b < d || c < a && a <= d && d < b))) continue;
    const codas = signs.map(({ stamp }, i) => stamp.glyph === "coda" ? i : -1).filter((i) => i >= 0);
    if (codas.length === 2 && destinations[codas[0]] >= destinations[codas[1]]) continue;
    try { const result = build(destinations); validate(result); return result; } catch { /* bounded rejection sampling */ }
  }
  throw new Error("RANDOM_NAVIGATION_UNAVAILABLE");
}
