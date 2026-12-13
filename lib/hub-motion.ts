export type HubMotionTimingMode = "stretch" | "jump";
export type HubMotionIdleMode = "empty" | "loop";
export type HubDisplaySource = "photos" | "motion" | "off";

export interface HubMotionFrame {
  readonly timeMs: number;
  readonly uri: string;
}

export interface HubMotionBeatMarker {
  /** Start timestamp in ms within the extracted clip. */
  readonly startMs: number;
  /** Optional explicit end timestamp in ms. When omitted, auto-resolves to next beat's startMs or mirrors beat 1→2 span. */
  readonly endMs?: number;
}

export interface HubMotionSet {
  readonly beatCount: number;
  readonly sourceKind: "gif" | "video" | "url";
  readonly sourceLabel: string;
  readonly durationMs: number;
  readonly fps: number;
  /** Natural pixel dimensions of extracted frames (preserves original aspect for crop/pan). */
  readonly frameWidth?: number;
  readonly frameHeight?: number;
  /** Normalized pan offset in [-1, 1] inside the circular hub frame (0 = centered). */
  readonly cropOffsetX?: number;
  readonly cropOffsetY?: number;
  /** Zoom multiplier >= 1 (1 = cover fit, up to 3). */
  readonly cropZoom?: number;
  readonly frames: readonly HubMotionFrame[];
  /** Keyed by 0-based beat index ("0" .. String(beatCount - 1)). Omitted indices are unassigned (empty hub). */
  readonly markers: Readonly<Record<string, HubMotionBeatMarker>>;
  readonly timingMode: HubMotionTimingMode;
  readonly idleMode: HubMotionIdleMode;
  readonly idleStartMs?: number;
  readonly idleEndMs?: number;
  readonly updatedAt: number;
}

export type HubMotionSetMap = Readonly<Record<string, HubMotionSet>>;

export interface ResolvedBeatSegment {
  readonly startMs: number;
  readonly endMs: number;
}

export interface SampleHubMotionInput {
  readonly isPlaying: boolean;
  readonly beatIndex: number;
  /** Normalized progress within the current beat in [0, 1). */
  readonly beatProgress: number;
  /** Duration of one beat in ms (60000 / bpm). */
  readonly beatDurationMs: number;
  /** Elapsed time in ms since idle loop started (used only when !isPlaying). */
  readonly idleElapsedMs: number;
}

export const HUB_MOTION_MAX_DURATION_MS = 30_000;
export const HUB_MOTION_DEFAULT_FPS = 12;
export const HUB_MOTION_FRAME_SIZE = 240;

export const HUB_SIZE_RATIO_MIN = 0.4;
export const HUB_SIZE_RATIO_MAX = 1.0;
export const HUB_SIZE_RATIO_DEFAULT = 0.75;

export function clampHubSizeRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return HUB_SIZE_RATIO_DEFAULT;
  return Math.round(clamp(ratio, HUB_SIZE_RATIO_MIN, HUB_SIZE_RATIO_MAX) * 100) / 100;
}

/**
 * Computes the circular hub diameter from the dial's inner clear space inside the beat dots.
 * At ratio = 1.0 (100%), the hub stops `safetyGapPx` short of the inner edge of the beat dots,
 * guaranteeing it never invades or overlaps the dots at any screen size or beat count.
 */
