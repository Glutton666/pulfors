import { REPLAY_MAX_SEC } from "./practice-camera-types";

/** 4-byte EBML element ID for a WebM/Matroska Cluster (`0x1F 0x43 0xB6 0x75`). */
const WEBM_CLUSTER_ID = [0x1f, 0x43, 0xb6, 0x75] as const;

/**
 * Finds the byte offset of the first WebM Cluster element ID (`1F 43 B6 75`)
 * in `bytes` starting from `fromOffset`, or `-1` if not found.
 */
export function findWebmClusterOffset(
  bytes: Uint8Array,
  fromOffset = 0,
): number {
  const limit = bytes.length - 4;
  for (let i = Math.max(0, fromOffset); i <= limit; i += 1) {
    if (
      bytes[i] === WEBM_CLUSTER_ID[0] &&
      bytes[i + 1] === WEBM_CLUSTER_ID[1] &&
      bytes[i + 2] === WEBM_CLUSTER_ID[2] &&
      bytes[i + 3] === WEBM_CLUSTER_ID[3]
    ) {
      return i;
    }
  }
  return -1;
}

/**
 * Extracts strictly the WebM initialization segment (EBML + Segment + Info + Tracks)
 * occurring BEFORE the first Cluster element. Contains ZERO video/audio frames.
 */
export function extractWebmInitSegment(bytes: Uint8Array): Uint8Array | null {
  const clusterOffset = findWebmClusterOffset(bytes, 0);
  if (clusterOffset <= 0) return null;
  return bytes.slice(0, clusterOffset);
}

/**
 * Extracts the cluster-aligned payload from a WebM chunk starting at its first
 * Cluster ID, stripping any preceding initialization header (for chunk 0) or
 * trailing fragment before a cluster boundary.
 */
export function extractWebmClusterPayload(bytes: Uint8Array): Uint8Array | null {
  const clusterOffset = findWebmClusterOffset(bytes, 0);
  if (clusterOffset < 0) return null;
  return clusterOffset === 0 ? bytes : bytes.slice(clusterOffset);
}

export interface TimedMediaChunk {
  blob: Blob;
  bytes: Uint8Array | null;
  hasClusterStart: boolean;
  startedAtMs: number;
  endedAtMs: number;
  byteSize: number;
}

export interface FrozenReplaySnapshot {
  mimeType: string;
  /** Pure EBML initialization header bytes (zero video frames) when WebM. */
  initSegmentBytes: Uint8Array | null;
  /** First chunk fallback for non-WebM containers without EBML cluster parsing. */
  firstChunkFallback: Blob | null;
  chunks: TimedMediaChunk[];
  fixedEndMs: number;
  availableSec: number;
}

export interface ReplayClipResult {
  blob: Blob | null;
  windowStartMs: number;
  windowEndMs: number;
  /** Exact offset (seconds) inside `blob` where the requested replay window begins. */
  trimStartSec: number;
  /** Exact offset (seconds) inside `blob` where the requested replay window ends. */
  trimEndSec: number;
  /** Whether the returned blob was cluster-trimmed using a pure EBML init segment. */
  clusterTrimmed: boolean;
  byteSize: number;
}

/**
 * Continuous compressed chunk ring buffer.
 *
 * Keeps a single continuous MediaRecorder stream's pure EBML initialization segment
 * (stripped of opening video frames) plus rolling compressed chunks covering up to
 * `maxDurationMs` (default 60s + 4s margin). Never stops/restarts the recorder.
 */
export class CompressedChunkRingBuffer {
  private initSegmentBytes: Uint8Array | null = null;
  private firstChunkFallback: Blob | null = null;
  private chunks: TimedMediaChunk[] = [];
  private mimeType: string;
  private readonly maxDurationMs: number;
  private readonly maxBytes: number;
  private totalBytes = 0;

  constructor(options?: {
    mimeType?: string;
    maxDurationMs?: number;
    maxBytes?: number;
  }) {
    this.mimeType = options?.mimeType ?? "video/webm";
    this.maxDurationMs = options?.maxDurationMs ?? (REPLAY_MAX_SEC + 4) * 1000;
    // 720p @ 4Mbps * 64s ~= 32MB compressed video; cap at 48MB for safety margin.
    this.maxBytes = options?.maxBytes ?? 48 * 1024 * 1024;
  }

