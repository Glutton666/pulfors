import type { PracticeEntry } from "@/lib/storage";
import {
  STAGE_SETLIST_KEY,
  createStageSetlistController,
  createStageSetlistSaveQueue,
  loadStageSetlistSafe,
  type StageSetlistSaveStatus,
  type StageSetlistStorageAdapter,
} from "@/lib/stage-setlist-storage";
import { _resetErrorTrackingForTests } from "@/lib/error-tracking";

function makeEntry(id: string, label: string, bpm = 120): PracticeEntry {
  return {
    id,
    label,
    createdAt: 1,
    bpm,
    beatsPerMeasure: 4,
    beatTypes: ["strong", "normal", "normal", "normal"],
    beatSubdivisions: {},
    barRepeats: {},
    subdivisionPattern: ["strong"],
    barLoopMode: "loop",
  };
}

describe("stage-setlist-storage safety", () => {
  beforeEach(() => {
    _resetErrorTrackingForTests();
  });

  test("distinguishes genuine empty setlist from read failure and never overwrites storage on read error", async () => {
    const setItem = jest.fn(async () => {});
    const emptyStorage: StageSetlistStorageAdapter = {
      getItem: async () => null,
      setItem,
    };
    const emptyRes = await loadStageSetlistSafe(emptyStorage);
    expect(emptyRes).toEqual({ ok: true, entries: [], archived: [], empty: true });
    expect(setItem).not.toHaveBeenCalled();

    const failingStorage: StageSetlistStorageAdapter = {
      getItem: async () => {
        throw new Error("disk busy");
      },
      setItem,
    };
    const failRes = await loadStageSetlistSafe(failingStorage);
    expect(failRes.ok).toBe(false);
    if (!failRes.ok) {
      expect(failRes.kind).toBe("read_error");
    }
    expect(setItem).not.toHaveBeenCalled();
  });

  test("reports corrupt JSON or invalid shape without wiping stored value", async () => {
    const setItem = jest.fn(async () => {});
    const corruptJson = await loadStageSetlistSafe({
      getItem: async () => "{not-valid-json",
      setItem,
    });
    expect(corruptJson.ok).toBe(false);
    if (!corruptJson.ok) expect(corruptJson.kind).toBe("corrupt_data");
    expect(setItem).not.toHaveBeenCalled();

    const badShape = await loadStageSetlistSafe({
      getItem: async () => JSON.stringify([{ id: "", label: "Bad", bpm: -1 }]),
      setItem,
    });
    expect(badShape.ok).toBe(false);
    if (!badShape.ok) expect(badShape.kind).toBe("corrupt_data");
    expect(setItem).not.toHaveBeenCalled();
  });

  test("serializes rapid edits so stale writes never overwrite newer order and restart restores latest order", async () => {
    let stored: string | null = null;
    const resolvers: (() => void)[] = [];
    const storage: StageSetlistStorageAdapter = {
      getItem: async () => stored,
      setItem: async (_key, value) => {
        await new Promise<void>((resolve) => {
          resolvers.push(() => {
            stored = value;
            resolve();
          });
        });
      },
    };

    const statuses: StageSetlistSaveStatus[] = [];
    const queue = createStageSetlistSaveQueue({
      storage,
      getProfileId: () => "p1",
      onStatusChange: (s) => statuses.push(s),
    });

    const a = makeEntry("a__slot__1", "Song A", 100);
    const b = makeEntry("b__slot__2", "Song B", 120);
    const c = makeEntry("c__slot__3", "Song C", 140);

    // Rapid add -> add -> reorder while first write is still in flight
    const p1 = queue.enqueue([a]);
    const p2 = queue.enqueue([a, b]);
    const p3 = queue.enqueue([c, b, a]);

    // First write starts with [a]; resolve it, then loop immediately writes latest [c, b, a]
    expect(resolvers.length).toBe(1);
    resolvers.shift()!();
    await Promise.resolve();
    await Promise.resolve();
    expect(resolvers.length).toBe(1);
    resolvers.shift()!();

    await Promise.all([p1, p2, p3]);
    expect(queue.getStatus()).toBe("saved");
    expect(statuses).toContain("saving");
    expect(statuses[statuses.length - 1]).toBe("saved");

    // Simulate app restart
    const restored = await loadStageSetlistSafe(storage);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.entries.map((e) => e.id)).toEqual([c.id, b.id, a.id]);
    }
  });

  test("preserves latest edits on write failure and retry writes the newest snapshot", async () => {
    let stored: string | null = null;
    let shouldFail = true;
    const storage: StageSetlistStorageAdapter = {
      getItem: async () => stored,
      setItem: async (_key, value) => {
        if (shouldFail) throw new Error("quota exceeded");
        stored = value;
      },
    };

    const queue = createStageSetlistSaveQueue({
      storage,
      getProfileId: () => "p1",
    });

    const first = [makeEntry("a__slot__1", "First")];
    const second = [makeEntry("b__slot__2", "Second"), makeEntry("a__slot__1", "First")];

    expect(await queue.enqueue(first)).toBe(false);
    expect(queue.getStatus()).toBe("error");
    expect(stored).toBeNull();

    // User keeps editing after failure, then retries once storage recovers
    expect(await queue.enqueue(second)).toBe(false);
    expect(queue.getStatus()).toBe("error");

    shouldFail = false;
    expect(await queue.retry()).toBe(true);
    expect(queue.getStatus()).toBe("saved");

    const restored = await loadStageSetlistSafe(storage);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.entries.map((e) => e.id)).toEqual(second.map((e) => e.id));
    }
  });

  test("isolates in-flight saves across profile switch so old profile cannot overwrite new profile", async () => {
    const storeByProfile: Record<string, string | null> = { p1: null, p2: null };
    let activeProfile = "p1";
    let releaseFirstWrite!: () => void;
    let writeCount = 0;

    const storage: StageSetlistStorageAdapter = {
      getItem: async () => storeByProfile[activeProfile] ?? null,
      setItem: async (_key, value) => {
        writeCount += 1;
        const targetProfile = activeProfile;
        if (writeCount === 1) {
          await new Promise<void>((resolve) => {
            releaseFirstWrite = () => {
              storeByProfile[targetProfile] = value;
              resolve();
            };
          });
          return;
        }
        storeByProfile[targetProfile] = value;
      },
    };

    const queue = createStageSetlistSaveQueue({
      storage,
      getProfileId: () => activeProfile,
    });

    const p1Save = queue.enqueue([makeEntry("p1__slot__1", "P1 Song")]);

    // Switch to profile p2 before p1's write finishes
    activeProfile = "p2";
    queue.resetForProfile("p2");

    // Enqueue p2's own setlist
    const p2Save = queue.enqueue([makeEntry("p2__slot__1", "P2 Song")]);
    await p2Save;

    // Now release stale p1 write — must NOT touch p2 storage or p2 status
    releaseFirstWrite();
    await p1Save;

    const p2Loaded = await loadStageSetlistSafe({
      getItem: async () => storeByProfile.p2,
      setItem: async () => {},
    });
    expect(p2Loaded.ok).toBe(true);
    if (p2Loaded.ok) {
      expect(p2Loaded.entries.map((e) => e.id)).toEqual(["p2__slot__1"]);
    }
  });

  test("preserves archived legacy score entries across visible setlist saves", async () => {
    const legacyScore: PracticeEntry = {
      ...makeEntry("legacy-score", "Old Score"),
      mode: "score",
      scoreId: "score-1",
    };
    const visible = makeEntry("beat__slot__1", "Beat 1");
    let stored = JSON.stringify([legacyScore]);
    const storage: StageSetlistStorageAdapter = {
      getItem: async () => stored,
      setItem: async (_key, value) => {
        stored = value;
      },
    };

    const loaded = await loadStageSetlistSafe(storage);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.entries).toEqual([]);
    expect(loaded.archived).toEqual([legacyScore]);

    const queue = createStageSetlistSaveQueue({ storage, getProfileId: () => "p1" });
    queue.setArchived(loaded.archived);
    expect(await queue.enqueue([visible])).toBe(true);

    const rawParsed = JSON.parse(stored) as PracticeEntry[];
    expect(rawParsed.map((e) => e.id)).toEqual([visible.id, legacyScore.id]);
    expect(STAGE_SETLIST_KEY).toBe("stage_setlist_v1");
  });

  test("blocks mutations during delayed and failed loading so existing storage is never overwritten", async () => {
    const existing = [makeEntry("saved__slot__1", "Saved Song")];
    let stored = JSON.stringify(existing);
    let rejectRead!: (err: Error) => void;
    const setItem = jest.fn(async (_k: string, v: string) => {
      stored = v;
    });

    const controller = createStageSetlistController({
      storage: {
        getItem: () =>
          new Promise<string | null>((_resolve, reject) => {
            rejectRead = reject;
          }),
        setItem,
      },
      getProfileId: () => "p1",
    });

    const loadPromise = controller.open();
    expect(controller.getState().loadState).toBe("loading");

    // Attempt mutation while load is still pending -> MUST be blocked
    const addedWhileLoading = controller.mutate((prev) => [
      ...prev,
      makeEntry("premature__slot__1", "Premature"),
    ]);
    expect(addedWhileLoading).toBe(false);
    expect(setItem).not.toHaveBeenCalled();

    // Now the read fails -> state becomes "error", edits remain blocked, storage untouched
    rejectRead(new Error("read failed"));
    await loadPromise;
    expect(controller.getState().loadState).toBe("error");
    expect(
      controller.mutate((prev) => [...prev, makeEntry("after-err__slot__1", "After Error")]),
    ).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
    expect(JSON.parse(stored).map((e: PracticeEntry) => e.id)).toEqual(["saved__slot__1"]);
  });

  test("preserves queued edits across same-profile close and reopen while a write is in flight", async () => {
    let stored: string | null = JSON.stringify([makeEntry("init__slot__1", "Initial")]);
    const writeResolvers: (() => void)[] = [];
    const storage: StageSetlistStorageAdapter = {
      getItem: async () => stored,
      setItem: async (_k, v) => {
        await new Promise<void>((resolve) => {
          writeResolvers.push(() => {
            stored = v;
            resolve();
          });
        });
      },
    };

    const controller = createStageSetlistController({
      storage,
      getProfileId: () => "p1",
    });

    await controller.open();
    expect(controller.getState().loadState).toBe("ready");

    const a = makeEntry("a__slot__1", "Edit A");
    const b = makeEntry("b__slot__2", "Edit B");

    // Save A starts in-flight, then Edit B is queued behind A
    expect(controller.mutate(() => [a])).toBe(true);
    expect(controller.mutate(() => [a, b])).toBe(true);
    expect(writeResolvers.length).toBe(1);

    // User closes and reopens stage mode on the SAME profile while A is still in flight
    const reopenedState = await controller.open();
    expect(reopenedState.loadState).toBe("ready");
    expect(reopenedState.entries.map((e) => e.id)).toEqual([a.id, b.id]);
    expect(reopenedState.saveStatus).toBe("saving");

    // Release write A -> queue loop must continue and write Edit B
    writeResolvers.shift()!();
    await Promise.resolve();
    await Promise.resolve();
    expect(writeResolvers.length).toBe(1);
    writeResolvers.shift()!();
    await controller.waitForIdle();

    expect(controller.getState().saveStatus).toBe("saved");
    const persisted = JSON.parse(stored!) as PracticeEntry[];
    expect(persisted.map((e) => e.id)).toEqual([a.id, b.id]);
  });

  test("preserves unsaved edits and error retry snapshot across same-profile close and reopen after save failure", async () => {
    const initial = [makeEntry("init__slot__1", "Initial")];
    let stored: string | null = JSON.stringify(initial);
    let failWrites = true;
    const storage: StageSetlistStorageAdapter = {
      getItem: async () => stored,
      setItem: async (_k, v) => {
        if (failWrites) throw new Error("storage full");
        stored = v;
      },
    };

    const controller = createStageSetlistController({
      storage,
      getProfileId: () => "p1",
    });

    await controller.open();
    const edited = [makeEntry("new__slot__1", "Unsaved Edit"), initial[0]!];
    expect(controller.mutate(() => edited)).toBe(true);
    await controller.waitForIdle();
    expect(controller.getState().saveStatus).toBe("error");

    // User closes and reopens stage mode on the SAME profile -> must NOT wipe unsaved edits or error state
    const reopened = await controller.open();
    expect(reopened.loadState).toBe("ready");
    expect(reopened.saveStatus).toBe("error");
    expect(reopened.entries.map((e) => e.id)).toEqual(edited.map((e) => e.id));

    // Retry after reopening persists the preserved unsaved edits
    failWrites = false;
    expect(await controller.retrySave()).toBe(true);
    expect(controller.getState().saveStatus).toBe("saved");
    expect((JSON.parse(stored!) as PracticeEntry[]).map((e) => e.id)).toEqual(
      edited.map((e) => e.id),
    );
  });

  test("resets ownership and loads cleanly when reopening on a different profile", async () => {
    const dataByProfile: Record<string, string | null> = {
      p1: JSON.stringify([makeEntry("p1__slot__1", "P1 Initial")]),
      p2: JSON.stringify([makeEntry("p2__slot__1", "P2 Initial")]),
    };
    let activeProfile = "p1";
    let failP1Write = true;

    const storage: StageSetlistStorageAdapter = {
      getItem: async () => dataByProfile[activeProfile] ?? null,
      setItem: async (_k, v) => {
        if (activeProfile === "p1" && failP1Write) throw new Error("p1 write fail");
        dataByProfile[activeProfile] = v;
      },
    };

    const controller = createStageSetlistController({
      storage,
      getProfileId: () => activeProfile,
    });

    await controller.open();
    controller.mutate(() => [makeEntry("p1__slot__2", "P1 Unsaved")]);
    await controller.waitForIdle();
    expect(controller.getState().saveStatus).toBe("error");

    // Switch to profile p2 and open -> destructive reset is allowed ONLY on profile change
    activeProfile = "p2";
    const p2State = await controller.open();
    expect(p2State.loadState).toBe("ready");
    expect(p2State.saveStatus).toBe("idle");
    expect(p2State.entries.map((e) => e.id)).toEqual(["p2__slot__1"]);
  });
});
