import { useCallback, useEffect, useState } from "react";
import { useTonePreview, type PrepareTonePreview } from "@/hooks/useTonePreview";
import type { SoundSet } from "@/lib/storage";

const SAMPLE_RATE = 44_100;
const STEP_SECONDS = 0.3;
/** Strong, normal, accent, normal: one short measure of the sound set. */
const PHRASE = [0, 2, 1, 2] as const;

/** Plays a sound set as one short measure, with the user's own tone and volume. */
export function useSoundPhrasePreview(prepareTone: PrepareTonePreview, soundSet: SoundSet) {
  const prepare = useCallback<PrepareTonePreview>(async (set, _role, signal) => {
    const hits = await Promise.all(PHRASE.map((role) => prepareTone(set, role, signal)));
    const starts = PHRASE.map((_role, index) => Math.round(index * STEP_SECONDS * SAMPLE_RATE));
    const pcm = new Float32Array(Math.max(...hits.map((hit, index) => starts[index] + hit.pcm.length)));
    hits.forEach((hit, index) => {
      for (let i = 0; i < hit.pcm.length; i++) pcm[starts[index] + i] += hit.pcm[i];
    });
    for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-1, Math.min(1, pcm[i]));
    return { pcm, outputGain: hits[0].outputGain };
  }, [prepareTone]);
  const { play, stop, unlock } = useTonePreview(prepare, soundSet);
  const [request, setRequest] = useState<{ set: SoundSet } | null>(null);
  // Choosing a sound commits first; playing earlier would be cancelled by it.
  useEffect(() => { if (request) void play(request.set, 0); }, [play, request]);
  const preview = useCallback((set: SoundSet) => {
    unlock();
    setRequest({ set });
  }, [unlock]);
  return { preview, stop };
}
