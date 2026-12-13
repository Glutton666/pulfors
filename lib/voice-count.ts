import type { BeatType } from "./metronome-engine";

export type VoiceCountLanguage = "off" | "ko" | "en";
export type VoiceCountOutput =
  | "mixed"
  | "mixed-beats"
  | "beat-mixed"
  | "beat-mixed-beats"
  | "voice-only"
  | "voice-only-beats";
export type VoiceCountClickMode = "all" | "beats" | "none";
export type VoiceCountScope = "all" | "beats";
export type VoiceCountSpeaker = "male" | "female";

const VALID_VOICE_COUNT_OUTPUTS: ReadonlySet<string> = new Set<VoiceCountOutput>([
  "mixed",
  "mixed-beats",
  "beat-mixed",
  "beat-mixed-beats",
  "voice-only",
  "voice-only-beats",
]);

export function sanitizeVoiceCountOutput(value: unknown): VoiceCountOutput {
  return typeof value === "string" && VALID_VOICE_COUNT_OUTPUTS.has(value)
    ? (value as VoiceCountOutput)
    : "mixed";
}

export function parseVoiceCountOutput(output: VoiceCountOutput = "mixed"): {
  clickMode: VoiceCountClickMode;
  voiceScope: VoiceCountScope;
} {
  const safe = sanitizeVoiceCountOutput(output);
  const voiceScope: VoiceCountScope = safe.endsWith("-beats") ? "beats" : "all";
  const clickMode: VoiceCountClickMode = safe.startsWith("voice-only")
    ? "none"
    : safe.startsWith("beat-mixed")
      ? "beats"
      : "all";
  return { clickMode, voiceScope };
}

export function composeVoiceCountOutput(
  clickMode: VoiceCountClickMode,
  voiceScope: VoiceCountScope,
): VoiceCountOutput {
  const base = clickMode === "none" ? "voice-only" : clickMode === "beats" ? "beat-mixed" : "mixed";
  return voiceScope === "beats" ? (`${base}-beats` as VoiceCountOutput) : base;
}

export function sanitizeVoiceCountSpeaker(value: unknown): VoiceCountSpeaker {
  return value === "male" ? value : "female";
}

/** Off always restores all clicks, even if the remembered output is voice-only or beat-mixed. */
export function shouldPlayCountClicks(
  language: VoiceCountLanguage = "off",
  output: VoiceCountOutput = "mixed",
  subBeat = 0,
): boolean {
  if (language === "off") return true;
  const { clickMode } = parseVoiceCountOutput(output);
  if (clickMode === "none") return false;
  if (clickMode === "beats") return subBeat === 0;
  return true;
}
export const KOREAN_COUNT_WORDS = ["공", "일", "둘", "삼", "넷", "오", "육", "칠", "팔", "구"] as const;
export const ENGLISH_COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"] as const;
export function sanitizeVoiceCountLanguage(value: unknown): VoiceCountLanguage {
  return value === "ko" || value === "en" ? value : "off";
}
export function resolveLabGatedVoiceCountLanguage(
  labUnlocked: boolean,
  configuredLanguage: VoiceCountLanguage,
): VoiceCountLanguage {
  return labUnlocked ? configuredLanguage : "off";
}
export interface VoiceCountSlot {
  readonly time: number;
  readonly beat: number;
  readonly subBeat: number;
  readonly type: BeatType;
  readonly layerIndex?: number;
}
export interface VoiceCountEvent {
  readonly time: number;
  readonly number: number;
  readonly clip: number;
  readonly role: "strong" | "high" | "low";
}
/** Number identity comes from immutable slot position, never audible-event count. */
export function voiceCountEvent(
  slot: VoiceCountSlot,
  language: VoiceCountLanguage,
  output: VoiceCountOutput = "mixed",
): Readonly<VoiceCountEvent> | null {
  if (language === "off" || slot.type === "mute" || (slot.layerIndex ?? 0) > 0) return null;
  if (slot.subBeat > 0 && parseVoiceCountOutput(output).voiceScope === "beats") return null;
  const number = slot.subBeat === 0 ? slot.beat + 1 : slot.subBeat + 1;
  if (!Number.isInteger(number) || number < 1) {
    throw new Error(`Unsupported ${language} count position: ${number}`);
  }
  return Object.freeze({
    time: slot.time, number, clip: number % 10,
    role: slot.type === "strong" ? "strong" : slot.type === "accent" ? "high" : "low",
  });
}

/** Speech emphasis is separate from number identity, with unchanged onset. */
export function emphasizeCountPCM(source: Float32Array, role: VoiceCountEvent["role"]): Float32Array {
  const gain = role === "strong" ? 0.22 : role === "high" ? 0.17 : 0.115;
  const brightness = role === "strong" ? 0.16 : role === "high" ? 0.08 : 0;
  const out = new Float32Array(source.length);
  let previous = 0;
  for (let i = 0; i < source.length; i++) {
    const value = source[i];
    out[i] = gain * (value + brightness * (value - previous));
    previous = value;
  }
  return out;
}
