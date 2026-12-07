import { LANDSCAPE_MEDIA_KEY, readLandscapeMedia } from "@/lib/landscape-media";
import { sanitizeBackupData, collectAllImageUris, remapDataImageUris } from "@/lib/backup/shared";

const local = { kind: "video", source: { kind: "file", assetId: "12345678-abcd-abcd-abcd-123456789abc.mp4", name: "take.mp4" } };
const migratedLocal = {
  kind: "media",
  attachment: { source: local.source, startSeconds: 0, firstBeatSeconds: 0, countInMeasures: 0, offsetMs: 0 },
};
const youtube = { kind: "video", source: { kind: "youtube", videoId: "dQw4w9WgXcQ" } };
const migratedYoutube = {
  kind: "media",
  attachment: { source: youtube.source, startSeconds: 0, firstBeatSeconds: 0, countInMeasures: 0, offsetMs: 0 },
};
test("accepts only local videos, validated YouTube IDs and local photos", () => {
  expect(readLandscapeMedia(local)).toEqual(migratedLocal);
  expect(readLandscapeMedia(local, false)).toBeUndefined();
  expect(readLandscapeMedia(null)).toBeNull();
  for (const value of [{ kind: "audio" }, { kind: "photo", imageUri: "javascript:alert(1)" },
    { kind: "photo", imageUri: "https://untrusted.test/photo.jpg" },
    { kind: "video", source: { ...local.source, assetId: "../movie.mp4" } },
    { kind: "video", source: { ...local.source, assetId: "12345678-abcd-abcd-abcd-123456789abc.wav" } },
    { kind: "video", source: { kind: "youtube", videoId: "<iframe>" } }])
    expect(readLandscapeMedia(value)).toBeUndefined();
  expect(readLandscapeMedia(youtube, false)).toEqual(migratedYoutube);
});
test("backup strips file-only video references but retains validated links and photos", () => {
  expect(sanitizeBackupData({ [LANDSCAPE_MEDIA_KEY]: JSON.stringify(local) })[LANDSCAPE_MEDIA_KEY]).toBe("null");
  expect(JSON.parse(sanitizeBackupData({ [LANDSCAPE_MEDIA_KEY]: JSON.stringify({ kind: "photo", imageUri: "file:///photo.jpg" }) })[LANDSCAPE_MEDIA_KEY]!)).toEqual({ kind: "photo", imageUri: "file:///photo.jpg" });
  expect(JSON.parse(sanitizeBackupData({ [LANDSCAPE_MEDIA_KEY]: JSON.stringify(youtube) })[LANDSCAPE_MEDIA_KEY]!)).toEqual(migratedYoutube);
});
test("new photos participate in backup asset collection", () => {
  const data = { [LANDSCAPE_MEDIA_KEY]: JSON.stringify({ kind: "photo", imageUri: "file:///new-photo.jpg" }) };
  const images = collectAllImageUris(data);
  expect([...images.values()]).toEqual(["file:///new-photo.jpg"]);
  const restored = remapDataImageUris(data, new Map([[images.keys().next().value!, "file:///restored.jpg"]]));
  expect(JSON.parse(restored[LANDSCAPE_MEDIA_KEY]!)).toEqual({ kind: "photo", imageUri: "file:///restored.jpg" });
});
