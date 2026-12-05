import { retainLandscapePhoto, discardLandscapePhoto } from "@/lib/landscape-media-files";
import * as FileSystem from "expo-file-system/legacy";
jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///documents/",
  makeDirectoryAsync: jest.fn(async () => {}),
  copyAsync: jest.fn(async () => {}),
  deleteAsync: jest.fn(async () => {}),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => "photo-id" }));
beforeEach(() => jest.clearAllMocks());
test("native photos are copied out of picker cache into the owning profile", async () => {
  const retained = await retainLandscapePhoto("file:///cache/pick.png", "profile/one");
  expect(retained).toBe("file:///documents/landscape-photos/profile%2Fone/photo-id.png");
  expect(FileSystem.copyAsync).toHaveBeenCalledWith({ from: "file:///cache/pick.png", to: retained });
});
test("failed native copies discard only the newly allocated file", async () => {
  jest.mocked(FileSystem.copyAsync).mockRejectedValueOnce(new Error("disk"));
  await expect(retainLandscapePhoto("file:///cache/pick.jpg", "one")).rejects.toThrow("disk");
  expect(FileSystem.deleteAsync).toHaveBeenCalledWith("file:///documents/landscape-photos/one/photo-id.jpg", { idempotent: true });
});
test("discard cannot delete a different profile or old shared photo", async () => {
  await discardLandscapePhoto("file:///documents/landscape-photos/other/photo-id.jpg", "one");
  await discardLandscapePhoto("file:///documents/old-photo.jpg", "one");
  expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
});