export function computeHubDiameter(
  dotRadiusFromCenter: number,
  dotSize: number,
  ratio: number,
  safetyGapPx = 4,
): number {
  const innerClearRadius = Math.max(0, dotRadiusFromCenter - dotSize / 2 - safetyGapPx);
  const maxSafeDiameter = Math.max(40, Math.floor(innerClearRadius * 2));
  return Math.max(24, Math.round(maxSafeDiameter * clampHubSizeRatio(ratio)));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getReferenceBeatSpanMs(
  markers: Readonly<Record<string, HubMotionBeatMarker>>,
  totalDurationMs: number,
): number | null {
  const m0 = markers["0"];
  const m1 = markers["1"];
  if (m0 && m0.endMs !== undefined && m0.endMs > m0.startMs) {
    return m0.endMs - m0.startMs;
  }
  if (m0 && m1 && m1.startMs > m0.startMs) {
    return m1.startMs - m0.startMs;
  }
  // Fallback: first two assigned beats with increasing startMs
  const sorted = Object.entries(markers)
    .map(([k, v]) => ({ idx: Number(k), marker: v }))
    .filter((e) => Number.isInteger(e.idx) && e.idx >= 0)
    .sort((a, b) => a.idx - b.idx);
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i].marker;
    if (cur.endMs !== undefined && cur.endMs > cur.startMs) {
      return cur.endMs - cur.startMs;
    }
    const next = sorted[i + 1]?.marker;
    if (next && next.startMs > cur.startMs) {
      return next.startMs - cur.startMs;
    }
  }
  return totalDurationMs > 0 ? totalDurationMs : null;
}

/**
 * Resolves the active [startMs, endMs] media window for a 0-based beat index.
 * - Unassigned beat -> returns null (hub stays empty).
 * - Explicit endMs -> uses [startMs, endMs].
 * - Omitted endMs -> uses next assigned beat's startMs when later than startMs;
 *   for the last assigned beat, mirrors the beat 1→2 span (clamped to totalDurationMs).
 */
export function resolveBeatSegment(
  markers: Readonly<Record<string, HubMotionBeatMarker>>,
  beatIndex: number,
  totalDurationMs: number,
): ResolvedBeatSegment | null {
  const marker = markers[String(beatIndex)];
  if (!marker || totalDurationMs <= 0) return null;

  const startMs = clamp(marker.startMs, 0, totalDurationMs);
  if (marker.endMs !== undefined && marker.endMs > startMs) {
    return { startMs, endMs: clamp(marker.endMs, startMs, totalDurationMs) };
  }

  // Look for the next assigned beat after beatIndex
  const laterEntries = Object.entries(markers)
    .map(([k, v]) => ({ idx: Number(k), marker: v }))
    .filter((e) => Number.isInteger(e.idx) && e.idx > beatIndex)
    .sort((a, b) => a.idx - b.idx);
  const nextMarker = laterEntries[0]?.marker;
  if (nextMarker && nextMarker.startMs > startMs) {
    return { startMs, endMs: clamp(nextMarker.startMs, startMs, totalDurationMs) };
  }

  // Last assigned beat (or non-monotonic next): mirror beat 1→2 duration
  const refSpan = getReferenceBeatSpanMs(markers, totalDurationMs);
  const endMs = refSpan ? Math.min(totalDurationMs, startMs + refSpan) : totalDurationMs;
  return { startMs, endMs: Math.max(startMs, endMs) };
}

/** Binary-searches sorted frames for the frame at or immediately preceding timeMs. */
export function findFrameAtTime(
  frames: readonly HubMotionFrame[],
  timeMs: number,
): HubMotionFrame | null {
  if (frames.length === 0) return null;
  if (timeMs <= frames[0].timeMs) return frames[0];
  const last = frames[frames.length - 1];
  if (timeMs >= last.timeMs) return last;

  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].timeMs <= timeMs) lo = mid;
    else hi = mid - 1;
  }
  return frames[lo];
}

/**
 * Selects the exact frame to display in the circular center hub at this instant.
 * Returns null when the hub should remain empty (unassigned beat or empty idle mode).
 */
