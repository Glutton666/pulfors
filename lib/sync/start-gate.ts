/**
 * A start whose moment is not known yet. Everything slow (loading, rendering,
 * buffering) happens first; the moment is chosen only once every phone is ready.
 */
export interface StartGate {
  /** Everything is loaded; only the moment is missing. */
  ready(): void;
  /** This phone cannot play the item. */
  failed(): void;
  /** The start on this phone's performance clock, or null when it was called off. */
  at: Promise<number | null>;
  /** Known beforehand when the user reserved a clock time; `at` still says whether to go. */
  expected?: number;
  /** Something hides the player, so an advert must not be started underneath it. */
  covered?: boolean;
}
/** A fixed performance-clock time, or one still to be agreed. */
export type StartTime = number | StartGate;

export const isStartGate = (start: StartTime | undefined): start is StartGate => typeof start === "object";

/** Reports readiness and waits for the moment. A fixed time is simply returned. */
export function awaitStart(start: StartTime): Promise<number | null> {
  if (!isStartGate(start)) return Promise.resolve(start);
  start.ready();
  return start.at;
}

/** The side that owns the moment: `open` it once, or `cancel`. Readiness is reported once. */
export function createStartGate(done: (ok: boolean) => void, expected?: number) {
  let settle: (at: number | null) => void = () => {};
  let reported = false;
  const at = new Promise<number | null>((resolve) => { settle = resolve; });
  const report = (ok: boolean) => { if (!reported) { reported = true; done(ok); } };
  const gate: StartGate = { ready: () => report(true), failed: () => report(false), at, expected };
  return {
    gate,
    open: (startAt: number) => settle(startAt),
    cancel: () => { reported = true; settle(null); },
    isReported: () => reported,
  };
}

/** Opening the output and sending the start still need this long once everything is loaded. */
const RESERVED_MARGIN_MS = 700;

/**
 * A start reserved for a clock time. It happens on time or not at all: when
 * loading is not over just before that time, `onMissed` runs instead.
 */
export function reserveStart(startAt: number, handlers: { onReady(): void; onMissed(): void }, covered = false) {
  let over = false;
  const miss = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    held.cancel();
    handlers.onMissed();
  };
  const timer = setTimeout(miss, Math.max(0, startAt - performance.now() - RESERVED_MARGIN_MS));
  const held = createStartGate((ok) => {
    if (over) return;
    if (!ok) { miss(); return; }
    over = true;
    clearTimeout(timer);
    held.open(startAt);
    handlers.onReady();
  }, startAt);
  return {
    gate: { ...held.gate, covered },
    cancel: () => { over = true; clearTimeout(timer); held.cancel(); },
  };
}
