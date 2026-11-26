/** @jest-environment jsdom */
import { act, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
jest.mock("@/lib/setup-drafts", () => ({
  readSetupDraft: jest.fn(), writeSetupDraft: jest.fn(), clearSetupDraft: jest.fn(),
}));
import { readSetupDraft, writeSetupDraft, clearSetupDraft } from "@/lib/setup-drafts";
import { useSetupDraft } from "@/hooks/useSetupDraft";
const valid = (v: unknown): v is { text: string } => !!v && typeof (v as any).text === "string";
function useDraft(id: string) {
  const [value, setValue] = useState({ text: "initial" });
  return { value, setValue, ...useSetupDraft({ id, snapshot: value, restore: setValue, validate: valid }) };
}
beforeEach(() => {
  jest.clearAllMocks();
  (readSetupDraft as jest.Mock).mockResolvedValue(null);
  (writeSetupDraft as jest.Mock).mockResolvedValue(undefined);
  (clearSetupDraft as jest.Mock).mockResolvedValue(undefined);
});
it("restores before enabling edits and flushes the last edit on close", async () => {
  (readSetupDraft as jest.Mock).mockResolvedValue({ text: "restored" });
  const hook = renderHook(() => useDraft("recorder"));
  expect(hook.result.current.ready).toBe(false);
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  expect(hook.result.current.value.text).toBe("restored");
  act(() => hook.result.current.setValue({ text: "last edit" }));
  await act(async () => { await hook.result.current.flush(); });
  expect(writeSetupDraft).toHaveBeenLastCalledWith("recorder", { text: "last edit" });
  hook.unmount();
});
it("does not save again after explicit discard or successful completion", async () => {
  const hook = renderHook(() => useDraft("sound"));
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  act(() => hook.result.current.setValue({ text: "unsaved" }));
  await act(async () => { await hook.result.current.clear(); });
  hook.unmount();
  expect(clearSetupDraft).toHaveBeenCalledWith("sound");
  expect(writeSetupDraft).not.toHaveBeenCalled();
});
it("keeps cleanup bound to the previous draft when the entity changes", async () => {
  (readSetupDraft as jest.Mock).mockImplementation(async id => ({ text: `${id} restored` }));
  const hook = renderHook(({ id }) => useDraft(id), { initialProps: { id: "old" } });
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  act(() => hook.result.current.setValue({ text: "old last edit" }));
  hook.rerender({ id: "new" });
  await waitFor(() => expect(hook.result.current.value.text).toBe("new restored"));
  expect(writeSetupDraft).toHaveBeenCalledWith("old", { text: "old last edit" });
  hook.unmount();
  expect(writeSetupDraft).toHaveBeenLastCalledWith("new", { text: "new restored" });
});
it("ignores a draft load that completes after unmount", async () => {
  let resolve!: (value: unknown) => void;
  (readSetupDraft as jest.Mock).mockImplementation(() => new Promise(done => { resolve = done; }));
  const hook = renderHook(() => useDraft("late"));
  hook.unmount();
  await act(async () => { resolve({ text: "late restored" }); });
  expect(writeSetupDraft).not.toHaveBeenCalled();
});
it("waits for draft media restoration before enabling the form", async () => {
  (readSetupDraft as jest.Mock).mockResolvedValue({ text: "owned file" });
  let resolve!: () => void;
  const restore = jest.fn(() => new Promise<void>(done => { resolve = done; }));
  const hook = renderHook(() => useSetupDraft({ id: "file", snapshot: { text: "initial" }, restore, validate: valid }));
  await waitFor(() => expect(restore).toHaveBeenCalled());
  expect(hook.result.current.ready).toBe(false);
  await act(async () => { resolve(); });
  expect(hook.result.current.ready).toBe(true);
  hook.unmount();
});
it("can discard an unreadable draft and resume a fresh inline form", async () => {
  (readSetupDraft as jest.Mock).mockRejectedValue(new Error("invalid"));
  const hook = renderHook(() => useDraft("calibration"));
  await waitFor(() => expect(hook.result.current.error).toBe("draft-load"));
  await act(async () => { await hook.result.current.clear({ resume: true }); });
  expect(hook.result.current.ready).toBe(true);
  expect(hook.result.current.error).toBe("");
  act(() => hook.result.current.setValue({ text: "new proposal" }));
  await act(async () => { await hook.result.current.flush(); });
  expect(writeSetupDraft).toHaveBeenLastCalledWith("calibration", { text: "new proposal" });
  hook.unmount();
});

it("keeps saving a second pad assignment after cancelling the first", async () => {
  const first = renderHook(() => useDraft("drum-pad-assignment"));
  await waitFor(() => expect(first.result.current.ready).toBe(true));
  act(() => first.result.current.setValue({ text: "cancelled source" }));
  await act(async () => { await first.result.current.clear({ resume: true }); });
  act(() => first.result.current.setValue({ text: "new source" }));
  await act(async () => { await first.result.current.flush(); });
  first.unmount();
  const saved = (writeSetupDraft as jest.Mock).mock.calls.at(-1)[1];
  (readSetupDraft as jest.Mock).mockResolvedValue(saved);
  const reopened = renderHook(() => useDraft("drum-pad-assignment"));
  await waitFor(() => expect(reopened.result.current.ready).toBe(true));
  expect(reopened.result.current.value.text).toBe("new source");
  reopened.unmount();
});
