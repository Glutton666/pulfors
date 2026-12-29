import type { PracticeEntry } from "@/lib/storage";
import { ROOM_PORTS, encodeRoomCode, roomServiceName, type RoomAddress } from "./code";
import { readLinkOffsetMs, type RoomLinkNative } from "./link";
import {
  MAX_CUES, MAX_POOL_ITEMS, MAX_ROOM_MEMBERS, ROOM_VERSION, readHostMessage, readMemberMessage,
  type HostMessage, type MemberMessage, type RoomCue, type RoomItem, type RoomMember, type RoomPlay,
} from "./protocol";

/** Every phone gets this long to load a song before it starts. */
export const ROOM_LEAD_MS = 3000;
const RETRY_MS = 2000;
const CLOCK_WAIT_MS = 100;
const CLOCK_TRIES = 50;
/** Songs end a few ms apart; the next one must not cut the last beat. */
const FINISH_GRACE_MS = 400;
const DOWNLOAD_TRIES = 3;

export type PlaybackEnd = "manual" | "measure_complete";
export interface RoomPlayer {
  /** `startAt` is on this phone's performance clock. */
  start(entry: PracticeEntry, item: RoomItem, startAt: number): void;
  stop(): void;
}

export interface PackedItem { item: RoomItem; entry: PracticeEntry; files: { id: string; uri: string }[] }
export interface ReceivedItem { entry: PracticeEntry }
export const bundleFileId = (itemId: string) => `${itemId}.json`;
export const mediaFileId = (itemId: string) => `${itemId}.media`;

export type RoomNotice =
  | "itemFailed" | "waitingForMembers" | "nextStarted" | "missingItem" | "joinedLate" | null;

export interface RoomState {
  role: "host" | "member";
  phase: "opening" | "open" | "joining" | "reconnecting" | "ended";
  /** Why the room ended without the user asking. */
  endReason: "closed" | "version" | "full" | "failed" | null;
  roomName: string;
  codes: string[];
  selfId: string;
  soundKey: string;
  members: RoomMember[];
  pool: RoomItem[];
  cues: RoomCue[];
  playingCueId: string | null;
  nextCueId: string | null;
  /** Start of the current cue on this phone's performance clock. */
  startAt: number | null;
  /** Member: items stored here, and bytes received for the one arriving. */
  have: string[];
  failed: string[];
  receiving: { itemId: string; received: number; total: number } | null;
  adding: number;
  notice: RoomNotice;
}

const emptyState = (role: RoomState["role"], selfId: string, roomName: string): RoomState => ({
  role, selfId, roomName, phase: role === "host" ? "opening" : "joining", endReason: null, codes: [], soundKey: "",
  members: [], pool: [], cues: [], playingCueId: null, nextCueId: null, startAt: null,
  have: [], failed: [], receiving: null, adding: 0, notice: null,
});

