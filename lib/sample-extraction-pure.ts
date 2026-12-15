import { calculateOnsetStrength } from "./audio-analysis-pure";
import {
  applyEffectChain,
  validateEffectChain,
  MAX_EXTRACTION_TAIL_SECONDS,
  type ExtractionEffectNode,
} from "./sample-extraction-effects";

export {
  MAX_EXTRACTION_TAIL_SECONDS,
  MAX_EFFECT_CHAIN_LENGTH,
  EFFECT_CATALOG,
  createEffectNode,
  validateEffectChain,
  applyEffectNode,
  applyEffectChain,
  measureCompressorGainReductionDb,
  measureLimiterGainReductionDb,
  type ExtractionEffectNode,
  type ExtractionEffectType,
  type ExtractionEffectCategory,
  type FadeCurveType,
  type SaturationMode,
  type PitchShiftMode,
  type ModulationMode,
  type AutoFilterSource,
} from "./sample-extraction-effects";

export const EXTRACTION_RATE = 44100;
export const MAX_EXTRACTION_SECONDS = 120;
export const MAX_EXTRACTION_BYTES = 25 * 1024 * 1024;
export interface ExtractionEffects {
  trimSilence: boolean;
  fade: boolean;
  normalize: boolean;
  band?: "off" | "low" | "mid" | "high";
  chain?: ExtractionEffectNode[];
}
export const DEFAULT_EXTRACTION_EFFECTS: ExtractionEffects = {
  trimSilence: false, fade: false, normalize: false,
};

function range(pcm: Float32Array, rate: number, start: number, end: number) {
  if (!Number.isFinite(rate) || rate < 8000 || rate > 192000
    || !Number.isFinite(start) || !Number.isFinite(end) || start < 0
    || end <= start || end > pcm.length / rate + 1 / rate) {
    throw new Error("INVALID_EXTRACTION_RANGE");
  }
  const from = Math.round(start * rate), to = Math.min(pcm.length, Math.round(end * rate));
  if (from >= to) throw new Error("INVALID_EXTRACTION_RANGE");
  return [from, to] as const;
}

export function extractRange(pcm: Float32Array, rate: number, start: number, end: number) {
  const [from, to] = range(pcm, rate, start, end);
  return pcm.slice(from, to);
}

/** Each sample owns this bounded, unprocessed source. Coordinates are local to it. */
export function retainExtractionSource(pcm: Float32Array, rate: number, start: number, end: number) {
  const [from, to] = range(pcm, rate, start, end);
  const padding = Math.floor(rate * 3);
  const first = Math.max(0, from - padding), last = Math.min(pcm.length, to + padding);
  return { pcm: pcm.slice(first, last), start: (from - first) / rate, end: (to - first) / rate };
}

/** No mutation, no realtime graph; silent input remains silent and finite. */
export function processExtraction(pcm: Float32Array, effects: ExtractionEffects): Float32Array {
  if (effects.band !== undefined && !["off", "low", "mid", "high"].includes(effects.band)) throw new Error("INVALID_EXTRACTION_BAND");
  const validatedChain = effects.chain !== undefined ? validateEffectChain(effects.chain) : undefined;
  if (effects.band && effects.band !== "off") {
    const filtered = new Float32Array(pcm.length);
    const alphaLow = 1 - Math.exp(-2 * Math.PI * 250 / EXTRACTION_RATE);
    const alphaHigh = 1 - Math.exp(-2 * Math.PI * 2500 / EXTRACTION_RATE);
    let low = 0, high = 0;
    for (let i = 0; i < pcm.length; i++) {
      const sample = Number.isFinite(pcm[i]) ? pcm[i] : 0;
      low += alphaLow * (sample - low); high += alphaHigh * (sample - high);
      filtered[i] = effects.band === "low" ? low : effects.band === "high" ? sample - high : high - low;
    }
    return processExtraction(filtered, { ...effects, band: "off" });
  }
  let first = 0;
  let inputPeak = 0;
  for (const value of pcm) if (Number.isFinite(value)) inputPeak = Math.max(inputPeak, Math.abs(value));
  const silenceThreshold = Math.min(0.003, inputPeak * 0.02);
  if (effects.trimSilence) {
    while (first < pcm.length - 1
      && (!Number.isFinite(pcm[first]) || Math.abs(pcm[first]) <= silenceThreshold)) first++;
  }
  let result: Float32Array = pcm.slice(first);
  for (let i = 0; i < result.length; i++) {
    result[i] = Number.isFinite(result[i]) ? result[i] : 0;
  }
  if (validatedChain && validatedChain.length > 0) {
    result = applyEffectChain(result, validatedChain, EXTRACTION_RATE);
  }
  let peak = 0;
  for (let i = 0; i < result.length; i++) {
    result[i] = Number.isFinite(result[i]) ? result[i] : 0;
    peak = Math.max(peak, Math.abs(result[i]));
  }
  const gain = effects.normalize && peak > 0 ? 0.95 / peak : 1;
  const fadeLength = effects.fade ? Math.min(result.length, Math.round(EXTRACTION_RATE * 0.008)) : 0;
  for (let i = 0; i < result.length; i++) {
    const fade = fadeLength > 0 && i >= result.length - fadeLength
      ? (result.length - 1 - i) / Math.max(1, fadeLength - 1) : 1;
    result[i] = Math.max(-1, Math.min(1, result[i] * gain * fade));
  }
  return result;
}

export function extractionCandidates(pcm: Float32Array, rate: number, start: number, end: number, count = 6): number[] {
  const selected = extractRange(pcm, rate, start, end);
  const onset = calculateOnsetStrength(selected);
  const peaks: { time: number; strength: number }[] = [];
  let max = 0;
  for (const value of onset) max = Math.max(max, value);
  if (max < 0.003) return [];
  for (let i = 1; i < onset.length; i++) {
    const strength = onset[i];
    if (strength >= max * 0.2 && strength >= onset[i - 1] && strength > (onset[i + 1] ?? 0)) {
      peaks.push({ time: start + i * 512 / rate, strength });
    }
  }
  const picked: number[] = [];
  for (const peak of peaks.sort((a, b) => b.strength - a.strength)) {
    if (picked.every(time => Math.abs(time - peak.time) >= 0.08)) picked.push(peak.time);
    if (picked.length >= Math.max(1, Math.min(20, count))) break;
  }
  return picked.sort((a, b) => a - b);
}
