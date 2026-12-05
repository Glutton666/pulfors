import Storage from "./profile-storage";
import { cleanupPromotedSetupDraftFile } from "./setup-draft-files";
import { EXTRACTED_SAMPLES_KEY, SOUND_LIBRARY_GROUPS_KEY, validateExtractedSamples, type ExtractedSample, type SoundLibraryGroup } from "./extracted-sample-types";
import { loadExtractedSamples, withExtractedSampleMutation } from "./extracted-samples";
import { loadSoundLibraryGroups } from "./sound-library-groups";

export type DeleteLibrarySampleResult = {
  samples: ExtractedSample[];
  groups: SoundLibraryGroup[];
  cleanupPending: boolean;
};

/** Removes a sound from the library and its groups before reclaiming its own files. */
export function deleteSoundLibrarySample(sample: ExtractedSample): Promise<DeleteLibrarySampleResult> {
  return withExtractedSampleMutation(async () => {
    const [entries, groups, previousGroupsRaw] = await Promise.all([
      loadExtractedSamples(),
      loadSoundLibraryGroups(),
      Storage.getItem(SOUND_LIBRARY_GROUPS_KEY),
    ]);
    const current = entries.find(item => item.id === sample.id);
    if (!current || current.revision !== sample.revision) throw new Error("deleteConflict");

    const samples = entries.filter(item => item.id !== sample.id);
    const groupsWithoutSample = groups
      .map(group => ({ ...group, sampleIds: group.sampleIds.filter(id => id !== sample.id) }))
      .filter(group => group.sampleIds.length > 0);
    const groupsChanged = groupsWithoutSample.length !== groups.length
      || groups.some(group => group.sampleIds.join("\0")
        !== groupsWithoutSample.find(updated => updated.id === group.id)?.sampleIds.join("\0"));

    if (groupsChanged) await Storage.setItem(SOUND_LIBRARY_GROUPS_KEY, JSON.stringify(groupsWithoutSample));
    try {
      await Storage.setItem(EXTRACTED_SAMPLES_KEY, JSON.stringify(validateExtractedSamples(samples)));
    } catch (error) {
      if (groupsChanged) {
        try {
          if (previousGroupsRaw === null) await Storage.removeItem(SOUND_LIBRARY_GROUPS_KEY);
          else await Storage.setItem(SOUND_LIBRARY_GROUPS_KEY, previousGroupsRaw);
        } catch {
          // A missing group membership is safer than a group pointing at a deleted sound.
        }
      }
      throw error;
    }

    const stillReferenced = new Set(samples.flatMap(entry => [entry.sourceUri, entry.sampleUri]));
    const sampleFiles = [...new Set([current.sourceUri, current.sampleUri])];
    const ownedFiles = sampleFiles
      .filter(uri => !stillReferenced.has(uri));
    const cleanup = await Promise.allSettled(ownedFiles.map(cleanupPromotedSetupDraftFile));
    return {
      samples,
      groups: groupsWithoutSample,
      cleanupPending: cleanup.some(result => result.status === "rejected")
        || sampleFiles.some(uri => stillReferenced.has(uri)),
    };
  });
}

/** Deleting a library set never deletes its member sounds or applied copies. */
export function deleteSoundLibraryGroup(group: SoundLibraryGroup): Promise<SoundLibraryGroup[]> {
  return withExtractedSampleMutation(async () => {
    const current = await loadSoundLibraryGroups();
    const saved = current.find(item => item.id === group.id);
    if (!saved || saved.name !== group.name || saved.sampleIds.join("\0") !== group.sampleIds.join("\0")) {
      throw new Error("deleteConflict");
    }
    const updated = current.filter(item => item.id !== group.id);
    await Storage.setItem(SOUND_LIBRARY_GROUPS_KEY, JSON.stringify(updated));
    return updated;
  });
}
