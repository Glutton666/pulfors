// ============================================================
// 악보 AsyncStorage CRUD
// ============================================================

import AsyncStorage from "@/lib/profile-storage";
import * as Crypto from "expo-crypto";
import type { ScoreDocument, ScoreListItem, ScorePart, ScoreMeasure } from "./score-types";
import { INSTRUMENTS, migrateLegacyLayoutOverrides } from "./score-types";

const SCORES_INDEX_KEY = "metronome_scores_v1";
const SCORES_SUMMARY_KEY = "metronome_scores_summary_v1";
const SCORE_PREFIX = "metronome_score_";

function scoreKey(id: string): string {
  return `${SCORE_PREFIX}${id}`;
}

function toScoreListItem(doc: ScoreDocument): ScoreListItem {
  return {
    id: doc.id,
    title: doc.metadata.title || "Untitled",
    partCount: doc.parts.length,
    measureCount: doc.parts[0]?.measures.length ?? 0,
    bpm: doc.bpm,
    timeSignature: doc.timeSignature,
    updatedAt: doc.metadata.updatedAt,
  };
}

function isScoreListItem(value: unknown): value is ScoreListItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ScoreListItem>;
  return (
    typeof item.id === "string"
    && typeof item.title === "string"
    && typeof item.partCount === "number"
    && typeof item.measureCount === "number"
    && typeof item.bpm === "number"
    && Boolean(item.timeSignature)
    && typeof item.timeSignature?.numerator === "number"
    && typeof item.timeSignature?.denominator === "number"
    && typeof item.updatedAt === "number"
  );
}

function parseSummaries(raw: string | null): Record<string, ScoreListItem> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, ScoreListItem> = {};
    for (const [id, entry] of Object.entries(parsed)) {
      if (isScoreListItem(entry) && entry.id === id) {
        out[id] = entry;
      }
    }
    return out;
  } catch {
    return {};
  }
}

// 빈 마디 생성
export function createEmptyMeasure(): ScoreMeasure {
  return {
    id: Crypto.randomUUID(),
    elements: [],
  };
}

// 빈 파트 생성
export function createEmptyPart(instrumentId: string): ScorePart {
  const inst = INSTRUMENTS[instrumentId] ?? INSTRUMENTS["custom"];
  return {
    id: Crypto.randomUUID(),
    instrumentId,
    clef: inst.defaultClef,
    measures: [createEmptyMeasure(), createEmptyMeasure(), createEmptyMeasure(), createEmptyMeasure()],
  };
}

// 새 악보 생성
export function createScoreDocument(options: {
  title?: string;
  parts: { instrumentId: string }[];
  timeSignature?: { numerator: number; denominator: number };
  bpm?: number;
  keySharps?: number;
}): ScoreDocument {
  const now = Date.now();
  const id = Crypto.randomUUID();
  return {
    id,
    metadata: {
      title: options.title ?? "",
      createdAt: now,
      updatedAt: now,
    },
    parts: options.parts.map((p) => createEmptyPart(p.instrumentId)),
    keySignature: { sharps: options.keySharps ?? 0 },
    timeSignature: options.timeSignature ?? { numerator: 4, denominator: 4 },
    bpm: options.bpm ?? 120,
    measuresPerLine: 4,
    playbackSettings: {
      showPlayhead: true,
      showZoomView: true,
    },
  };
}

// 목록 인덱스 로드
async function loadIndex(): Promise<string[]> {
  try {
    const data = await AsyncStorage.getItem(SCORES_INDEX_KEY);
    if (data) {
      const parsed: unknown = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed.filter((v) => typeof v === "string");
    }
  } catch {}
  return [];
}

