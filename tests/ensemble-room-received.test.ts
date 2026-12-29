import type { PracticeEntry } from "@/lib/storage";

const mockStore = new Map<string, string>();
let mockBook: PracticeEntry[] = [];
let mockFailBook = false;
const mockDelete = jest.fn(async (..._args: unknown[]) => {});
jest.mock("@/lib/profile-storage", () => ({ __esModule: true, default: {
  getItem: async (key: string) => mockStore.get(key) ?? null,
  setItem: async (key: string, value: string) => { mockStore.set(key, value); },
} }));
jest.mock("@/lib/storage", () => ({
  loadPracticeBook: async () => mockBook,
  savePracticeBook: async (entries: PracticeEntry[]) => { if (mockFailBook) throw new Error("full"); mockBook = entries; },
  createPracticeEntry: (label: string, fields: object) => ({ id: "queue", label, createdAt: 1, ...fields }),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/", documentDirectory: "file:///doc/",
  makeDirectoryAsync: async () => {}, deleteAsync: (...args: unknown[]) => mockDelete(...args),
}));
jest.mock("@/lib/backup/shared", () => ({ readStringFromFile: async () => "{}", writeStringToFile: async () => {} }));
jest.mock("@/lib/backup/practice", () => ({
  restoreSharedEntry: async () => ({ success: true, files: ["file:///doc/sample.wav"], entry: { id: "host-id", label: "봄날", mode: "bar" } }),
}));
jest.mock("@/lib/note-video-files", () => ({}));

import { clearRoomLeftovers, forgetRoomItem, keepRoomItems, receiveRoomItem } from "@/lib/room/items";
import type { RoomItem } from "@/lib/room/protocol";

const KEY = "ensemble_room_received_v1";
const item = { id: "i1", bundleBytes: 10 } as RoomItem;
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));
const deleted = () => mockDelete.mock.calls.some(([uri]) => uri === "file:///doc/sample.wav");

beforeEach(async () => {
  mockFailBook = false;
  await clearRoomLeftovers();
  mockBook = [{ id: "mine", label: "내 항목" } as PracticeEntry];
  mockDelete.mockClear();
});

it("keeps received items in the notebook and never cleans up their files afterwards", async () => {
  const { entry } = await receiveRoomItem(item, async () => {});
  expect(mockStore.get(KEY)).toContain("sample.wav");
  await keepRoomItems([{ itemId: "i1", entry }]);
  expect(mockBook.map((value) => value.label)).toEqual(["봄날", "내 항목"]);
  expect(mockBook[0].id).not.toBe("host-id");
  await clearRoomLeftovers();
  expect(deleted()).toBe(false);
});

it("keeps media inside a Note queue, where the app can play it", async () => {
  const entry = { id: "x", label: "영상", bpm: 90, beatTypes: [], beatSubdivisions: {}, barRepeats: {}, subdivisionPattern: [],
    noteVideo: { source: { kind: "youtube", videoId: "abcdefghijk" } } } as unknown as PracticeEntry;
  await keepRoomItems([{ itemId: "i2", entry }]);
  expect(mockBook[0]).toMatchObject({ mode: "note", label: "영상", noteQueueEntries: [{ noteVideo: entry.noteVideo }] });
});

it("still owns the files when saving fails, so deleting works", async () => {
  const { entry } = await receiveRoomItem(item, async () => {});
  mockFailBook = true;
  await expect(keepRoomItems([{ itemId: "i1", entry }])).rejects.toThrow("full");
  await flush();
  expect(mockStore.get(KEY)).toContain("sample.wav");
  forgetRoomItem("i1");
  await flush();
  expect(deleted()).toBe(true);
  expect(mockStore.get(KEY)).toBe("[]");
  expect(mockBook).toHaveLength(1);
});