  setMimeType(mimeType: string): void {
    if (mimeType) this.mimeType = mimeType;
  }

  /**
   * Synchronous push with optional pre-decoded `bytes`. When `bytes` is omitted,
   * the buffer asynchronously reads `blob.arrayBuffer()` to extract the WebM init
   * segment and detect cluster boundaries without blocking the recorder callback.
   */
  pushChunk(
    blob: Blob,
    startedAtMs: number,
    endedAtMs: number,
    bytes?: Uint8Array | null,
  ): void {
    if (!blob || blob.size === 0) return;
    const isFirst = this.firstChunkFallback === null;
    if (isFirst) {
      this.firstChunkFallback = blob;
    }

    const entry: TimedMediaChunk = {
      blob,
      bytes: bytes ?? null,
      hasClusterStart: bytes ? findWebmClusterOffset(bytes, 0) >= 0 : false,
      startedAtMs,
      endedAtMs: Math.max(startedAtMs, endedAtMs),
      byteSize: blob.size,
    };

    if (bytes && isFirst && this.initSegmentBytes === null) {
      this.initSegmentBytes = extractWebmInitSegment(bytes);
    }

    this.chunks.push(entry);
    this.totalBytes += entry.byteSize;
    this.evictOld(entry.endedAtMs);

    if (!bytes && typeof blob.arrayBuffer === "function") {
      void blob
        .arrayBuffer()
        .then((ab) => {
          const arr = new Uint8Array(ab);
          entry.bytes = arr;
          entry.hasClusterStart = findWebmClusterOffset(arr, 0) >= 0;
          if (isFirst && this.initSegmentBytes === null) {
            this.initSegmentBytes = extractWebmInitSegment(arr);
          }
        })
        .catch(() => {
          /* ignore */
        });
    }
  }

  private evictOld(nowMs: number): void {
    const cutoff = nowMs - this.maxDurationMs;
    while (
      this.chunks.length > 1 &&
      (this.chunks[0].endedAtMs < cutoff || this.totalBytes > this.maxBytes)
    ) {
      const removed = this.chunks.shift();
      if (removed) this.totalBytes = Math.max(0, this.totalBytes - removed.byteSize);
    }
  }

  getAvailableSeconds(nowMs?: number): number {
    if (this.chunks.length === 0) return 0;
    const firstStart = this.chunks[0].startedAtMs;
    const lastEnd = nowMs ?? this.chunks[this.chunks.length - 1].endedAtMs;
    return Math.max(0, Math.min(REPLAY_MAX_SEC, (lastEnd - firstStart) / 1000));
  }

  getStats(): { chunkCount: number; totalBytes: number; availableSec: number } {
    return {
      chunkCount: this.chunks.length,
      totalBytes: this.totalBytes,
      availableSec: this.getAvailableSeconds(),
    };
  }

  /**
   * Detaches an immutable snapshot locked at `fixedEndMs` so ongoing or stopped
   * live capture cannot overwrite or discard the user's replay range.
   */
  freezeSnapshot(fixedEndMs: number): FrozenReplaySnapshot {
    const eligible = this.chunks
      .filter((c) => c.startedAtMs <= fixedEndMs)
      .map((c) => ({ ...c }));
    const availableSec =
      eligible.length > 0
        ? Math.max(
            1,
            Math.min(
              REPLAY_MAX_SEC,
              (fixedEndMs - eligible[0].startedAtMs) / 1000,
            ),
          )
        : 0;
    return {
      mimeType: this.mimeType,
      initSegmentBytes: this.initSegmentBytes
        ? this.initSegmentBytes.slice()
        : null,
      firstChunkFallback: this.firstChunkFallback,
      chunks: eligible,
      fixedEndMs,
      availableSec,
    };
  }

  clear(): void {
    this.initSegmentBytes = null;
    this.firstChunkFallback = null;
    this.chunks = [];
    this.totalBytes = 0;
  }
}

