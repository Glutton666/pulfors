import AsyncStorage from "@/lib/profile-storage";
import { getActiveProfileId } from "@/lib/profiles";
import type { PracticeEntry } from "@/lib/storage";
import { reportOperationalFailure } from "@/lib/error-tracking";

export const STAGE_SETLIST_KEY = "stage_setlist_v1";

export type StageSetlistSaveStatus = "idle" | "saving" | "saved" | "error";
export type StageSetlistLoadState = "loading" | "ready" | "error";

export type StageSetlistLoadResult =
  | {
      ok: true;
      entries: PracticeEntry[];
      archived: PracticeEntry[];
      empty: boolean;
    }
  | {
      ok: false;
      kind: "read_error" | "corrupt_data";
      error: unknown;
    };

export interface StageSetlistStorageAdapter {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
}

const defaultAdapter: StageSetlistStorageAdapter = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
};

export function isHiddenLegacyScoreEntry(entry: PracticeEntry): boolean {
  return !!entry.scoreId || entry.mode === "score";
}

export function isValidStageSetlistEntry(value: unknown): value is PracticeEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (typeof rec.id !== "string" || rec.id.trim().length === 0) return false;
  if (typeof rec.label !== "string") return false;
  if (typeof rec.bpm !== "number" || !Number.isFinite(rec.bpm) || rec.bpm <= 0) return false;
  if (
    typeof rec.beatsPerMeasure !== "number" ||
    !Number.isFinite(rec.beatsPerMeasure) ||
    rec.beatsPerMeasure <= 0
  ) {
    return false;
  }
  return true;
}

/**
 * Reads and validates the stored stage setlist without ever overwriting
 * unreadable or corrupt storage with an empty array.
 */
export async function loadStageSetlistSafe(
  storage: StageSetlistStorageAdapter = defaultAdapter,
): Promise<StageSetlistLoadResult> {
  let raw: string | null;
  try {
    raw = await storage.getItem(STAGE_SETLIST_KEY);
  } catch (error) {
    reportOperationalFailure({
      domain: "storage",
      code: "setlist_read_error",
      operation: "stage-setlist-load",
      error,
    });
    return { ok: false, kind: "read_error", error };
  }

  if (raw === null || raw === undefined || raw.trim() === "") {
    return { ok: true, entries: [], archived: [], empty: true };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    reportOperationalFailure({
      domain: "storage",
      code: "setlist_corrupt_json",
      operation: "stage-setlist-load",
      error,
    });
    return { ok: false, kind: "corrupt_data", error };
  }

  if (!Array.isArray(parsed) || !parsed.every(isValidStageSetlistEntry)) {
    const error = new Error("Invalid stage setlist structure");
    reportOperationalFailure({
      domain: "storage",
      code: "setlist_invalid_shape",
      operation: "stage-setlist-load",
      error,
    });
    return { ok: false, kind: "corrupt_data", error };
  }

  const archived = parsed.filter(isHiddenLegacyScoreEntry);
  const entries = parsed.filter((entry) => !isHiddenLegacyScoreEntry(entry));
  return {
    ok: true,
    entries,
    archived,
    empty: entries.length === 0,
  };
}

export interface StageSetlistSaveQueue {
  setArchived: (archived: PracticeEntry[]) => void;
  enqueue: (list: PracticeEntry[]) => Promise<boolean>;
  retry: () => Promise<boolean>;
  resetForProfile: (profileId: string) => void;
  getOwnerProfileId: () => string;
  getStatus: () => StageSetlistSaveStatus;
  hasUnsavedWork: () => boolean;
  getLastCommitted: () => PracticeEntry[] | null;
  getPending: () => PracticeEntry[] | null;
  waitForIdle: () => Promise<void>;
}

/**
 * Serializes stage setlist writes so rapid edits and retries never allow an
 * older write to overwrite a newer list, and profile switches isolate
 * in-flight completions.
 */
