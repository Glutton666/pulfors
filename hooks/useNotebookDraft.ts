import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { AppState } from "react-native";
import { logger } from "@/lib/logger";
import { clearSetupDraft, readSetupDraft, writeSetupDraft } from "@/lib/setup-drafts";
import { isNotebook, type StaffNotebook } from "@/lib/staff-notebook";

const DRAFT_ID = "staff-notebook";

/**
 * Keeps a copy of unsaved writing, apart from the saved notebooks, so it
 * survives the app being closed. `onFound` offers a copy left by an earlier
 * session; nothing is written until `resume` answers that offer.
 */
export function useNotebookDraft({ note, savedSnapshot, active, onFound }: {
  note: StaffNotebook;
  savedSnapshot: MutableRefObject<string>;
  active: boolean;
  onFound: (draft: StaffNotebook) => void;
}) {
  const latest = useRef({ note, onFound });
  latest.current = { note, onFound };
  const mounted = useRef(true);
  const phase = useRef<"idle" | "waiting" | "on" | "closed">("idle");
  // The snapshot in storage: null when there is none, undefined when unknown.
  const stored = useRef<string | null | undefined>(null);

  const sync = useCallback(() => {
    if (phase.current !== "on") return;
    const snapshot = JSON.stringify(latest.current.note);
    const next = snapshot === savedSnapshot.current ? null : snapshot;
    if (next === stored.current) return;
    stored.current = next;
    void (next === null ? clearSetupDraft(DRAFT_ID) : writeSetupDraft(DRAFT_ID, latest.current.note))
      .catch((error) => {
        if (stored.current === next) stored.current = undefined;
        logger.warn("Failed to keep the unsaved notebook:", error);
      });
  }, [savedSnapshot]);

  const resume = useCallback(() => { phase.current = "on"; sync(); }, [sync]);

  /** Frees the space the copy takes; false when there was none. `sync` puts it back. */
  const release = useCallback(async () => {
    if (phase.current !== "on" || stored.current === null) return false;
    stored.current = null;
    await clearSetupDraft(DRAFT_ID).catch(() => undefined);
    return true;
  }, []);

  /** The writing was saved or discarded on purpose: forget the copy. */
  const close = useCallback(() => {
    phase.current = "closed";
    stored.current = null;
    void clearSetupDraft(DRAFT_ID).catch((error) => logger.warn("Failed to clear the unsaved notebook:", error));
  }, []);

  useEffect(() => {
    if (!active || phase.current !== "idle") return;
    phase.current = "waiting";
    void readSetupDraft<unknown>(DRAFT_ID).catch((error) => {
      logger.warn("Failed to read the unsaved notebook:", error);
      return null;
    }).then((draft) => {
      if (!mounted.current || phase.current !== "waiting") return;
      if (isNotebook(draft)) {
        stored.current = JSON.stringify(draft);
        latest.current.onFound(draft);
      } else resume();
    });
  }, [active, resume]);

  useEffect(() => {
    // Leaving was cancelled later on, or the notebook stayed open after all.
    if (phase.current === "closed") phase.current = "on";
    const timer = setTimeout(sync, 400);
    return () => clearTimeout(timer);
  }, [note, sync]);

  useEffect(() => {
    mounted.current = true;
    const sub = AppState.addEventListener("change", (state) => { if (state !== "active") sync(); });
    return () => { mounted.current = false; sub.remove(); sync(); };
  }, [sync]);

  return { sync, resume, release, close };
}
