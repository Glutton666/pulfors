import { muteAtPassEnd } from "@/lib/native-loop-end";
import { Platform } from "react-native";
import { createAudioPlayer } from "expo-audio";
import type { AudioPlayer , AudioSource } from "expo-audio";
import { safePlayAndConfirm, safePlayWithVolume } from "./audio-utils";

export type NativePlayer = AudioPlayer & { remove?: () => void };
export type NativePool = Record<string, NativePlayer> | {
  highA: NativePlayer; highB: NativePlayer; highC: NativePlayer; highD: NativePlayer;
  lowA: NativePlayer; lowB: NativePlayer; lowC: NativePlayer; lowD: NativePlayer;
  strongA: NativePlayer; strongB: NativePlayer; strongC: NativePlayer; strongD: NativePlayer;
};
export type NativeSoundSetDefinition = {
  high: AudioSource;
  low: AudioSource;
  strong: AudioSource;
};

export interface NativeOutputResource {
  player: NativePlayer;
  uri: string;
  stop: () => void;
  release: () => void;
  setVolume: (volume: number) => void;
  isRunning: () => boolean;
  getPositionSeconds: () => number;
  /** See lib/output-delay.ts. Only for positions that tell what is being heard. */
  outputDelay?: "usual" | "aligned";
  endAtLoopBoundary: (remainingSeconds: number, passSeconds: number) => void;
  /** Before playing: begin inside the file. Later passes play from its start. */
  startFrom?: (seconds: number) => Promise<void>;
  /** Resolves once play() will sound without loading first, or after a short limit. */
  ready?: () => Promise<void>;
  playAndConfirm: (label?: string) => Promise<boolean>;
}

/** A sound is still on its way to the speaker after the player has handed it over. */
const PLAY_OUT_MS = 150;
/** A sound that loads for longer than this starts without waiting any further. */
const READY_LIMIT_MS = 1500;

