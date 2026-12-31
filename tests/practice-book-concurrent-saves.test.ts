/** @jest-environment jsdom */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook } from "@testing-library/react";
import { useBeatQuickSave } from "@/hooks/useBeatQuickSave";
import { createRhythmDocument } from "@/lib/rhythm-lab/engine";
import { saveRhythmDocument } from "@/lib/rhythm-lab/storage";
import { onStorageError } from "@/lib/storage-notifier";

const BOOK = "practice_book";
const labels = async () => (JSON.parse((await AsyncStorage.getItem(BOOK)) ?? "[]") as { label: string }[])
  .map((entry) => entry.label).sort();
const quickSave = () => renderHook(() => useBeatQuickSave({
  bpm: 120, beatsPerMeasure: 4, beatTypes: ["accent", "normal", "normal", "normal"],
  beatSubdivisions: {}, subdivisionPattern: ["accent"], username: "test", t: ((_: string, key: string) => key) as never,
} as never)).result;

beforeEach(async () => { await AsyncStorage.clear(); });

test("saves that overlap all stay in the practice notebook", async () => {
  await AsyncStorage.setItem(BOOK, JSON.stringify([{ id: "old", label: "Existing", mode: "beat" }]));
  const hook = quickSave();
  await act(async () => {
    await Promise.all([
      hook.current.handleBeatQuickSaveConfirm("First"),
      saveRhythmDocument(createRhythmDocument({ title: "Rhythm", bpm: 90 })),
      hook.current.handleBeatQuickSaveConfirm("Second"),
    ]);
  });
  expect(await labels()).toEqual(["Existing", "First", "Rhythm", "Second"]);
});

test("a notebook that could not be read is not replaced, and the user is told", async () => {
  const stored = JSON.stringify([{ id: "old", label: "Existing", mode: "beat" }]);
  await AsyncStorage.setItem(BOOK, stored);
  const errors: string[] = [];
  const off = onStorageError((info) => errors.push(`${info.operation}:${info.key}`));
  const read = AsyncStorage.getItem;
  const failing = jest.spyOn(AsyncStorage, "getItem").mockImplementation((key: string) =>
    key === BOOK ? Promise.reject(new Error("read failed")) : read(key));
  const hook = quickSave();
  await act(async () => { await hook.current.handleBeatQuickSaveConfirm("First"); });
  failing.mockRestore();
  off();
  expect(await AsyncStorage.getItem(BOOK)).toBe(stored);
  expect(errors).toEqual(["save:practice_book"]);
  expect(hook.current.beatQuickSaveToast).toBeNull();
});