export function createStageSetlistSaveQueue(options?: {
  storage?: StageSetlistStorageAdapter;
  getProfileId?: () => string;
  onStatusChange?: (status: StageSetlistSaveStatus) => void;
}): StageSetlistSaveQueue {
  const storage = options?.storage ?? defaultAdapter;
  const getProfileId = options?.getProfileId ?? getActiveProfileId;
  const onStatusChange = options?.onStatusChange;

  let ownerProfileId = getProfileId();
  let generation = 0;
  let version = 0;
  let archivedEntries: PracticeEntry[] = [];
  let status: StageSetlistSaveStatus = "idle";
  let latestPending: PracticeEntry[] | null = null;
  let lastCommitted: PracticeEntry[] | null = null;
  let inFlight: Promise<boolean> | null = null;

  const setStatus = (next: StageSetlistSaveStatus) => {
    if (status === next) return;
    status = next;
    onStatusChange?.(next);
  };

  const runLoop = async (loopGeneration: number, loopProfileId: string): Promise<boolean> => {
    let lastOk = true;
    while (latestPending !== null) {
      if (generation !== loopGeneration || getProfileId() !== loopProfileId) {
        return false;
      }
      const snapshot = latestPending;
      const snapshotVersion = version;
      setStatus("saving");
      try {
        const payload = JSON.stringify([...snapshot, ...archivedEntries]);
        if (generation !== loopGeneration || getProfileId() !== loopProfileId) {
          return false;
        }
        await storage.setItem(STAGE_SETLIST_KEY, payload);
        if (generation !== loopGeneration || getProfileId() !== loopProfileId) {
          return false;
        }
        lastCommitted = snapshot;
        lastOk = true;
        // Only clear pending if no newer edit arrived while this write ran.
        if (version === snapshotVersion) {
          latestPending = null;
          setStatus("saved");
        }
      } catch (error) {
        if (generation !== loopGeneration || getProfileId() !== loopProfileId) {
          return false;
        }
        lastOk = false;
        reportOperationalFailure({
          domain: "storage",
          code: "setlist_write_error",
          operation: "stage-setlist-save",
          error,
        });
        // Keep latestPending intact so retry() writes the newest list.
        setStatus("error");
        return false;
      }
    }
    return lastOk;
  };

  const startOrJoinLoop = (): Promise<boolean> => {
    if (inFlight) return inFlight;
    const loopGeneration = generation;
    const loopProfileId = ownerProfileId;
    const p = runLoop(loopGeneration, loopProfileId).finally(() => {
      if (inFlight === p) inFlight = null;
    });
    inFlight = p;
    return p;
  };

  return {
    setArchived(archived: PracticeEntry[]) {
      archivedEntries = [...archived];
    },
    enqueue(list: PracticeEntry[]): Promise<boolean> {
      const currentProfile = getProfileId();
      if (currentProfile !== ownerProfileId) {
        ownerProfileId = currentProfile;
        generation += 1;
        archivedEntries = [];
        lastCommitted = null;
        inFlight = null;
      }
      version += 1;
      latestPending = [...list];
      setStatus("saving");
      return startOrJoinLoop();
    },
    retry(): Promise<boolean> {
      if (latestPending === null) return Promise.resolve(true);
      setStatus("saving");
      return startOrJoinLoop();
    },
    resetForProfile(profileId: string) {
      ownerProfileId = profileId;
      generation += 1;
      version += 1;
      archivedEntries = [];
      latestPending = null;
      lastCommitted = null;
      inFlight = null;
      setStatus("idle");
    },
    getOwnerProfileId() {
      return ownerProfileId;
    },
    getStatus() {
      return status;
    },
    hasUnsavedWork() {
      return latestPending !== null || inFlight !== null || status === "saving" || status === "error";
    },
    getLastCommitted() {
      return lastCommitted ? [...lastCommitted] : null;
    },
    getPending() {
      return latestPending ? [...latestPending] : null;
    },
    async waitForIdle() {
      while (inFlight) {
        await inFlight;
      }
    },
  };
}

export interface StageSetlistControllerState {
  entries: PracticeEntry[];
  loadState: StageSetlistLoadState;
  saveStatus: StageSetlistSaveStatus;
}

