import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { INITIAL_VIDEO_READING, getNoteMediaVolume, nextVideoTick, type NoteVideoAttachment, type VideoDriver, type VideoReading } from "@/lib/note-video";
import type { ScheduledTick } from "@/lib/metronome-engine-pure";
import { soundSets, toEngineBpm, type MetronomeEngine } from "@/lib/metronome-engine";
import { ensureWebClickBuffers, getWebAudioContext } from "@/lib/audio-renderer";
import type { PracticeEntry } from "@/lib/storage";
import { getMatchedPlayback } from "@/lib/sync/matched-start";
import { isStartGate, type StartGate, type StartTime } from "@/lib/sync/start-gate";
import { outputDelay } from "@/lib/output-delay";
import { createNoteMediaClock, effectiveNoteMetronomeRate, readNoteMediaClock, type NoteMediaClock } from "@/lib/note-media-speed";

interface Request {
  video: NoteVideoAttachment;
  waitForOutput?: boolean;
  ticks: ScheduledTick[];
  durationMs: number;
  beats: number;
  beatMs: number;
  repeat: boolean;
  fire(tick: ScheduledTick): void;
  cue(beat: number): void;
  silence(): void;
  done(): void;
}

interface Active extends Request {
  musicalClock: NoteMediaClock;
  key: number;
  driver: VideoDriver | null;
  phase: "setup" | "media" | "tail" | "paused";
  reading: VideoReading;
  cursor: number | null;
  /** When the cycle's closing beat, which is also the next round's first, sounded before the media came back. */
  boundaryBeatAt?: number;
  seekTo: number | null;
  outputReady: boolean;
  /** Reserved start on the performance clock; media stays paused at its start until then. */
  startAt?: number;
  /** Set until a start shared with other phones, or reserved for a clock time, has happened. */
  gate?: StartGate;
  rehearsal?: Rehearsal;
  /** How long this player takes from play() to moving media. */
  lagMs?: number;
  bufferWaitUntil: number | null;
  deadline: number;
  observedAt: number;
  /**
   * YouTube only: media time at performance time 0, known while the player's clock
   * moves (an advert keeps it still). Reports arrive up to 50 ms late by a varying
   * amount, so the earliest ones set the pace and the beats stay even.
   */
  clockZeroMs?: number;
  advanceAt: number | null;
  tailStartedAt?: number;
  tailStartedPosition?: number;
  tailBoundary?: number;
  tailPausedAt?: number;
  resumeAfterPause?: "media" | "tail";
  invalidPosition?: boolean;
}

export interface NoteVideoPlayback {
  key: number;
  video: NoteVideoAttachment;
  reading: VideoReading;
  paused: boolean;
  countBeat: number | null;
  preparingBuffer: boolean;
  /** Original entry's musical timeline, after independent speed conversion. */
  musicalTimeMs?: number;
  alignmentWaiting?: boolean;
}

/**
 * Before a gated start the media is really played twice and rewound. The first
 * run gets everything a player does only on its first play out of the way: an
 * advert, which is shown and heard in full, buffering, opening the decoder. The
 * second one measures how long play() takes, so the start can be asked for earlier.
 */
interface Rehearsal { run: 1 | 2; stage: "play" | "rewind"; since: number; lagMs: number }
const REHEARSAL_MS = 400;
const REWIND_SETTLE_MS = 350;
/** Long enough to sit through adverts. */
const REHEARSAL_LIMIT_MS = 120000;
const MAX_LAG_MS = 1000;

