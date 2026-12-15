import { isSetupDraftFileToken } from "./setup-draft-files";
import { validateExtractedSamples, type ExtractedSample } from "./extracted-sample-types";
import { validateEffectChain, type ExtractionEffects } from "./sample-extraction-pure";

export interface ExtractionClip {
  id: string; token: string; start: number; end: number; duration: number;
  name: string; effects: ExtractionEffects; previous?: ExtractedSample; previousId?: string;
  originId?: string; originalStart?: number; originalEnd?: number;
}
export interface ExtractionBatchDraft { version: 2; clips: ExtractionClip[]; files: string[]; step: number }
export function parseExtractionBatchDraft(value: unknown): ExtractionBatchDraft {
  if (!value || typeof value !== "object") throw new Error("Invalid extraction draft");
  const input = value as Record<string, unknown>;
  if (input.version !== 2) {
    if (input.token === null && Array.isArray(input.files) && input.files.every(isSetupDraftFileToken)) {
      return parseExtractionBatchDraft({ version: 2, clips: [], files: input.files, step: 0 });
    }
    if (isSetupDraftFileToken(input.token) && Array.isArray(input.files)) {
      return parseExtractionBatchDraft({ version: 2, files: input.files, step: 2, clips: [{
        id: "legacy", token: input.token, duration: 120, start: input.start, end: input.end,
        name: input.name, effects: input.effects, previousId: input.previousId || undefined,
      }] });
    }
    throw new Error("Invalid extraction draft");
  }
  if (!Array.isArray(input.files) || input.files.length > 128 || !input.files.every(isSetupDraftFileToken)
    || !Array.isArray(input.clips) || input.clips.length > 32 || !Number.isInteger(input.step)
    || (input.step as number) < 0 || (input.step as number) > 3) throw new Error("Invalid extraction draft");
  const ids = new Set<string>();
  const files = input.files;
  const clips = input.clips.map((clip: ExtractionClip) => {
    if (!clip || typeof clip.id !== "string" || !/^[a-z0-9-]{1,100}$/.test(clip.id) || ids.has(clip.id)
      || !isSetupDraftFileToken(clip.token) || !files.includes(clip.token)
      || ![clip.start, clip.end, clip.duration].every(Number.isFinite)
      || clip.start < 0 || clip.end <= clip.start || clip.end > clip.duration + 1 / 44100
      || clip.duration <= 0 || clip.duration > 120.001
      || typeof clip.name !== "string" || clip.name.length > 80
      || !clip.effects || !["trimSilence", "fade", "normalize"].every(key => typeof (clip.effects as unknown as Record<string, unknown>)[key] === "boolean")
      || (clip.effects.band !== undefined && !["off", "low", "mid", "high"].includes(clip.effects.band))
      || (clip.previousId !== undefined && (typeof clip.previousId !== "string" || !/^[a-z0-9-]{1,100}$/.test(clip.previousId)))
      || (clip.originId !== undefined && (typeof clip.originId !== "string" || clip.originId.length > 100))
      || (clip.originalStart !== undefined && (!Number.isFinite(clip.originalStart) || clip.originalStart < 0))
      || (clip.originalEnd !== undefined && (!Number.isFinite(clip.originalEnd) || clip.originalEnd <= (clip.originalStart ?? 0)))) throw new Error("Invalid extraction clip");
    const validatedChain = clip.effects.chain !== undefined ? validateEffectChain(clip.effects.chain) : undefined;
    if (clip.previous) validateExtractedSamples([clip.previous]);
    ids.add(clip.id);
    return {
      ...clip,
      effects: {
        ...clip.effects,
        ...(validatedChain !== undefined ? { chain: validatedChain } : {}),
      },
    };
  });
  return { version: 2, clips, files: [...input.files], step: input.step as number };
}
