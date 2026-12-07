/** @jest-environment jsdom */
import { act, renderHook, waitFor, cleanup } from "@testing-library/react";
import { useLandscapePanel } from "@/hooks/useLandscapePanel";
import { LANDSCAPE_MEDIA_KEY } from "@/lib/landscape-media";
import type { TranslationFn } from "@/lib/i18n";
import storage from "@/lib/profile-storage";
import { pickNoteMedia, discardUncommittedNoteVideo } from "@/lib/note-video-files";
import { launchImageLibraryAsync } from "expo-image-picker";
const mockData = new Map<string, string>();
let mockProfile = "first";
jest.mock("@/lib/profile-storage", () => ({
  __esModule: true,
  activeStorageProfile: () => mockProfile,
  default: {
    getItem: jest.fn(async (key: string) => mockData.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { mockData.set(key, value); }),
    removeItem: jest.fn(async (key: string) => { mockData.delete(key); }),
  },
}));
jest.mock("@/lib/note-video-files", () => ({ pickNoteMedia: jest.fn(), discardUncommittedNoteVideo: jest.fn(async () => {}) }));
jest.mock("@/lib/landscape-media-files", () => ({ retainLandscapePhoto: jest.fn(async () => "file:///retained.jpg"), discardLandscapePhoto: jest.fn(async () => {}) }));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "images" }, launchImageLibraryAsync: jest.fn() }));
jest.mock("@/lib/permissions", () => ({ ensurePermission: jest.fn(async () => true) }));
jest.mock("@/lib/error-tracking", () => ({ captureBreadcrumb: jest.fn() }));
jest.mock("@/lib/index.helpers", () => ({ computeLandscapeStats: () => ({}) }));
jest.mock("@/lib/activity-log", () => ({ loadActivityLogs: jest.fn(async () => []) }));
const t = ((_ns: string, key: string) => key) as TranslationFn;
const source = { kind: "file" as const, assetId: "12345678-abcd-abcd-abcd-123456789abc.mp4", name: "movie.mp4" };
async function open() {
  const hook = renderHook((props: { isLandscape: boolean; eligible: boolean }) => useLandscapePanel({ ...props, isPlaying: false, t }),
    { initialProps: { isLandscape: true, eligible: true } });
  await waitFor(() => expect(hook.result.current.landscapeMediaReady).toBe(true));
  return hook;
}
beforeEach(() => { mockData.clear(); mockProfile = "first"; jest.clearAllMocks(); });
afterEach(cleanup);
test("preserves the existing photo on first load and imports a durable replacement", async () => {
  mockData.set("metronome_landscape_image", "file:///old.jpg");
  const hook = await open();
  expect(hook.result.current.landscapeImageUri).toBe("file:///old.jpg");
  jest.mocked(launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache.jpg", width: 10, height: 10 }] });
  await act(() => hook.result.current.pickLandscapeImage());
  expect(hook.result.current.landscapeImageUri).toBe("file:///retained.jpg");
  expect(JSON.parse(mockData.get(LANDSCAPE_MEDIA_KEY)!)).toEqual({ kind: "photo", imageUri: "file:///retained.jpg" });
});
test("validates links before saving and does not autoplay the selected source", async () => {
  const hook = await open();
  const driver = { pause: jest.fn(), play: jest.fn(), seek: jest.fn() };
  hook.result.current.landscapeDriverRef.current = driver;
  await act(() => hook.result.current.saveLandscapeLink("https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ"));
  expect(hook.result.current.landscapeMediaError).toBe("linkError");
  expect(mockData.has(LANDSCAPE_MEDIA_KEY)).toBe(false);
  await act(() => hook.result.current.saveLandscapeLink("https://youtu.be/dQw4w9WgXcQ"));
  expect(hook.result.current.landscapeMedia).toEqual({
    kind: "media",
    attachment: {
      source: { kind: "youtube", videoId: "dQw4w9WgXcQ" },
      startSeconds: 0,
      firstBeatSeconds: 0,
      countInMeasures: 0,
      offsetMs: 0,
    },
  });
  expect(driver.play).not.toHaveBeenCalled();
  expect(driver.pause).toHaveBeenCalled();
});
test("video picker cancellation and storage failure preserve the previous photo", async () => {
  mockData.set("metronome_landscape_image", "file:///old.jpg");
  const hook = await open();
  jest.mocked(pickNoteMedia).mockResolvedValueOnce(null as never);
  await act(() => hook.result.current.pickLandscapeVideo());
  expect(hook.result.current.landscapeImageUri).toBe("file:///old.jpg");
  jest.mocked(pickNoteMedia).mockResolvedValueOnce(source);
  jest.mocked(storage.setItem).mockRejectedValueOnce(new Error("quota"));
  await act(() => hook.result.current.pickLandscapeVideo());
  expect(hook.result.current.landscapeMediaError).toBe("importError");
  expect(hook.result.current.landscapeImageUri).toBe("file:///old.jpg");
  expect(discardUncommittedNoteVideo).toHaveBeenCalledWith(source.assetId, "first");
});
test.each(["close", "portrait", "mode", "profile", "unmount"])("discards a late picker result after %s", async reason => {
  const hook = await open();
  let resolve!: (value: typeof source) => void;
  jest.mocked(pickNoteMedia).mockReturnValueOnce(new Promise(r => { resolve = r; }));
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.pickLandscapeVideo(); });
  if (reason === "close") act(() => hook.result.current.setLandscapeImageModalVisible(false));
  if (reason === "portrait") hook.rerender({ isLandscape: false, eligible: true });
  if (reason === "mode") hook.rerender({ isLandscape: true, eligible: false });
  if (reason === "profile") mockProfile = "second";
  if (reason === "unmount") hook.unmount();
  await act(async () => { resolve(source); await pending; });
  expect(mockData.has(LANDSCAPE_MEDIA_KEY)).toBe(false);
  expect(discardUncommittedNoteVideo).toHaveBeenCalledWith(source.assetId, "first");
});
test("explicit removal stays empty instead of resurrecting the old legacy photo", async () => {
  mockData.set("metronome_landscape_image", "file:///old.jpg");
  const hook = await open();
  await act(async () => hook.result.current.removeLandscapeImage());
  expect(hook.result.current.landscapeMedia).toBeNull();
  hook.unmount();
  const restored = await open();
  expect(restored.result.current.landscapeMedia).toBeNull();
});
test("cancelling an in-flight save restores its previous atomic selection", async () => {
  const previous = JSON.stringify({ kind: "photo", imageUri: "file:///old.jpg" });
  mockData.set(LANDSCAPE_MEDIA_KEY, previous);
  const hook = await open();
  let finish!: () => void;
  jest.mocked(pickNoteMedia).mockResolvedValueOnce(source);
  jest.mocked(storage.setItem).mockImplementationOnce((key, value) => new Promise<void>(resolve => {
    finish = () => { mockData.set(key, value); resolve(); };
  }));
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.pickLandscapeVideo(); });
  await waitFor(() => expect(finish).toBeDefined());
  act(() => hook.result.current.cancelLandscapeMedia());
  await act(async () => { finish(); await pending; });
  expect(mockData.get(LANDSCAPE_MEDIA_KEY)).toBe(previous);
  expect(discardUncommittedNoteVideo).toHaveBeenCalledWith(source.assetId, "first");
});
