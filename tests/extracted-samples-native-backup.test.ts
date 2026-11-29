jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///documents/", EncodingType: { Base64: "base64" },
  getInfoAsync: jest.fn(async () => ({ exists: true })), makeDirectoryAsync: jest.fn(async () => {}),
  writeAsStringAsync: jest.fn(async () => {}),
}));
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { audioDataUri } from "../lib/web-audio-asset";
import { audioAssetKey, writeAudioFromBase64, remapDataUris, sanitizeBackupData } from "../lib/backup/shared";
import { EXTRACTED_SAMPLES_KEY, SOUND_LIBRARY_GROUPS_KEY, validateExtractedSamples } from "../lib/extracted-sample-types";
import { DEFAULT_EXTRACTION_EFFECTS } from "../lib/sample-extraction-pure";

function wav(frames: number): string {
  const data = Buffer.alloc(44 + frames * 2);
  data.write("RIFF"); data.writeUInt32LE(data.length - 8, 4); data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(44100, 24);
  data.writeUInt32LE(88200, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write("data", 36); data.writeUInt32LE(frames * 2, 40);
  return data.toString("base64");
}
afterEach(() => jest.restoreAllMocks());
test("web WAV assets restore to native WAV paths and the entire profile sanitizes", async () => {
  const source = wav(100), result = wav(10);
  const entry = { id: "restored", revision: "1", name: "Sound", sourceUri: audioDataUri(source), sampleUri: audioDataUri(result),
    sourceDuration: 100 / 44100, start: 10 / 44100, end: 20 / 44100, duration: 10 / 44100, effects: DEFAULT_EXTRACTION_EFFECTS };
  const data = { [EXTRACTED_SAMPLES_KEY]: JSON.stringify([entry]),
    [SOUND_LIBRARY_GROUPS_KEY]: JSON.stringify([{ id: "group", name: "Set", sampleIds: ["restored"] }]) };
  jest.replaceProperty(Platform, "OS", "android");
  const map = new Map<string, string>();
  for (const [uri, bytes] of [[entry.sourceUri, source], [entry.sampleUri, result]]) {
    const key = audioAssetKey(uri);
    expect(key).toMatch(/inline\.audio$/);
    map.set(key, await writeAudioFromBase64(key, bytes));
  }
  const restored = sanitizeBackupData(remapDataUris(data, map));
  const [decoded] = validateExtractedSamples(JSON.parse(restored[EXTRACTED_SAMPLES_KEY]!));
  expect(decoded.sourceUri).toMatch(/^file:.*\.audio\.wav$/);
  expect(decoded.sampleUri).toMatch(/^file:.*\.audio\.wav$/);
  expect(decoded.sourceUri).not.toBe(decoded.sampleUri);
  expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(decoded.sourceUri, source, { encoding: "base64" });
  expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(decoded.sampleUri, result, { encoding: "base64" });
  expect(JSON.parse(restored[SOUND_LIBRARY_GROUPS_KEY]!)[0].sampleIds).toEqual(["restored"]);
  expect(() => sanitizeBackupData({ ...restored, [SOUND_LIBRARY_GROUPS_KEY]: JSON.stringify([{ id: "bad", name: "Bad", sampleIds: ["missing"] }]) })).toThrow("Missing");
});
