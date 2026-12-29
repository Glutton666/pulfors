import { Platform } from "react-native";
import type { AudioContext as NativeContext, AudioBuffer as NativeBuffer } from "react-native-audio-api";
import { createClockMap } from "./clock-map";
import { MATCH_READINGS, resolveMatch, type MatchResult, type TimedArrival } from "./match";
import { createTone, createToneDetector, TONE_PERIOD_MS, TONE_SAMPLE_RATE, toneKindAt, type ToneKind } from "./tone";

/** Converts performance.now() to the clock the tones are sent by. */
export type ToReference = (performanceMs: number) => number;

const PROBE_MS = 5;
const PROBE_COUNT = 60;
const TONE_GAIN = 0.8;
const LISTEN_LIMIT_MS = 20000;

let context: NativeContext | null = null;
let tones: Record<ToneKind, NativeBuffer> | null = null;

export const isSoundMatchSupported = () => Platform.OS === "ios" || Platform.OS === "android";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Matching tones and matched playback share this one output. A second output
 * could have a different delay, which would make the measurement worthless.
 */
export async function getSyncContext(): Promise<NativeContext> {
  if (!isSoundMatchSupported()) throw new Error("Sound matching needs the installed app.");
  if (!context) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native JSI must not load on web or at boot.
    const { AudioContext } = require("react-native-audio-api") as typeof import("react-native-audio-api");
    context = new AudioContext({ sampleRate: TONE_SAMPLE_RATE });
  }
  if (context.state !== "running") await context.resume();
  return context;
}

/** performance.now() minus the output clock, in ms, measured over a short moment. */
export async function measureOutputClock(ctx: NativeContext): Promise<number> {
  const map = createClockMap();
  for (let i = 0; i < PROBE_COUNT; i++) {
    const seconds = ctx.currentTime;
    if (seconds > 0) map.add(performance.now(), seconds * 1000);
    await sleep(PROBE_MS);
  }
  const delta = map.delta();
  if (delta === null) throw new Error("The audio output did not start.");
  return delta;
}

function toneBuffers(ctx: NativeContext) {
  if (tones) return tones;
  const make = (kind: ToneKind) => {
    const samples = createTone(kind);
    const buffer = ctx.createBuffer(1, samples.length, TONE_SAMPLE_RATE);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    return buffer;
  };
  tones = { up: make("up"), down: make("down") };
  return tones;
}

/** Sounds a tone on every whole second of the reference clock until stopped. */
export async function startTones(
  toReference: ToReference,
  getShiftMs: () => number = () => 0,
  aheadMs = 250,
): Promise<() => void> {
  const ctx = await getSyncContext();
  const buffers = toneBuffers(ctx);
  const gain = ctx.createGain();
  gain.gain.value = TONE_GAIN;
  gain.connect(ctx.destination);
  const map = createClockMap();
  let stopped = false;
  let next: number | null = null;
  map.add(performance.now(), (performance.now() - await measureOutputClock(ctx)));
  const step = () => {
    if (stopped) return;
    const now = performance.now();
    map.add(now, ctx.currentTime * 1000);
    const referenceNow = toReference(now);
    next ??= Math.ceil((referenceNow + 250 - getShiftMs()) / TONE_PERIOD_MS);
    // Book each tone late enough to follow a changed adjustment.
    while (next * TONE_PERIOD_MS + getShiftMs() - referenceNow < aheadMs) {
      const playAt = now + next * TONE_PERIOD_MS + getShiftMs() - referenceNow;
      const seconds = (playAt - map.delta()!) / 1000;
      if (seconds > ctx.currentTime) {
        const source = ctx.createBufferSource();
        source.buffer = buffers[toneKindAt(next)];
        source.connect(gain);
        source.start(seconds);
      }
      next += 1;
    }
  };
  const timer = setInterval(step, 20);
  step();
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    gain.disconnect();
  };
}

export class SoundMatchError extends Error {
  constructor(readonly reason: "microphone" | "notHeard" | "cancelled") { super(reason); }
}

/** Listens until enough tones agree. Resolves with how late they arrived. */
export async function listenForTones(options: {
  toReference: ToReference;
  isCancelled: () => boolean;
  onProgress?: (heard: number) => void;
}): Promise<MatchResult> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Keeps the native recorder out of web and boot.
  const { createNativeMicrophone } = require("../signal-native-microphone") as typeof import("../signal-native-microphone");
  const map = createClockMap(LISTEN_LIMIT_MS);
  let detector: ReturnType<typeof createToneDetector> | null = null;
  let rate = 0;
  let frames = 0;
  let failed = false;
  const heard: { kind: ToneKind; frame: number }[] = [];
  const queue: Float32Array[] = [];
  const microphone = createNativeMicrophone((samples, sampleRate) => {
    rate ||= sampleRate;
    frames += samples.length;
    map.add(performance.now(), (frames / rate) * 1000);
    // Analysis is slow; keep it out of the callback whose timing matters.
    queue.push(new Float32Array(samples));
  }, () => { failed = true; });
  const deadline = performance.now() + LISTEN_LIMIT_MS;
  try {
    if (!await microphone.start().catch(() => { throw new SoundMatchError("microphone"); })) {
      throw new SoundMatchError(options.isCancelled() ? "cancelled" : "microphone");
    }
    while (performance.now() < deadline) {
      await sleep(60);
      if (options.isCancelled()) throw new SoundMatchError("cancelled");
      if (failed) throw new SoundMatchError("microphone");
      if (!queue.length) continue;
      detector ??= createToneDetector(rate);
      const before = heard.length;
      for (const chunk of queue.splice(0)) heard.push(...detector.push(chunk));
      if (heard.length === before) continue;
      const offset = map.delta()!;
      const arrivals: TimedArrival[] = heard.map((item) => ({
        kind: item.kind,
        atMs: options.toReference(offset + (item.frame / rate) * 1000),
      }));
      const result = resolveMatch(arrivals);
      options.onProgress?.(Math.min(MATCH_READINGS, result?.used ?? Math.min(3, heard.length)));
      if (result && result.used >= MATCH_READINGS) return result;
    }
    throw new SoundMatchError("notHeard");
  } finally {
    microphone.stop();
  }
}

/** Sounds this phone's own tones and hears them: output delay plus microphone delay. */
export async function measureOwnRoundTrip(options: {
  isCancelled: () => boolean;
  onProgress?: (heard: number) => void;
}): Promise<MatchResult> {
  const own: ToReference = (ms) => ms;
  // Analysing the recording can hold up timers, so book these further ahead.
  const stop = await startTones(own, () => 0, 3000);
  try {
    return await listenForTones({ ...options, toReference: own });
  } finally {
    stop();
  }
}
