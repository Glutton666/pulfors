jest.mock("../lib/profile-storage", () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) },
}));
jest.mock("../lib/audio-renderer", () => ({
  saveRenderedWav: jest.fn(async () => "blob:temporary"), releaseRenderedWav: jest.fn(),
}));
jest.mock("../lib/setup-draft-files", () => {
  let count = 0;
  return {
    storeSetupDraftFile: jest.fn(async () => `token-${++count}`),
    promoteSetupDraftFile: jest.fn(async (token: string) => `file:///committed/${token}.wav`),
    cleanupSetupDraftFiles: jest.fn(async () => {}),
    cleanupPromotedSetupDraftFile: jest.fn(async () => {}),
  };
});
import Storage from "../lib/profile-storage";
import { loadExtractedSamples, saveExtractedSample } from "../lib/extracted-samples";
import { cleanupPromotedSetupDraftFile } from "../lib/setup-draft-files";
import { DEFAULT_EXTRACTION_EFFECTS } from "../lib/sample-extraction-pure";
import { validateExtractedSamples } from "../lib/extracted-sample-types";
import { audioAssetKey, collectAllAudioUris, remapDataUris, sanitizeBackupData } from "../lib/backup/shared";
import { EXTRACTED_SAMPLES_KEY } from "../lib/extracted-sample-types";

let saved: string | null;
beforeEach(() => {
  saved = null; jest.clearAllMocks();
  (Storage.getItem as jest.Mock).mockImplementation(async () => saved);
  (Storage.setItem as jest.Mock).mockImplementation(async (_key, value) => { saved = value; });
});
const input = () => ({ pcm: new Float32Array(44100 * 12).fill(0.3), start: 5, end: 5.3, effects: DEFAULT_EXTRACTION_EFFECTS, name: "Tap" });
test("stores only selected region plus bounded margins and restores edit settings", async () => {
  const entry = await saveExtractedSample(input());
  expect(entry.sourceDuration).toBeCloseTo(6.3);
  expect(entry.start).toBe(3);
  expect(entry.end).toBeCloseTo(3.3);
  expect((await loadExtractedSamples())[0]).toEqual(entry);
  expect(entry.sourceUri).not.toBe(entry.sampleUri);
});
test("each sample has independent source files; edit is limited to retained source", async () => {
  const a = await saveExtractedSample(input()), b = await saveExtractedSample(input());
  expect(a.sourceUri).not.toBe(b.sourceUri);
  await expect(saveExtractedSample({ ...input(), pcm: new Float32Array(Math.round(a.sourceDuration * 44100)), start: 6, end: 8, previous: a })).rejects.toThrow("INVALID");
  const edited = await saveExtractedSample({ ...input(), pcm: new Float32Array(Math.round(a.sourceDuration * 44100)), start: 3, end: 3.2, previous: a });
  expect(edited.sourceDuration).toBeCloseTo(6.2);
  expect((await loadExtractedSamples()).length).toBe(2);
  expect(cleanupPromotedSetupDraftFile).toHaveBeenCalledWith(a.sourceUri);
});
test("write failure cleans only new files and leaves previous entry intact", async () => {
  const original = await saveExtractedSample(input());
  (Storage.setItem as jest.Mock).mockRejectedValueOnce(new Error("disk full"));
  await expect(saveExtractedSample({ ...input(), previous: original })).rejects.toThrow("disk full");
  expect((await loadExtractedSamples())[0]).toEqual(original);
  expect(cleanupPromotedSetupDraftFile).not.toHaveBeenCalledWith(original.sourceUri);
  expect(cleanupPromotedSetupDraftFile).toHaveBeenCalledTimes(2);
});
test("stale edits and cancelled saves do not overwrite data", async () => {
  const entry = await saveExtractedSample(input());
  await expect(saveExtractedSample({ ...input(), previous: { ...entry, revision: "stale" } })).rejects.toThrow("saveConflict");
  const controller = new AbortController(); controller.abort();
  await expect(saveExtractedSample({ ...input(), signal: controller.signal })).rejects.toThrow("CANCELLED");
  expect((await loadExtractedSamples())[0]).toEqual(entry);
});
test("backup includes both source and result and remaps each", async () => {
  const entry = await saveExtractedSample(input());
  const data = { [EXTRACTED_SAMPLES_KEY]: JSON.stringify([entry]) };
  const uris = collectAllAudioUris(data);
  expect([...uris.values()]).toEqual(expect.arrayContaining([entry.sourceUri, entry.sampleUri]));
  const remapped = remapDataUris(data, new Map([[audioAssetKey(entry.sourceUri), "file:///restored-source.wav"]]));
  expect(JSON.parse(remapped[EXTRACTED_SAMPLES_KEY]!)[0].sourceUri).toBe("file:///restored-source.wav");
  expect(sanitizeBackupData(data)[EXTRACTED_SAMPLES_KEY]).toBe(data[EXTRACTED_SAMPLES_KEY]);
});
test("rejects invalid persisted edit metadata and unsafe remote sources", async () => {
  const entry = await saveExtractedSample(input());
  expect(() => validateExtractedSamples([{ ...entry, sourceUri: "https://example.com/a.wav" }])).toThrow();
  expect(() => validateExtractedSamples([{ ...entry, start: NaN }])).toThrow();
  expect(() => validateExtractedSamples([{ ...entry, effects: {} }])).toThrow();
});
