import { createAudioPlayer, type AudioPlayer, type AudioSource } from "expo-audio";
import { safePlay } from "@/lib/audio-utils";

/** One measure of the sound set editor uses at most three different sounds. */
export const PREVIEW_PLAYER_LIMIT = 3;

export interface PreviewPlayerCache {
  /** Makes the player ahead of time, so its first hit is not late. */
  prepare: (source: number) => AudioPlayer | null;
  play: (source: number, label: string) => void;
  stop: () => void;
  release: () => void;
}

/**
 * Players for listening to built-in sounds, made when a sound is asked for.
 *
 * Android gives one app about 40 audio tracks, and every player holds one even
 * while it is silent. A player for each built-in sound would pass that limit
 * and leave the previews, and the metronome itself, without sound. So only the
 * sounds heard last keep their player.
 */
export function createPreviewPlayerCache(limit = PREVIEW_PLAYER_LIMIT): PreviewPlayerCache {
  // Map order is the order of use: the first entry is the one heard longest ago.
  const players = new Map<number, AudioPlayer>();
  const drop = (player: AudioPlayer) => {
    try { player.pause(); } catch {}
    try { player.remove(); } catch {}
  };

  const prepare = (source: number): AudioPlayer | null => {
    let player = players.get(source);
    if (player) {
      players.delete(source);
      players.set(source, player);
      return player;
    }
    // Release first: the new player may need the track the old one holds.
    while (players.size >= limit) {
      const [oldest, unused] = players.entries().next().value!;
      players.delete(oldest);
      drop(unused);
    }
    try { player = createAudioPlayer(source as AudioSource); } catch { return null; }
    players.set(source, player);
    return player;
  };

  return {
    prepare,
    play(source, label) {
      const isNew = !players.has(source);
      const player = prepare(source);
      if (!player) return;
      // A player that was just made starts by itself once its sound is loaded.
      if (!isNew) { try { void player.seekTo(0); } catch {} }
      safePlay(player, label);
    },
    stop() {
      players.forEach(player => { try { player.pause(); } catch {} });
    },
    release() {
      players.forEach(drop);
      players.clear();
    },
  };
}
