const mockState: {
  values: Record<string, string>;
  failKey: string | null;
  files: string[];
  cleanupGate: Promise<void> | null;
  cleanupStarted: (() => void) | null;
  sequence: number;
} = { values: {}, failKey: null, files: [], cleanupGate: null, cleanupStarted: null, sequence: 0 };

jest.mock("../lib/profile-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockState.values[key] ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      if (mockState.failKey === key) { mockState.failKey = null; throw new Error("storage failure"); }
      mockState.values[key] = value;
    }),
    removeItem: jest.fn(async (key: string) => { delete mockState.values[key]; }),
  },
}));
jest.mock("../lib/audio-renderer", () => ({
  saveRenderedWav: jest.fn(async () => "blob:temporary"),
  releaseRenderedWav: jest.fn(),
}));
jest.mock("../lib/setup-draft-files", () => ({
  cleanupPromotedSetupDraftFile: jest.fn(async (uri: string) => {
    mockState.files.push(uri);
    mockState.cleanupStarted?.();
    if (mockState.cleanupGate) await mockState.cleanupGate;
  }),
  cleanupSetupDraftFiles: jest.fn(async () => {}),
  promoteSetupDraftFile: jest.fn(async (token: string) => `file:///committed/${token}.wav`),
  storeSetupDraftFile: jest.fn(async () => `draft-${++mockState.sequence}`),
}));

import Storage from "../lib/profile-storage";
import { deleteSoundLibraryGroup, deleteSoundLibrarySample } from "../lib/sound-library-management";
import { loadSoundLibraryGroups, saveSoundLibraryGroup } from "../lib/sound-library-groups";
import { loadExtractedSamples, saveExtractedSample } from "../lib/extracted-samples";
import { cleanupPromotedSetupDraftFile } from "../lib/setup-draft-files";
import { collectAllAudioUris } from "../lib/backup/shared";
import { EXTRACTED_SAMPLES_KEY, SOUND_LIBRARY_GROUPS_KEY, type ExtractedSample, type SoundLibraryGroup } from "../lib/extracted-sample-types";
import { DEFAULT_EXTRACTION_EFFECTS } from "../lib/sample-extraction-pure";

const sample = (id: string, revision = "rev-1"): ExtractedSample => ({
  id, revision, name: `Sound ${id}`,
  sourceUri: `file:///committed/${id}-source.wav`,
  sampleUri: `file:///committed/${id}-processed.wav`,
  sourceDuration: 3, start: 1, end: 1.2, duration: 0.2,
  effects: { ...DEFAULT_EXTRACTION_EFFECTS },
});
const group = (id: string, sampleIds: string[]): SoundLibraryGroup => ({ id, name: `Set ${id}`, sampleIds });

beforeEach(() => {
  mockState.values = {};
  mockState.failKey = null;
  mockState.files = [];
  mockState.cleanupGate = null;
  mockState.cleanupStarted = null;
  mockState.sequence = 0;
  jest.clearAllMocks();
  (Storage.getItem as jest.Mock).mockImplementation(async key => mockState.values[key] ?? null);
  (Storage.setItem as jest.Mock).mockImplementation(async (key, value) => {
    if (mockState.failKey === key) { mockState.failKey = null; throw new Error("storage failure"); }
    mockState.values[key] = value;
  });
  (Storage.removeItem as jest.Mock).mockImplementation(async key => { delete mockState.values[key]; });
});

async function seed(samples: ExtractedSample[], groups: SoundLibraryGroup[]) {
  mockState.values[EXTRACTED_SAMPLES_KEY] = JSON.stringify(samples);
  mockState.values[SOUND_LIBRARY_GROUPS_KEY] = JSON.stringify(groups);
}

