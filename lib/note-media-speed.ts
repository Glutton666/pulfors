/** Playback-only rates: never rewrite a source practice entry's stored BPMs. */
export const MIN_NOTE_MEDIA_RATE = 0.25;
export const MAX_NOTE_MEDIA_RATE = 4;

export function isNoteMediaRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= MIN_NOTE_MEDIA_RATE && value <= MAX_NOTE_MEDIA_RATE;
}

export function noteMediaRate(value: unknown): number {
  return isNoteMediaRate(value) ? value : 1;
}

export function parseNoteMediaPercent(value: string): number | null {
  if (!/^\d{1,3}(?:[.,]\d{0,3})?$/.test(value.trim())) return null;
  const rate = Number(value.trim().replace(",", ".")) / 100;
  return isNoteMediaRate(rate) ? rate : null;
}

export function formatNoteMediaPercent(rate: number): string {
  return String(Number((rate * 100).toFixed(3)));
}

export interface NoteMediaSpeed {
  mediaRate?: number;
  metronomeRate?: number;
  syncRates?: boolean;
}

export function effectiveNoteMetronomeRate(speed: NoteMediaSpeed, actualMediaRate = noteMediaRate(speed.mediaRate)): number {
  return speed.syncRates !== false ? noteMediaRate(actualMediaRate) : noteMediaRate(speed.metronomeRate);
}

export function noteMediaBpm(bpm: number, speed: NoteMediaSpeed, actualMediaRate?: number): number {
  return bpm * effectiveNoteMetronomeRate(speed, actualMediaRate);
}

/** Schedule time is in the unmodified entry's musical clock, not media seconds.
 * For example, 50% media / 100% metronome must NOT halve the click tempo.
 * Keep phase continuous when the user changes YouTube's rate during playback.
 */
export interface NoteMediaClock {
  mediaAnchorMs: number;
  musicalAnchorMs: number;
  ratio: number;
  rate: number;
  initialized: boolean;
}

export function createNoteMediaClock(): NoteMediaClock {
  return { mediaAnchorMs: 0, musicalAnchorMs: 0, ratio: 1, rate: 1, initialized: false };
}

export function readNoteMediaClock(clock: NoteMediaClock, positionMs: number, actualRate: number,
  speed: NoteMediaSpeed & { firstBeatSeconds: number; offsetMs: number }, reset = false): number {
  const rate = noteMediaRate(actualRate);
  const ratio = effectiveNoteMetronomeRate(speed, rate) / rate;
  if (!clock.initialized || reset) {
    clock.mediaAnchorMs = Math.max(0, speed.firstBeatSeconds * 1000 + speed.offsetMs * rate);
    clock.musicalAnchorMs = 0;
    clock.ratio = ratio;
    clock.initialized = true;
  } else if (ratio !== clock.ratio || rate !== clock.rate) {
    const elapsed = clock.musicalAnchorMs + (positionMs - clock.mediaAnchorMs) * clock.ratio;
    if (elapsed < 0) {
      clock.mediaAnchorMs = Math.max(0, speed.firstBeatSeconds * 1000 + speed.offsetMs * rate);
      clock.musicalAnchorMs = 0;
    } else {
      clock.mediaAnchorMs = positionMs;
      clock.musicalAnchorMs = elapsed;
    }
    clock.ratio = ratio;
  }
  clock.rate = rate;
  return clock.musicalAnchorMs + (positionMs - clock.mediaAnchorMs) * clock.ratio;
}
