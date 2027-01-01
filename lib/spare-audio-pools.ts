/**
 * Android gives one app 40 audio tracks. The metronome keeps 12 for each sound
 * set it has lately played, so screens with many players of their own (drum
 * kit, sound set editor) ask for the sets not in use to be given back first.
 */
const trimmers = new Set<() => void>();

export function registerSpareAudioPools(trim: () => void): () => void {
  trimmers.add(trim);
  return () => { trimmers.delete(trim); };
}

export function releaseSpareAudioPools(): void {
  for (const trim of trimmers) trim();
}
