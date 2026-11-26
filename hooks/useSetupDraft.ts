import { useCallback, useEffect, useRef, useState } from "react";
import { clearSetupDraft, readSetupDraft, writeSetupDraft } from "@/lib/setup-drafts";

/**
 * Snapshot only editable values, never live players, microphone handles or timers.
 * Controls must stay disabled until ready. A close preserves the snapshot; clear
 * is reserved for successful completion or explicit discard.
 */
export function useSetupDraft<T>({
  id, enabled = true, snapshot, restore, validate,
}: {
  id: string; enabled?: boolean; snapshot: T;
  restore: (value: T) => void | Promise<void>;
  validate: (value: unknown) => value is T;
}) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef({ snapshot, restore, validate });
  latest.current = { snapshot, restore, validate };
  const owner = useRef({ id, active: false, cleared: false, hydrated: false, snapshot });
  if (owner.current.id === id && owner.current.active && enabled && owner.current.hydrated) {
    owner.current.snapshot = snapshot;
  }
  const serialized = JSON.stringify(snapshot);

  useEffect(() => {
    const current = { id, active: enabled, cleared: false, hydrated: false, snapshot: latest.current.snapshot };
    owner.current = current;
    setReady(false);
    setError("");
    if (!enabled) return;
    void readSetupDraft<unknown>(id).then(async value => {
      if (!current.active) return;
      if (value !== null) {
        if (!latest.current.validate(value)) throw new Error("Invalid setup draft");
        await latest.current.restore(value);
        if (!current.active) return;
        current.snapshot = value;
      }
      current.hydrated = true;
      setReady(true);
    }).catch(() => { if (current.active) setError("draft-load"); });
    return () => {
      current.active = false;
      if (current.hydrated && !current.cleared) {
        void writeSetupDraft(id, current.snapshot).catch(() => {});
      }
    };
  }, [id, enabled]);

  useEffect(() => {
    const current = owner.current;
    if (!ready || !current.active || current.cleared || current.id !== id) return;
    const timer = setTimeout(() => {
      if (current.cleared) return;
      void writeSetupDraft(id, JSON.parse(serialized)).then(() => {
        if (current.active) setError("");
      }).catch(() => { if (current.active) setError("draft-save"); });
    }, 180);
    return () => clearTimeout(timer);
  }, [id, ready, serialized]);

  const flush = useCallback(async () => {
    const current = owner.current;
    if (!current.hydrated || current.cleared || current.id !== id) return;
    try { await writeSetupDraft(id, latest.current.snapshot); setError(""); }
    catch (e) { setError("draft-save"); throw e; }
  }, [id]);
  const clear = useCallback(async ({ resume = false }: { resume?: boolean } = {}) => {
    const current = owner.current;
    current.cleared = true;
    try {
      await clearSetupDraft(id);
      if (resume) { current.cleared = false; current.hydrated = true; setReady(true); }
      setError("");
    }
    catch (e) { current.cleared = false; setError(current.hydrated ? "draft-save" : "draft-load"); throw e; }
  }, [id]);
  const resume = useCallback(() => {
    const current = owner.current;
    if (current.id === id && current.active && current.hydrated) current.cleared = false;
  }, [id]);
  return { ready, error, flush, clear, resume };
}
