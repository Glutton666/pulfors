import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import { buildPracticeShare, restoreSharedEntry } from "@/lib/backup/practice";
import { readStringFromFile, writeStringToFile } from "@/lib/backup/shared";
import { isNoteSourceEntry } from "@/lib/note-mode-sources";
import { buildNotePracticeBookEntry, noteQueueEntryRepeats } from "@/lib/note-queue-helpers";
import { usesNotebookAudio } from "@/lib/note-queue-notebook";
import { readNoteVideo } from "@/lib/note-video";
import { reserveNoteMediaFile, resolveNoteVideoFile } from "@/lib/note-video-files";
import Storage from "@/lib/profile-storage";
import { loadPracticeBook, savePracticeBook, type PracticeEntry } from "@/lib/storage";
import { MAX_BUNDLE_BYTES, MAX_MEDIA_BYTES, type RoomItem } from "./protocol";
import { bundleFileId, mediaFileId, type PackedItem, type ReceivedItem } from "./session";

const RECEIVED_KEY = "ensemble_room_received_v1";
const DEVICE_KEY = "ensemble_room_device_v1";
const NAME_KEY = "ensemble_room_name_v1";

const folder = () => `${FileSystem.cacheDirectory}ensemble-room/`;

/** Practice notebook items a room can play. A saved Note queue offers its own items. */
export function listRoomSources(book: readonly PracticeEntry[]): { entry: PracticeEntry; group?: string }[] {
  return book.flatMap((entry): { entry: PracticeEntry; group?: string }[] => {
    if (entry.mode === "note") {
      return (entry.noteQueueEntries ?? [])
        .filter((child) => isNoteSourceEntry(child) || usesNotebookAudio(child))
        .map((child) => ({ entry: child, group: entry.label }));
    }
    return isNoteSourceEntry(entry) ? [{ entry }] : [];
  });
}

/** Each phone would draw its own random order, so a room plays in written order. */
function settle(entry: PracticeEntry): PracticeEntry {
  return entry.blockPlayMode === "random" ? { ...entry, blockPlayMode: "sequential", randomBarOrder: undefined } : entry;
}

export async function packRoomItem(source: PracticeEntry, itemId: string, denominator: 2 | 4 | 8): Promise<PackedItem> {
  const entry = settle(source);
  const files: PackedItem["files"] = [];
  await FileSystem.makeDirectoryAsync(folder(), { intermediates: true });
  const bundle = `${folder()}${itemId}.json`;
  await writeStringToFile(bundle, JSON.stringify(await buildPracticeShare(entry, true)));
  try {
    const info = await FileSystem.getInfoAsync(bundle);
    const bundleBytes = info.exists ? info.size : 0;
    if (!bundleBytes || bundleBytes > MAX_BUNDLE_BYTES) throw new Error("Item is too large");
    files.push({ id: bundleFileId(itemId), uri: bundle });

    const video = readNoteVideo(entry.noteVideo);
    let mediaExt: RoomItem["mediaExt"];
    let mediaBytes: number | undefined;
    if (video?.source.kind === "file") {
      const { uri } = await resolveNoteVideoFile(video.source.assetId);
      const media = await FileSystem.getInfoAsync(uri);
      if (!media.exists || media.size > MAX_MEDIA_BYTES) throw new Error("Media is missing or too large");
      mediaBytes = media.size;
      mediaExt = video.source.assetId.split(".").pop()!.toLowerCase() as RoomItem["mediaExt"];
      files.push({ id: mediaFileId(itemId), uri });
    }
    return {
      entry,
      files,
      item: {
        id: itemId, label: entry.label.slice(0, 200), bpm: entry.bpm, beats: entry.beatsPerMeasure,
        repeats: !usesNotebookAudio(entry) && noteQueueEntryRepeats(entry),
        media: usesNotebookAudio(entry) ? "notebook" : video ? video.source.kind : "none",
        denominator, bundleBytes,
        ...(mediaExt ? { mediaExt, mediaBytes } : {}),
      },
    };
  } catch (error) {
    await FileSystem.deleteAsync(bundle, { idempotent: true });
    throw error;
  }
}

/** Removes the bundle made for the room, never the user's own media. */
export function discardPackedItem(packed: PackedItem) {
  void FileSystem.deleteAsync(`${folder()}${packed.item.id}.json`, { idempotent: true }).catch(() => {});
}

let received: Record<string, string[]> = {};
let saving: Promise<unknown> = Promise.resolve();
const saveReceived = () => {
  const value = JSON.stringify(Object.values(received).flat());
  saving = saving.then(() => Storage.setItem(RECEIVED_KEY, value)).catch(() => {});
  return saving;
};
const remove = (uris: string[]) => Promise.all(uris.map((uri) => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {})));

