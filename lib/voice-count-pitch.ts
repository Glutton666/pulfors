import type { VoiceCountLanguage, VoiceCountSpeaker } from "./voice-count";

const SEMITONE_RATIO = 2 ** (1 / 12);
const WINDOW_SIZE = 1024;
const SEARCH_RADIUS = 96;
const TARGET_ACTIVE_RMS = 0.178; // ~ -15 dBFS
const MAX_SAFE_PEAK = 0.85;

/**
 * Per-digit pitch-leveling ratios for bundled English count WAVs, bringing
 * high-pitched outliers (e.g. female 3/4, male 2/3/5/6) toward each speaker's
 * median pitch (~215 Hz female, ~148 Hz male) without sounding unnatural.
 */
export const EN_COUNT_PITCH_LEVEL_RATIO: Record<VoiceCountSpeaker, Readonly<Record<number, number>>> = {
  female: {
    0: 1.0,
    1: 1.08,
    2: 0.97,
    3: 0.83,
    4: 0.88,
    5: 1.12,
    6: 1.0,
    7: 0.97,
    8: 0.97,
    9: 1.04,
  },
  male: {
    0: 1.0,
    1: 1.1,
    2: 0.92,
    3: 0.9,
    4: 1.0,
    5: 0.86,
    6: 0.89,
    7: 1.05,
    8: 1.03,
    9: 1.04,
  },
};

/**
 * Shifts a count clip's pitch by `ratio` (> 1 raises, < 1 lowers) while
 * keeping its sample count and onset intact via WSOLA duration restoration.
 */
export function shiftVoiceCountPitch(source: Float32Array, ratio: number): Float32Array {
  if (source.length < 1024 || !Number.isFinite(ratio) || Math.abs(ratio - 1) < 0.005) {
    return new Float32Array(source);
  }

  const clampedRatio = Math.max(0.75, Math.min(1.35, ratio));
  const resampledLength = Math.max(1, Math.round(source.length / clampedRatio));
  const resampled = new Float32Array(resampledLength);
  for (let i = 0; i < resampledLength; i++) {
    const position = i * clampedRatio;
    const index = Math.floor(position);
    const fraction = position - index;
    const a = source[Math.min(index, source.length - 1)];
    const b = source[Math.min(index + 1, source.length - 1)];
    resampled[i] = a + (b - a) * fraction;
  }

  return stretchWithWsola(resampled, source.length);
}

/**
 * Raises a count clip slightly while keeping its sample count and onset intact.
 */
export function raiseVoiceCountPitch(source: Float32Array): Float32Array {
  return shiftVoiceCountPitch(source, SEMITONE_RATIO);
}

/**
 * Normalizes active speech RMS across count digits so quieter/louder numbers
 * sit at the same perceived loudness without clipping.
 */
export function normalizeVoiceCountLoudness(
  source: Float32Array,
  targetActiveRms = TARGET_ACTIVE_RMS,
  maxPeak = MAX_SAFE_PEAK,
): Float32Array {
  let sumSq = 0;
  let active = 0;
  let peak = 0;
  for (let i = 0; i < source.length; i++) {
    const abs = Math.abs(source[i]);
    if (abs > peak) peak = abs;
    if (abs > 0.01) {
      sumSq += source[i] * source[i];
      active++;
    }
  }
  if (active === 0 || peak < 1e-6) return new Float32Array(source);
  const rms = Math.sqrt(sumSq / active);
  let gain = targetActiveRms / rms;
  // Clamp gain to avoid amplifying noise or crushing transients, and never clip.
  gain = Math.max(0.55, Math.min(1.75, gain));
  if (peak * gain > maxPeak) {
    gain = maxPeak / peak;
  }
  const out = new Float32Array(source.length);
  for (let i = 0; i < source.length; i++) {
    out[i] = source[i] * gain;
  }
  return out;
}

/**
 * Levels per-digit pitch outliers and active loudness so no single number
 * sticks out above the rest of the bar.
 */
export function levelVoiceCountPCM(
  source: Float32Array,
  language: VoiceCountLanguage,
  speaker: VoiceCountSpeaker,
  clipNumber: number,
): Float32Array {
  const ratio = language === "en" ? (EN_COUNT_PITCH_LEVEL_RATIO[speaker][clipNumber] ?? 1) : 1;
  const pitchLeveled = ratio === 1 ? source : shiftVoiceCountPitch(source, ratio);
  return normalizeVoiceCountLoudness(pitchLeveled);
}

function stretchWithWsola(source: Float32Array, outputLength: number): Float32Array {
  const window = Math.min(WINDOW_SIZE, 2 ** Math.floor(Math.log2(source.length)));
  if (window < 128) {
    const output = new Float32Array(outputLength);
    for (let i = 0; i < outputLength; i++) {
      output[i] = source[Math.min(source.length - 1, Math.floor(i * source.length / outputLength))] ?? 0;
    }
    return output;
  }

  const hop = window >> 1;
  const overlap = window - hop;
  const padded = new Float32Array(source.length + window + SEARCH_RADIUS);
  padded.set(source);
  const output = new Float32Array(outputLength + window);
  output.set(padded.subarray(0, Math.min(window, output.length)));
  const stretch = outputLength / source.length;

  for (let synthesisPosition = hop; synthesisPosition < outputLength; synthesisPosition += hop) {
    const expected = Math.round(synthesisPosition / stretch);
    const minCandidate = Math.max(0, expected - SEARCH_RADIUS);
    const maxCandidate = Math.min(source.length - 1, expected + SEARCH_RADIUS);
    let bestCandidate = Math.min(source.length - 1, Math.max(0, expected));
    let bestScore = -Infinity;

    for (let candidate = minCandidate; candidate <= maxCandidate; candidate += 2) {
      let dot = 0;
      let outputEnergy = 0;
      let inputEnergy = 0;
      for (let i = 0; i < overlap; i += 2) {
        const previous = output[synthesisPosition + i];
        const next = padded[candidate + i];
        dot += previous * next;
        outputEnergy += previous * previous;
        inputEnergy += next * next;
      }
      const denominator = Math.sqrt(outputEnergy * inputEnergy);
      const score = denominator > 1e-8 ? dot / denominator : -1;
      if (score > bestScore) {
        bestScore = score;
        bestCandidate = candidate;
      }
    }

    for (let i = 0; i < overlap && synthesisPosition + i < output.length; i++) {
      const blend = (i + 1) / (overlap + 1);
      output[synthesisPosition + i] =
        output[synthesisPosition + i] * (1 - blend) + padded[bestCandidate + i] * blend;
    }
    for (let i = overlap; i < window && synthesisPosition + i < output.length; i++) {
      output[synthesisPosition + i] = padded[bestCandidate + i];
    }
  }

  return output.slice(0, outputLength);
}
