import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import type { AudioSource } from "expo-audio";
import { BUILTIN_POOL_SIZE, pickSoundSetPlayer, type BuiltinPlayers, type SoundSetPlayers } from "@/hooks/useAudioPlayers";
import { getRenderSampleRate, releaseRenderedWav, saveRenderedWav } from "@/lib/audio-renderer";
import { logger } from "@/lib/logger";
import { soundSets } from "@/lib/metronome-engine";
import { levelSoundFilePCM, volumeBoost } from "@/lib/metronome-volume";
import { getDecodedPCM } from "@/lib/pcm-cache";
import { loadPCM } from "@/lib/pcm-loader";

const ROLES = ["strong", "high", "low"] as const;
type Sources = Record<(typeof ROLES)[number], AudioSource>;

/** Lets a volume drag settle before new files are made. */
const SETTLE_MS = 200;
let fileSequence = 0;

export function setPoolSources(pool: SoundSetPlayers, sources: Sources): void {
  for (const role of ROLES) {
    for (let i = 0; i < BUILTIN_POOL_SIZE; i++) {
      // The pool may have been released since; its other players do not matter then.
      try {
        const player = pickSoundSetPlayer(pool, role, i);
        // A player that finished still wants to play, so a new source would sound at once.
        player.pause();
        player.replace(sources[role]);
      } catch {}
    }
  }
}

/**
 * The bundled files are quieter than what the other modes play, and a player
 * cannot go past full volume. So polygon mode in the app plays copies at the
 * same level as the other modes, louder still above 100%. The existing players
 * switch to them, because more players would run into Android's limit on open
 * tracks. They go back to the bundled files when polygon mode closes, since the
 * other modes share these players.
 */
export function useLeveledPolygonPools(
  enabled: boolean,
  volume: number,
  layers: readonly { soundSet: string }[],
  allPlayersRef: React.MutableRefObject<BuiltinPlayers>,
  /** Checked again when playback starts: an idle pool may have been released and remade. */
  playing: boolean,
): void {
  const active = Platform.OS !== "web" && enabled;
  const boost = volumeBoost(volume);
  // Unknown sets play the classic pool, like the polygon output does.
  const setsKey = [...new Set(layers.map(layer => (layer.soundSet in soundSets ? layer.soundSet : "classic")))]
    .sort().join(",");
  const leveledRef = useRef(new Map<string, { pool: SoundSetPlayers; boost: number; uris: string[] }>());

  useEffect(() => {
    const leveled = leveledRef.current;
    const restore = (key: string) => {
      const entry = leveled.get(key);
      if (!entry) return;
      leveled.delete(key);
      setPoolSources(entry.pool, soundSets[key as keyof typeof soundSets] as Sources);
      entry.uris.forEach(releaseRenderedWav);
    };
    const wanted = active ? setsKey.split(",").filter(Boolean) : [];
    for (const key of [...leveled.keys()]) if (!wanted.includes(key)) restore(key);
    if (wanted.length === 0) return;

    let cancelled = false;
    const prepare = async (key: string) => {
      const pool = allPlayersRef.current[key as keyof BuiltinPlayers];
      const current = leveled.get(key);
      if (!pool || (current?.pool === pool && current.boost === boost)) return;
      const definition = soundSets[key as keyof typeof soundSets] as Sources;
      const uris: string[] = [];
      try {
        const sources = {} as Sources;
        for (const role of ROLES) {
          const source = definition[role] as number;
          const raw = await getDecodedPCM(
            `raw:asset:${String(source)}`,
            signal => loadPCM({ kind: "asset", source }, signal),
          );
          if (cancelled) break;
          const uri = await saveRenderedWav(
            levelSoundFilePCM(raw, boost, getRenderSampleRate()),
            `polygon_level_${++fileSequence}.wav`,
          );
          uris.push(uri);
          sources[role] = { uri };
          if (cancelled) break;
        }
        if (cancelled) { uris.forEach(releaseRenderedWav); return; }
        setPoolSources(pool, sources);
        leveled.get(key)?.uris.forEach(releaseRenderedWav);
        leveled.set(key, { pool, boost, uris });
      } catch (error) {
        uris.forEach(releaseRenderedWav);
        // The bundled files stay in place, so polygon still plays, only quieter.
        logger.warn("[polygon] leveled sounds failed:", error);
      }
    };
    // On opening, nothing is leveled yet: start at once, before the first beat if possible.
    const timer = setTimeout(() => { wanted.forEach(key => void prepare(key)); }, leveled.size > 0 ? SETTLE_MS : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active, allPlayersRef, boost, setsKey, playing]);

  useEffect(() => {
    const leveled = leveledRef.current;
    return () => {
      for (const [key, entry] of leveled) {
        setPoolSources(entry.pool, soundSets[key as keyof typeof soundSets] as Sources);
        entry.uris.forEach(releaseRenderedWav);
      }
      leveled.clear();
    };
  }, []);
}