/** Moves the rehearsal on. True once the media waits at its start with the lag known. */
function stepRehearsal(item: Active, driver: VideoDriver, now: number): boolean {
  if (item.lagMs !== undefined) return true;
  const start = item.video.startSeconds;
  const { reading } = item;
  const run = (number: 1 | 2) => {
    item.rehearsal = { run: number, stage: "play", since: now, lagMs: Infinity };
    // An advert must stay as it is; the app's own media can rehearse silently.
    driver.mute?.(number === 2 || item.video.source.kind !== "youtube");
    driver.play();
  };
  const rewind = (state: Rehearsal) => {
    state.stage = "rewind";
    state.since = now;
    driver.pause();
    driver.seek(start);
  };
  const state = item.rehearsal;
  if (!state) { run(1); return false; }
  if (state.stage === "play") {
    if (reading.phase === "ended") { rewind(state); return false; }
    if (reading.phase !== "playing") return false;
    const movedMs = (reading.seconds - start) * 1000 / Math.max(0.1, reading.rate);
    // While an advert runs the media itself stands still.
    if (movedMs < 20) return false;
    driver.mute?.(true);
    state.lagMs = Math.min(state.lagMs, item.observedAt - state.since - movedMs);
    if (movedMs >= REHEARSAL_MS) rewind(state);
    return false;
  }
  const waited = now - state.since;
  if (waited < REWIND_SETTLE_MS) return false;
  if (reading.phase === "playing" || Math.abs(reading.seconds - start) > 0.1) {
    if (waited > 1500) rewind(state);
    return false;
  }
  if (!["ready", "paused"].includes(reading.phase)) return false;
  if ((reading.bufferedAheadSeconds ?? 0) < MIN_START_BUFFER_SECONDS && waited < MAX_START_BUFFER_WAIT_MS) return false;
  if (state.run === 1) { run(2); return false; }
  driver.mute?.(false);
  item.lagMs = Number.isFinite(state.lagMs) ? Math.max(0, Math.min(MAX_LAG_MS, state.lagMs)) : 0;
  return true;
}

/** YouTube reports its position only about every 250 ms; without this, beats in between are lost. */
const YOUTUBE_CLOCK_REACH_MS = 320;
/** A beat older than this is left out rather than played late. */
const LATE_BEAT_MS = 35;
/** The first report of a player that just started can be this old; the beat at the start still sounds. */
const LATE_FIRST_BEAT_MS = 120;
const MIN_START_BUFFER_SECONDS = 0.9;
const MAX_START_BUFFER_WAIT_MS = 1200;

function beginCycleTail(item: Active, position: number, now: number) {
  const cycle = Math.max(1, item.durationMs);
  const boundary = Math.max(0, Math.ceil((position - 0.01) / cycle) * cycle);
  if (boundary <= position + 20) return false;
  item.phase = "tail";
  item.tailStartedAt = now;
  item.tailStartedPosition = position;
  item.tailBoundary = boundary;
  item.driver?.pause();
  // Pre-seek back to the start position while the metronome finishes the cycle
  // so the next loop iteration starts without waiting for a fresh seek/buffer.
  if (Math.abs(item.reading.seconds - item.video.startSeconds) > 0.05) {
    item.driver?.seek(item.video.startSeconds);
  }
  item.silence();
  return true;
}

function restartMediaLoop(item: Active, now: number) {
  item.phase = "setup";
  item.cursor = null;
  item.advanceAt = null;
  item.tailStartedAt = undefined;
  item.tailStartedPosition = undefined;
  item.tailBoundary = undefined;
  item.tailPausedAt = undefined;
  item.resumeAfterPause = undefined;
  item.musicalClock = createNoteMediaClock();
  item.deadline = now + 20000;
  const alreadyAtStart = ["ready", "paused"].includes(item.reading.phase) &&
    Math.abs(item.reading.seconds - item.video.startSeconds) <= 0.05;
  if (alreadyAtStart) {
    item.seekTo = null;
    item.bufferWaitUntil = null;
    return;
  }
  item.seekTo = item.video.startSeconds;
  item.driver?.pause();
  if (item.reading.phase !== "seeking") {
    item.driver?.seek(item.video.startSeconds);
  }
}

export function resumeNoteVideoAudio() {
  if (Platform.OS !== "web") return;
  const context = getWebAudioContext();
  if (context?.state === "suspended") void context.resume().catch(() => {});
}

