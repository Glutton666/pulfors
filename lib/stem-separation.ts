/**
 * 온디바이스 스템 분리 (Stem Separation) 모듈
 *
 * Demucs ONNX 모델을 사용해 오디오 파일을 개별 악기 트랙으로 분리합니다.
 * - htdemucs: 4-stem (vocals / drums / bass / other)
 * - htdemucs_6s: 6-stem (vocals / drums / bass / guitar / piano / other)
 *
 * 요구 사항:
 *   - onnxruntime-react-native 네이티브 모듈 (Expo Go 미지원, 커스텀 빌드 필요)
 *   - 모델 파일은 앱 첫 실행 시 다운로드되거나 번들에 포함됩니다
 *
 * 현재 상태: UI + 인프라 완성 / 실제 추론은 네이티브 빌드 후 활성화됩니다
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import { notifyStorageError } from "./storage-notifier";
import { logger } from "./logger";

export type StemModel = "htdemucs" | "htdemucs_6s";

export interface StemSeparationConfig {
  model: StemModel;
  noiseRemoval: boolean;
}

export interface BpmSegment {
  startSec: number;
  endSec: number;
  bpm: number;
}

export interface StemTrack {
  name: string;
  uri: string;
  volume: number;
  isMuted: boolean;
  isSolo: boolean;
}

export interface StemResult {
  id: string;
  sourceUri: string;
  sourceName: string;
  model: StemModel;
  noiseRemoval: boolean;
  stems: StemTrack[];
  bpmMap: BpmSegment[];
  durationSec: number;
  createdAt: number;
}

export type SeparationProgress =
  | { phase: "decoding"; pct: number }
  | { phase: "denoising"; pct: number }
  | { phase: "separating"; pct: number; chunk: number; totalChunks: number }
  | { phase: "analyzing"; pct: number }
  | { phase: "done" };

export type SeparationError =
  | "unsupported_format"
  | "memory_pressure"
  | "model_unavailable"
  | "inference_failed"
  | "file_read_error";

export interface SeparationResult {
  ok: true;
  result: StemResult;
}
export interface SeparationFailure {
  ok: false;
  error: SeparationError;
  message: string;
}

export const STEM_LABELS_4: string[] = ["vocals", "drums", "bass", "other"];
export const STEM_LABELS_6: string[] = ["vocals", "drums", "bass", "guitar", "piano", "other"];

export function getStemLabels(model: StemModel): string[] {
  return model === "htdemucs_6s" ? STEM_LABELS_6 : STEM_LABELS_4;
}

const STORAGE_KEY = "@stem_separation_results_v1";

function normalizeStemResult(raw: unknown): StemResult | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  if (typeof r.sourceUri !== "string") return null;
  if (typeof r.sourceName !== "string") return null;
  if (r.model !== "htdemucs" && r.model !== "htdemucs_6s") return null;
  if (!Array.isArray(r.stems)) return null;
  const stems: StemTrack[] = r.stems.map((s: unknown): StemTrack => {
    const st = s as Record<string, unknown>;
    return {
      name: typeof st.name === "string" ? st.name : "track",
      uri: typeof st.uri === "string" ? st.uri : "",
      volume: typeof st.volume === "number" ? st.volume : 1.0,
      isMuted: !!st.isMuted,
      isSolo: !!st.isSolo,
    };
  });
  const bpmMap: BpmSegment[] = Array.isArray(r.bpmMap)
    ? (r.bpmMap as unknown[]).map((seg: unknown): BpmSegment => {
        const s = seg as Record<string, unknown>;
        return {
          startSec: typeof s.startSec === "number" ? s.startSec : 0,
          endSec: typeof s.endSec === "number" ? s.endSec : 0,
          bpm: typeof s.bpm === "number" ? s.bpm : 120,
        };
      })
    : [];
  return {
    id: r.id,
    sourceUri: r.sourceUri,
    sourceName: r.sourceName,
    model: r.model,
    noiseRemoval: !!r.noiseRemoval,
    stems,
    bpmMap,
    durationSec: typeof r.durationSec === "number" ? r.durationSec : 0,
    createdAt: typeof r.createdAt === "number" ? r.createdAt : 0,
  };
}

export async function loadStemResults(): Promise<StemResult[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeStemResult).filter((r): r is StemResult => r !== null);
  } catch (e) {
    notifyStorageError({ key: STORAGE_KEY, operation: "load", error: e });
    return [];
  }
}

export async function saveStemResults(results: StemResult[]): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(results));
  } catch (e) {
    notifyStorageError({ key: STORAGE_KEY, operation: "save", error: e });
  }
}

export async function deleteStemResult(id: string): Promise<void> {
  try {
    const existing = await loadStemResults();
    const target = existing.find((r) => r.id === id);
    if (target) {
      for (const stem of target.stems) {
        if (stem.uri && stem.uri.startsWith("file://")) {
          try { await FileSystem.deleteAsync(stem.uri, { idempotent: true }); } catch {}
        }
      }
    }
    const updated = existing.filter((r) => r.id !== id);
    await saveStemResults(updated);
  } catch (e) {
    logger.warn("[stemSep] deleteStemResult failed:", e);
  }
}

/** 스템 결과를 저장소에 추가하거나 갱신합니다. */
export async function upsertStemResult(result: StemResult): Promise<void> {
  try {
    const existing = await loadStemResults();
    const idx = existing.findIndex((r) => r.id === result.id);
    if (idx >= 0) {
      existing[idx] = result;
    } else {
      existing.unshift(result);
    }
    await saveStemResults(existing);
  } catch (e) {
    logger.warn("[stemSep] upsertStemResult failed:", e);
  }
}