function createState(initial: RoomState) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(change: Partial<RoomState>) {
      state = { ...state, ...change };
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** Members who still hold back `itemId`, or the whole pool when it is null. */
export function membersNotReady(state: Pick<RoomState, "members" | "pool">, itemId: string | null): RoomMember[] {
  const needed = itemId === null ? state.pool.map((item) => item.id) : [itemId];
  return state.members.filter((member) => !member.excluded
    && (!member.online || needed.some((id) => !member.have.includes(id))));
}

interface CommonDeps {
  link: RoomLinkNative;
  selfId: string;
  player: () => RoomPlayer | null;
}

export interface HostDeps extends CommonDeps {
  roomName: string;
  pack: (entry: PracticeEntry, itemId: string) => Promise<PackedItem>;
  discard: (packed: PackedItem) => void;
}

export function createHostRoom(deps: HostDeps) {
  const { link } = deps;
  const store = createState({ ...emptyState("host", deps.selfId, deps.roomName), soundKey: deps.selfId });
  const packed = new Map<string, PackedItem>();
  /** Connection to member id; a member may come back on a new connection. */
  const peers = new Map<string, string>();
  let token = "";
  let seq = 0;
  let play: RoomPlay | null = null;
  let started = false;
  let autoNext = false;
  let closed = false;
  const listeners: { remove(): void }[] = [];

  const send = (peerId: string, message: HostMessage) => link.sendToPeer(peerId, JSON.stringify(message));
  const broadcast = (message: HostMessage) => { for (const peerId of peers.keys()) send(peerId, message); };
  const stateMessage = (): HostMessage => {
    const { soundKey, members, pool, cues, playingCueId, nextCueId } = store.get();
    return { t: "state", soundKey, members, pool, cues, playingCueId, nextCueId };
  };
  const update = (change: Partial<RoomState>) => { store.set(change); broadcast(stateMessage()); };

  const cueAfter = (cueId: string | null): string | null => {
    const { cues } = store.get();
    return cues[cues.findIndex((cue) => cue.id === cueId) + 1]?.id ?? null;
  };
  const blockers = (cueId: string | null): RoomMember[] => {
    const state = store.get();
    const cue = state.cues.find((value) => value.id === cueId);
    return cue ? membersNotReady(state, started ? cue.itemId : null) : [];
  };
  const canPlay = (cueId = store.get().nextCueId) => {
    const state = store.get();
    return state.phase === "open" && state.adding === 0
      && state.cues.some((cue) => cue.id === cueId) && blockers(cueId).length === 0;
  };

  const startCue = (cueId: string, cut: boolean, notice: RoomNotice = null) => {
    const cue = store.get().cues.find((value) => value.id === cueId);
    const own = cue && packed.get(cue.itemId);
    if (!cue || !own) return;
    started = true;
    autoNext = false;
    const startAt = link.nowMs() + ROOM_LEAD_MS;
    play = { t: "play", seq: ++seq, cueId, itemId: cue.itemId, startAt, cut };
    broadcast(play);
    const local = startAt + readLinkOffsetMs(link);
    update({ playingCueId: cueId, nextCueId: cueAfter(cueId), startAt: local, notice });
    deps.player()?.start(own.entry, own.item, local);
  };

  const tryAutoNext = () => {
    const { nextCueId } = store.get();
    if (!autoNext) return;
    if (!nextCueId) { autoNext = false; return; }
    if (canPlay(nextCueId)) startCue(nextCueId, false, "nextStarted");
    else if (store.get().notice !== "waitingForMembers") store.set({ notice: "waitingForMembers" });
  };

  const changeMember = (memberId: string, change: Partial<RoomMember>) => {
    update({ members: store.get().members.map((member) => member.id === memberId ? { ...member, ...change } : member) });
    tryAutoNext();
  };

  const onText = (peerId: string, text: string) => {
    const message: MemberMessage | null = readMemberMessage(text);
    if (!message) { link.dropPeer(peerId); return; }
    if (message.t === "hello") {
      const known = store.get().members.find((member) => member.id === message.id);
      const reason = message.v !== ROOM_VERSION ? "version"
        : !known && store.get().members.length >= MAX_ROOM_MEMBERS ? "full" : null;
      if (reason || message.id === deps.selfId) { send(peerId, { t: "reject", reason: reason ?? "full" }); return; }
      // The same phone came back before its old connection was noticed as lost.
      for (const [old, memberId] of peers) if (memberId === message.id && old !== peerId) { peers.delete(old); link.dropPeer(old); }
      peers.set(peerId, message.id);
      send(peerId, { t: "welcome", v: ROOM_VERSION, token, hostId: deps.selfId, roomName: deps.roomName });
      const member: RoomMember = known
        ? { ...known, name: message.name, online: true }
        : { id: message.id, name: message.name, online: true, excluded: false, have: [], failed: [], matched: false };
      update({ members: known
        ? store.get().members.map((value) => value.id === member.id ? member : value)
        : [...store.get().members, member] });
      if (play) send(peerId, play);
      return;
    }
    const memberId = peers.get(peerId);
    if (!memberId) return;
    if (message.t === "status") changeMember(memberId, { have: message.have, failed: message.failed, matched: message.matched });
    if (message.t === "bye") {
      peers.delete(peerId);
      update({ members: store.get().members.filter((member) => member.id !== memberId) });
      tryAutoNext();
    }
  };

  const refreshCues = (cues: RoomCue[]) => {
    const { playingCueId, nextCueId } = store.get();
    const next = playingCueId
      ? cues[cues.findIndex((cue) => cue.id === playingCueId) + 1]?.id ?? null
      : cues.some((cue) => cue.id === nextCueId) ? nextCueId : cues[0]?.id ?? null;
    update({ cues, nextCueId: next });
    tryAutoNext();
  };

  return {
    getState: store.get,
    subscribe: store.subscribe,
    canPlay,
    blockers,

    async open() {
      listeners.push(
        link.addListener("peerText", ({ peerId, text }) => onText(peerId, text)),
        link.addListener("peerClosed", ({ peerId }) => {
          const memberId = peers.get(peerId);
          if (!peers.delete(peerId) || !memberId) return;
          changeMember(memberId, { online: false });
        }),
      );
      try {
        const opened = await link.startHost(ROOM_PORTS);
        if (closed) { await link.stopHost(); return; }
        token = opened.token;
        const show = () => {
          const codes = link.localAddresses().map((address) => encodeRoomCode({ address, portIndex: opened.portIndex }));
          if (codes.join() === store.get().codes.join()) return;
          store.set({ codes });
          void link.publish(codes.map((code) => roomServiceName(code, deps.roomName)), ROOM_PORTS[opened.portIndex]).catch(() => {});
        };
        show();
        // The hotspot may be turned on, or the Wi-Fi changed, after the room opened.
        const timer = setInterval(show, 3000);
        listeners.push({ remove: () => clearInterval(timer) });
        store.set({ phase: "open" });
      } catch {
        store.set({ phase: "ended", endReason: "failed" });
        void this.close();
      }
    },

    /** Packs notebook items into the pool. Phones already in the room load them in the background. */
    async addToPool(entries: PracticeEntry[]) {
      const room = MAX_POOL_ITEMS - store.get().pool.length - store.get().adding;
      const chosen = entries.slice(0, Math.max(0, room));
      store.set({ adding: store.get().adding + chosen.length, notice: null });
      for (const entry of chosen) {
        try {
          const result = await deps.pack(entry, newId());
          if (closed) { deps.discard(result); continue; }
          packed.set(result.item.id, result);
          for (const file of result.files) link.offerFile(file.id, file.uri);
          update({ adding: store.get().adding - 1, pool: [...store.get().pool, result.item] });
        } catch {
          store.set({ adding: store.get().adding - 1, notice: "itemFailed" });
        }
      }
      tryAutoNext();
    },
    removeFromPool(itemId: string) {
      const { cues, pool } = store.get();
      const own = packed.get(itemId);
      if (!own || cues.some((cue) => cue.itemId === itemId)) return;
      packed.delete(itemId);
      own.files.forEach((file) => link.withdrawFile(file.id));
      deps.discard(own);
      update({ pool: pool.filter((item) => item.id !== itemId) });
    },

    addCue(itemId: string) {
      const { cues, pool } = store.get();
      if (cues.length >= MAX_CUES || !pool.some((item) => item.id === itemId)) return;
      refreshCues([...cues, { id: newId(), itemId }]);
    },
    /** The cue now playing stays where it is. */
    moveCue(cueId: string, by: -1 | 1) {
      const { cues, playingCueId } = store.get();
      const from = cues.findIndex((cue) => cue.id === cueId);
      const to = from + by;
      if (from < 0 || !cues[to] || cues[from].id === playingCueId || cues[to].id === playingCueId) return;
      const next = [...cues];
      [next[from], next[to]] = [next[to], next[from]];
      refreshCues(next);
    },
    removeCue(cueId: string) {
      const { cues, playingCueId } = store.get();
      if (cueId !== playingCueId) refreshCues(cues.filter((cue) => cue.id !== cueId));
    },
    setNext(cueId: string) {
      if (!store.get().playingCueId && store.get().cues.some((cue) => cue.id === cueId)) update({ nextCueId: cueId });
    },
    setExcluded: (memberId: string, excluded: boolean) => changeMember(memberId, { excluded }),

    /** Starts the next cue, or cuts the current one short to move on. */
    play() {
      const { nextCueId, playingCueId } = store.get();
      if (nextCueId && canPlay(nextCueId)) startCue(nextCueId, playingCueId !== null);
    },
    stop() {
      autoNext = false;
      if (!play) { store.set({ notice: null }); return; }
      play = null;
      broadcast({ t: "stop", seq: ++seq });
      const { playingCueId } = store.get();
      update({ playingCueId: null, nextCueId: playingCueId, startAt: null, notice: null });
      deps.player()?.stop();
    },
    /** This phone's own playback ended by itself or by its stop button. */
    playbackEnded(reason: PlaybackEnd) {
      if (!play) return;
      if (reason === "manual") { this.stop(); return; }
      play = null;
      const { nextCueId, cues } = store.get();
      autoNext = nextCueId !== null;
      update({ playingCueId: null, nextCueId: nextCueId ?? cues[0]?.id ?? null, startAt: null });
      tryAutoNext();
    },

    async close() {
      if (closed) return;
      closed = true;
      autoNext = false;
      if (play) { play = null; deps.player()?.stop(); }
      broadcast({ t: "closed" });
      listeners.splice(0).forEach((listener) => listener.remove());
      packed.forEach(deps.discard);
      packed.clear();
      store.set({ phase: "ended", playingCueId: null, startAt: null });
      // Give the farewell a moment to leave before the connections close.
      await new Promise<void>((resolve) => setTimeout(resolve, 150));
      await link.stopHost().catch(() => {});
    },
  };
}
export type HostRoom = ReturnType<typeof createHostRoom>;

export interface MemberDeps extends CommonDeps {
  name: string;
  target: RoomAddress;
  receive: (item: RoomItem, download: (fileId: string, uri: string, maxBytes: number) => Promise<unknown>) => Promise<ReceivedItem>;
  forget: (itemId: string) => void;
}

export function createMemberRoom(deps: MemberDeps) {
  const { link } = deps;
  const port = ROOM_PORTS[deps.target.portIndex];
  const store = createState(emptyState("member", deps.selfId, ""));
  const entries = new Map<string, PracticeEntry>();
  const listeners: { remove(): void }[] = [];
  let token = "";
  let matched = false;
  let closed = false;
  let welcomed = false;
  let returned = false;
  let loading = false;
  let handled = 0;
  let sounding = false;
  let startTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const send = (message: MemberMessage) => link.sendToHost(JSON.stringify(message));
  const report = () => { if (welcomed) send({ t: "status", have: store.get().have, failed: store.get().failed, matched }); };

  const clearStart = () => { if (startTimer) clearTimeout(startTimer); startTimer = null; };
  const end = (endReason: RoomState["endReason"]) => {
    if (closed) return;
    closed = true;
    clearStart();
    if (retryTimer) clearTimeout(retryTimer);
    listeners.splice(0).forEach((listener) => listener.remove());
    if (sounding) { sounding = false; deps.player()?.stop(); }
    store.set({ phase: "ended", endReason, playingCueId: null, startAt: null, receiving: null });
    void link.leave().catch(() => {});
  };

  const load = async () => {
    if (loading || closed) return;
    loading = true;
    try {
      for (;;) {
        const { pool, have, failed } = store.get();
        const item = pool.find((value) => !have.includes(value.id) && !failed.includes(value.id));
        if (!item || closed || !welcomed) return;
        const total = item.bundleBytes + (item.mediaBytes ?? 0);
        let ok = false;
        for (let attempt = 0; attempt < DOWNLOAD_TRIES && !ok && welcomed && !closed; attempt++) {
          if (attempt) await new Promise<void>((resolve) => setTimeout(resolve, 500 * attempt));
          store.set({ receiving: { itemId: item.id, received: 0, total } });
          try {
            const received = await deps.receive(item, (fileId, uri, maxBytes) =>
              link.download(deps.target.address, port, token, fileId, uri, maxBytes));
            if (closed || !store.get().pool.some((value) => value.id === item.id)) { deps.forget(item.id); ok = true; break; }
            entries.set(item.id, received.entry);
            ok = true;
          } catch { /* Tried again below, then reported to the host. */ }
        }
        if (closed) return;
        // A lost connection is not the item's fault; loading resumes when it is back.
        if (!ok && !welcomed) { store.set({ receiving: null }); return; }
        store.set(entries.has(item.id)
          ? { have: [...store.get().have, item.id], receiving: null }
          : ok ? { receiving: null } : { failed: [...store.get().failed, item.id], receiving: null });
        report();
      }
    } finally {
      loading = false;
    }
  };

  const startPlay = async (message: RoomPlay) => {
    const received = performance.now();
    for (let i = 0; i < CLOCK_TRIES && !link.clock(); i++) await new Promise<void>((resolve) => setTimeout(resolve, CLOCK_WAIT_MS));
    const clock = link.clock();
    if (closed || message.seq !== handled || !clock) return;
    const startAt = message.startAt - clock.offsetMs + readLinkOffsetMs(link);
    const entry = entries.get(message.itemId);
    const item = store.get().pool.find((value) => value.id === message.itemId);
    if (!entry || !item) { store.set({ notice: "missingItem", startAt: null }); return; }
    // Only a plain metronome can enter in the middle and still land on the beat.
    if (startAt < performance.now() + 500 && item.media !== "none") { store.set({ notice: "joinedLate", startAt: null }); return; }
    const begin = () => {
      startTimer = null;
      if (closed || message.seq !== handled) return;
      sounding = true;
      store.set({ startAt, notice: null });
      deps.player()?.start(entry, item, startAt);
    };
    const wait = sounding && !message.cut ? Math.max(0, FINISH_GRACE_MS - (performance.now() - received)) : 0;
    clearStart();
    startTimer = setTimeout(begin, wait);
  };

  const onText = (text: string) => {
    const message = readHostMessage(text);
    if (!message) return;
    switch (message.t) {
      case "welcome":
        token = message.token;
        welcomed = true;
        returned = true;
        store.set({ phase: "open", roomName: message.roomName });
        report();
        void load();
        break;
      case "reject": end(message.reason); break;
      case "closed": end("closed"); break;
      case "state": {
        const { t: _, ...shared } = message;
        const kept = new Set(shared.pool.map((item) => item.id));
        for (const itemId of [...entries.keys()]) if (!kept.has(itemId)) { entries.delete(itemId); deps.forget(itemId); }
        // The host stopped while this phone was out of reach.
        if (returned && !shared.playingCueId && sounding) { sounding = false; deps.player()?.stop(); store.set({ startAt: null }); }
        returned = false;
        const mine = store.get();
        store.set({ ...shared,
          have: mine.have.filter((id) => kept.has(id)), failed: mine.failed.filter((id) => kept.has(id)) });
        void load();
        break;
      }
      case "play":
        // The host repeats the current one after a reconnection.
        if (message.seq <= handled) break;
        handled = message.seq;
        void startPlay(message);
        break;
      case "stop":
        if (message.seq <= handled) break;
        handled = message.seq;
        clearStart();
        store.set({ startAt: null, notice: null });
        if (sounding) { sounding = false; deps.player()?.stop(); }
        break;
    }
  };

  const connect = async () => {
    retryTimer = null;
    if (closed) return;
    try {
      await link.join(deps.target.address, port);
      if (closed) { void link.leave().catch(() => {}); return; }
      send({ t: "hello", v: ROOM_VERSION, id: deps.selfId, name: deps.name });
    } catch {
      if (closed) return;
      if (store.get().phase === "joining") end("failed");
      else retry();
    }
  };
  const retry = () => { if (!closed && !retryTimer) retryTimer = setTimeout(() => void connect(), RETRY_MS); };

  return {
    getState: store.get,
    subscribe: store.subscribe,
    async open() {
      listeners.push(
        link.addListener("hostText", ({ text }) => onText(text)),
        link.addListener("hostClosed", () => {
          welcomed = false;
          store.set({ phase: "reconnecting", receiving: null });
          retry();
        }),
        link.addListener("download", ({ fileId, received }) => {
          const { receiving, pool } = store.get();
          if (!receiving || !fileId.startsWith(receiving.itemId)) return;
          const before = fileId === mediaFileId(receiving.itemId)
            ? pool.find((item) => item.id === receiving.itemId)?.bundleBytes ?? 0 : 0;
          store.set({ receiving: { ...receiving, received: before + received } });
        }),
      );
      await connect();
    },
    retryFailed() { store.set({ failed: [] }); report(); void load(); },
    /** Hands over what was received, once, so the user can decide what becomes of it. */
    takeReceived(): { itemId: string; entry: PracticeEntry }[] {
      const taken = [...entries].map(([itemId, entry]) => ({ itemId, entry }));
      entries.clear();
      return taken;
    },
    setMatched(next: boolean) { if (next !== matched) { matched = next; report(); } },
    /** Stopping by hand quiets only this phone; the next cue plays again. */
    playbackEnded(_reason: PlaybackEnd) { sounding = false; store.set({ startAt: null }); },
    async close() {
      if (closed) return;
      send({ t: "bye" });
      await new Promise<void>((resolve) => setTimeout(resolve, 150));
      end(null);
    },
  };
}
export type MemberRoom = ReturnType<typeof createMemberRoom>;

/** Turns performance.now() into the host's clock, for matching by sound. */
export function roomToReference(link: RoomLinkNative, role: RoomState["role"]): ((ms: number) => number) | null {
  const local = readLinkOffsetMs(link);
  if (role === "host") return (ms) => ms - local;
  const clock = link.clock();
  return clock ? (ms) => ms - local + clock.offsetMs : null;
}
