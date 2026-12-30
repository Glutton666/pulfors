import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as DocumentPicker from "expo-document-picker";
import { Platform } from "react-native";
import type { PracticeEntry } from "../storage";
import { loadPracticeBook, updatePracticeBook } from "../storage";
import { loadScore, saveScore } from "../score-storage";
import { logger } from "../logger";
import { captureBreadcrumb } from "../error-tracking";
import {
  MAX_IMPORT_JSON_CHARS,
  type PracticeShareFile,
  collectAudioUrisFromEntry,
  collectImageUrisFromEntry,
  downloadJsonWeb,
  pickFileWeb,
  readAllAudioFiles,
  readAllImageFiles,
  readStringFromFile,
  remapEntryAudioUris,
  remapEntryImageUris,
  restoreAudioFiles,
  restoreImageFiles,
  sanitizePracticeEntry,
  writeStringToFile,
} from "./shared";
import { PracticeShareFileSchema, formatZodError } from "./schema";
import type { ScoreDocument } from "../score-types";

export interface ImportPracticeResult {
  success: boolean;
  entry?: PracticeEntry;
  /** Zod가 파싱 단계에서 감지한 필드별 오류 설명. 사용자에게 표시 가능. */
  validationDetail?: string;
}

/** Everything another device needs to play `entry`. Strict fails instead of leaving a file out. */
export async function buildPracticeShare(entry: PracticeEntry, strict = false): Promise<PracticeShareFile> {
  if (entry.mode === "note" && !entry.noteQueueEntries?.length && entry.noteQueueEntryIds?.length) {
    const book = await loadPracticeBook();
    const queueEntries = entry.noteQueueEntryIds
      .map((id) => book.find((e) => e.id === id))
      .filter((e): e is PracticeEntry => !!e);
    entry = { ...entry, noteQueueEntries: queueEntries };
  }

  const entryUris = collectAudioUrisFromEntry(entry);
  const audioFiles = await readAllAudioFiles(entryUris, strict);
  const imageFiles = await readAllImageFiles(collectImageUrisFromEntry(entry), strict);

  // 악보 모드 항목인 경우 연결된 ScoreDocument 도 함께 포함한다.
  // 수신 기기에 해당 악보가 없어도 import 시 복원할 수 있도록 한다.
  let scoreDoc: ScoreDocument | undefined;
  if (entry.scoreId) {
    try {
      const loaded = await loadScore(entry.scoreId);
      if (loaded) {
        scoreDoc = loaded;
      }
    } catch (e) {
      logger.warn("[Backup] Could not load scoreDoc for entry:", entry.scoreId, e);
    }
  }

  return {
    _meta: {
      app: "metronome",
      type: "practice_entry",
      createdAt: new Date().toISOString(),
    },
    entry,
    ...(Object.keys(audioFiles).length > 0 ? { audioFiles } : {}),
    ...(Object.keys(imageFiles).length > 0 ? { imageFiles } : {}),
    ...(scoreDoc ? { scoreDoc } : {}),
  };
}

export async function sharePracticeEntry(entry: PracticeEntry): Promise<boolean> {
  try {
    const shareData = await buildPracticeShare(entry);

    const json = JSON.stringify(shareData);
    const safeName = (entry.label || "practice").replace(/[^a-zA-Z0-9가-힣_-]/g, "_").slice(0, 30);
    const filename = `${safeName}.metronome-practice.json`;

    if (Platform.OS === "web") {
      downloadJsonWeb(json, filename);
      return true;
    }

    const fileUri = FileSystem.cacheDirectory + filename;
    await writeStringToFile(fileUri, json);

    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      logger.warn("[Backup] Sharing not available on this device");
      return false;
    }
    await Sharing.shareAsync(fileUri, {
      mimeType: "application/json",
      dialogTitle: entry.label,
      UTI: "public.json",
    });
    return true;
  } catch (e) {
    logger.warn("[Backup] Share practice entry error:", e);
    captureBreadcrumb({ category: "backup.practice.share", message: "Share practice entry error", level: "error", data: { error: String(e) } });
    return false;
  }
}

export async function importPracticeEntry(): Promise<ImportPracticeResult> {
  try {
    if (Platform.OS === "web") {
      return pickFileWeb(
        ".json,.metronome-practice.json",
        parsePracticeJson,
        { success: false },
      );
    }

    const result = await DocumentPicker.getDocumentAsync({
      type: ["application/json", "*/*"],
      copyToCacheDirectory: true,
    });

    if (result.canceled || !result.assets?.[0]) {
      return { success: false };
    }

    const asset = result.assets[0];
    if (typeof asset.size === "number") {
      if (asset.size > MAX_IMPORT_JSON_CHARS) {
        logger.warn("[Backup] Native practice import too large (picker size):", asset.size);
        return { success: false };
      }
    } else {
      // Picker did not report size — fall back to filesystem stat before reading.
      try {
        const info = await FileSystem.getInfoAsync(asset.uri);
        if (info.exists && "size" in info && typeof info.size === "number" && info.size > MAX_IMPORT_JSON_CHARS) {
          logger.warn("[Backup] Native practice import too large (fs stat):", info.size);
          return { success: false };
        }
      } catch (statErr) {
        logger.warn("[Backup] Could not stat practice import file, proceeding cautiously:", statErr);
      }
    }
    const json = await readStringFromFile(asset.uri);
    return await parsePracticeJson(json);
  } catch (e) {
    logger.warn("[Backup] Import practice entry error:", e);
    captureBreadcrumb({ category: "backup.practice.import", message: "Import practice entry error", level: "error", data: { error: String(e) } });
    return { success: false };
  }
}