export async function receiveRoomItem(
  item: RoomItem,
  download: (fileId: string, uri: string, maxBytes: number) => Promise<unknown>,
): Promise<ReceivedItem> {
  await FileSystem.makeDirectoryAsync(folder(), { intermediates: true });
  const bundle = `${folder()}in-${item.id}.json`;
  const files: string[] = [];
  try {
    await download(bundleFileId(item.id), bundle, item.bundleBytes);
    let assetId: string | null = null;
    if (item.mediaExt) {
      const media = await reserveNoteMediaFile(item.mediaExt);
      files.push(media.uri);
      received[item.id] = files;
      await saveReceived();
      await download(mediaFileId(item.id), media.uri, item.mediaBytes ?? 0);
      assetId = media.assetId;
    }
    const json = await readStringFromFile(bundle);
    const result = await restoreSharedEntry(json, true);
    if (!result.success) throw new Error("Item could not be read");
    files.push(...result.files);
    received[item.id] = files;
    await saveReceived();
    let entry = result.entry;
    if (assetId) {
      // Files are left out of shared items, so attach the copy that came separately.
      const raw = (JSON.parse(json) as { entry?: { noteVideo?: Record<string, unknown> & { source?: object } } }).entry?.noteVideo;
      const video = readNoteVideo({ ...raw, source: { ...raw?.source, assetId } });
      if (!video) throw new Error("Media could not be read");
      entry = { ...entry, noteVideo: video };
    }
    return { entry };
  } catch (error) {
    delete received[item.id];
    await remove(files);
    void saveReceived();
    throw error;
  } finally {
    await remove([bundle]);
  }
}

export function forgetRoomItem(itemId: string) {
  const files = received[itemId];
  if (!files) return;
  delete received[itemId];
  void remove(files).then(saveReceived);
}

/** Saves received items as this phone's own notebook items. Nothing is lost if that fails. */
export async function keepRoomItems(kept: readonly { itemId: string; entry: PracticeEntry }[], username?: string | null): Promise<void> {
  const before = received;
  const ids = new Set(kept.map(({ itemId }) => itemId));
  const rest = Object.fromEntries(Object.entries(before).filter(([itemId]) => !ids.has(itemId)));
  await saving;
  // Let go of the files first: a file still listed here is deleted later, even one in the notebook.
  await Storage.setItem(RECEIVED_KEY, JSON.stringify(Object.values(rest).flat()));
  received = rest;
  try {
    const own = kept.map(({ entry }): PracticeEntry => {
      const copy = { ...entry, id: Crypto.randomUUID(), createdAt: Date.now() };
      // Media and staff notebooks belong to a Note queue, so they are kept inside one.
      return entry.noteVideo || entry.queueNotebook
        ? { ...buildNotePracticeBookEntry([copy], "once", username ?? ""), label: entry.label }
        : copy;
    });
    await savePracticeBook([...own, ...await loadPracticeBook()], { throwOnError: true });
  } catch (error) {
    received = { ...before, ...received };
    void saveReceived();
    throw error;
  }
}

/** Files left by a room that ended with the app being closed. */
export async function clearRoomLeftovers(): Promise<void> {
  try {
    const raw = await Storage.getItem(RECEIVED_KEY);
    const uris: unknown = raw ? JSON.parse(raw) : [];
    const own = FileSystem.documentDirectory;
    if (Array.isArray(uris) && own) {
      await remove(uris.filter((uri): uri is string => typeof uri === "string" && uri.startsWith(own) && !uri.includes("..")));
    }
    received = {};
    await Storage.setItem(RECEIVED_KEY, "[]");
    await FileSystem.deleteAsync(folder(), { idempotent: true });
  } catch { /* Tried again the next time the room is opened. */ }
}

export async function loadRoomDeviceId(): Promise<string> {
  const saved = await Storage.getItem(DEVICE_KEY).catch(() => null);
  if (saved && /^[A-Za-z0-9-]{8,64}$/.test(saved)) return saved;
  const id = Crypto.randomUUID();
  await Storage.setItem(DEVICE_KEY, id).catch(() => {});
  return id;
}
export const loadRoomName = async () => (await Storage.getItem(NAME_KEY).catch(() => null))?.slice(0, 20) ?? "";
export const saveRoomName = (name: string) => { void Storage.setItem(NAME_KEY, name.slice(0, 20)).catch(() => {}); };
