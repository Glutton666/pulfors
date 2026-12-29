import { File } from "expo-file-system";
import type { NativeOutputResource } from "@/lib/native-audio-output";
import { getSyncContext, measureOutputClock } from "./sync-audio";

export interface WavPcm { channels: Float32Array[]; sampleRate: number; frames: number }

/** Reads the 16-bit PCM WAV files the app renders itself. */
export function readPcmWav(bytes: Uint8Array): WavPcm {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (bytes.byteLength < 44 || text(0) !== "RIFF") throw new Error("Invalid WAV");
  let format = -1;
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const size = view.getUint32(at + 4, true);
    if (text(at) === "fmt ") format = at + 8;
    if (text(at) === "data" && format >= 0) {
      const channelCount = view.getUint16(format + 2, true);
      if (view.getUint16(format, true) !== 1 || view.getUint16(format + 14, true) !== 16 || channelCount < 1 || channelCount > 2) {
        throw new Error("Unsupported WAV");
      }
      const start = at + 8;
      const frames = Math.floor(Math.min(size, bytes.byteLength - start) / (2 * channelCount));
      if (!frames) throw new Error("Empty WAV");
      const channels = Array.from({ length: channelCount }, () => new Float32Array(frames));
      for (let i = 0; i < frames; i++) {
        for (let c = 0; c < channelCount; c++) channels[c][i] = view.getInt16(start + (i * channelCount + c) * 2, true) / 32768;
      }
      return { channels, sampleRate: view.getUint32(format + 4, true), frames };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error("Invalid WAV");
}

/** Where a loop must begin so that a late start still lands on the shared beat. */
export function planClockedStart(startSeconds: number, nowSeconds: number, loopSeconds: number) {
  const earliest = nowSeconds + 0.08;
  if (startSeconds >= earliest) return { when: startSeconds, offset: 0 };
  return { when: earliest, offset: (earliest - startSeconds) % loopSeconds };
}

/**
 * Plays a rendered loop on the audio output's own clock, the same output the
 * matching tones were measured on. The sound begins at `startAt + soundShiftMs`;
 * the reported position, which the screen follows, stays on `startAt`.
 */
export async function createClockedLoopOutput(
  loop: NativeOutputResource,
  startAt: number,
  soundShiftMs = 0,
): Promise<NativeOutputResource> {
  const pcm = readPcmWav(await new File(loop.uri.split("#")[0]).bytes());
  const ctx = await getSyncContext();
  const buffer = ctx.createBuffer(pcm.channels.length, pcm.frames, pcm.sampleRate);
  pcm.channels.forEach((samples, index) => buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, index));
  const delta = await measureOutputClock(ctx);
  const loopSeconds = pcm.frames / pcm.sampleRate;
  const startSeconds = (startAt + soundShiftMs - delta) / 1000;
  const gain = ctx.createGain();
  gain.gain.value = loop.player.volume;
  gain.connect(ctx.destination);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(gain);
  let started = false;
  let stopped = false;
  let released = false;
  const position = () => ctx.currentTime - startSeconds;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (started) { try { source.stop(); } catch {} }
    try { gain.disconnect(); } catch {}
    loop.stop();
  };
  return {
    player: loop.player,
    uri: loop.uri,
    stop,
    release: () => {
      if (released) return;
      released = true;
      stop();
      loop.release();
    },
    setVolume: (volume) => { gain.gain.value = Math.max(0, Math.min(1, volume)); },
    isRunning: () => started && !stopped && ctx.state === "running",
    getPositionSeconds: () => {
      if (stopped || !started) return NaN;
      const at = position() + soundShiftMs / 1000;
      return at < 0 ? at : at % loopSeconds;
    },
    endAtLoopBoundary: (remainingSeconds, passSeconds) => {
      if (stopped || !started || !(passSeconds > 0)) return;
      const passes = Math.max(1, Math.round((position() + soundShiftMs / 1000 + remainingSeconds) / passSeconds));
      try { source.stop(startSeconds + passes * passSeconds); } catch {}
    },
    playAndConfirm: async () => {
      if (stopped || started) return !stopped;
      const plan = planClockedStart(startSeconds, ctx.currentTime, loopSeconds);
      source.start(plan.when, plan.offset);
      started = true;
      return true;
    },
  };
}
