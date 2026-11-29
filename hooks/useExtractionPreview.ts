import { useCallback, useEffect, useRef, useState } from "react";
import { useAudioPlayer } from "expo-audio";
import { releaseRenderedWav, saveRenderedWav } from "@/lib/audio-renderer";
import { startNotePreview } from "@/lib/note-preview-playback";

export function useExtractionPreview() {
  const player = useAudioPlayer(null);
  const latest = useRef(player); latest.current = player;
  const generation = useRef(0);
  const uri = useRef<string | null>(null);
  const alive = useRef(true);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const stop = useCallback(() => {
    generation.current++;
    try { latest.current.pause(); } catch {}
    if (uri.current) releaseRenderedWav(uri.current);
    uri.current = null;
    if (alive.current) setPlaying(false);
  }, []);
  const play = useCallback(async (pcm: Float32Array, loop = false) => {
    stop(); setError("");
    const ticket = generation.current;
    try {
      const prepared = await saveRenderedWav(pcm, `extract-preview-${Date.now()}-${ticket}.wav`);
      if (!alive.current || ticket !== generation.current) { releaseRenderedWav(prepared); return; }
      uri.current = prepared;
      latest.current.loop = loop;
      const accepted = await startNotePreview(latest.current, prepared, 0,
        () => !alive.current || generation.current !== ticket);
      if (accepted && alive.current && ticket === generation.current) setPlaying(true);
    } catch {
      if (alive.current && ticket === generation.current) { stop(); setError("previewError"); }
    }
  }, [stop]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; stop(); };
  }, [stop]);
  return { play, stop, playing, error };
}
