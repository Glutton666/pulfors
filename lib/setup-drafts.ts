import Storage from "./profile-storage";

/** Compare JSON-persisted values without mistaking object key order for edits. */
export function setupValuesMatch(a: unknown, b: unknown): boolean {
  const canonical = (value: unknown) => JSON.stringify(value, (_key, item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
  return canonical(a) === canonical(b);
}

export const SETUP_DRAFT_PREFIX = "setup_draft_v1:";
const writes = new Map<string, Promise<unknown>>();

/** Serialize writes and deletes so a slow autosave cannot resurrect a discarded draft. */
function enqueue<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const next = (writes.get(key) ?? Promise.resolve()).catch(() => {}).then(operation);
  writes.set(key, next);
  void next.finally(() => { if (writes.get(key) === next) writes.delete(key); }).catch(() => {});
  return next;
}
export function readSetupDraft<T>(id: string): Promise<T | null> {
  const key = SETUP_DRAFT_PREFIX + id;
  return enqueue(key, async () => {
    const raw = await Storage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value.version !== 1 || !Object.prototype.hasOwnProperty.call(value, "data")) throw new Error("Invalid setup draft");
    return value.data as T;
  });
}
export function writeSetupDraft<T>(id: string, data: T): Promise<void> {
  const serialized = JSON.stringify({ version: 1, data });
  return enqueue(SETUP_DRAFT_PREFIX + id, () => Storage.setItem(SETUP_DRAFT_PREFIX + id, serialized));
}
export function clearSetupDraft(id: string): Promise<void> {
  return enqueue(SETUP_DRAFT_PREFIX + id, () => Storage.removeItem(SETUP_DRAFT_PREFIX + id));
}
