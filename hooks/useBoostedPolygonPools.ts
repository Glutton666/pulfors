import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import type { AudioSource } from "expo-audio";
import { BUILTIN_POOL_SIZE, pickSoundSetPlayer, type BuiltinPlayers, type SoundSetPlayers } from "@/hooks/useAudioPlayers";
import { getRenderSampleRate, releaseRenderedWav, saveRenderedWav } from "@/lib/audio-renderer";
import { logger } from "@/lib/logger";
import { soundSets } from "@/lib/metronome-engine";
import { boostSoundFilePCM, volumeBoost } from "@/lib/metronome-volume";
import { getDecodedPCM } from "@/lib/pcm-cache";
import { loadPCM } from "@/lib/pcm-loader";

const ROLES = ["strong", "high", "low"] as const;
type Sources = Record<(typeof ROLES)[number], AudioSource>;

/** Lets a volume drag settle before new files are made. */
const SETTLE_MS = 200;
let fileSequence = 0;

function setPoolSources(pool: SoundSetPlayers, sources: Sources): void {
  for (const role of ROLES) {
    for (let i = 0; i < BUILTIN_POOL_SIZE; i++) {
      // The pool may have been released since; its other players do not matter then.
      try { pickSoundSetPlayer(pool, role, i).replace(sources[role]); } catch {}
    }
  }
}

/**
 * Above 100% volume, polygon mode in the app needs louder files: its players
 * cannot go past full volume. The existing players switch to them, because more
 * players would run into Android's limit on open tracks. Everything goes back
 * to the bundled files at 100% or when polygon mode closes, since the other
 * modes share these players.
 */
export function useBoostedPolygonPools(
  enabled: boolean,
  volume: number,
  layers: readonly { soundSet: string }[],
  allPlayersRef: React.MutableRefObject<BuiltinPlayers>,
  /** Checked again when playback starts: an idle pool may have been released and remade. */
  playing: boolean,
): void {
  const boost = Platform.OS !== "web" && enabled ? volumeBoost(volume) : 0;
  // Unknown sets play the classic pool, like the polygon output does.
  const setsKey = [...new Set(layers.map(layer => (layer.soundSet in soundSets ? layer.soundSet : "classic")))]
    .sort().join(",");
  const boostedRef = useRef(new Map<string, { pool: SoundSetPlayers; boost: number; uris: string[] }>());

  useEffect(() => {
    const boosted = boostedRef.current;
    const restore = (key: string) => {
      const entry = boosted.get(key);
      if (!entry) return;
      boosted.delete(key);
      setPoolSources(entry.pool, soundSets[key as keyof typeof soundSets] as Sources);
      entry.uris.forEach(releaseRenderedWav);
    };
    const wanted = boost > 0 ? setsKey.split(",").filter(Boolean) : [];
    for (const key of [...boosted.keys()]) if (!wanted.includes(key)) restore(key);
    if (wanted.length === 0) return;

    let cancelled = false;
    const prepare = async (key: string) => {
      const pool = allPlayersRef.current[key as keyof BuiltinPlayers];
      const current = boosted.get(key);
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
            boostSoundFilePCM(raw, boost, getRenderSampleRate()),
            `polygon_boost_${++fileSequence}.wav`,
          );
          uris.push(uri);
          sources[role] = { uri };
          if (cancelled) break;
        }
        if (cancelled) { uris.forEach(releaseRenderedWav); return; }
        setPoolSources(pool, sources);
        boosted.get(key)?.uris.forEach(releaseRenderedWav);
        boosted.set(key, { pool, boost, uris });
      } catch (error) {
        uris.forEach(releaseRenderedWav);
        // The bundled files stay in place, so polygon still plays at 100%.
        logger.warn("[polygon] boosted sounds failed:", error);
      }
    };
    const timer = setTimeout(() => { wanted.forEach(key => void prepare(key)); }, SETTLE_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [allPlayersRef, boost, setsKey, playing]);

  useEffect(() => {
    const boosted = boostedRef.current;
    return () => {
      for (const [key, entry] of boosted) {
        setPoolSources(entry.pool, soundSets[key as keyof typeof soundSets] as Sources);
        entry.uris.forEach(releaseRenderedWav);
      }
      boosted.clear();
    };
  }, []);
}
