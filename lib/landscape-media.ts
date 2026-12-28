import {
  isNoteAudioSource,
  readNoteVideo,
  type NoteVideoAttachment,
  type NoteVideoSource,
} from "./note-video";

export const LANDSCAPE_MEDIA_KEY = "metronome_landscape_media_v1";

export type LandscapeMedia =
  | { kind: "photo"; imageUri: string }
  | { kind: "media"; attachment: NoteVideoAttachment }
  /** Legacy persisted shape kept in the union for safe migration & test compatibility. */
  | { kind: "video"; source: NoteVideoSource };

export function getLandscapeMediaAttachment(
  media: LandscapeMedia | null | undefined,
): NoteVideoAttachment | null {
  if (!media || media.kind === "photo") return null;
  if (media.kind === "media") return media.attachment;
  return {
    source: media.source,
    startSeconds: 0,
    firstBeatSeconds: 0,
    countInMeasures: 0,
    offsetMs: 0,
  };
}

export function isLandscapePlayableMedia(
  media: LandscapeMedia | null | undefined,
): boolean {
  return !!media && media.kind !== "photo";
}

export function isLandscapeAudioMedia(
  media: LandscapeMedia | null | undefined,
): boolean {
  const attachment = getLandscapeMediaAttachment(media);
  return !!attachment && isNoteAudioSource(attachment.source);
}

/** Media with a picture to show: a video file or a YouTube link, not an audio file. */
export function isLandscapeVideoMedia(media: LandscapeMedia | null | undefined): boolean {
  return isLandscapePlayableMedia(media) && !isLandscapeAudioMedia(media);
}

/**
 * Computes the media seek target (seconds) and optional delay (ms) when the
 * metronome starts alongside Beat-mode attached media.
 *
 * - Practice starts at `startSeconds` (or `firstBeatSeconds` when startSeconds is 0
 *   and firstBeatSeconds is set).
 * - Positive `offsetMs` shifts the media slightly earlier relative to the click;
 *   negative `offsetMs` delays media start relative to the click.
 */
export function computeBeatMediaSyncStart(attachment: NoteVideoAttachment): {
  seekSeconds: number;
  mediaDelayMs: number;
} {
  const anchorSeconds = Math.max(0, attachment.startSeconds || 0);
  const firstBeatSeconds = Math.max(0, attachment.firstBeatSeconds || 0);
  const baseSeconds = anchorSeconds > 0 ? anchorSeconds : firstBeatSeconds;
  const offsetSec = (attachment.offsetMs || 0) / 1000;
  if (offsetSec >= 0) {
    return {
      seekSeconds: Math.max(0, baseSeconds + offsetSec),
      mediaDelayMs: 0,
    };
  }
  const shifted = baseSeconds + offsetSec;
  if (shifted >= 0) {
    return { seekSeconds: shifted, mediaDelayMs: 0 };
  }
  return {
    seekSeconds: 0,
    mediaDelayMs: Math.round(Math.abs(shifted) * 1000),
  };
}

/** null is an explicit empty selection; undefined is invalid data. */
export function readLandscapeMedia(
  value: unknown,
  allowFile = true,
): LandscapeMedia | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object") return;
  const media = value as Record<string, unknown>;
  if (
    media.kind === "photo" &&
    typeof media.imageUri === "string" &&
    /^(?:file:|data:image\/|blob:|asset:)/.test(media.imageUri)
  ) {
    return { kind: "photo", imageUri: media.imageUri };
  }
  if (media.kind === "media" && media.attachment) {
    const parsed = readNoteVideo(media.attachment, allowFile);
    if (parsed) {
      return {
        kind: "media",
        attachment: { ...parsed, countInMeasures: 0 },
      };
    }
    return;
  }
  if (media.kind === "video") {
    const parsed = readNoteVideo(
      {
        source: media.source as NoteVideoSource,
        startSeconds: 0,
        firstBeatSeconds: 0,
        countInMeasures: 0,
        offsetMs: 0,
      },
      allowFile,
    );
    if (parsed && !isNoteAudioSource(parsed.source)) {
      return {
        kind: "media",
        attachment: { ...parsed, countInMeasures: 0 },
      };
    }
  }
}