// 악보 저장 (신규/수정)
export async function saveScore(doc: ScoreDocument): Promise<void> {
  const updated: ScoreDocument = {
    ...doc,
    metadata: { ...doc.metadata, updatedAt: Date.now() },
  };
  await AsyncStorage.setItem(scoreKey(doc.id), JSON.stringify(updated));

  // 인덱스 및 경량 요약 캐시 갱신
  const pairs = await AsyncStorage.multiGet([SCORES_INDEX_KEY, SCORES_SUMMARY_KEY]);
  let index: string[] = [];
  try {
    const parsed: unknown = pairs[0]?.[1] ? JSON.parse(pairs[0][1]) : [];
    if (Array.isArray(parsed)) index = parsed.filter((v): v is string => typeof v === "string");
  } catch {}
  const summaries = parseSummaries(pairs[1]?.[1] ?? null);

  const writes: [string, string][] = [];
  if (!index.includes(doc.id)) {
    index.unshift(doc.id);
    writes.push([SCORES_INDEX_KEY, JSON.stringify(index)]);
  }
  summaries[doc.id] = toScoreListItem(updated);
  writes.push([SCORES_SUMMARY_KEY, JSON.stringify(summaries)]);
  await AsyncStorage.multiSet(writes);
}

// 악보 불러오기
export async function loadScore(id: string): Promise<ScoreDocument | null> {
  try {
    const data = await AsyncStorage.getItem(scoreKey(id));
    if (data) return migrateLegacyLayoutOverrides(JSON.parse(data) as ScoreDocument);
  } catch {}
  return null;
}

// 악보 삭제
export async function deleteScore(id: string): Promise<void> {
  await AsyncStorage.removeItem(scoreKey(id));
  const pairs = await AsyncStorage.multiGet([SCORES_INDEX_KEY, SCORES_SUMMARY_KEY]);
  let index: string[] = [];
  try {
    const parsed: unknown = pairs[0]?.[1] ? JSON.parse(pairs[0][1]) : [];
    if (Array.isArray(parsed)) index = parsed.filter((v): v is string => typeof v === "string");
  } catch {}
  const newIndex = index.filter((i) => i !== id);
  const summaries = parseSummaries(pairs[1]?.[1] ?? null);
  delete summaries[id];
  await AsyncStorage.multiSet([
    [SCORES_INDEX_KEY, JSON.stringify(newIndex)],
    [SCORES_SUMMARY_KEY, JSON.stringify(summaries)],
  ]);
}

// 악보 목록 로드 (경량 정보만)
export async function loadScoreList(): Promise<ScoreListItem[]> {
  let index: string[] = [];
  let summaries: Record<string, ScoreListItem> = {};
  try {
    const pairs = await AsyncStorage.multiGet([SCORES_INDEX_KEY, SCORES_SUMMARY_KEY]);
    if (pairs[0]?.[1]) {
      const parsed: unknown = JSON.parse(pairs[0][1]);
      if (Array.isArray(parsed)) index = parsed.filter((v): v is string => typeof v === "string");
    }
    summaries = parseSummaries(pairs[1]?.[1] ?? null);
  } catch {
    index = await loadIndex();
  }
  if (index.length === 0) return [];

  const missingIds = index.filter((id) => !summaries[id]);
  if (missingIds.length > 0) {
    const docPairs = await AsyncStorage.multiGet(missingIds.map(scoreKey));
    let migrated = false;
    for (let i = 0; i < missingIds.length; i++) {
      const raw = docPairs[i]?.[1];
      if (!raw) continue;
      try {
        const doc = JSON.parse(raw) as ScoreDocument;
        summaries[missingIds[i]] = toScoreListItem(doc);
        migrated = true;
      } catch {}
    }
    if (migrated) {
      try {
        await AsyncStorage.setItem(SCORES_SUMMARY_KEY, JSON.stringify(summaries));
      } catch {}
    }
  }

  const items: ScoreListItem[] = [];
  for (const id of index) {
    const summary = summaries[id];
    if (summary) items.push(summary);
  }
  return items;
}

// 악보 복제
export async function duplicateScore(id: string): Promise<ScoreDocument | null> {
  const original = await loadScore(id);
  if (!original) return null;
  const newId = Crypto.randomUUID();
  const now = Date.now();
  const copy: ScoreDocument = {
    ...original,
    id: newId,
    metadata: {
      ...original.metadata,
      title: `${original.metadata.title} (copy)`,
      createdAt: now,
      updatedAt: now,
    },
  };
  await saveScore(copy);
  return copy;
}
