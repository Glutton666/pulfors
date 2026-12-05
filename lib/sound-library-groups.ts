import Storage from "./profile-storage";
import { loadExtractedSamples, withExtractedSampleMutation } from "./extracted-samples";
import { SOUND_LIBRARY_GROUPS_KEY, validateSoundLibraryGroups, type SoundLibraryGroup } from "./extracted-sample-types";

export async function loadSoundLibraryGroups(): Promise<SoundLibraryGroup[]> {
  const raw = await Storage.getItem(SOUND_LIBRARY_GROUPS_KEY);
  return raw ? validateSoundLibraryGroups(JSON.parse(raw)) : [];
}
export function saveSoundLibraryGroup(name: string, sampleIds: string[], previousId?: string): Promise<SoundLibraryGroup> {
  return withExtractedSampleMutation(async () => {
    const samples = await loadExtractedSamples();
    if (sampleIds.some(id => !samples.some(sample => sample.id === id))) throw new Error("Missing sound");
    const groups = await loadSoundLibraryGroups();
    if (previousId && !groups.some(group => group.id === previousId)) throw new Error("Missing group");
    const group = { id: previousId ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, name, sampleIds };
    const updated = validateSoundLibraryGroups([...groups.filter(item => item.id !== group.id), group]);
    await Storage.setItem(SOUND_LIBRARY_GROUPS_KEY, JSON.stringify(updated));
    return updated.find(item => item.id === group.id)!;
  });
}
