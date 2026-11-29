import type { ExtractionEffects } from "./sample-extraction-pure";

export const EXTRACTED_SAMPLES_KEY = "metronome_extracted_samples_v1";
export interface ExtractedSample {
  id: string;
  revision: string;
  name: string;
  sourceUri: string;
  sampleUri: string;
  sourceDuration: number;
  start: number;
  end: number;
  duration: number;
  effects: ExtractionEffects;
}
function localWav(uri: unknown): uri is string {
  return typeof uri === "string" && uri.length < 32 * 1024 * 1024
    && (/^file:\/\/[^#]+\.wav$/.test(uri) || /^data:audio\/(?:wav|x-wav);base64,[A-Za-z0-9+/=\r\n]+$/.test(uri));
}
export function validateExtractedSamples(value: unknown): ExtractedSample[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error("Invalid extracted samples");
  const ids = new Set<string>();
  return value.map((item: ExtractedSample) => {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !/^[a-z0-9-]{1,100}$/.test(item.id)
      || ids.has(item.id) || typeof item.revision !== "string"
      || typeof item.name !== "string" || !item.name.trim() || item.name.length > 80
      || !localWav(item.sourceUri) || !localWav(item.sampleUri)
      || ![item.start, item.end, item.sourceDuration, item.duration].every(Number.isFinite)
      || item.start < 0 || item.end <= item.start || item.sourceDuration > 120.001
      || item.end > item.sourceDuration + 1 / 44100 || item.duration <= 0 || item.duration > item.end - item.start + 1 / 44100
      || !item.effects || !["trimSilence", "fade", "normalize"].every(key =>
        typeof (item.effects as unknown as Record<string, unknown>)[key] === "boolean")) {
      throw new Error("Invalid extracted sample");
    }
    ids.add(item.id);
    return {
      id: item.id, revision: item.revision, name: item.name,
      sourceUri: item.sourceUri, sampleUri: item.sampleUri,
      sourceDuration: item.sourceDuration, start: item.start, end: item.end, duration: item.duration,
      effects: { trimSilence: item.effects.trimSilence, fade: item.effects.fade, normalize: item.effects.normalize },
    };
  });
}