/**
 * Builds a decodable replay clip from a frozen snapshot covering
 * `[fixedEndMs - startOffsetSec * 1000, fixedEndMs]`.
 *
 * - For WebM streams with an extracted pure EBML init segment (`initSegmentBytes`),
 *   starts at the nearest WebM Cluster boundary at or before `windowStartMs` so
 *   opening footage from chunk 0 is NEVER prepended and every selected range begins
 *   on a decodable Cluster boundary.
 * - Also returns exact `[trimStartSec, trimEndSec]` within the resulting blob so
 *   both the replay `<video>` looper and gallery exporter honor the exact selected
 *   range without extra leading/trailing footage.
 */
export function buildReplayClipFromSnapshot(
  snapshot: FrozenReplaySnapshot,
  startOffsetSec: number,
): ReplayClipResult {
  const clampedSec = Math.max(1, Math.min(REPLAY_MAX_SEC, startOffsetSec));
  const windowEndMs = snapshot.fixedEndMs;
  const windowStartMs = windowEndMs - clampedSec * 1000;

  const eligible = snapshot.chunks.filter((c) => c.startedAtMs <= windowEndMs);
  if (eligible.length === 0) {
    return {
      blob: null,
      windowStartMs,
      windowEndMs,
      trimStartSec: 0,
      trimEndSec: 0,
      clusterTrimmed: false,
      byteSize: 0,
    };
  }

  const firstOverlapIdx = eligible.findIndex((c) => c.endedAtMs > windowStartMs);
  const startIdx = firstOverlapIdx >= 0 ? firstOverlapIdx : 0;

  // WebM Cluster-aware assembly using pure EBML init segment (no opening frames)
  if (snapshot.initSegmentBytes && snapshot.initSegmentBytes.byteLength > 0) {
    // Walk backwards from startIdx to the nearest chunk carrying a WebM Cluster ID
    let clusterStartIdx = startIdx;
    while (clusterStartIdx > 0 && !eligible[clusterStartIdx].hasClusterStart) {
      clusterStartIdx -= 1;
    }

    if (eligible[clusterStartIdx].hasClusterStart && eligible[clusterStartIdx].bytes) {
      const parts: BlobPart[] = [snapshot.initSegmentBytes as unknown as BlobPart];
      const firstPayload = extractWebmClusterPayload(eligible[clusterStartIdx].bytes!);
      if (firstPayload) {
        parts.push(firstPayload as unknown as BlobPart);
      }
      for (let i = clusterStartIdx + 1; i < eligible.length; i += 1) {
        const chunk = eligible[i];
        parts.push(chunk.bytes ? (chunk.bytes as unknown as BlobPart) : chunk.blob);
      }
      const blob = new Blob(parts, { type: snapshot.mimeType || "video/webm" });
      const clipOriginMs = eligible[clusterStartIdx].startedAtMs;
      const trimStartSec = Math.max(0, (windowStartMs - clipOriginMs) / 1000);
      const trimEndSec = Math.max(
        trimStartSec + 0.5,
        (windowEndMs - clipOriginMs) / 1000,
      );
      return {
        blob,
        windowStartMs,
        windowEndMs,
        trimStartSec,
        trimEndSec,
        clusterTrimmed: true,
        byteSize: blob.size,
      };
    }
  }

  // Fallback for non-WebM containers or single-cluster recordings:
  // keep the contiguous stream from its decodable start and expose exact trim bounds.
  const parts: BlobPart[] = [];
  if (
    snapshot.firstChunkFallback &&
    eligible[0].blob !== snapshot.firstChunkFallback
  ) {
    parts.push(snapshot.firstChunkFallback);
  }
  for (const chunk of eligible) {
    parts.push(chunk.blob);
  }
  const blob = new Blob(parts, { type: snapshot.mimeType || "video/webm" });
  const clipOriginMs = eligible[0].startedAtMs;
  const trimStartSec = Math.max(0, (windowStartMs - clipOriginMs) / 1000);
  const trimEndSec = Math.max(
    trimStartSec + 0.5,
    (windowEndMs - clipOriginMs) / 1000,
  );
  return {
    blob,
    windowStartMs,
    windowEndMs,
    trimStartSec,
    trimEndSec,
    clusterTrimmed: false,
    byteSize: blob.size,
  };
}
