import type { PracticeEntry } from "@/lib/storage";

/** `beatsPerMeasure` of a bar item counts its bars, not beats. */
export function practiceEntrySize(entry: PracticeEntry, t: (section: any, key: any) => string): string {
  return (entry.mode ?? "bar") === "bar"
    ? t("noteMode", "barCount").replace("{{n}}", String(entry.beatsPerMeasure))
    : `${entry.beatsPerMeasure} ${t("practiceBook", "beatsUnit")}`;
}
