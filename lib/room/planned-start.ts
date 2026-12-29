/** Reads "21:30", "21:30:15" or "213015" as the next moment today with that clock time. */
export function readPlannedStart(text: string, now = new Date()): number | "invalid" | "past" {
  const compact = /^(\d{2})(\d{2})(\d{2})?$/.exec(text.trim());
  const parts = compact ?? /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(text.trim());
  if (!parts) return "invalid";
  const [h, m, s] = [Number(parts[1]), Number(parts[2]), Number(parts[3] ?? 0)];
  if (h > 23 || m > 59 || s > 59) return "invalid";
  const target = new Date(now);
  target.setHours(h, m, s, 0);
  return target.getTime() <= now.getTime() ? "past" : target.getTime();
}

/** The next whole minute that still leaves the phones time to load. */
export function suggestPlannedStart(now = new Date()): string {
  const at = new Date(now.getTime() + 90_000);
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}:00`;
}
