import Storage from "../lib/profile-storage";
import { saveSoundLibraryGroup, loadSoundLibraryGroups } from "../lib/sound-library-groups";
import { SOUND_LIBRARY_GROUPS_KEY, validateSoundLibraryGroups } from "../lib/extracted-sample-types";
import { parseExtractionBatchDraft } from "../lib/extraction-batch-draft";
import { DEFAULT_EXTRACTION_EFFECTS } from "../lib/sample-extraction-pure";

const mockLock: { pending: Promise<unknown> } = { pending: Promise.resolve() };
jest.mock("../lib/profile-storage", () => ({
  __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() },
}));
jest.mock("../lib/extracted-samples", () => ({
  loadExtractedSamples: jest.fn(async () => [{ id: "a" }, { id: "b" }]),
  withExtractedSampleMutation: jest.fn((run: () => Promise<unknown>) => {
    const operation = mockLock.pending.catch(() => {}).then(run);
    mockLock.pending = operation;
    return operation;
  }),
}));
jest.mock("../lib/setup-draft-files", () => ({ isSetupDraftFileToken: (value: unknown) => typeof value === "string" && value.startsWith("clip:") }));
let values: Record<string, string>;
beforeEach(() => {
  values = {}; jest.clearAllMocks();
  (Storage.getItem as jest.Mock).mockImplementation(async key => values[key] ?? null);
  (Storage.setItem as jest.Mock).mockImplementation(async (key, value) => { values[key] = value; });
});
test("library sets contain independent sound IDs and never register metronome sets", async () => {
  const group = await saveSoundLibraryGroup("My sounds", ["a", "b"]);
  expect(await loadSoundLibraryGroups()).toEqual([group]);
  expect(Object.keys(values)).toEqual([SOUND_LIBRARY_GROUPS_KEY]);
  const edited = await saveSoundLibraryGroup("Other name", ["b"], group.id);
  expect(await loadSoundLibraryGroups()).toEqual([edited]);
  expect(edited.sampleIds).toEqual(["b"]);
});
test("concurrent set saves preserve both groups", async () => {
  await Promise.all([saveSoundLibraryGroup("One", ["a"]), saveSoundLibraryGroup("Two", ["b"])]);
  expect(await loadSoundLibraryGroups()).toHaveLength(2);
});
test("rejects missing members, duplicate IDs, and empty groups without overwriting data", async () => {
  const group = await saveSoundLibraryGroup("Safe", ["a"]);
  await expect(saveSoundLibraryGroup("Missing", ["no-such-sound"])).rejects.toThrow("Missing");
  await expect(saveSoundLibraryGroup("Duplicate", ["a", "a"])).rejects.toThrow("Invalid");
  expect(() => validateSoundLibraryGroups([{ ...group, sampleIds: [] }])).toThrow("Invalid");
  expect(await loadSoundLibraryGroups()).toEqual([group]);
});
const clip = (id: string) => ({ id, token: `clip:${id}`, start: 3, end: 3.3, duration: 6.3, name: id,
  effects: { ...DEFAULT_EXTRACTION_EFFECTS } });
test("batch draft preserves separate ranges, effects, and names", () => {
  const a = clip("a"), b = { ...clip("b"), name: "Second", effects: { ...DEFAULT_EXTRACTION_EFFECTS, band: "high" as const } };
  const parsed = parseExtractionBatchDraft({ version: 2, files: [a.token, b.token], clips: [a, b], step: 2 });
  expect(parsed.clips).toEqual([a, b]);
  expect(parsed.clips[0].effects).not.toBe(parsed.clips[1].effects);
  expect(() => parseExtractionBatchDraft({ ...parsed, files: [a.token] })).toThrow();
  expect(() => parseExtractionBatchDraft({ ...parsed, clips: [{ ...a, end: 7 }] })).toThrow();
  expect(() => parseExtractionBatchDraft({ ...parsed, clips: [{ ...a, effects: { ...a.effects, band: "separate-instruments" } }] })).toThrow();
});
test("legacy bounded single-sample drafts are migrated without dropping their sound", () => {
  const parsed = parseExtractionBatchDraft({ token: "clip:legacy", files: ["clip:legacy"], start: 3, end: 3.3,
    name: "Old sound", effects: DEFAULT_EXTRACTION_EFFECTS, previousId: null });
  expect(parsed.clips[0]).toMatchObject({ token: "clip:legacy", name: "Old sound", start: 3, end: 3.3 });
  expect(parsed.step).toBe(2);
});