export function sampleHubMotionFrame(
  set: HubMotionSet | null | undefined,
  input: SampleHubMotionInput,
): HubMotionFrame | null {
  if (!set || set.frames.length === 0 || set.durationMs <= 0) return null;

  if (!input.isPlaying) {
    if (set.idleMode === "empty") return null;
    const start = clamp(set.idleStartMs ?? 0, 0, set.durationMs);
    const end = clamp(set.idleEndMs ?? set.durationMs, start, set.durationMs);
    const span = end - start;
    const targetMs = span <= 1 ? start : start + (Math.max(0, input.idleElapsedMs) % span);
    return findFrameAtTime(set.frames, targetMs);
  }

  const seg = resolveBeatSegment(set.markers, input.beatIndex, set.durationMs);
  if (!seg) return null;

  const progress = clamp(input.beatProgress, 0, 1);
  let targetMs: number;
  if (set.timingMode === "stretch") {
    targetMs = seg.startMs + progress * (seg.endMs - seg.startMs);
  } else {
    const elapsedInBeatMs = progress * Math.max(1, input.beatDurationMs);
    targetMs = Math.min(seg.endMs, seg.startMs + elapsedInBeatMs);
  }
  return findFrameAtTime(set.frames, targetMs);
}

export function isUnsupportedStreamingVideoUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  return (
    lower.includes("youtube.com") ||
    lower.includes("youtu.be") ||
    lower.includes("vimeo.com") ||
    lower.includes("tiktok.com")
  );
}

export function formatMsShort(ms: number): string {
  const clamped = Math.max(0, ms);
  const sec = clamped / 1000;
  return `${sec.toFixed(2)}s`;
}

/** Picks up to `count` evenly distributed representative frames for a filmstrip timeline. */
export function sampleFilmstripFrames(
  frames: readonly HubMotionFrame[],
  count = 8,
): HubMotionFrame[] {
  if (frames.length === 0 || count <= 0) return [];
  if (frames.length <= count) return [...frames];
  if (count === 1) return [frames[0]];
  const out: HubMotionFrame[] = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.round((i * (frames.length - 1)) / (count - 1));
    out.push(frames[idx]);
  }
  return out;
}

/** Converts a horizontal touch/pointer X offset on a timeline track into a clamped timestamp in ms. */
export function computeTimelineTimeFromX(
  x: number,
  trackWidth: number,
  durationMs: number,
): number {
  if (trackWidth <= 0 || durationMs <= 0) return 0;
  const ratio = clamp(x / trackWidth, 0, 1);
  return Math.round(ratio * durationMs);
}

export type TimelineDragTarget = "start" | "end" | "scrub";

/** Builds evenly distributed explicit [startMs, endMs] markers across [0, durationMs] for 1..beatCount. */
export function buildEvenBeatMarkers(
  beatCount: number,
  durationMs: number,
): Record<string, HubMotionBeatMarker> {
  const count = Math.max(1, Math.floor(beatCount));
  const dur = Math.max(1, Math.round(durationMs));
  const out: Record<string, HubMotionBeatMarker> = {};
  for (let i = 0; i < count; i++) {
    const startMs = Math.round((i * dur) / count);
    const endMs = Math.max(startMs + 1, Math.round(((i + 1) * dur) / count));
    out[String(i)] = { startMs, endMs: Math.min(dur, endMs) };
  }
  return out;
}

export interface TimelineSlotHit {
  readonly kind: "start" | "end" | "select" | "scrub";
  readonly slotId?: string;
}

/**
 * Hit-tests a press at `x` on the timeline:
 * 1. Active slot's start/end handles win first.
 * 2. Tapping inside another beat slot's range selects that slot.
 * 3. Otherwise scrubs the playhead.
 */
export function hitTestTimelineSlots(
  x: number,
  trackWidth: number,
  durationMs: number,
  activeSegment: ResolvedBeatSegment | null,
  activeSlotId: string | null,
  slots: readonly { readonly id: string; readonly segment: ResolvedBeatSegment }[],
  handleHitRadiusPx = 18,
): TimelineSlotHit {
  if (trackWidth <= 0 || durationMs <= 0) return { kind: "scrub" };
  const handleHit = hitTestTimelineControl(
    x,
    trackWidth,
    durationMs,
    activeSegment,
    handleHitRadiusPx,
  );
  if (handleHit === "start" || handleHit === "end") {
    return { kind: handleHit, slotId: activeSlotId ?? undefined };
  }
  const timeMs = computeTimelineTimeFromX(x, trackWidth, durationMs);
  // Prefer non-idle beat slices over full-width idle slice when overlapping
  const candidates = slots.filter(
    (s) => s.id !== activeSlotId && timeMs >= s.segment.startMs && timeMs <= s.segment.endMs,
  );
  const beatCandidate = candidates.find((s) => s.id !== "idle");
  if (beatCandidate) {
    return { kind: "select", slotId: beatCandidate.id };
  }
  return { kind: "scrub" };
}

