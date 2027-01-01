import Storage from "@/lib/profile-storage";

/**
 * Phones take different times to turn a playing sound into an audible one, and
 * the same phone differs per speaker, cable or headset. Android's player reports
 * the position being heard, with that delay already taken out, so comparing it
 * with the engine's own time gives the delay without a microphone.
 */
const KEY = "output_delay_v1";
const SETTLE_MS = 600;
const FIRST_READS_MS = 200;
const LATER_READS_MS = 1000;
/** A slow read says nothing exact about when the position was true. */
const SLOW_READ_MS = 12;
/**
 * Single readings swing by some 20 ms (92 to 131 ms measured around 108), so only
 * the middle of several counts, and only when most of them lie around it.
 */
const FIRST_WINDOW = 5;
const WINDOW = 9;
const AGREE_MS = 25;
const EARLIEST_MS = -60;
const LATEST_MS = 400;
/** Smaller differences are left alone, so the screen and the vibration stay steady. */
const MOVE_MS = 15;
/** Shorter loops cannot tell a long delay from a short one. One beat at 100 BPM still can. */
const CLEAR_LOOP_MS = 600;
/** Without a trustworthy value for this long, nothing is corrected any more. */
const GIVE_UP_MS = 15_000;

export interface DelayClock { startMs: number; durationMs: number }
export interface DelayedOutput {
  /**
   * "usual": starts together with the engine, so it is heard late by the phone's delay.
   * "aligned": already started early to be heard on time.
   * Absent: the position does not tell what is heard, so nothing is corrected.
   */
  outputDelay?: "usual" | "aligned";
  getPositionSeconds?: () => number;
}

/** How far the sound is behind the engine, or null when the loop is not usable. */
export function readDelay(clock: DelayClock, atMs: number, positionMs: number): number | null {
  if (!(clock.durationMs > 0) || !Number.isFinite(positionMs)) return null;
  const raw = atMs - clock.startMs - positionMs;
  const wrapped = (((raw - EARLIEST_MS) % clock.durationMs) + clock.durationMs) % clock.durationMs;
  return wrapped + EARLIEST_MS;
}

/** The delay the readings agree on, or null when they are too few, jumpy or implausible. */
export function judgeDelay(readings: number[]): number | null {
  if (readings.length < FIRST_WINDOW) return null;
  const sorted = [...readings].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)];
  const close = readings.filter((value) => Math.abs(value - middle) <= AGREE_MS);
  if (close.length < readings.length * 0.75) return null;
  return middle >= EARLIEST_MS && middle <= LATEST_MS ? Math.round(middle) : null;
}

export function createOutputDelay() {
  let remembered: number | null = null;
  let applied = 0;
  let output: DelayedOutput | null = null;
  let readings: number[] = [];
  let trustedAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();

  const remember = (value: number | null) => {
    if (remembered === value) return;
    remembered = value;
    listeners.forEach((listener) => listener());
    if (value !== null) void Storage.setItem(KEY, String(value)).catch(() => {});
  };

  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const watch = (current: DelayedOutput, readClock: () => DelayClock | null, isActive: () => boolean) => {
    const read = () => {
      timer = null;
      const clock = isActive() ? readClock() : null;
      if (output !== current) return;
      // Stopped or paused: the next start asks for the delay again and gets here anew.
      if (!clock) { output = null; return; }
      const before = performance.now();
      if (clock.durationMs < CLEAR_LOOP_MS) {
        trustedAt = before;
      } else {
        const usual = current.outputDelay === "usual";
        const position = current.getPositionSeconds?.() ?? NaN;
        const after = performance.now();
        const delay = after - before <= SLOW_READ_MS && position > 0
          ? readDelay(clock, (before + after) / 2, position * 1000)
          : null;
        if (delay !== null) {
          readings = [...readings, delay].slice(-WINDOW);
          const judged = judgeDelay(readings);
          if (judged !== null) {
            trustedAt = after;
            if (Math.abs(judged - applied) > MOVE_MS) applied = judged;
            if (usual && applied > 0) remember(applied);
          }
        }
        if (after - trustedAt > GIVE_UP_MS) {
          applied = 0;
          if (usual) remember(null);
        }
      }
      timer = setTimeout(read, readings.length < FIRST_WINDOW ? FIRST_READS_MS : LATER_READS_MS);
    };
    timer = setTimeout(read, SETTLE_MS);
  };

  return {
    /** The delay to correct for right now. Cheap enough to ask on every beat. */
    current(active: DelayedOutput | null, readClock: () => DelayClock | null, getActive: () => DelayedOutput | null): number {
      if (!active?.outputDelay) {
        if (output) { stop(); output = null; }
        return 0;
      }
      if (active !== output) {
        stop();
        output = active;
        readings = [];
        trustedAt = performance.now();
        applied = active.outputDelay === "usual" ? remembered ?? 0 : 0;
        watch(active, readClock, () => getActive() === active);
      }
      return applied;
    },
    async load() {
      try {
        const value = Number(await Storage.getItem(KEY) ?? NaN);
        if (remembered === null && value >= 0 && value <= LATEST_MS) {
          remembered = value;
          listeners.forEach((listener) => listener());
        }
      } catch {}
    },
    /** Last delay measured on this phone, or null before the first one. */
    getRemembered: () => remembered,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    stop,
  };
}

export const outputDelay = createOutputDelay();
