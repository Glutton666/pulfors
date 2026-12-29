import { File } from "expo-file-system";
import type { NativeOutputResource } from "@/lib/native-audio-output";
import { getSyncContext, holdSyncOutput, measureOutputClock } from "./sync-audio";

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

/** A rendered sound held in memory, ready to be booked on the audio output's own clock. */
export interface ClockedSound {
  /**
   * Books the sound at `startAt + soundShiftMs` (performance clock). The reported
   * position, which the screen follows, stays on `startAt` and never wraps.
   */
  book(startAt: number, soundShiftMs?: number): Promise<BookedSound>;
}
export interface BookedSound {
  lengthSeconds: number;
  play(): void;
  stop(): void;
  /** Ends the sound this many seconds after its start. */
  endAt(seconds: number): void;
  setVolume(volume: number): void;
  isRunning(): boolean;
  /** NaN before play() and after stop(). */
  getPositionSeconds(): number;
}

/**
 * Does all the slow work of a clocked start: reading, decoding and opening the
 * output, which is the one the matching tones were measured on.
 */
export async function loadClockedSound(uri: string, options: { volume?: number; loop: boolean }): Promise<ClockedSound> {
  const pcm = readPcmWav(await new File(uri.split("#")[0]).bytes());
  const ctx = await getSyncContext();
  const buffer = ctx.createBuffer(pcm.channels.length, pcm.frames, pcm.sampleRate);
  pcm.channels.forEach((samples, index) => buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, index));
  const lengthSeconds = pcm.frames / pcm.sampleRate;
  return {
    async book(startAt, soundShiftMs = 0) {
      const letGo = holdSyncOutput();
      let delta: number;
      try {
        // The output may have been suspended while the other phones were loading.
        await getSyncContext();
        delta = await measureOutputClock(ctx);
      } catch (error) {
        letGo();
        throw error;
      }
      const startSeconds = (startAt + soundShiftMs - delta) / 1000;
      const gain = ctx.createGain();
      gain.gain.value = options.volume ?? 1;
      gain.connect(ctx.destination);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = options.loop;
      source.connect(gain);
      let started = false;
      let stopped = false;
      return {
        lengthSeconds,
        play() {
          if (started || stopped) return;
          const plan = planClockedStart(startSeconds, ctx.currentTime, options.loop ? lengthSeconds : Infinity);
          started = true;
          if (plan.offset < lengthSeconds) source.start(plan.when, plan.offset);
        },
        stop() {
          if (stopped) return;
          stopped = true;
          if (started) { try { source.stop(); } catch {} }
          try { gain.disconnect(); } catch {}
          letGo();
        },
        endAt: (seconds) => { if (started && !stopped) { try { source.stop(startSeconds + seconds); } catch {} } },
        setVolume: (volume) => { gain.gain.value = Math.max(0, Math.min(1, volume)); },
        isRunning: () => started && !stopped && ctx.state === "running",
        getPositionSeconds: () => started && !stopped ? ctx.currentTime - startSeconds + soundShiftMs / 1000 : NaN,
      };
    },
  };
}

/** Loads a rendered loop; the returned function turns it into the playing output once the start is known. */
export async function loadClockedLoop(loop: NativeOutputResource) {
  const sound = await loadClockedSound(loop.uri, { volume: loop.player.volume, loop: true });
  return async (startAt: number, soundShiftMs = 0): Promise<NativeOutputResource> => {
    const booked = await sound.book(startAt, soundShiftMs);
    let stopped = false;
    let released = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      booked.stop();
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
      setVolume: booked.setVolume,
      isRunning: booked.isRunning,
      getPositionSeconds: () => {
        const at = booked.getPositionSeconds();
        return at < 0 ? at : at % booked.lengthSeconds;
      },
      endAtLoopBoundary: (remainingSeconds, passSeconds) => {
        const at = booked.getPositionSeconds();
        if (!(passSeconds > 0) || Number.isNaN(at)) return;
        booked.endAt(Math.max(1, Math.round((at + remainingSeconds) / passSeconds)) * passSeconds);
      },
      playAndConfirm: async () => { booked.play(); return !stopped; },
    };
  };
}