/** Determines whether a press at `x` targets the active segment's start handle, end handle, or playhead scrub. */
export function hitTestTimelineControl(
  x: number,
  trackWidth: number,
  durationMs: number,
  activeSegment: ResolvedBeatSegment | null,
  handleHitRadiusPx = 18,
): TimelineDragTarget {
  if (!activeSegment || trackWidth <= 0 || durationMs <= 0) return "scrub";
  const startX = (clamp(activeSegment.startMs, 0, durationMs) / durationMs) * trackWidth;
  const endX = (clamp(activeSegment.endMs, 0, durationMs) / durationMs) * trackWidth;
  const distStart = Math.abs(x - startX);
  const distEnd = Math.abs(x - endX);
  const hitsStart = distStart <= handleHitRadiusPx;
  const hitsEnd = distEnd <= handleHitRadiusPx;
  if (hitsStart && hitsEnd) {
    return distStart <= distEnd ? "start" : "end";
  }
  if (hitsStart) return "start";
  if (hitsEnd) return "end";
  return "scrub";
}

/**
 * Computes a clean [startMs, endMs] placement when the user taps an unassigned beat chip to add it to the timeline.
 * Chains right after the previous beat's end when available, otherwise places at playheadMs.
 */
export function computeNewBeatPlacement(
  markers: Readonly<Record<string, HubMotionBeatMarker>>,
  beatIdx: number,
  beatCount: number,
  durationMs: number,
  playheadMs: number,
): ResolvedBeatSegment {
  const dur = Math.max(100, Math.round(durationMs));
  const defaultSpan = Math.max(100, Math.round(dur / Math.max(1, beatCount)));
  const prevSeg = beatIdx > 0 ? resolveBeatSegment(markers, beatIdx - 1, dur) : null;
  let startMs =
    prevSeg && prevSeg.endMs < dur - 50
      ? prevSeg.endMs
      : clamp(Math.round(playheadMs), 0, Math.max(0, dur - 50));
  let endMs = Math.min(dur, startMs + defaultSpan);
  if (endMs - startMs < 50) {
    startMs = Math.max(0, dur - defaultSpan);
    endMs = dur;
  }
  return { startMs, endMs };
}

export interface HubMotionImageLayout {
  readonly width: number;
  readonly height: number;
  readonly translateX: number;
  readonly translateY: number;
  readonly maxPanX: number;
  readonly maxPanY: number;
}

/**
 * Computes cover-fit image dimensions and clamped pan translation for a square circular hub container.
 * Guarantees no empty edges are exposed regardless of aspect ratio or zoom level.
 */
export function computeHubMotionImageLayout(
  containerSize: number,
  frameWidth: number | undefined,
  frameHeight: number | undefined,
  cropZoom: number | undefined,
  cropOffsetX: number | undefined,
  cropOffsetY: number | undefined,
): HubMotionImageLayout {
  const box = Math.max(1, containerSize);
  const fw = Math.max(1, frameWidth ?? box);
  const fh = Math.max(1, frameHeight ?? box);
  const zoom = clamp(cropZoom ?? 1, 1, 3);
  const coverScale = Math.max(box / fw, box / fh) * zoom;
  const width = fw * coverScale;
  const height = fh * coverScale;
  const maxPanX = Math.max(0, (width - box) / 2);
  const maxPanY = Math.max(0, (height - box) / 2);
  const translateX = clamp(cropOffsetX ?? 0, -1, 1) * maxPanX;
  const translateY = clamp(cropOffsetY ?? 0, -1, 1) * maxPanY;
  return { width, height, translateX, translateY, maxPanX, maxPanY };
}