export async function startNoteVideoOutput(options: {
  begin: (request: Request) => number;
  releaseOutput: (key: number, startAt?: StartTime) => void;
  /** Reserved start time (performance clock), or one agreed once the media is loaded. */
  startAt?: StartTime;
  engine: MetronomeEngine;
  entry: PracticeEntry;
  video: NoteVideoAttachment;
  repeat: boolean;
  denominator: 2 | 4 | 8;
  soundSet: string;
  isCurrent(): boolean;
  onReady(): void;
  onFailure(): void;
  dispatch(play: () => void): void;
  observe(tick: ScheduledTick): void;
  silence(): void;
  done(): void;
}) {
  const { begin, releaseOutput, engine, entry, video, repeat, denominator, isCurrent, onReady, onFailure, dispatch, observe, silence, done } = options;
  if (!isCurrent()) return;
  engine.setPreRenderedAudio(false);
  engine.setBaseClickMuted(false);
  engine.setRepeatUntilSkipped(repeat);
  const key = begin({
    video, ...engine.getScheduleInfo(), repeat, beats: Math.max(1, entry.beatsPerMeasure),
    beatMs: 60000 / toEngineBpm(entry.bpm, denominator),
    fire: (tick) => { dispatch(() => engine.emitVideoClick(tick, outputDelay.getRemembered() ?? 0)); if (tick.layerIndex === 0) observe(tick); },
    cue: (beat) => dispatch(() => engine.emitVideoCountIn(beat)),
    silence, done: () => { if (isCurrent()) done(); },
    waitForOutput: true,
  });
  if (Platform.OS === "web") {
    resumeNoteVideoAudio();
    try {
      if (!await ensureWebClickBuffers(soundSets[options.soundSet as keyof typeof soundSets] || soundSets.classic)) {
        throw new Error("Click sounds could not load.");
      }
    } catch {
      if (isStartGate(options.startAt)) options.startAt.failed();
      if (isCurrent()) onFailure();
      return;
    }
  }
  if (!isCurrent()) return;
  const { startAt } = options;
  if (isStartGate(startAt)) {
    releaseOutput(key, startAt);
    const at = await startAt.at;
    if (at === null || !isCurrent()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, at - performance.now())));
    if (isCurrent()) onReady();
    return;
  }
  const waitMs = startAt === undefined ? 0 : startAt - performance.now();
  if (waitMs > 0) {
    // Load and seek now, but keep the "preparing" state (and its cancel path) until the reserved time.
    releaseOutput(key, startAt);
    await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
    if (isCurrent()) onReady();
    return;
  }
  onReady();
  releaseOutput(key);
}

