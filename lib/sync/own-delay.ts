import Storage from "@/lib/profile-storage";

/** Speaker and earphones answer at different speeds, so each keeps its own value. */
export type SoundOutput = "speaker" | "earphones";
export const SOUND_OUTPUTS: SoundOutput[] = ["speaker", "earphones"];
const KEY = "sound_match_own_delay_v1";

export interface OwnDelays {
  output: SoundOutput;
  /** Tone out to tone heard on this phone, in ms. */
  delays: Partial<Record<SoundOutput, number>>;
  /** Room fine adjustment by ear, in whole ms. */
  fine: Partial<Record<SoundOutput, number>>;
  /** Automatic room shift against the host, by output. */
  room: Partial<Record<SoundOutput, number>>;
  /** The host phone those values were matched to. */
  roomKey: string;
}

export const FINE_LIMIT_MS = 500;
const empty = (): OwnDelays => ({ output: "speaker", delays: {}, fine: {}, room: {}, roomKey: "" });

/** This phone's sound shift in a room, or null while it is not matched to that host. */
export function roomShiftMs(value: OwnDelays, roomKey: string): number | null {
  const shift = value.room[value.output];
  return roomKey && value.roomKey === roomKey && shift !== undefined ? shift : null;
}

function readMap(value: unknown, limit: number): Partial<Record<SoundOutput, number>> {
  const out: Partial<Record<SoundOutput, number>> = {};
  if (!value || typeof value !== "object") return out;
  for (const output of SOUND_OUTPUTS) {
    const number = (value as Record<string, unknown>)[output];
    if (typeof number === "number" && Number.isFinite(number) && Math.abs(number) <= limit) out[output] = number;
  }
  return out;
}

export function readOwnDelays(raw: unknown): OwnDelays {
  if (!raw || typeof raw !== "object") return empty();
  const data = raw as Partial<Record<keyof OwnDelays, unknown>>;
  return {
    output: data.output === "earphones" ? "earphones" : "speaker",
    delays: readMap(data.delays, 2000),
    fine: readMap(data.fine, FINE_LIMIT_MS),
    room: readMap(data.room, 2000),
    roomKey: typeof data.roomKey === "string" ? data.roomKey.slice(0, 100) : "",
  };
}

export async function loadOwnDelays(): Promise<OwnDelays> {
  try {
    const raw = await Storage.getItem(KEY);
    return raw ? readOwnDelays(JSON.parse(raw)) : empty();
  } catch {
    return empty();
  }
}

export async function saveOwnDelays(value: OwnDelays): Promise<void> {
  try { await Storage.setItem(KEY, JSON.stringify(value)); } catch {}
}
