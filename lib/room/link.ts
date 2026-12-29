import { Platform } from "react-native";

export interface RoomLinkEvents {
  peerOpen: { peerId: string };
  peerText: { peerId: string; text: string };
  peerClosed: { peerId: string };
  hostText: { text: string };
  hostClosed: Record<string, never>;
  download: { fileId: string; received: number; total: number };
  found: { name: string };
  lost: { name: string };
}

/** modules/room-link: a direct phone-to-phone connection on the local network. */
export interface RoomLinkNative {
  addListener<K extends keyof RoomLinkEvents>(name: K, listener: (event: RoomLinkEvents[K]) => void): { remove(): void };
  /** The clock both phones' connection timing is read from. Not performance.now(). */
  nowMs(): number;
  /** Host clock = this phone's nowMs() + offsetMs. Null until measured. */
  clock(): { offsetMs: number; rttMs: number } | null;
  localAddresses(): string[];
  startHost(ports: number[]): Promise<{ portIndex: number; token: string }>;
  stopHost(): Promise<void>;
  publish(names: string[], port: number): Promise<void>;
  startBrowsing(): Promise<void>;
  stopBrowsing(): Promise<void>;
  offerFile(id: string, uri: string): void;
  withdrawFile(id: string): void;
  sendToPeer(peerId: string, text: string): boolean;
  dropPeer(peerId: string): void;
  join(address: string, port: number): Promise<void>;
  leave(): Promise<void>;
  sendToHost(text: string): boolean;
  download(address: string, port: number, token: string, fileId: string, uri: string, maxBytes: number): Promise<number>;
}

/** Null on web and in an app built before the room existed. */
export function getRoomLink(): RoomLinkNative | null {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- The native module must not load on web.
  return (require("../../modules/room-link/src") as { default: RoomLinkNative | null }).default;
}

/** performance.now() minus the link clock, taken from the tightest of a few readings. */
export function readLinkOffsetMs(link: Pick<RoomLinkNative, "nowMs">): number {
  let gap = Infinity;
  let offset = 0;
  for (let i = 0; i < 9; i++) {
    const before = performance.now();
    const native = link.nowMs();
    const after = performance.now();
    if (after - before < gap) {
      gap = after - before;
      offset = (before + after) / 2 - native;
    }
  }
  return offset;
}
