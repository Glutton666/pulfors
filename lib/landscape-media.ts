import { isNoteAudioSource, readNoteVideo, type NoteVideoSource } from "./note-video";

export const LANDSCAPE_MEDIA_KEY = "metronome_landscape_media_v1";
export type LandscapeMedia =
  | { kind: "photo"; imageUri: string }
  | { kind: "video"; source: NoteVideoSource };

/** null is an explicit empty selection; undefined is invalid data. */
export function readLandscapeMedia(value: unknown, allowFile = true): LandscapeMedia | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object") return;
  const media = value as LandscapeMedia;
  if (media.kind === "photo" && typeof media.imageUri === "string" &&
    /^(?:file:|data:image\/|blob:|asset:)/.test(media.imageUri))
    return { kind: "photo", imageUri: media.imageUri };
  if (media.kind === "video") {
    const video = readNoteVideo({ source: media.source, startSeconds: 0, firstBeatSeconds: 0, countInMeasures: 0, offsetMs: 0 }, allowFile);
    if (video && !isNoteAudioSource(video.source)) return { kind: "video", source: video.source };
  }
}
