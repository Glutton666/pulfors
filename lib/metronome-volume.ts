import { limitLinkedPCM } from "./metronome-tone-dsp";

/**
 * Metronome volume runs from 0 to 2. Up to 1 it is a plain output gain. Clicks
 * already peak at full scale there, so above 1 more gain alone adds only about
 * 1 dB: the rest has to come from a longer, denser click.
 */
export const MAX_METRONOME_VOLUME = 2;

const MAX_BOOST_DRIVE = 2.5;
const BODY_MS = 70;
const BODY_LEVEL = 1.2;
/** Longer sounds already carry a body; more would only blur them. */
const BODY_FULL_BELOW_MS = 60;
const BODY_NONE_ABOVE_MS = 200;
const TAP_SPACING_MS = 0.5;

export function clampMetronomeVolume(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(MAX_METRONOME_VOLUME, value)) : 0;
}

/** 0 at 100% and below, 1 at the top of the range. */
export function volumeBoost(volume: number): number {
  return Math.max(0, clampMetronomeVolume(volume) - 1) / (MAX_METRONOME_VOLUME - 1);
}

/** Extra gain into the limiter. */
export function boostDrive(boost: number): number {
  return 1 + (MAX_BOOST_DRIVE - 1) * boost;
}

/**
 * Adds a short decaying body behind a click, made of sparse copies of the click
 * itself so its pitch stays. The strike is untouched and stays in place, so the
 * beat does not move. The pattern is fixed: every beat sounds the same.
 */
export function addClickBody(pcm: Float32Array, boost: number, sampleRate: number): Float32Array {
  const durationMs = (pcm.length / sampleRate) * 1000;
  const need = Math.max(0, Math.min(1,
    (BODY_NONE_ABOVE_MS - durationMs) / (BODY_NONE_ABOVE_MS - BODY_FULL_BELOW_MS)));
  const amount = boost * need * BODY_LEVEL;
  if (amount <= 0 || pcm.length === 0) return pcm;

  const bodyLength = Math.round((BODY_MS / 1000) * sampleRate);
  const spacing = Math.max(1, Math.round((TAP_SPACING_MS / 1000) * sampleRate));
  let seed = 1;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const taps: { at: number; weight: number }[] = [];
  let energy = 0;
  for (let start = 2 * spacing; start + spacing < bodyLength; start += spacing) {
    const at = start + Math.floor(random() * spacing);
    const weight = (random() < 0.5 ? -1 : 1) * Math.exp((-3 * at) / bodyLength);
    taps.push({ at, weight });
    energy += weight * weight;
  }

  const out = new Float32Array(pcm.length + bodyLength);
  out.set(pcm);
  const scale = amount / Math.sqrt(energy || 1);
  for (const { at, weight } of taps) {
    const gain = weight * scale;
    for (let i = 0; i < pcm.length; i++) out[at + i] += pcm[i] * gain;
  }
  return out;
}

/** Gain at the top of the range for sounds that play from their file at 100%. */
const MAX_FILE_GAIN = 9;

/**
 * Polygon mode in the app plays the bundled files directly, without the click
 * gain. This makes the louder copy of such a file; the gain starts from 1 at
 * 100%, so the level does not jump there.
 */
export function boostSoundFilePCM(pcm: Float32Array, boost: number, sampleRate: number): Float32Array {
  if (boost <= 0) return pcm;
  const gain = MAX_FILE_GAIN ** Math.min(1, boost);
  return limitLinkedPCM(addClickBody(pcm, boost, sampleRate).map(sample => sample * gain)) as Float32Array;
}
