import { useSyncExternalStore } from "react";
import type { PracticeEntry } from "@/lib/storage";
import { loadOwnDelays, roomShiftMs } from "@/lib/sync/own-delay";
import { decodeRoomCode } from "./code";
import { getRoomLink } from "./link";
import {
  createHostRoom, createMemberRoom, type HostRoom, type MemberRoom, type PlaybackEnd, type RoomPlayer, type RoomState,
} from "./session";

/** The room outlives its screen: playing moves the user to Note mode. */
type Room = { role: "host"; session: HostRoom } | { role: "member"; session: MemberRoom };

let room: Room | null = null;
let player: RoomPlayer | null = null;
let opening = false;
/** Items from a room that ended, until the user keeps or deletes them. */
export type ReceivedItems = readonly { itemId: string; entry: PracticeEntry }[];
let received: ReceivedItems | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export const getRoom = () => room;
export const setRoomPlayer = (next: RoomPlayer | null) => { player = next; };
export function roomPlaybackEnded(reason: PlaybackEnd) { room?.session.playbackEnded(reason); }

/** Tells the host whether this phone's sound is matched. */
export async function refreshRoomMatch(): Promise<void> {
  const current = room;
  if (current?.role !== "member") return;
  const delays = await loadOwnDelays();
  if (room === current) current.session.setMatched(roomShiftMs(delays, current.session.getState().soundKey) !== null);
}

function adopt(next: Room) {
  room = next;
  let key = "";
  next.session.subscribe(() => {
    const { soundKey } = next.session.getState();
    if (soundKey !== key) { key = soundKey; void refreshRoomMatch(); }
    if (next.role === "member" && next.session.getState().phase === "ended") {
      const taken = next.session.takeReceived();
      if (taken.length) received = taken;
    }
    changed();
  });
  changed();
}

async function prepare() {
  const link = getRoomLink();
  if (!link || room || opening || received) return null;
  opening = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- File code is only needed once a room opens.
    const items = require("./items") as typeof import("./items");
    await items.clearRoomLeftovers();
    return { link, items, selfId: await items.loadRoomDeviceId() };
  } finally {
    opening = false;
  }
}

export async function openRoom(roomName: string, denominator: () => 2 | 4 | 8): Promise<void> {
  const ready = await prepare();
  if (!ready) return;
  const { link, items, selfId } = ready;
  const session = createHostRoom({
    link, selfId, roomName, player: () => player,
    pack: (entry, itemId) => items.packRoomItem(entry, itemId, denominator()),
    discard: items.discardPackedItem,
  });
  adopt({ role: "host", session });
  await session.open();
}

export async function joinRoom(code: string, name: string): Promise<boolean> {
  const target = decodeRoomCode(code);
  if (!target) return false;
  const ready = await prepare();
  if (!ready) return true;
  const { link, items, selfId } = ready;
  const session = createMemberRoom({
    link, selfId, name, target, player: () => player, receive: items.receiveRoomItem, forget: items.forgetRoomItem,
  });
  adopt({ role: "member", session });
  await session.open();
  return true;
}

/** Leaves the room, or clears one that has already ended. */
export async function leaveRoom(): Promise<void> {
  const current = room;
  if (!current) return;
  await current.session.close();
  if (room === current) { room = null; changed(); }
}

/** Keeps the received items in this phone's practice notebook, or deletes them. False if they could not be saved. */
export async function settleReceived(keep: boolean, username?: string | null): Promise<boolean> {
  const taken = received;
  if (!taken) return true;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- See prepare().
  const items = require("./items") as typeof import("./items");
  if (keep) {
    try { await items.keepRoomItems(taken, username); } catch { return false; }
  } else taken.forEach(({ itemId }) => items.forgetRoomItem(itemId));
  if (received === taken) { received = null; changed(); }
  return true;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const snapshot = (): RoomState | null => room?.session.getState() ?? null;
export const useReceivedItems = () => useSyncExternalStore(subscribe, () => received, () => received);
export const useRoomState = () => useSyncExternalStore(subscribe, snapshot, snapshot);