export function useNoteVideoPlayback() {
  const active = useRef<Active | null>(null);
  const generation = useRef(0);
  const ticker = useRef<ReturnType<typeof setInterval> | null>(null);
  const [session, setSession] = useState<NoteVideoPlayback | null>(null);
  const clickPlayers = useRef(new Set<{ pause(): void }>());
  const emitting = useRef(false);
  const capturePlayer = useCallback((player: { pause(): void }) => { if (emitting.current) clickPlayers.current.add(player); }, []);
  const dispatch = useCallback((play: () => void) => {
    emitting.current = true;
    try { play(); }
    finally { emitting.current = false; }
  }, []);
  const getClickGain = useCallback(() =>
    emitting.current ? getNoteMediaVolume(active.current?.video.metronomeVolume) : 1, []);
  const pausePlayers = useCallback(() => {
    for (const player of clickPlayers.current) { try { player.pause(); } catch {} }
    clickPlayers.current.clear();
  }, []);

  const startRef = useRef<(item: Active) => void>(() => {});
  const maybeStartAfterBuffer = useCallback((item: Active, now = performance.now()) => {
    if (active.current !== item || item.phase !== "setup" || !item.outputReady || !item.driver || item.seekTo !== null) return;
    if (item.gate) {
      if (item.startAt === undefined) {
        const skipped = item.gate.covered && item.video.source.kind === "youtube";
        if (item.lagMs === undefined && (skipped || stepRehearsal(item, item.driver, now))) {
          item.lagMs ??= 0;
          const { gate } = item;
          item.deadline = Infinity;
          gate.ready();
          void gate.at.then((at) => {
            if (at === null || active.current !== item || item.phase !== "setup") return;
            // The sound of a video cannot be moved apart from its picture.
            item.startAt = at + (getMatchedPlayback()?.soundShiftMs ?? 0) - (item.lagMs ?? 0);
            item.deadline = at + 20000;
            setTimeout(() => startRef.current(item), Math.max(0, item.startAt - performance.now()));
          });
        }
        return;
      }
      if (now < item.startAt) return;
      item.gate = undefined;
      item.cursor = null;
      item.musicalClock = createNoteMediaClock();
    }
    if (!["ready", "paused", "playing"].includes(item.reading.phase)) return;
    const bufferReady = item.bufferWaitUntil === null ||
      (item.reading.bufferedAheadSeconds ?? 0) >= MIN_START_BUFFER_SECONDS ||
      now >= item.bufferWaitUntil;
    if (!bufferReady) return;
    if (item.startAt !== undefined && now < item.startAt) return;
    item.bufferWaitUntil = null;
    item.phase = "media";
    item.driver.play();
    setSession((state) => state?.key === item.key
      ? { ...state, preparingBuffer: false } : state);
  }, []);

  startRef.current = maybeStartAfterBuffer;

  const stop = useCallback(() => {
    const previous = active.current;
    active.current = null;
    if (ticker.current !== null) clearInterval(ticker.current);
    ticker.current = null;
    if (previous) {
      previous.driver?.pause();
      previous.silence();
      setSession(null);
    }
  }, []);

  const begin = useCallback((request: Request) => {
    stop();
    const key = ++generation.current;
    const now = performance.now();
    const item: Active = {
      ...request, key, driver: null, phase: "setup", reading: INITIAL_VIDEO_READING,
      musicalClock: createNoteMediaClock(),
      cursor: null, seekTo: request.video.startSeconds, outputReady: request.waitForOutput !== true,
      bufferWaitUntil: null, deadline: now + 20000, observedAt: now, advanceAt: null,
    };
    active.current = item;
    setSession({ key, video: request.video, reading: item.reading, paused: false, countBeat: null, preparingBuffer: !item.outputReady });

    ticker.current = setInterval(() => {
      if (active.current !== item) return;
      const now = performance.now();
      if (item.phase === "setup" && item.outputReady && now > item.deadline) {
        item.phase = "paused";
        item.invalidPosition = true;
        item.driver?.pause();
        item.gate?.failed();
        setSession((state) => state?.key === key
          ? { ...state, paused: true, preparingBuffer: false, reading: { ...state.reading, phase: "error" } } : state);
        return;
      }
      if (item.phase === "setup") maybeStartAfterBuffer(item, now);
      if (item.phase === "tail") {
        const rate = effectiveNoteMetronomeRate(item.video, item.reading.rate);
        const position = (item.tailStartedPosition ?? 0) + Math.max(0, now - (item.tailStartedAt ?? now)) * rate;
        if (item.advanceAt !== null && position >= item.advanceAt) { stop(); item.done(); return; }
        const floor = Math.max(position - LATE_BEAT_MS, item.cursor ?? -Infinity);
        const next = nextVideoTick(item.ticks, item.durationMs, 0, floor, true);
        if (next && next.atMs <= position) {
          for (let index = next.index; item.ticks[index]?.time === item.ticks[next.index].time; index++) {
            item.fire(item.ticks[index]);
          }
          item.cursor = next.atMs + 0.01;
          if (Math.abs(next.atMs - (item.tailBoundary ?? Infinity)) < 1) item.boundaryBeatAt = now;
        }
        if (position >= (item.tailBoundary ?? Infinity)) {
          restartMediaLoop(item, now);
          maybeStartAfterBuffer(item, now);
          const stillWaiting = (item.phase as Active["phase"]) === "setup";
          setSession(state => state?.key === item.key ? { ...state, alignmentWaiting: false, preparingBuffer: stillWaiting } : state);
        }
        return;
      }
      if (item.phase !== "media" || item.reading.phase !== "playing") return;
      // Extrapolate only a small distance from a recent player timestamp. A stalled
      // decoder, a suspended browser, or an ad/seek discontinuity must not free-run.
      const reported = item.reading.seconds * 1000;
      const mediaPosition = item.clockZeroMs === undefined
        ? reported + Math.min(45, Math.max(0, now - item.observedAt)) * item.reading.rate
        : Math.min(reported + YOUTUBE_CLOCK_REACH_MS * item.reading.rate,
          Math.max(reported, item.clockZeroMs + now * item.reading.rate));
      if (item.video.endSeconds !== undefined && mediaPosition >= item.video.endSeconds * 1000) {
        if (!item.repeat) { stop(); item.done(); return; }
        const position = readNoteMediaClock(item.musicalClock, item.video.endSeconds * 1000, item.reading.rate, item.video);
        if (item.video.loopAlignment !== "immediate" && beginCycleTail(item, position, now)) {
          setSession(state => state?.key === item.key ? { ...state, alignmentWaiting: true } : state);
        } else restartMediaLoop(item, now);
        return;
      }
      const position = readNoteMediaClock(item.musicalClock, mediaPosition, item.reading.rate, item.video);
      const anchor = 0;
      if (item.advanceAt !== null && position >= item.advanceAt) { stop(); item.done(); return; }
      if (!item.repeat && position >= anchor + item.durationMs) { stop(); item.done(); return; }
      const sinceStart = (mediaPosition - item.video.startSeconds * 1000) *
        effectiveNoteMetronomeRate(item.video, item.reading.rate) / item.reading.rate;
      const late = item.cursor === null && sinceStart <= LATE_FIRST_BEAT_MS ? Math.max(LATE_BEAT_MS, sinceStart + 1) : LATE_BEAT_MS;
      const floor = Math.max(position - late, item.cursor ?? -Infinity);
      const next = nextVideoTick(item.ticks, item.durationMs, anchor, floor, item.repeat);
      if (!next || next.atMs > position) return;
      const halfBeat = item.beatMs / 2 / effectiveNoteMetronomeRate(item.video, item.reading.rate);
      const alreadyPlayed = item.cursor === null && next.atMs < 1 && now - (item.boundaryBeatAt ?? -Infinity) < halfBeat;
      item.boundaryBeatAt = undefined;
      if (alreadyPlayed) { item.cursor = next.atMs + 0.01; return; }
      // Deliver simultaneous layered ticks together, but never replay a backlog.
      for (let index = next.index; item.ticks[index]?.time === item.ticks[next.index].time; index++) {
        item.fire(item.ticks[index]);
      }
      item.cursor = next.atMs + 0.01;
      const end = item.ticks[next.index];
      if (end.stopAfterThis && !item.repeat) item.advanceAt = next.atMs + (end.endBarOffsetMs ?? item.beatMs);
    }, 12);
    return key;
  }, [maybeStartAfterBuffer, stop]);

  const onDriver = useCallback((key: number, driver: VideoDriver | null) => {
    const item = active.current;
    if (!item || item.key !== key) return;
    item.driver = driver;
    if (driver && item.phase === "setup" && ["ready", "paused", "playing"].includes(item.reading.phase)) {
      if (item.seekTo !== null) {
        const seek = item.seekTo;
        item.seekTo = null;
        if (Math.abs(item.reading.seconds - seek) > 0.025) {
          driver.seek(seek);
          return;
        }
      }
      maybeStartAfterBuffer(item);
    }
  }, [maybeStartAfterBuffer]);

  const onReading = useCallback((key: number, reading: VideoReading) => {
    const item = active.current;
    if (!item || item.key !== key || item.invalidPosition) return;
    const before = item.reading;
    if (item.phase !== "tail" && (Math.abs(reading.seconds - before.seconds) > 0.30 || (reading.phase === "seeking" && before.phase !== "seeking"))) {
      item.cursor = null;
      item.advanceAt = null;
      item.musicalClock = createNoteMediaClock();
      item.silence();
    }
    if (reading.seconds !== before.seconds || reading.phase !== before.phase || reading.rate !== before.rate) item.observedAt = performance.now();
    const step = reading.seconds - before.seconds;
    if (item.video.source.kind !== "youtube" || reading.phase !== "playing" || reading.rate !== before.rate ||
        step < 0 || step > 0.30) item.clockZeroMs = undefined;
    else if (step > 0) {
      const zero = reading.seconds * 1000 - item.observedAt * reading.rate;
      const late = (item.clockZeroMs ?? zero) - zero;
      item.clockZeroMs = late > 0 && late < 80 ? item.clockZeroMs! - late * 0.05 : zero;
    }
    item.reading = reading;
    const musicalTimeMs = Math.max(0, readNoteMediaClock(item.musicalClock, reading.seconds * 1000, reading.rate, item.video));
    // The clock samples quickly; UI needs updates only on status changes or a
    // new tenth of a second so it doesn't rerender the player every tick.
    setSession((state) => {
      if (!state || state.key !== key) return state;
      if (state.reading.phase === reading.phase && state.reading.duration === reading.duration && state.reading.rate === reading.rate &&
          Math.floor(state.reading.seconds * 10) === Math.floor(reading.seconds * 10)) return state;
      return { ...state, reading, musicalTimeMs };
    });
    if (item.phase !== "tail" && before.phase === "playing" && reading.phase !== "playing") item.silence();
    if (reading.phase === "error" || reading.phase === "blocked") {
      item.gate?.failed();
      item.phase = "paused";
      setSession((state) => state?.key === key && !state.paused
        ? { ...state, paused: true, countBeat: null, preparingBuffer: false } : state);
      return;
    }
    if (item.phase === "paused" && reading.phase === "playing" && before.phase === "blocked") {
      item.phase = "media";
      setSession((state) => state?.key === key ? { ...state, paused: false } : state);
    }
    if (item.phase === "setup" && item.driver && ["ready", "paused", "playing"].includes(reading.phase)) {
      if (item.seekTo !== null) {
        const seek = item.seekTo;
        item.seekTo = null;
        if (reading.duration > 0 && (seek >= reading.duration || item.video.firstBeatSeconds >= reading.duration)) {
          item.phase = "paused";
          item.invalidPosition = true;
          item.driver.pause();
          item.gate?.failed();
          setSession((state) => state?.key === key
            ? { ...state, paused: true, preparingBuffer: false, reading: { ...reading, phase: "error" } } : state);
          return;
        }
        if (Math.abs(reading.seconds - seek) > 0.025) { item.driver.seek(seek); return; }
      }
      maybeStartAfterBuffer(item);
    } else if (item.phase === "media" && reading.phase === "ended") {
      if (!item.repeat) { stop(); item.done(); }
      else {
        const now = performance.now();
        const position = readNoteMediaClock(item.musicalClock, reading.seconds * 1000, reading.rate, item.video);
        if (item.video.loopAlignment !== "immediate" && beginCycleTail(item, position, now)) {
          setSession(state => state?.key === key ? { ...state, alignmentWaiting: true } : state);
        } else restartMediaLoop(item, now);
      }
    }
  }, [maybeStartAfterBuffer, stop]);

  const releaseOutput = useCallback((key: number, startAt?: StartTime) => {
    const item = active.current;
    if (!item || item.key !== key) return;
    item.outputReady = true;
    const now = performance.now();
    if (isStartGate(startAt)) {
      item.gate = startAt;
      item.deadline = now + REHEARSAL_LIMIT_MS;
    } else {
      item.startAt = startAt;
      item.deadline = Math.max(now, startAt ?? now) + 20000;
    }
    item.bufferWaitUntil = now + MAX_START_BUFFER_WAIT_MS;
    setSession((state) => state?.key === key ? { ...state, preparingBuffer: true } : state);
    maybeStartAfterBuffer(item, now);
  }, [maybeStartAfterBuffer]);

  const toggle = useCallback(() => {
    const item = active.current;
    if (!item) return false;
    // Pressing play while loading calls the shared start off.
    if (item.gate) { item.gate.failed(); return false; }
    if (item.invalidPosition || item.reading.phase === "error") return true;
    if (item.phase === "paused") {
      if (item.resumeAfterPause === "tail") {
        item.tailStartedAt = (item.tailStartedAt ?? performance.now()) + Math.max(0, performance.now() - (item.tailPausedAt ?? performance.now()));
        item.phase = "tail";
        item.tailPausedAt = undefined;
        item.resumeAfterPause = undefined;
      } else {
        item.phase = "media";
        item.driver?.play();
      }
      setSession((state) => state ? { ...state, paused: false } : state);
    } else if (item.phase === "media" && item.reading.phase === "paused") {
      // Keep playback in the user gesture for browser autoplay policies.
      item.phase = "media";
      item.driver?.play();
      setSession((state) => state ? { ...state, paused: false } : state);
    } else if (item.phase === "tail") {
      item.resumeAfterPause = "tail";
      item.tailPausedAt = performance.now();
      item.phase = "paused";
      item.silence();
      setSession((state) => state ? { ...state, paused: true } : state);
    } else {
      item.resumeAfterPause = "media";
      item.phase = "paused";
      item.driver?.pause();
      item.silence();
      setSession((state) => state ? { ...state, paused: true } : state);
    }
    return true;
  }, []);

  const seek = useCallback((seconds: number) => {
    const item = active.current;
    if (!item || item.phase === "setup" || item.phase === "tail" || !item.driver || !item.reading.duration) return;
    item.cursor = null;
    item.advanceAt = null;
    item.silence();
    item.reading = { ...item.reading, phase: "seeking" };
    item.driver.seek(Math.max(0, Math.min(item.reading.duration - 0.1, seconds)));
  }, []);

  const requestNext = useCallback(() => {
    const item = active.current;
    if (!item) return false;
    const position = item.reading.seconds * 1000;
    const start = Math.max(0, item.video.firstBeatSeconds * 1000 + item.video.offsetMs);
    item.advanceAt ??= position < start ? start + item.durationMs : start + (Math.floor((position - start) / item.durationMs) + 1) * item.durationMs;
    return true;
  }, []);

  useEffect(() => {
    const pause = () => {
      const item = active.current;
      if (item && item.phase !== "paused") {
        item.gate?.failed();
        if (item.phase === "tail") {
          item.resumeAfterPause = "tail";
          item.tailPausedAt = performance.now();
        } else item.resumeAfterPause = "media";
        item.phase = "paused";
        if (item.resumeAfterPause === "media") item.driver?.pause();
        item.silence();
        setSession((state) => state?.key === item.key ? { ...state, paused: true } : state);
      }
    };
    const subscription = AppState.addEventListener("change", (state) => { if (state !== "active") pause(); });
    const visibility = () => { if (document.hidden) pause(); };
    if (Platform.OS === "web" && typeof document !== "undefined") document.addEventListener("visibilitychange", visibility);
    return () => {
      subscription.remove();
      if (Platform.OS === "web" && typeof document !== "undefined") document.removeEventListener("visibilitychange", visibility);
      stop();
    };
  }, [stop, toggle]);
  return { session, begin, stop, toggle, seek, onDriver, onReading, releaseOutput, requestNext, capturePlayer, dispatch, pausePlayers, getClickGain };
}
