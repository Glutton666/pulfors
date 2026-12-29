import { useEffect, useRef, type MutableRefObject } from "react";
import { roomPlaybackEnded, setRoomPlayer, useRoomState } from "@/lib/room/store";
import { loadOwnDelays, roomShiftMs } from "@/lib/sync/own-delay";
import { setMatchedPlayback } from "@/lib/sync/matched-start";
import { createStartGate, type StartGate } from "@/lib/sync/start-gate";
import type { PracticeEntry } from "@/lib/storage";

type PlayMode = "once" | "loop" | "random";
type Denominator = 2 | 4 | 8;

interface Params {
  noteModeRef: MutableRefObject<boolean>;
  noteQueueRef: MutableRefObject<PracticeEntry[]>;
  setNoteQueue: (queue: PracticeEntry[]) => void;
  notePlayModeRef: MutableRefObject<PlayMode>;
  handleNotePlayModeChange: (mode: PlayMode) => void;
  beatDenominatorRef: MutableRefObject<Denominator>;
  setBeatDenominator: (value: Denominator) => void;
  noteIsPlaying: boolean;
  isPreparing: boolean;
  resetNoteQueue: () => void;
  startEntry: (index: number, shouldPlay: boolean, start: StartGate) => Promise<void>;
  finish: (reason: "manual") => void;
  openNoteMode: () => Promise<unknown> | void;
}

const STOPPED_AFTER_MS = 400;
/** Longer than the longest advert or render, so a stuck phone still reports itself. */
const PREPARE_LIMIT_MS = 150000;

/** Plays a room's cues in Note mode, one at a time, and puts the user's own queue back afterwards. */
export function useRoomPlayer(params: Params) {
  const latest = useRef(params);
  latest.current = params;
  const state = useRoomState();
  const roomOpen = !!state && state.phase !== "ended";
  const run = useRef(0);
  const saved = useRef<{ queue: PracticeEntry[]; mode: PlayMode; denominator: Denominator } | null>(null);
  /** "starting" until playback has visibly begun, so its first frames do not read as a stop. */
  const watch = useRef<"off" | "starting" | "playing">("off");

  /** Holds the start of the item being loaded until the room agrees on it. */
  const held = useRef<ReturnType<typeof createStartGate> | null>(null);
  const release = () => { held.current?.cancel(); held.current = null; };

  useEffect(() => {
    setRoomPlayer({
      prepare: (entry, item, done) => void (async () => {
        const id = ++run.current;
        release();
        const start = createStartGate((ok) => { if (id === run.current) done(ok); });
        held.current = start;
        setTimeout(() => { if (id === run.current) start.gate.failed(); }, PREPARE_LIMIT_MS);
        watch.current = "off";
        const [delays] = await Promise.all([
          loadOwnDelays(),
          latest.current.noteModeRef.current ? null : latest.current.openNoteMode(),
        ]);
        for (let i = 0; i < 40 && !latest.current.noteModeRef.current; i++) {
          await new Promise<void>((resolve) => setTimeout(resolve, 25));
        }
        if (id !== run.current) return;
        if (!latest.current.noteModeRef.current) { start.gate.failed(); return; }
        const p = latest.current;
        saved.current ??= { queue: p.noteQueueRef.current, mode: p.notePlayModeRef.current, denominator: p.beatDenominatorRef.current };
        p.handleNotePlayModeChange("once");
        p.noteQueueRef.current = [entry];
        p.setNoteQueue([entry]);
        p.beatDenominatorRef.current = item.denominator;
        p.setBeatDenominator(item.denominator);
        const { soundKey, role } = roomInfo.current;
        const shift = role === "member" ? (roomShiftMs(delays, soundKey) ?? 0) + (delays.fine[delays.output] ?? 0) : 0;
        setMatchedPlayback({ soundShiftMs: shift });
        watch.current = p.noteIsPlaying || p.isPreparing ? "playing" : "starting";
        await p.startEntry(0, true, start.gate).catch(() => start.gate.failed());
        // A start that gave up at once may never have shown as preparing.
        setTimeout(() => {
          const { noteIsPlaying, isPreparing } = latest.current;
          if (id === run.current && !start.isReported() && !noteIsPlaying && !isPreparing) start.gate.failed();
        }, STOPPED_AFTER_MS);
      })(),
      start: (startAt) => held.current?.open(startAt),
      stop: () => {
        run.current += 1;
        release();
        watch.current = "off";
        setMatchedPlayback(null);
        latest.current.finish("manual");
      },
    });
    return () => setRoomPlayer(null);
  }, []);

  const roomInfo = useRef({ soundKey: "", role: "host" as "host" | "member" });
  roomInfo.current = { soundKey: state?.soundKey ?? "", role: state?.role ?? "host" };

  // Every other way playback can stop: the play button, a call, a failed start.
  const active = params.noteIsPlaying || params.isPreparing;
  useEffect(() => {
    if (active) {
      if (watch.current === "starting") watch.current = "playing";
      return;
    }
    if (watch.current !== "playing") return;
    const id = run.current;
    const timer = setTimeout(() => {
      if (id !== run.current || watch.current !== "playing") return;
      watch.current = "off";
      run.current += 1;
      release();
      setMatchedPlayback(null);
      roomPlaybackEnded("manual");
    }, STOPPED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [active]);

  useEffect(() => {
    if (roomOpen) return;
    run.current += 1;
    release();
    watch.current = "off";
    const before = saved.current;
    if (!before) return;
    saved.current = null;
    setMatchedPlayback(null);
    const p = latest.current;
    p.handleNotePlayModeChange(before.mode);
    // Outside Note mode something else may be playing; leave it alone.
    if (p.noteModeRef.current) {
      p.resetNoteQueue();
      p.noteQueueRef.current = before.queue;
      p.setNoteQueue(before.queue);
    }
    p.beatDenominatorRef.current = before.denominator;
    p.setBeatDenominator(before.denominator);
  }, [roomOpen]);
}
