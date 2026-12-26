import Storage from "@/lib/profile-storage";

/** Shifts only when the TOT counter's sound starts; beats and visuals follow it. */
const KEY = "tot_sound_offset_v1";
export const TOT_SOUND_OFFSET_LIMIT_MS = 500;

export function clampTotSoundOffset(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(-TOT_SOUND_OFFSET_LIMIT_MS, Math.min(TOT_SOUND_OFFSET_LIMIT_MS, Math.round(value)));
}

export async function loadTotSoundOffset(): Promise<number> {
  try {
    const raw = await Storage.getItem(KEY);
    return raw === null ? 0 : clampTotSoundOffset(Number(raw));
  } catch {
    return 0;
  }
}

export function saveTotSoundOffset(value: number): void {
  Storage.setItem(KEY, String(clampTotSoundOffset(value))).catch(() => {});
}

let lastStartLagMs: number | null = null;

/** Start-up delay the app measured and removed by itself at the last scheduled start. */
export function noteMeasuredStartLag(seconds: number): void {
  lastStartLagMs = Math.max(0, Math.round(seconds * 1000));
}
export function getMeasuredStartLagMs(): number | null {
  return lastStartLagMs;
}