export function createNativeAudioOutput() {
  const released = new WeakSet<object>();
  const createPlayer = (
    source: Parameters<typeof createAudioPlayer>[0],
    options?: Parameters<typeof createAudioPlayer>[1],
  ) => createAudioPlayer(source, options);
  const releasePlayer = (player: NativePlayer | null | undefined) => {
    if (!player || released.has(player)) return;
    released.add(player);
    // Callers pause first. remove() must precede release(): see
    // lib/dispose-audio-player.ts for what each one leaves behind.
    try { player.remove?.(); } catch {}
    try { player.release(); } catch {}
  };
  const rendered = (
    uri: string,
    volume = 1,
    releaseUri?: (uri: string) => void,
  ): NativeOutputResource => {
    const player = createAudioPlayer(uri);
    player.loop = true;
    player.volume = Math.max(0, Math.min(1, volume));
    let stopped = false;
    let releasedResource = false;
    let playbackStarted = false;
    let cancelLoopEnd: (() => void) | null = null;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      cancelLoopEnd?.();
      try { player.pause(); } catch {}
    };
    return {
      player,
      uri,
      stop,
      release: () => {
        if (releasedResource) return;
        releasedResource = true;
        stop();
        releasePlayer(player);
        releaseUri?.(uri);
      },
      setVolume: (nextVolume) => {
        player.volume = Math.max(0, Math.min(1, nextVolume));
      },
      isRunning: () => player.playing,
      // Android's player takes the output's delay out of its position; iOS is not known to.
      outputDelay: Platform.OS === "android" ? "usual" : undefined,
      getPositionSeconds: () => {
        if (stopped || releasedResource) return NaN;
        try {
          const position = player.currentTime;
          if (!Number.isFinite(position)) return NaN;
          // Wait for native playback readiness, not merely play().
          // Once started, transient status flips must not reset the clock.
          if (!playbackStarted && (position > 0 || player.playing)) playbackStarted = true;
          // Stay outside the engine's 1ms tick tolerance while loading.
          return playbackStarted ? position : -0.01;
        } catch {
          return NaN;
        }
      },
      endAtLoopBoundary: (remainingSeconds, passSeconds) => {
        if (stopped) return;
        cancelLoopEnd?.();
        cancelLoopEnd = muteAtPassEnd({
          // Android reports what is being heard, while the click of the next pass
          // is handed over some 100 ms before that. The measure clock started
          // with the player, so it tells the moment in time.
          readPosition: () => (Platform.OS === "android" ? NaN : player.currentTime),
          remainingSeconds,
          passSeconds,
          mute: () => { if (!stopped) player.volume = 0; },
        });
      },
      startFrom: async (seconds) => {
        // iOS raises an error for a seek on an item that is not ready yet.
        const deadline = Date.now() + 2000;
        while (!player.isLoaded) {
          if (stopped || Date.now() > deadline) throw new Error("Rendered audio did not load in time");
          await new Promise<void>((resolve) => setTimeout(resolve, 5));
        }
        await player.seekTo(seconds, 0, 0);
      },
      ready: async () => {
        const deadline = Date.now() + READY_LIMIT_MS;
        while (!stopped && !player.isLoaded && Date.now() < deadline) {
          await new Promise<void>((resolve) => setTimeout(resolve, 5));
        }
      },
      playAndConfirm: (label = "native.output") => safePlayAndConfirm(player, label),
    };
  };
  const createPool = (definition: NativeSoundSetDefinition): NativePool => ({
    highA: createAudioPlayer(definition.high), highB: createAudioPlayer(definition.high),
    highC: createAudioPlayer(definition.high), highD: createAudioPlayer(definition.high),
    lowA: createAudioPlayer(definition.low), lowB: createAudioPlayer(definition.low),
    lowC: createAudioPlayer(definition.low), lowD: createAudioPlayer(definition.low),
    strongA: createAudioPlayer(definition.strong), strongB: createAudioPlayer(definition.strong),
    strongC: createAudioPlayer(definition.strong), strongD: createAudioPlayer(definition.strong),
  });
  const disposePool = (pool: NativePool) => {
    for (const player of Object.values(pool) as NativePlayer[]) {
      try { player.pause(); } catch {}
      releasePlayer(player);
    }
  };
  /** Players waiting silently at their start. */
  const cued = new WeakSet<NativePlayer>();
  /** Players polygon has started before. */
  const used = new WeakSet<NativePlayer>();
  const rewinds = new Map<NativePlayer, ReturnType<typeof setTimeout>>();
  const cancelRewind = (player: NativePlayer) => {
    clearTimeout(rewinds.get(player));
    rewinds.delete(player);
  };
  const stopPool = (pool: NativePool) => {
    for (const player of Object.values(pool) as NativePlayer[]) {
      // Other modes share these players and may use them before polygon does again.
      cued.delete(player);
      cancelRewind(player);
      try { player.pause(); } catch {}
    }
  };
  const play = (player: NativePlayer, volume = 1): boolean => {
    try {
      safePlayWithVolume(player, volume, "polygon.beat");
      return true;
    } catch {
      return false;
    }
  };
  /**
   * A player that reached its end stays there: playing it again makes no sound
   * until it is rewound. Pausing first keeps the rewind itself silent.
   */
  const cue = (player: NativePlayer) => {
    try {
      // Not at its start any more when another mode has used it since.
      if (cued.has(player) && player.currentTime === 0) return;
      // A sound that has only just started also reads 0, so this holds for unused players only.
      if (used.has(player) || player.currentTime !== 0) {
        player.pause();
        void Promise.resolve(player.seekTo(0)).catch(() => {});
      }
      cued.add(player);
    } catch {}
  };
  /** How long a player is left alone after its start, so that a rewind never cuts its sound. */
  const ringMs = (player: NativePlayer) => {
    const lengthMs = Number(player.duration) * 1000;
    return (lengthMs > 0 ? Math.min(lengthMs, 600) : 100) + PLAY_OUT_MS;
  };
  const polygon = (
    pools: Record<string, NativePool>,
    soundSet: string,
    role: "strong" | "high" | "low",
    volume: number,
    cursors: Map<string, number>,
  ): boolean => {
    const pool = pools[soundSet] ?? pools.classic;
    if (!pool) return false;
    const names = role === "strong"
      ? ["strongA", "strongB", "strongC", "strongD"]
      : role === "high" ? ["highA", "highB", "highC", "highD"] : ["lowA", "lowB", "lowC", "lowD"];
    const key = `${soundSet}:${role}`;
    const index = cursors.get(key) ?? 0;
    cursors.set(key, (index + 1) % names.length);
    const slots = pool as Record<string, NativePlayer>;
    const player = slots[names[index]];
    if (!player) return false;
    cancelRewind(player);
    // Only needed for its first sound, or when more sounds ring at once than there are players.
    cue(player);
    cued.delete(player);
    const played = play(player, volume);
    used.add(player);
    // Rewinding takes a moment, so it is done as soon as the sound is over, not at the next hit.
    rewinds.set(player, setTimeout(() => {
      rewinds.delete(player);
      cue(player);
    }, ringMs(player)));
    return played;
  };
  return { rendered, play, polygon, createPlayer, releasePlayer, createPool, stopPool, disposePool };
}

export type NativeAudioOutput = ReturnType<typeof createNativeAudioOutput>;