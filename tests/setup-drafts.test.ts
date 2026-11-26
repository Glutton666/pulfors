jest.mock("@/lib/profile-storage", () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));
import Storage from "@/lib/profile-storage";
import { clearSetupDraft, readSetupDraft, writeSetupDraft, SETUP_DRAFT_PREFIX, setupValuesMatch } from "@/lib/setup-drafts";

it("verifies saved values semantically while rejecting changed pitches and URIs", () => {
  expect(setupValuesMatch({ type: "builtin", sourceSet: "classic", duration: 0.5 },
    { duration: 0.5, type: "builtin", sourceSet: "classic" })).toBe(true);
  expect(setupValuesMatch({ strong: { uri: "file:///a", frequency: 100 } },
    { strong: { frequency: 101, uri: "file:///a" } })).toBe(false);
  expect(setupValuesMatch({ uri: "file:///a" }, { uri: "file:///b" })).toBe(false);
});

describe("profile-scoped setup draft write ordering", () => {
  const data = new Map<string, string>();
  beforeEach(() => {
    data.clear(); jest.clearAllMocks();
    (Storage.getItem as jest.Mock).mockImplementation(async key => data.get(key) ?? null);
    (Storage.setItem as jest.Mock).mockImplementation(async (key, value) => { data.set(key, value); });
    (Storage.removeItem as jest.Mock).mockImplementation(async key => { data.delete(key); });
  });
  it("retains unfinished fields and step across reopening", async () => {
    const draft = { step: 1, label: "practice", incompleteHz: "10." };
    await writeSetupDraft("tuning", draft);
    expect(await readSetupDraft("tuning")).toEqual(draft);
    expect(Storage.setItem).toHaveBeenCalledWith(SETUP_DRAFT_PREFIX + "tuning", JSON.stringify({ version: 1, data: draft }));
  });
  it("serializes discard behind pending writes so an old write cannot resurrect it", async () => {
    let unblock!: () => void;
    (Storage.setItem as jest.Mock).mockImplementationOnce(async (key, value) => {
      await new Promise<void>(resolve => { unblock = resolve; }); data.set(key, value);
    });
    const save = writeSetupDraft("delayed", { step: 2 });
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    const discard = clearSetupDraft("delayed");
    expect(Storage.removeItem).not.toHaveBeenCalled();
    unblock(); await save; await discard;
    expect(await readSetupDraft("delayed")).toBeNull();
  });
  it("does not block independent drafts and permits retry after a failed write", async () => {
    (Storage.setItem as jest.Mock).mockRejectedValueOnce(new Error("full"));
    await expect(writeSetupDraft("bad", { step: 1 })).rejects.toThrow("full");
    await writeSetupDraft("other", { step: 2 });
    await writeSetupDraft("bad", { step: 3 });
    expect(await readSetupDraft("bad")).toEqual({ step: 3 });
    expect(await readSetupDraft("other")).toEqual({ step: 2 });
  });
  it("rejects malformed or unsupported drafts instead of treating them as defaults", async () => {
    data.set(SETUP_DRAFT_PREFIX + "bad", "{");
    await expect(readSetupDraft("bad")).rejects.toThrow();
    data.set(SETUP_DRAFT_PREFIX + "bad", JSON.stringify({ version: 7, data: {} }));
    await expect(readSetupDraft("bad")).rejects.toThrow("Invalid setup draft");
  });
});
