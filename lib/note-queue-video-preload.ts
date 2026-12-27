import type { NoteVideoAttachment } from "@/lib/note-video";
import type { PracticeEntry } from "@/lib/storage";

export const MAX_PRELOADED_QUEUE_VIDEOS = 3;
export const IDLE_LARGE_QUEUE_PRELOAD_COUNT = 2;

export interface NoteVideoPreloadSlot {
  key: string;
  entryId: string;
  video: NoteVideoAttachment;
}

export function noteVideoSlotKey(entryId: string, video: NoteVideoAttachment): string {
  const sourceKey = video.source.kind === "youtube"
    ? `yt:${video.source.videoId}`
    : `file:${video.source.assetId}`;
  return `${entryId}:${sourceKey}`;
}

/**
 * Selects which queue video/audio attachments should stay mounted in the preload pool:
 * - Small queues (<= 3 video items): keep all video items warm before and during playback.
 * - Larger queues (> 3 video items): warm up to 2 upcoming items while idle, and keep the
 *   active item plus the next 2 upcoming items (max 3 total) warm during playback.
 * - YouTube items are never preloaded: its rules do not allow a hidden player. Only the item
 *   being played keeps its player, which is on screen.
 */
export function selectNoteQueueVideosToPreload({
  queue,
  currentIndex,
  playMode,
  isPlaying,
  upcomingRandomIndices,
  excludeEntryId,
  maxCount = MAX_PRELOADED_QUEUE_VIDEOS,
}: {
  queue: readonly PracticeEntry[];
  currentIndex: number;
  playMode: "once" | "loop" | "random";
  isPlaying: boolean;
  upcomingRandomIndices?: readonly number[];
  excludeEntryId?: string | null;
  maxCount?: number;
}): NoteVideoPreloadSlot[] {
  if (!queue.length || maxCount <= 0) return [];
  const canLoad = (idx: number) => queue[idx]?.noteVideo?.source.kind === "file" || (isPlaying && idx === currentIndex);

  const allVideoIndices: number[] = [];
  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i];
    if (entry.noteVideo && entry.id !== excludeEntryId && canLoad(i)) allVideoIndices.push(i);
  }
  if (!allVideoIndices.length) return [];

  const safeCurrent = currentIndex >= 0 && currentIndex < queue.length ? currentIndex : 0;
  const orderedIndices: number[] = [];
  const seen = new Set<number>();
  const pushIndex = (idx: number) => {
    if (idx < 0 || idx >= queue.length || seen.has(idx)) return;
    seen.add(idx);
    orderedIndices.push(idx);
  };

  if (!isPlaying) {
    if (allVideoIndices.length <= maxCount) {
      for (const idx of allVideoIndices) pushIndex(idx);
    } else {
      for (let offset = 0; offset < queue.length; offset++) {
        pushIndex((safeCurrent + offset) % queue.length);
      }
    }
  } else if (playMode === "once") {
    for (let i = safeCurrent; i < queue.length; i++) pushIndex(i);
    if (allVideoIndices.length <= maxCount) {
      for (let i = 0; i < safeCurrent; i++) pushIndex(i);
    }
  } else if (playMode === "loop") {
    for (let offset = 0; offset < queue.length; offset++) {
      pushIndex((safeCurrent + offset) % queue.length);
    }
  } else {
    pushIndex(safeCurrent);
    if (upcomingRandomIndices?.length) {
      for (const idx of upcomingRandomIndices) pushIndex(idx);
    }
    for (let offset = 0; offset < queue.length; offset++) {
      pushIndex((safeCurrent + offset) % queue.length);
    }
  }

  const limit = !isPlaying && allVideoIndices.length > maxCount
    ? Math.min(maxCount, IDLE_LARGE_QUEUE_PRELOAD_COUNT)
    : maxCount;

  const slots: NoteVideoPreloadSlot[] = [];
  const seenEntryIds = new Set<string>();
  for (const idx of orderedIndices) {
    if (slots.length >= limit) break;
    const entry = queue[idx];
    if (!entry?.noteVideo || !canLoad(idx) || entry.id === excludeEntryId || seenEntryIds.has(entry.id)) continue;
    seenEntryIds.add(entry.id);
    slots.push({
      key: noteVideoSlotKey(entry.id, entry.noteVideo),
      entryId: entry.id,
      video: entry.noteVideo,
    });
  }
  return slots;
}
