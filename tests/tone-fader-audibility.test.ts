import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUILTIN_CLICK_SOURCE_GAIN } from "@/lib/audio-tone-snapshot";
import { limitLinkedPCM, processClickPCM } from "@/lib/metronome-tone-dsp";

const SR = 44_100;

function decode(name: string): Float32Array {
  const wav = readFileSync(join(process.cwd(), "assets", "sounds", `${name}.wav`));
  let offset = 12;
  while (wav.toString("ascii", offset, offset + 4) !== "data") {
    offset += 8 + wav.readUInt32LE(offset + 4) + (wav.readUInt32LE(offset + 4) & 1);
  }
  return Float32Array.from({ length: wav.readUInt32LE(offset + 4) / 2 }, (_, i) =>
    wav.readInt16LE(offset + 8 + i * 2) / 32768);
}

/** What the speaker receives: shaping, then the playback gain and final limiter. */
const audible = (pcm: Float32Array, x: number, y: number) => limitLinkedPCM(
  (processClickPCM(pcm, { x, y }, SR) as Float32Array).map(v => v * BUILTIN_CLICK_SOURCE_GAIN),
) as Float32Array;

const NOTES = 96;
/** Magnitude at every semitone from 60 Hz, up to about 14.5 kHz. */
function spectrum(pcm: Float32Array): number[] {
  return Array.from({ length: NOTES }, (_, note) => {
    const w = 2 * Math.PI * 60 * 2 ** (note / 12) / SR;
    let re = 0;
    let im = 0;
    for (let i = 0; i < pcm.length; i++) {
      re += pcm[i] * Math.cos(w * i);
      im += pcm[i] * Math.sin(w * i);
    }
    return Math.hypot(re, im);
  });
}

/** Semitones the whole spectrum moved: the offset at which both match best. */
function movedBy(from: number[], to: number[]): number {
  let best = -Infinity;
  let found = 0;
  for (let shift = -12; shift <= 12; shift++) {
    let dot = 0;
    let a = 0;
    let b = 0;
    for (let note = 0; note < NOTES; note++) {
      const x = from[note];
      const y = to[note + shift] ?? 0;
      dot += x * y;
      a += x * x;
      b += y * y;
    }
    const match = dot / Math.sqrt(a * b || 1);
    if (match > best) {
      best = match;
      found = shift;
    }
  }
  return found;
}

// The limiter used to cancel the vertical axis almost completely on these.
const selectable = [
  ...["click", "digital", "jamblock", "sine", "blip", "clave", "cajon", "tempo"].map(name => `${name}-strong`),
  ...["clearClick", "brightTick", "sparkTap", "crispSnap", "roundTap", "resonantTap", "deepKnock", "drySnap"]
    .map(name => `recorded-roles/${name}-strong`),
];
test.each(selectable)(
  "%s sounds clearly higher at the top of the fader and lower at the bottom, after playback gain",
  name => {
    const source = decode(name);
    const neutral = spectrum(audible(source, 0, 0));
    expect(movedBy(neutral, spectrum(audible(source, 0, -1)))).toBeGreaterThanOrEqual(4);
    expect(movedBy(neutral, spectrum(audible(source, 0, 1)))).toBeLessThanOrEqual(-4);
  },
);

/** Milliseconds until most of the sound has passed, counted from its strike. */
function bodyLength(pcm: Float32Array, strike: number): number {
  const energy = pcm.reduce((sum, v) => sum + v * v, 0);
  let passed = 0;
  const end = pcm.findIndex(v => (passed += v * v) > energy * 0.9);
  return (end - strike) / SR * 1000;
}
const peak = (pcm: Float32Array) => pcm.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
/** Where the hit rises. */
const strikeOf = (pcm: Float32Array) => {
  const threshold = peak(pcm) * 0.1;
  return pcm.findIndex(v => Math.abs(v) >= threshold);
};
/** Its strong clip is a faint tap, then a scattered burst 40-60 ms later: no single hit to locate. */
const hasOneHit = (name: string) => !name.includes("sparkTap");

test.each(selectable)("%s: attack sharpens the strike without losing it, resonance lets it ring", name => {
  const source = decode(name);
  const strike = strikeOf(source);
  const neutral = audible(source, 0, 0);
  const attack = audible(source, -1, 0);
  // Recorded clips used to come out up to 25 dB quieter here, strike included.
  expect(peak(attack)).toBeGreaterThan(0.9);
  if (hasOneHit(name)) expect(Math.abs(strikeOf(attack) - strike)).toBeLessThan(SR * 0.002);
  expect(bodyLength(attack, strike)).toBeLessThan(bodyLength(neutral, strike) * 0.85);
  expect(bodyLength(audible(source, 1, 0), strike)).toBeGreaterThan(bodyLength(neutral, strike) * 1.1);
});

test.each(selectable.filter(hasOneHit))("%s: moving the fader vertically does not shift the beat", name => {
  const source = decode(name);
  for (const y of [-1, 1]) {
    expect(Math.abs(strikeOf(processClickPCM(source, { x: 0, y }, SR) as Float32Array) - strikeOf(source)))
      .toBeLessThan(SR * 0.002);
  }
});