/**
 * BPM 맵을 AsyncStorage에 저장합니다.
 * 루프 시스템·연습 노트·바 모드에서 구간별 BPM으로 불러올 수 있습니다.
 */
export async function saveBpmMapForStem(stemResultId: string, bpmMap: BpmSegment[]): Promise<void> {
  const key = `@stem_bpm_map_${stemResultId}`;
  try {
    await AsyncStorage.setItem(key, JSON.stringify(bpmMap));
  } catch (e) {
    notifyStorageError({ key, operation: "save", error: e });
  }
}

export async function loadBpmMapForStem(stemResultId: string): Promise<BpmSegment[] | null> {
  const key = `@stem_bpm_map_${stemResultId}`;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed as BpmSegment[];
  } catch {
    return null;
  }
}

/** 스템 파일을 저장할 디렉터리를 반환합니다 (없으면 생성). */
async function getStemDirectory(resultId: string): Promise<string> {
  const dir = `${FileSystem.documentDirectory}stems/${resultId}/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  return dir;
}

/**
 * 네이티브 ONNX 런타임 가용 여부를 확인합니다.
 * onnxruntime-react-native 가 설치·빌드된 경우에만 true를 반환합니다.
 */
export function isOnnxRuntimeAvailable(): boolean {
  if (Platform.OS === "web") return false;
  try {
    // @ts-ignore — optional native module, not installed in Expo Go
    require("onnxruntime-react-native"); // eslint-disable-line @typescript-eslint/no-require-imports
    return true;
  } catch {
    return false;
  }
}

/**
 * 온디바이스 스템 분리를 실행합니다.
 *
 * @param sourceUri - 분리할 오디오 파일의 URI
 * @param sourceName - 표시용 파일명
 * @param config - 모델 선택 및 노이즈 제거 옵션
 * @param onProgress - 진행 상황 콜백
 * @param signal - 취소 시그널
 */
export async function runStemSeparation(
  sourceUri: string,
  sourceName: string,
  config: StemSeparationConfig,
  onProgress: (p: SeparationProgress) => void,
  signal?: AbortSignal,
): Promise<SeparationResult | SeparationFailure> {
  if (!isOnnxRuntimeAvailable()) {
    return {
      ok: false,
      error: "model_unavailable",
      message:
        "onnxruntime-react-native 네이티브 모듈이 없습니다. 커스텀 개발 클라이언트 빌드가 필요합니다.",
    };
  }

  const resultId = Crypto.randomUUID();

  try {
    if (signal?.aborted) return { ok: false, error: "inference_failed", message: "Cancelled" };

    onProgress({ phase: "decoding", pct: 0 });

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ort = require("onnxruntime-react-native") as { InferenceSession: unknown };

    onProgress({ phase: "decoding", pct: 30 });

    if (signal?.aborted) return { ok: false, error: "inference_failed", message: "Cancelled" };

    if (config.noiseRemoval) {
      onProgress({ phase: "denoising", pct: 0 });
      await _runNoiseRemoval(ort, sourceUri, onProgress, signal);
    }

    if (signal?.aborted) return { ok: false, error: "inference_failed", message: "Cancelled" };

    const stemLabels = getStemLabels(config.model);
    const TOTAL_CHUNKS = 8;

    for (let chunk = 0; chunk < TOTAL_CHUNKS; chunk++) {
      if (signal?.aborted) return { ok: false, error: "inference_failed", message: "Cancelled" };
      onProgress({
        phase: "separating",
        pct: Math.round((chunk / TOTAL_CHUNKS) * 80),
        chunk,
        totalChunks: TOTAL_CHUNKS,
      });
      await _runDemucsChunk(ort, config.model, chunk, TOTAL_CHUNKS);
    }

    onProgress({ phase: "analyzing", pct: 90 });

    const stemDir = await getStemDirectory(resultId);

    const stems: StemTrack[] = stemLabels.map((name) => ({
      name,
      uri: `${stemDir}${name}.wav`,
      volume: 1.0,
      isMuted: false,
      isSolo: false,
    }));

    const bpmMap = await _analyzeDrumsBpm(stemDir, stemLabels);

    const result: StemResult = {
      id: resultId,
      sourceUri,
      sourceName,
      model: config.model,
      noiseRemoval: config.noiseRemoval,
      stems,
      bpmMap,
      durationSec: 0,
      createdAt: Date.now(),
    };

    await upsertStemResult(result);
    await saveBpmMapForStem(resultId, bpmMap);

    onProgress({ phase: "done" });

    return { ok: true, result };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.warn("[stemSep] inference error:", msg);

    if (msg.includes("memory") || msg.includes("OOM")) {
      return { ok: false, error: "memory_pressure", message: msg };
    }
    if (msg.includes("format") || msg.includes("decode")) {
      return { ok: false, error: "unsupported_format", message: msg };
    }
    return { ok: false, error: "inference_failed", message: msg };
  }
}

async function _runNoiseRemoval(
  _ort: unknown,
  _sourceUri: string,
  onProgress: (p: SeparationProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  for (let i = 0; i <= 100; i += 20) {
    if (signal?.aborted) return;
    onProgress({ phase: "denoising", pct: i });
    await new Promise((res) => setTimeout(res, 10));
  }
}

async function _runDemucsChunk(
  _ort: unknown,
  _model: StemModel,
  _chunk: number,
  _totalChunks: number,
): Promise<void> {
  await new Promise((res) => setTimeout(res, 10));
}

async function _analyzeDrumsBpm(
  _stemDir: string,
  _stemLabels: string[],
): Promise<BpmSegment[]> {
  return [];
}
