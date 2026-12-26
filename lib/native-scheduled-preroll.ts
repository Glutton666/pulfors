import { createAudioPlayer } from "expo-audio";
import { File, Paths } from "expo-file-system";
import type { NativeOutputResource, NativePlayer } from "@/lib/native-audio-output";
import { muteAtPassEnd } from "@/lib/native-loop-end";
import { safePlayAndConfirm } from "@/lib/audio-utils";

/** Minimum remaining delay (ms) worth wrapping in a hardware-clock silence pre-roll. */
export const NATIVE_PREROLL_MIN_MS = 40;
/** Target pre-roll window (ms): long enough for AVPlayer/ExoPlayer to lock onto hardware clock, short enough to keep RAM tiny (~100KB). */
export const NATIVE_PREROLL_TARGET_MS = 1200;
/** Upper bound (ms) for prepended silence in a single pre-roll WAV. */
export const NATIVE_PREROLL_MAX_MS = 2500;

export interface PrerollWavResult {
  wavBytes: Uint8Array;
  leadInSeconds: number;
  loopDurationSeconds: number;
  sampleRate: number;
  channels: number;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Prepends exact zero-amplitude PCM frames ahead of a standard PCM WAV file's
 * audio payload without re-encoding or altering mono/stereo channel layout.
 */
export function prependSilenceToWavBytes(
  wavBytes: Uint8Array,
  leadInMs: number,
): PrerollWavResult {
  if (wavBytes.byteLength < 44) {
    throw new Error("Invalid WAV: buffer too small");
  }
  const srcView = new DataView(
    wavBytes.buffer,
    wavBytes.byteOffset,
    wavBytes.byteLength,
  );

  let off = 12;
  let fmtOff = -1;
  let dataOff = -1;
  let dataSize = 0;
  while (off + 8 <= wavBytes.byteLength) {
    const id =
      String.fromCharCode(srcView.getUint8(off)) +
      String.fromCharCode(srcView.getUint8(off + 1)) +
      String.fromCharCode(srcView.getUint8(off + 2)) +
      String.fromCharCode(srcView.getUint8(off + 3));
    const sz = srcView.getUint32(off + 4, true);
    if (id === "fmt ") {
      fmtOff = off + 8;
    } else if (id === "data") {
      dataOff = off + 8;
      dataSize = Math.min(sz, wavBytes.byteLength - dataOff);
      break;
    }
    off += 8 + sz + (sz % 2);
  }

  if (fmtOff < 0 || dataOff < 0 || dataSize <= 0) {
    throw new Error("Invalid WAV: missing fmt or data chunk");
  }

  const audioFormat = srcView.getUint16(fmtOff, true);
  const channels = srcView.getUint16(fmtOff + 2, true);
  const sampleRate = srcView.getUint32(fmtOff + 4, true);
  const bitsPerSample = srcView.getUint16(fmtOff + 14, true);
  if (audioFormat !== 1 || channels < 1 || sampleRate < 1 || bitsPerSample % 8 !== 0) {
    throw new Error("Unsupported WAV format for silence pre-roll");
  }

  const bytesPerFrame = channels * (bitsPerSample / 8);
  const clampedLeadMs = Math.max(0, Math.min(NATIVE_PREROLL_MAX_MS, leadInMs));
  const silenceFrames = Math.round((clampedLeadMs / 1000) * sampleRate);
  const silenceBytes = silenceFrames * bytesPerFrame;
  const totalDataBytes = silenceBytes + dataSize;

  const out = new Uint8Array(44 + totalDataBytes);
  const outView = new DataView(out.buffer);
  writeAscii(outView, 0, "RIFF");
  outView.setUint32(4, 36 + totalDataBytes, true);
  writeAscii(outView, 8, "WAVE");
  writeAscii(outView, 12, "fmt ");
  outView.setUint32(16, 16, true);
  outView.setUint16(20, 1, true);
  outView.setUint16(22, channels, true);
  outView.setUint32(24, sampleRate, true);
  outView.setUint32(28, sampleRate * bytesPerFrame, true);
  outView.setUint16(32, bytesPerFrame, true);
  outView.setUint16(34, bitsPerSample, true);
  writeAscii(outView, 36, "data");
  outView.setUint32(40, totalDataBytes, true);

  // Bytes [44 .. 44 + silenceBytes) are already zero-initialized (digital silence).
  out.set(wavBytes.subarray(dataOff, dataOff + dataSize), 44 + silenceBytes);

  const loopFrames = Math.floor(dataSize / bytesPerFrame);
  return {
    wavBytes: out,
    leadInSeconds: silenceFrames / sampleRate,
    loopDurationSeconds: loopFrames / sampleRate,
    sampleRate,
    channels,
  };
}

export interface PrerollDeps {
  createPlayer?: (uri: string) => NativePlayer;
  confirmPlay?: (player: NativePlayer, label: string) => Promise<boolean>;
  deleteTempUri?: (uri: string) => void;
}

/**
 * Wraps a prepared looping NativeOutputResource with a one-shot silence-prepended
 * lead-in player so Beat 1 fires on the native hardware audio clock instead of
 * waiting on a JS setTimeout right at the target instant.
 */
export function createScheduledPrerollNativeOutput(
  loopOutput: NativeOutputResource,
  prerollUri: string,
  leadInSeconds: number,
  loopDurationSeconds: number,
  deps: PrerollDeps = {},
): NativeOutputResource {
  const createPlayer = deps.createPlayer ?? ((uri: string) => createAudioPlayer(uri));
  const confirmPlay = deps.confirmPlay ?? safePlayAndConfirm;
  const deleteTempUri =
    deps.deleteTempUri ??
    ((uri: string) => {
      try {
        new File(uri.split("#")[0]).delete();
      } catch {}
    });

  const leadPlayer = createPlayer(prerollUri);
  leadPlayer.loop = false;
  leadPlayer.volume = loopOutput.player.volume;

  let activePhase: "lead" | "loop" = "lead";
  let stopped = false;
  let released = false;
  let leadStarted = false;
  let handoffTimer: ReturnType<typeof setTimeout> | null = null;
  let leadReleased = false;
  let cancelLoopEnd: (() => void) | null = null;

  const clearHandoff = () => {
    if (handoffTimer) {
      clearTimeout(handoffTimer);
      handoffTimer = null;
    }
  };

  const releaseLead = () => {
    if (leadReleased) return;
    leadReleased = true;
    try { leadPlayer.pause(); } catch {}
    try { leadPlayer.release(); } catch {}
    deleteTempUri(prerollUri);
  };

  const handoffToLoop = () => {
    clearHandoff();
    if (stopped || released || activePhase === "loop") return;
    activePhase = "loop";
    try { loopOutput.player.play(); } catch {}
    releaseLead();
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelLoopEnd?.();
    clearHandoff();
    try { leadPlayer.pause(); } catch {}
    loopOutput.stop();
  };

  return {
    player: loopOutput.player,
    uri: loopOutput.uri,
    stop,
    release: () => {
      if (released) return;
      released = true;
      stop();
      releaseLead();
      loopOutput.release();
    },
    setVolume: (nextVolume: number) => {
      const clamped = Math.max(0, Math.min(1, nextVolume));
      if (!leadReleased) {
        try { leadPlayer.volume = clamped; } catch {}
      }
      loopOutput.setVolume(clamped);
    },
    isRunning: () => (activePhase === "lead" ? leadPlayer.playing : loopOutput.isRunning()),
    getPositionSeconds: () => {
      if (stopped || released) return NaN;
      if (activePhase === "loop") return loopOutput.getPositionSeconds();
      try {
        const pos = leadPlayer.currentTime;
        if (!Number.isFinite(pos)) return NaN;
        if (!leadStarted && (pos > 0 || leadPlayer.playing)) leadStarted = true;
        if (!leadStarted) return -leadInSeconds - 0.01;
        return pos - leadInSeconds;
      } catch {
        return NaN;
      }
    },
    endAtLoopBoundary: (remainingSeconds: number, passSeconds: number) => {
      if (stopped || released) return;
      if (activePhase === "loop") {
        loopOutput.endAtLoopBoundary(remainingSeconds, passSeconds);
        return;
      }
      cancelLoopEnd?.();
      cancelLoopEnd = muteAtPassEnd({
        readPosition: () => leadPlayer.currentTime,
        originSeconds: leadInSeconds,
        remainingSeconds,
        passSeconds,
        mute: () => {
          if (stopped) return;
          clearHandoff();
          try { leadPlayer.volume = 0; } catch {}
        },
      });
    },
    playAndConfirm: async (label = "native.output.preroll") => {
      const accepted = await confirmPlay(leadPlayer, label);
      if (!accepted || stopped || released) return accepted;
      const totalLeadMs = Math.max(20, Math.round((leadInSeconds + loopDurationSeconds) * 1000));
      handoffTimer = setTimeout(handoffToLoop, totalLeadMs);
      return true;
    },
  };
}

let prerollFileSeq = 0;

/**
 * Reads the prepared native loop WAV, writes a temporary silence-prepended
 * pre-roll WAV into the Expo cache directory, and returns the wrapped resource.
 */
export async function prepareNativeScheduledPrerollOutput(
  loopOutput: NativeOutputResource,
  leadInMs: number,
): Promise<{ output: NativeOutputResource; leadInSeconds: number } | null> {
  if (!loopOutput.uri || leadInMs < NATIVE_PREROLL_MIN_MS || leadInMs > NATIVE_PREROLL_MAX_MS) {
    return null;
  }
  const srcFile = new File(loopOutput.uri.split("#")[0]);
  const srcBytes = await srcFile.bytes();
  const { wavBytes, leadInSeconds, loopDurationSeconds } = prependSilenceToWavBytes(
    srcBytes,
    leadInMs,
  );
  const filename = `tot_preroll_${Date.now()}_${++prerollFileSeq}.wav`;
  const tempFile = new File(Paths.cache, filename);
  tempFile.write(wavBytes);
  const output = createScheduledPrerollNativeOutput(
    loopOutput,
    tempFile.uri,
    leadInSeconds,
    loopDurationSeconds,
  );
  return { output, leadInSeconds };
}
