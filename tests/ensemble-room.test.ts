import { decodeRoomCode, encodeRoomCode, readRoomServiceName, roomServiceName } from "@/lib/room/code";
import type { RoomLinkNative } from "@/lib/room/link";
import type { RoomItem } from "@/lib/room/protocol";
import { bundleFileId, createHostRoom, createMemberRoom, ROOM_LEAD_MS, type RoomPlayer } from "@/lib/room/session";
import type { PracticeEntry } from "@/lib/storage";

type Handler = (event: any) => void;

/** Two or more phones whose link clocks disagree, joined in memory. */
function network() {
  const files = new Set<string>();
  const hostHandlers = new Map<string, Set<Handler>>();
  const peers = new Map<string, { emit: (name: string, event: any) => void }>();
  let serial = 0;
  let failing = new Set<string>();
  const bus = (handlers: Map<string, Set<Handler>>) => ({
    addListener: (name: string, handler: Handler) => {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name)!.add(handler);
      return { remove: () => handlers.get(name)!.delete(handler) };
    },
    emit: (name: string, event: any) => handlers.get(name)?.forEach((handler) => handler(event)),
  });
  const later = (action: () => void) => { setTimeout(action, 1); };
  const hostBus = bus(hostHandlers);
  const nothing = async () => {};
  const base = { publish: nothing, startBrowsing: nothing, stopBrowsing: nothing, localAddresses: () => ["192.168.0.7"] };
  const host = {
    ...base, addListener: hostBus.addListener, nowMs: () => performance.now() + 5000, clock: () => null,
    startHost: async () => ({ portIndex: 0, token: "token" }), stopHost: nothing,
    offerFile: (id: string) => { files.add(id); }, withdrawFile: (id: string) => { files.delete(id); },
    sendToPeer: (peerId: string, text: string) => { later(() => peers.get(peerId)?.emit("hostText", { text })); return true; },
    dropPeer: () => {},
  } as unknown as RoomLinkNative;
  const phone = () => {
    const own = bus(new Map());
    let peerId = "";
    const lose = (tell: boolean) => {
      const id = peerId;
      if (!peers.delete(id)) return;
      hostBus.emit("peerClosed", { peerId: id });
      if (tell) own.emit("hostClosed", {});
    };
    const link = {
      ...base, addListener: own.addListener, nowMs: () => performance.now() - 300, clock: () => ({ offsetMs: 5300, rttMs: 2 }),
      join: async () => { peerId = `peer${++serial}`; peers.set(peerId, own); hostBus.emit("peerOpen", { peerId }); },
      leave: async () => lose(false),
      sendToHost: (text: string) => { const id = peerId; later(() => hostBus.emit("peerText", { peerId: id, text })); return true; },
      download: async (_a: string, _p: number, token: string, fileId: string) => {
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
        if (token !== "token" || !files.has(fileId) || failing.has(fileId)) throw new Error("no file");
        return 1;
      },
    } as unknown as RoomLinkNative;
    return { link, lose: () => lose(true) };
  };
  return { host, phone, files, fail: (ids: string[]) => { failing = new Set(ids); } };
}

const entry = (label: string) => ({ id: label, label, bpm: 120, beatsPerMeasure: 4 }) as PracticeEntry;
const player = () => ({ start: jest.fn(), stop: jest.fn() }) satisfies RoomPlayer;
const tick = (ms = 100) => jest.advanceTimersByTimeAsync(ms);