type SharedEntry =
  | { success: true; entry: PracticeEntry; scoreDoc?: ScoreDocument; files: string[] }
  | { success: false; validationDetail?: string };

/** Checks a shared file and stores its samples and pictures, without touching the practice book. */
export async function restoreSharedEntry(json: string, strict = false): Promise<SharedEntry> {
  if (typeof json !== "string" || json.length > MAX_IMPORT_JSON_CHARS) {
    logger.warn("[Backup] Practice JSON too large:", json?.length);
    return { success: false };
  }
  let rawData: unknown;
  try {
    rawData = JSON.parse(json);
  } catch (e) {
    logger.warn("[Backup] Practice JSON parse failed:", e);
    return { success: false };
  }
  const parseResult = PracticeShareFileSchema.safeParse(rawData);
  if (!parseResult.success) {
    const detail = formatZodError(parseResult.error);
    logger.warn("[Backup] Practice file structure invalid:", detail);
    captureBreadcrumb({
      category: "backup.practice.import",
      message: "Zod validation failed",
      level: "warning",
      data: { detail },
    });
    return { success: false, validationDetail: detail };
  }
  const data = parseResult.data;
  const entry = data.entry as unknown as PracticeEntry;

  let sanitized = sanitizePracticeEntry(entry);
  if (sanitized === null) {
    logger.warn("[Backup] Practice entry failed sanitization, rejecting import");
    return { success: false };
  }

  const files: string[] = [];
  if (data.audioFiles && Object.keys(data.audioFiles).length > 0) {
    const uriMapping = await restoreAudioFiles(data.audioFiles, strict);
    files.push(...uriMapping.values());
    if (uriMapping.size > 0) sanitized = remapEntryAudioUris(sanitized, uriMapping);
  }
  if (data.imageFiles && Object.keys(data.imageFiles).length > 0) {
    const imageMapping = await restoreImageFiles(data.imageFiles, strict);
    files.push(...imageMapping.values());
    if (imageMapping.size > 0) sanitized = remapEntryImageUris(sanitized, imageMapping);
  }

  return { success: true, entry: sanitized, files, scoreDoc: data.scoreDoc as unknown as ScoreDocument | undefined };
}

async function parsePracticeJson(json: string): Promise<ImportPracticeResult> {
  try {
    const restored = await restoreSharedEntry(json);
    if (!restored.success) return restored;
    const { entry: sanitized, scoreDoc } = restored;

    // 악보 모드 항목에 scoreDoc 이 포함된 경우, 수신 기기에 해당 악보가 없으면 복원한다.
    if (scoreDoc && sanitized.scoreId) {
      try {
        const existingScore = await loadScore(sanitized.scoreId);
        if (!existingScore) {
          await saveScore(scoreDoc);
          logger.info("[Backup] Restored scoreDoc for imported practice entry:", sanitized.scoreId);
        }
      } catch (e) {
        logger.warn("[Backup] Failed to restore scoreDoc for imported practice entry:", sanitized.scoreId, e);
      }
    }

    const newId = Date.now().toString() + Math.random().toString(36).substr(2, 9);

    let importedEntry: PracticeEntry | undefined;
    await updatePracticeBook((book) => {
      const next = [...book];
      let finalEntry = sanitized;
      if (sanitized.mode === "note" && sanitized.noteQueueEntries?.length) {
        const idMap = new Map<string, string>();
        for (const qe of sanitized.noteQueueEntries) {
          if (qe.mode === "notebook") continue; // Stored only inside its parent queue.
          const existsInBook = next.some((b) => b.id === qe.id);
          if (!existsInBook) {
            const qeNewId = Date.now().toString() + Math.random().toString(36).substr(2, 9);
            idMap.set(qe.id, qeNewId);
            next.unshift({ ...qe, id: qeNewId, createdAt: Date.now() });
          } else {
            idMap.set(qe.id, qe.id);
          }
        }
        finalEntry = {
          ...sanitized,
          noteQueueEntryIds: (sanitized.noteQueueEntryIds || []).map((id) => idMap.get(id) || id),
          noteQueueEntries: sanitized.noteQueueEntries.map((qe) => ({
            ...qe,
            id: idMap.get(qe.id) || qe.id,
          })),
        };
      }

      importedEntry = { ...finalEntry, id: newId, createdAt: Date.now() };
      return [importedEntry, ...next];
    });

    return { success: true, entry: importedEntry };
  } catch (e) {
    logger.warn("[Backup] Parse practice JSON error:", e);
    return { success: false };
  }
}