export interface StageSetlistController {
  getState: () => StageSetlistControllerState;
  /**
   * Opens or reopens stage setlist state for the active profile.
   * - On actual profile switch: resets queue ownership and loads fresh.
   * - On same-profile reopen with pending/in-flight/failed saves: preserves
   *   in-memory edits, queue continuity, and retry state without overwriting.
   */
  open: (options?: {
    forceReload?: boolean;
    reconcile?: (entries: PracticeEntry[]) => PracticeEntry[];
  }) => Promise<StageSetlistControllerState>;
  /** Applies a user mutation only when loaded (`loadState === "ready"`). */
  mutate: (updater: (prev: PracticeEntry[]) => PracticeEntry[]) => boolean;
  retrySave: () => Promise<boolean>;
  waitForIdle: () => Promise<void>;
}

/**
 * Coordinates stage setlist loading, readiness-gated mutations, same-profile
 * reopen continuity, and cross-profile isolation.
 */
export function createStageSetlistController(options?: {
  storage?: StageSetlistStorageAdapter;
  getProfileId?: () => string;
  onChange?: (state: StageSetlistControllerState) => void;
}): StageSetlistController {
  const storage = options?.storage ?? defaultAdapter;
  const getProfileId = options?.getProfileId ?? getActiveProfileId;
  const onChange = options?.onChange;

  let entries: PracticeEntry[] = [];
  let loadState: StageSetlistLoadState = "loading";
  let loadGeneration = 0;
  let inFlightLoad: Promise<StageSetlistControllerState> | null = null;
  let ownerProfileId = getProfileId();

  const emit = () => {
    onChange?.({
      entries: [...entries],
      loadState,
      saveStatus: queue.getStatus(),
    });
  };

  const queue = createStageSetlistSaveQueue({
    storage,
    getProfileId,
    onStatusChange: () => emit(),
  });

  const getState = (): StageSetlistControllerState => ({
    entries: [...entries],
    loadState,
    saveStatus: queue.getStatus(),
  });

  return {
    getState,
    async open(openOpts) {
      const currentProfile = getProfileId();
      const profileChanged = currentProfile !== ownerProfileId;

      if (profileChanged) {
        ownerProfileId = currentProfile;
        loadGeneration += 1;
        inFlightLoad = null;
        entries = [];
        loadState = "loading";
        queue.resetForProfile(currentProfile);
        emit();
      } else {
        // Same profile: preserve in-flight writes, queued edits, and failed-save retry state.
        if (!openOpts?.forceReload && queue.hasUnsavedWork()) {
          if (loadState !== "ready") {
            loadState = "ready";
            emit();
          }
          return getState();
        }
        // Same profile: join an already in-flight load unless explicitly retrying.
        if (!openOpts?.forceReload && inFlightLoad) {
          return inFlightLoad;
        }
      }

      const myGen = ++loadGeneration;
      const myProfile = ownerProfileId;
      loadState = "loading";
      emit();

      const loadPromise = (async (): Promise<StageSetlistControllerState> => {
        const result = await loadStageSetlistSafe(storage);
        if (loadGeneration !== myGen || getProfileId() !== myProfile) {
          return getState();
        }
        // Never clobber unsaved edits that could have been queued while reloading.
        if (queue.hasUnsavedWork()) {
          loadState = "ready";
          emit();
          return getState();
        }
        if (!result.ok) {
          loadState = "error";
          emit();
          return getState();
        }
        queue.setArchived(result.archived);
        const reconciled = openOpts?.reconcile ? openOpts.reconcile(result.entries) : result.entries;
        entries = [...reconciled];
        loadState = "ready";
        emit();
        if (openOpts?.reconcile && JSON.stringify(reconciled) !== JSON.stringify(result.entries)) {
          void queue.enqueue(reconciled);
        }
        return getState();
      })().finally(() => {
        if (inFlightLoad === loadPromise) inFlightLoad = null;
      });

      inFlightLoad = loadPromise;
      return loadPromise;
    },
    mutate(updater) {
      // Strictly block all edits until initial load has succeeded.
      if (loadState !== "ready") return false;
      const currentProfile = getProfileId();
      if (currentProfile !== ownerProfileId) return false;
      const next = updater([...entries]);
      if (next === entries) return false;
      entries = [...next];
      emit();
      void queue.enqueue(entries);
      return true;
    },
    retrySave() {
      if (loadState !== "ready") return Promise.resolve(false);
      return queue.retry();
    },
    async waitForIdle() {
      if (inFlightLoad) await inFlightLoad;
      await queue.waitForIdle();
    },
  };
}
