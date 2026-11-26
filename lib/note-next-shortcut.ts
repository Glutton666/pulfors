export type NoteNextSnapshot = { epoch: number; playing: boolean };
export type NoteNextAction = "schedule" | "immediate" | "select" | "ignore";

/** Keep the first entry's identity even if its boundary advances synchronously. */
export function createNoteNextShortcut() {
  let first: (NoteNextSnapshot & { at: number; consumed: boolean }) | null = null;
  return (snapshot: NoteNextSnapshot, now: number): NoteNextAction => {
    if (first && now >= first.at && now - first.at <= 300) {
      const immediate = !first.consumed && first.playing && snapshot.playing && first.epoch === snapshot.epoch;
      first.consumed = true;
      return immediate ? "immediate" : "ignore";
    }
    first = { ...snapshot, at: now, consumed: false };
    return snapshot.playing ? "schedule" : "select";
  };
}
