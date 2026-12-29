/**
 * The matching tone: a short sweep whose arrival can be located to a fraction
 * of a millisecond, even when quiet. The first second of every four sweeps up
 * and the others sweep down, so a listener can tell which second it heard.
 */
export const TONE_SAMPLE_RATE = 44100;
export const TONE_PERIOD_MS = 1000;
/** One rising tone in this many; clocks may differ by up to half of the cycle. */
export const TONE_CYCLE = 4;
const TONE_SECONDS = 0.06;
const LOW_HZ = 2000;
const HIGH_HZ = 6000;

export type ToneKind = "up" | "down";

export function toneKindAt(index: number): ToneKind {
  return ((index % TONE_CYCLE) + TONE_CYCLE) % TONE_CYCLE === 0 ? "up" : "down";
}

export function createTone(kind: ToneKind, sampleRate = TONE_SAMPLE_RATE): Float32Array {
  const length = Math.round(TONE_SECONDS * sampleRate);
  const out = new Float32Array(length);
  const [from, to] = kind === "up" ? [LOW_HZ, HIGH_HZ] : [HIGH_HZ, LOW_HZ];
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const phase = 2 * Math.PI * (from * t + ((to - from) * t * t) / (2 * TONE_SECONDS));
    out[i] = Math.sin(phase) * Math.sin((Math.PI * i) / (length - 1)) ** 2;
  }
  return out;
}

const twiddles = new Map<number, { cos: Float64Array; sin: Float64Array }>();
function twiddle(size: number) {
  let table = twiddles.get(size);
  if (!table) {
    const half = size >> 1;
    table = { cos: new Float64Array(half), sin: new Float64Array(half) };
    for (let k = 0; k < half; k++) {
      table.cos[k] = Math.cos((-2 * Math.PI * k) / size);
      table.sin[k] = Math.sin((-2 * Math.PI * k) / size);
    }
    twiddles.set(size, table);
  }
  return table;
}

/** In-place radix-2 FFT; `re.length` must be a power of two. */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = re[i]; re[i] = re[j]; re[j] = r;
      const m = im[i]; im[i] = im[j]; im[j] = m;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const { cos, sin } = twiddle(size);
    const sign = inverse ? -1 : 1;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const a = start + k;
        const b = a + half;
        const r = re[b] * cos[k] - im[b] * sin[k] * sign;
        const m = re[b] * sin[k] * sign + im[b] * cos[k];
        re[b] = re[a] - r; im[b] = im[a] - m;
        re[a] += r; im[a] += m;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

export interface ToneArrival {
  kind: ToneKind;
  /** Position of the tone's first sample in the whole recording, fractional. */
  frame: number;
  /** How far the peak stands above the rest of the window. */
  strength: number;
}

const WINDOW = 65536;
/** Peaks this close to a window edge are left to the neighbouring window. */
const GUARD = 1024;
const MIN_STRENGTH = 9;
/** An echo can be louder than the direct sound, which always comes first. */
const ECHO_SECONDS = 0.012;
const ECHO_RATIO = 0.5;

/** Finds matching tones in a continuous microphone recording fed in chunks. */
export function createToneDetector(sampleRate: number) {
  const kinds: ToneKind[] = ["up", "down"];
  const templates = kinds.map((kind) => {
    const tone = createTone(kind, sampleRate);
    const re = new Float64Array(WINDOW);
    const im = new Float64Array(WINDOW);
    re.set(tone);
    fft(re, im);
    return { kind, length: tone.length, re, im };
  });
  const valid = WINDOW - templates[0].length;
  const advance = valid - 2 * GUARD;
  const pending = new Float32Array(WINDOW);
  let filled = 0;
  let base = 0;
  const minGap = 0.5 * sampleRate;
  let last: ToneArrival | null = null;

  const analyse = (): ToneArrival[] => {
    const re = new Float64Array(WINDOW);
    const im = new Float64Array(WINDOW);
    re.set(pending);
    fft(re, im);
    const found: (ToneArrival & { edge: boolean })[] = [];
    for (const template of templates) {
      const cr = new Float64Array(WINDOW);
      const ci = new Float64Array(WINDOW);
      for (let i = 0; i < WINDOW; i++) {
        // Correlation = signal × conj(template); the analytic half gives a
        // smooth envelope, so the peak does not hop between carrier cycles.
        if (i > WINDOW / 2) continue;
        const gain = i === 0 || i === WINDOW / 2 ? 1 : 2;
        cr[i] = gain * (re[i] * template.re[i] + im[i] * template.im[i]);
        ci[i] = gain * (im[i] * template.re[i] - re[i] * template.im[i]);
      }
      fft(cr, ci, true);
      const envelope = new Float64Array(valid);
      let sum = 0;
      for (let i = 0; i < valid; i++) {
        envelope[i] = Math.hypot(cr[i], ci[i]);
        sum += envelope[i];
      }
      const floor = sum / valid + 1e-9;
      for (let round = 0; round < 2; round++) {
        let peak = 1;
        for (let i = 1; i < valid - 1; i++) if (envelope[i] > envelope[peak]) peak = i;
        const strength = envelope[peak] / floor;
        if (strength < MIN_STRENGTH) break;
        let first = peak;
        for (let i = Math.max(1, peak - Math.round(ECHO_SECONDS * sampleRate)); i < peak; i++) {
          if (envelope[i] >= envelope[peak] * ECHO_RATIO && envelope[i] >= envelope[i - 1] && envelope[i] > envelope[i + 1]) {
            first = i;
            break;
          }
        }
        const [a, b, c] = [envelope[first - 1], envelope[first], envelope[first + 1]];
        const curve = a - 2 * b + c;
        const fraction = curve < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * curve))) : 0;
        found.push({ kind: template.kind, frame: base + first + fraction, strength,
          edge: first < GUARD || first >= valid - GUARD });
        envelope.fill(0, Math.max(0, peak - minGap), Math.min(valid, peak + minGap));
      }
    }
    // The two sweeps share a band, so each tone also leaves a weak trace in the
    // other template. Keep only the stronger reading of any one moment.
    found.sort((x, y) => y.strength - x.strength);
    const kept: typeof found = [];
    for (const item of found) {
      if (kept.every((other) => Math.abs(other.frame - item.frame) > minGap)) kept.push(item);
    }
    kept.sort((x, y) => x.frame - y.frame);
    return kept.filter((item) => {
      if (item.edge) return false;
      if (last && item.frame - last.frame < minGap) return false;
      last = item;
      return true;
    }).map(({ kind, frame, strength }) => ({ kind, frame, strength }));
  };

  return {
    push(samples: Float32Array): ToneArrival[] {
      const out: ToneArrival[] = [];
      let read = 0;
      while (read < samples.length) {
        const count = Math.min(WINDOW - filled, samples.length - read);
        pending.set(samples.subarray(read, read + count), filled);
        filled += count;
        read += count;
        if (filled === WINDOW) {
          out.push(...analyse());
          pending.copyWithin(0, advance);
          filled = WINDOW - advance;
          base += advance;
        }
      }
      return out;
    },
  };
}