test("deleting a sound removes its set memberships, drops empty sets, and cleans only its own audio", async () => {
  const a = sample("a"), b = sample("b");
  await seed([a, b], [group("only-a", ["a"]), group("a-and-b", ["a", "b"])]);
  mockState.values.metronome_custom_sound_sets_v1 = JSON.stringify({ separateCopy: "file:///already-applied.wav" });
  const result = await deleteSoundLibrarySample(a);

  expect(result.samples).toEqual([b]);
  expect(result.groups).toEqual([group("a-and-b", ["b"])]);
  expect(await loadExtractedSamples()).toEqual([b]);
  expect(await loadSoundLibraryGroups()).toEqual([group("a-and-b", ["b"])]);
  expect(mockState.files.sort()).toEqual([a.sampleUri, a.sourceUri].sort());
  expect(mockState.files).not.toContain("file:///already-applied.wav");
  expect(mockState.values.metronome_custom_sound_sets_v1).toContain("already-applied.wav");
  const backupUris = collectAllAudioUris(mockState.values);
  expect([...backupUris.values()]).toEqual(expect.arrayContaining([b.sourceUri, b.sampleUri]));
  expect([...backupUris.values()]).not.toContain(a.sourceUri);
  expect([...backupUris.values()]).not.toContain(a.sampleUri);
});

test("deleting a library set keeps member samples and applied audio untouched", async () => {
  const a = sample("a");
  const set = group("set-a", ["a"]);
  await seed([a], [set]);
  const updated = await deleteSoundLibraryGroup(set);

  expect(updated).toEqual([]);
  expect(await loadExtractedSamples()).toEqual([a]);
  expect(await loadSoundLibraryGroups()).toEqual([]);
  expect(cleanupPromotedSetupDraftFile).not.toHaveBeenCalled();
});

test("failed sample registry write restores set membership and preserves files", async () => {
  const a = sample("a");
  const set = group("set-a", ["a"]);
  await seed([a], [set]);
  mockState.failKey = EXTRACTED_SAMPLES_KEY;

  await expect(deleteSoundLibrarySample(a)).rejects.toThrow("storage failure");
  expect(await loadExtractedSamples()).toEqual([a]);
  expect(await loadSoundLibraryGroups()).toEqual([set]);
  expect(cleanupPromotedSetupDraftFile).not.toHaveBeenCalled();
});

test("stale sound or set deletion cannot remove a newer edit", async () => {
  const a = sample("a"), currentSet = group("set-a", ["a"]);
  await seed([a], [currentSet]);
  await expect(deleteSoundLibrarySample({ ...a, revision: "old-revision" })).rejects.toThrow("deleteConflict");
  await expect(deleteSoundLibraryGroup({ ...currentSet, name: "Old name" })).rejects.toThrow("deleteConflict");
  expect(await loadExtractedSamples()).toEqual([a]);
  expect(await loadSoundLibraryGroups()).toEqual([currentSet]);
  expect(cleanupPromotedSetupDraftFile).not.toHaveBeenCalled();
});

test("a file still referenced by another sample is retained without blocking library deletion", async () => {
  const a = sample("a"), b = { ...sample("b"), sourceUri: sample("a").sourceUri };
  await seed([a, b], []);
  const result = await deleteSoundLibrarySample(a);

  expect(result.samples).toEqual([b]);
  expect(result.cleanupPending).toBe(true);
  expect(mockState.files).toEqual([a.sampleUri]);
  expect(mockState.files).not.toContain(a.sourceUri);
});

test("set saves wait for a deletion and cannot re-add its removed sound", async () => {
  const a = sample("a");
  await seed([a], []);
  let release!: () => void;
  let started!: () => void;
  const cleanupStarted = new Promise<void>(resolve => { started = resolve; });
  mockState.cleanupGate = new Promise<void>(resolve => { release = resolve; });
  mockState.cleanupStarted = started;
  const deletion = deleteSoundLibrarySample(a);
  await cleanupStarted;
  const save = saveSoundLibraryGroup("Late set", ["a"]);
  release();
  await deletion;
  await expect(save).rejects.toThrow("Missing sound");
  expect(await loadSoundLibraryGroups()).toEqual([]);
});

test("sample saving and deletion share a serialized mutation path", async () => {
  const a = sample("a");
  await seed([a], []);
  const save = saveExtractedSample({
    pcm: new Float32Array(44100 * 3).fill(0.2), start: 1, end: 1.2,
    effects: DEFAULT_EXTRACTION_EFFECTS, name: "replacement", previous: a,
  });
  // The storage save is asynchronous and enters the common mutation queue.
  const deletion = deleteSoundLibrarySample(a);
  const saved = await save;
  await expect(deletion).rejects.toThrow("deleteConflict");
  expect(await loadExtractedSamples()).toEqual([saved]);
  expect(cleanupPromotedSetupDraftFile).toHaveBeenCalledWith(a.sourceUri);
});