function setup() {
  const net = network();
  const hostPlayer = player();
  const media: Partial<Record<string, RoomItem["media"]>> = {};
  const host = createHostRoom({
    link: net.host, selfId: "host", roomName: "Band", player: () => hostPlayer,
    pack: async (source, itemId) => {
      if (source.label === "broken") throw new Error("missing sample");
      return {
        entry: source, files: [{ id: bundleFileId(itemId), uri: "file:///x" }],
        item: { id: itemId, label: source.label, bpm: 120, beats: 4, repeats: false, media: media[source.label] ?? "none", denominator: 4, bundleBytes: 10 },
      };
    },
    discard: jest.fn(),
  });
  const join = async (id: string) => {
    const phone = net.phone();
    const own = player();
    const forget = jest.fn();
    const room = createMemberRoom({
      link: phone.link, selfId: id, name: id, target: { address: "192.168.0.7", portIndex: 0 }, player: () => own,
      receive: async (item, download) => { await download(bundleFileId(item.id), "file:///y", 10); return { entry: entry(item.label) }; },
      forget,
    });
    await room.open();
    await tick();
    return { room, player: own, forget, lose: phone.lose };
  };
  const cueAll = () => host.getState().pool.forEach((item) => host.addCue(item.id));
  return { net, host, hostPlayer, join, cueAll, media };
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

describe("room code", () => {
  it("carries the host's address and port, forgiving how it is typed", () => {
    for (const address of ["192.168.0.7", "10.255.1.254", "172.20.10.1"]) {
      for (let portIndex = 0; portIndex < 4; portIndex++) {
        const code = encodeRoomCode({ address, portIndex });
        expect(code).toHaveLength(8);
        expect(decodeRoomCode(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `)).toEqual({ address, portIndex });
      }
    }
  });
  it("refuses mistyped codes and addresses outside the local network", () => {
    const code = encodeRoomCode({ address: "192.168.0.7", portIndex: 0 });
    let accepted = 0;
    for (let i = 0; i < 8; i++) for (const letter of "0123456789ABCDEFGHJKMNPQRSTVWXYZ") {
      if (letter !== code[i] && decodeRoomCode(code.slice(0, i) + letter + code.slice(i + 1))) accepted++;
    }
    expect(accepted).toBeLessThan(8); // Of 248: a wrong letter slips through about once in 61.
    expect(decodeRoomCode(encodeRoomCode({ address: "8.8.8.8", portIndex: 0 }))).toBeNull();
    expect(decodeRoomCode("ABC")).toBeNull();
  });
  it("fits a long Korean room name into the broadcast limit", () => {
    const code = encodeRoomCode({ address: "192.168.0.7", portIndex: 2 });
    const name = roomServiceName(code, "가".repeat(40));
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(63);
    expect(readRoomServiceName(name)).toMatchObject({ code });
    expect(readRoomServiceName("Living room printer")).toBeNull();
  });
});

describe("ensemble room", () => {
  it("lets the host play only once every phone has the whole pool, and starts all on one clock", async () => {
    const { net, host, hostPlayer, join, cueAll } = setup();
    await host.open();
    const a = await join("a");
    const b = await join("b");
    net.fail(["none"]);
    const adding = host.addToPool([entry("one"), entry("two")]);
    await tick(0);
    await adding;
    cueAll();
    expect(host.canPlay()).toBe(false);
    host.play();
    expect(hostPlayer.start).not.toHaveBeenCalled();
    await tick(200);
    expect(host.canPlay()).toBe(true);
    const at = performance.now();
    host.play();
    await tick(10);
    const starts = [hostPlayer, a.player, b.player].map((own) => own.start.mock.calls[0]);
    for (const [played, item, startAt] of starts) {
      expect(played.label).toBe("one");
      expect(item.label).toBe("one");
      expect(startAt).toBeCloseTo(at + ROOM_LEAD_MS, 0);
    }
  });

  it("follows the order, moving on by itself and stopping everyone together", async () => {
    const { host, hostPlayer, join, cueAll } = setup();
    await host.open();
    const a = await join("a");
    await host.addToPool([entry("one"), entry("two"), entry("three")]);
    cueAll();
    await tick(200);
    host.play();
    await tick(5000);
    const [one, two, three] = host.getState().cues;
    host.moveCue(three.id, -1);
    host.moveCue(three.id, -1); // The song now playing cannot be displaced.
    host.removeCue(one.id);
    expect(host.getState().cues.map((cue) => cue.id)).toEqual([one.id, three.id, two.id]);
    host.playbackEnded("measure_complete");
    await tick(50);
    expect(a.player.start).toHaveBeenCalledTimes(1); // Its own last beat may still sound.
    await tick(400);
    expect(hostPlayer.start.mock.calls[1][0].label).toBe("three");
    expect(a.player.start.mock.calls[1][0].label).toBe("three");
    host.playbackEnded("manual");
    await tick(10);
    expect(a.player.stop).toHaveBeenCalledTimes(1);
    expect(host.getState()).toMatchObject({ playingCueId: null, nextCueId: three.id });
  });

  it("cuts a repeating song on every phone when the host moves on", async () => {
    const { host, join, cueAll } = setup();
    await host.open();
    const a = await join("a");
    await host.addToPool([entry("one"), entry("two")]);
    cueAll();
    await tick(200);
    host.play();
    await tick(5000);
    host.play();
    await tick(10);
    expect(a.player.start.mock.calls[1][0].label).toBe("two");
  });

  it("loads songs added during play and waits only for a phone missing the next one", async () => {
    const { net, host, hostPlayer, join, cueAll } = setup();
    await host.open();
    const a = await join("a");
    await host.addToPool([entry("one")]);
    cueAll();
    await tick(200);
    host.play();
    await tick(4000);
    net.fail([]);
    const before = new Set(net.files);
    const adding = host.addToPool([entry("late")]);
    await tick(0);
    await adding;
    const late = host.getState().pool[1];
    net.fail([...net.files].filter((id) => !before.has(id)));
    host.addCue(late.id);
    await tick(5000);
    expect(a.room.getState().failed).toEqual([late.id]);
    host.playbackEnded("measure_complete");
    await tick(10);
    expect(host.getState().notice).toBe("waitingForMembers");
    expect(hostPlayer.start).toHaveBeenCalledTimes(1);
    net.fail([]);
    a.room.retryFailed();
    await tick(600);
    expect(hostPlayer.start.mock.calls[1][0].label).toBe("late");
    expect(a.player.start.mock.calls[1][0].label).toBe("late");
  });

  it("holds the start for a lost phone until it returns or is left out, without cutting its song", async () => {
    const { host, join, cueAll } = setup();
    await host.open();
    const a = await join("a");
    await host.addToPool([entry("one"), entry("two")]);
    cueAll();
    await tick(200);
    host.play();
    await tick(4000);
    a.lose();
    expect(a.room.getState().phase).toBe("reconnecting");
    expect(a.player.stop).not.toHaveBeenCalled();
    expect(host.canPlay()).toBe(false);
    host.setExcluded("a", true);
    expect(host.canPlay()).toBe(true);
    host.setExcluded("a", false);
    await tick(2100);
    expect(a.room.getState().phase).toBe("open");
    expect(host.getState().members).toHaveLength(1);
    expect(a.player.start).toHaveBeenCalledTimes(1); // The song it is already playing is not restarted.
    a.lose();
    host.stop();
    await tick(2100);
    expect(a.player.stop).toHaveBeenCalledTimes(1);
  });

  it("brings a late phone into a metronome song but not into the middle of media", async () => {
    const { host, join, cueAll, media } = setup();
    media.clip = "youtube";
    await host.open();
    await host.addToPool([entry("one"), entry("clip")]);
    cueAll();
    host.play();
    await tick(6000);
    const a = await join("a");
    expect(a.room.getState().notice).toBe("missingItem"); // Songs arrive after joining.
    host.play();
    await tick(1000);
    expect(a.player.start.mock.calls[0][0].label).toBe("clip");
    a.lose();
    await tick(3000);
    host.stop();
    host.play();
    await tick(10);
    const b = await join("b");
    expect(b.room.getState().phase).toBe("open");
  });

  it("reports a broken item, ends for everyone and hands over what was received", async () => {
    const { host, join } = setup();
    await host.open();
    const a = await join("a");
    await host.addToPool([entry("broken"), entry("one")]);
    expect(host.getState()).toMatchObject({ adding: 0, notice: "itemFailed" });
    await tick(200);
    const closing = host.close();
    await tick(200);
    await closing;
    expect(a.room.getState()).toMatchObject({ phase: "ended", endReason: "closed" });
    // Kept until this phone's user decides, and handed over only once.
    expect(a.forget).not.toHaveBeenCalled();
    expect(a.room.takeReceived().map((item) => item.entry.label)).toEqual(["one"]);
    expect(a.room.takeReceived()).toEqual([]);
  });
});
