import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import type { StaffNotebook } from "@/lib/staff-notebook";
import { type NotebookRow } from "@/lib/staff-notebook-layout";
import { notebookMeasurePosition } from "@/lib/notebook-playback-plan";
import { getNotebookPatternSchedule, renderNotebookPatternPCM } from "@/lib/audio-export";
import { getWebAudioContext, playWebRenderedLoop, releaseRenderedWav, saveRenderedWav } from "@/lib/audio-renderer";
import { loadClockedSound } from "@/lib/sync/clocked-output";
import { getMatchedPlayback } from "@/lib/sync/matched-start";
import { registerSupplementalPlaybackInterruptionHandler, setPlaybackWatched } from "@/lib/audio-session";
import { awaitStart, isStartGate, type StartTime } from "@/lib/sync/start-gate";
import { prepareNotebookPatternOutput } from "@/lib/notebook-pattern-output";

let fileId = 0;
/** `inQueue`: the note queue owns this player, and pauses and resumes it itself. */
export function useNotebookPlayback(note: StaffNotebook | undefined, active: boolean, inQueue = false) {
  const [running, setRunning] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<NotebookRow[]>([]);
  const [position, setPosition] = useState({ row: 0, progress: 0 });
  const [measure, setMeasure] = useState(0);
  const owner = useRef(0);
  const dispose = useRef<() => void>(() => {});
  const abort = useRef<AbortController | null>(null);
  const onInterrupt = useRef<(() => void) | undefined>(undefined);
  const latest = useRef(note); latest.current = note;
  const requestBoundary = useRef<(() => boolean) | null>(null);
  const stop = useCallback(() => {
    requestBoundary.current = null;
    owner.current++; abort.current?.abort(); abort.current = null;
    onInterrupt.current = undefined;
    dispose.current(); dispose.current = () => {};
    setRunning(false); setPreparing(false);
  }, []);
  const start = useCallback(async (input?: StaffNotebook, options?: {
    onComplete?: () => void;
    onInterrupt?: () => void;
    mode?: "once" | "repeat" | "reshuffle";
    onNextCycle?: () => StaffNotebook | undefined;
    /** Rendered beforehand and booked on the audio clock for this moment. */
    startAt?: StartTime;
  }) => {
    stop(); setError(""); setPreparing(true);
    const mode = options?.mode ?? "once";
    const loopOutput = mode === "repeat";
    onInterrupt.current = options?.onInterrupt;
    const generation = owner.current, controller = new AbortController();
    abort.current = controller;
    const valid = () => owner.current === generation && !controller.signal.aborted;
    const check = () => { if (!valid()) throw new Error("CANCELLED"); };
    const complete = () => {
      if (!valid()) return;
      if (mode === "reshuffle" && options?.onNextCycle) {
        try {
          const next = options.onNextCycle();
          if (next) { void start(next, options); return; }
        } catch (error) {
          stop();
          setError(error instanceof Error ? error.message : String(error));
          return;
        }
      }
      stop();
      options?.onComplete?.();
    };
    let cleanup = () => {};
    const own = (action: () => void) => {
      let released = false;
      cleanup = () => { if (!released) { released = true; action(); } };
      if (valid()) dispose.current = cleanup;
    };
    try {
      // Resume in the initiating gesture, before asynchronous preparation.
      const ctx = Platform.OS === "web" ? getWebAudioContext() : null;
      if (ctx?.state === "suspended") await ctx.resume();
      check();
      const snapshot = input ?? latest.current;
      if (!snapshot) throw new Error("EMPTY_PATTERN");
      const finite = mode !== "once" || !!options?.onComplete || !!options?.onInterrupt;
      const { source, plan, continuousClick, schedule } = prepareNotebookPatternOutput(snapshot, finite, getNotebookPatternSchedule, inQueue ? undefined : { loop: loopOutput });
      const { durationMs } = schedule;
      // Render the final schedule, not sliced old audio: sample tails must
      // overlap their NEW neighbours in the shuffled sheet.
      const { pcm } = await renderNotebookPatternPCM(source, controller.signal, schedule);
      // Restart, stop, deactivation or unmount can cancel while assets decode.
      // Recheck ownership before installing any output or publishing paper rows.
      check();
      let getPosition: () => number;
      let ready: () => boolean;
      const reserved = options?.startAt;
      let begins = 0;
      const waitForStart = async (start: StartTime) => {
        const at = await awaitStart(start);
        check();
        if (at === null) throw new Error("CANCELLED");
        begins = at;
        return at;
      };
      const sleepUntil = (at: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, at - performance.now())));
      if (Platform.OS === "web") {
        if (reserved !== undefined) { await sleepUntil(await waitForStart(reserved)); check(); }
        if (!ctx || ctx.state !== "running") throw new Error("AUDIO_UNAVAILABLE");
        const player = playWebRenderedLoop(pcm, () => { if (!continuousClick && !loopOutput) complete(); }, "both", 1, undefined, continuousClick || loopOutput);
        own(() => player.stop());
        const readPosition = player.getPresentedPositionSeconds ?? player.getPositionSeconds;
        if (!readPosition) throw new Error("AUDIO_POSITION_UNAVAILABLE");
        getPosition = () => readPosition() * 1000;
        ready = () => player.isRunning();
      } else {
        const uri = await saveRenderedWav(pcm, `notebook_${Date.now()}_${++fileId}.wav`);
        own(() => releaseRenderedWav(uri));
        check();
        if (reserved !== undefined) {
          const looping = continuousClick || loopOutput;
          const sound = await loadClockedSound(uri, { loop: looping });
          const at = await waitForStart(reserved);
          const booked = await sound.book(at, getMatchedPlayback()?.soundShiftMs ?? 0);
          own(() => { booked.stop(); releaseRenderedWav(uri); });
          check();
          booked.play();
          getPosition = () => {
            const seconds = booked.getPositionSeconds();
            return (looping && seconds > 0 ? seconds % booked.lengthSeconds : seconds) * 1000;
          };
          ready = () => booked.isRunning() && (looping || booked.getPositionSeconds() < booked.lengthSeconds);
        } else {
        const { createAudioPlayer } = require("expo-audio") as typeof import("expo-audio");
        const player = createAudioPlayer({ uri }, { updateInterval: 25 });
        own(() => { try { player.pause(); player.remove(); } finally { releaseRenderedWav(uri); } });
        const deadline = performance.now() + 5000;
        while (!player.isLoaded) { check(); if (performance.now() > deadline) throw new Error("AUDIO_UNAVAILABLE"); await new Promise((resolve) => setTimeout(resolve, 25)); }
        check(); player.loop = continuousClick || loopOutput; player.play();
        getPosition = () => player.currentTime * 1000;
        ready = () => player.playing;
        }
      }
      const deadline = Math.max(performance.now(), begins) + 5000;
      while (!ready() || getPosition() <= 0) { check(); if (performance.now() > deadline) throw new Error("AUDIO_UNAVAILABLE"); await new Promise((resolve) => setTimeout(resolve, 20)); }
      check();
      const present = (at: number) => {
        const { measure: currentMeasure, ...rowPosition } = notebookMeasurePosition(plan, at);
        setPosition((prior) => options && prior.row === rowPosition.row ? prior : rowPosition);
        setMeasure(currentMeasure);
      };
      setRows(plan.rows); present(0); setRunning(true); setPreparing(false);
      const release = cleanup;
      let furthestPosition = 0;
      let previousPosition = 0;
      let stopAt: number | null = null;
      const ends = plan.chunkEnds ?? plan.chunks.reduce<number[]>((all, chunk) => {
        all.push((all[all.length - 1] ?? 0) + chunk.endMs - chunk.startMs);
        return all;
      }, []);
      requestBoundary.current = () => {
        if (!valid()) return false;
        const at = getPosition();
        const cycle = continuousClick || loopOutput ? Math.floor(at / durationMs) * durationMs : 0;
        const within = at - cycle;
        stopAt ??= cycle + (ends.find((end) => end > within) ?? durationMs);
        return true;
      };
      const timer = setInterval(() => {
        if (!valid()) return;
        const at = getPosition();
        if (stopAt !== null && (at >= stopAt || (continuousClick || loopOutput) && at < previousPosition)) { complete(); return; }
        // A simple metronome has no natural end. After the last paper row,
        // keep its camera there while audio continues; native loop-position
        // resets must not make the sheet jump back to the beginning.
        furthestPosition = Math.max(furthestPosition, (continuousClick || loopOutput) && previousPosition - at > durationMs / 2 ? durationMs : at);
        previousPosition = at;
        present(loopOutput ? at % durationMs : continuousClick ? furthestPosition : at);
        if (!continuousClick && !loopOutput && (at >= plan.durationMs || !ready() && furthestPosition >= durationMs - 150)) complete();
        else if (mode === "reshuffle" && !ready() && furthestPosition >= durationMs - 150) { complete(); return; }
        else if (!ready()) {
          const interrupted = onInterrupt.current;
          stop();
          interrupted?.();
        }
      }, 30);
      dispose.current = () => { clearInterval(timer); release(); };
      return true;
    } catch (e) {
      cleanup();
      if (isStartGate(options?.startAt)) options.startAt.failed();
      // A cancelled decoder may reject late; only the current owner reports errors.
      if (valid()) {
        setPreparing(false); setRunning(false);
        const message = e instanceof Error ? e.message : String(e);
        setError(message === "INCOMPLETE_BLOCK" ? "패턴의 반복 블록이 마지막 줄에서 잘려요. 줄을 추가하거나 줄 단위를 변경해 주세요. / Add rows to complete the source block."
          : message === "UNSUPPORTED_PATTERN" ? "이 항목은 메트로놈 패턴이 아니에요. 비트·바 패턴을 선택하세요. / Choose a Beat or Bar pattern."
          : message === "NOTEBOOK_TOO_LONG" ? "한 번에 최대 10분까지 재생할 수 있어요. / Maximum playback is 10 minutes."
          : message === "RANDOM_CONSECUTIVE_UNAVAILABLE" ? "연속 중복을 끄려면 선택한 중복 수를 줄이거나 연속 중복을 허용해 주세요. / Reduce extra groups or allow consecutive repeats."
          : `재생하지 못했어요 / Playback failed: ${message}`);
      }
      return false;
    }
  }, [stop]);
  useEffect(() => { if (!active) stop(); }, [active, stop]);
  useEffect(() => {
    const interrupt = () => {
      const interrupted = onInterrupt.current;
      stop();
      interrupted?.();
    };
    const sub = AppState.addEventListener("change", (state) => { if (state !== "active") interrupt(); });
    const hidden = () => { if (typeof document !== "undefined" && document.hidden) interrupt(); };
    if (Platform.OS === "web") document.addEventListener("visibilitychange", hidden);
    return () => { sub.remove(); if (Platform.OS === "web") document.removeEventListener("visibilitychange", hidden); stop(); };
  }, [stop]);
  const busy = running || preparing;
  const busyRef = useRef(busy); busyRef.current = busy;
  useEffect(() => {
    if (inQueue) return;
    // Calls, alarms and lost earphones stop the sheet for good, as leaving the app does.
    return registerSupplementalPlaybackInterruptionHandler({
      isRunning: () => busyRef.current,
      pauseForInterruption: stop,
      finishInterruption: () => "skipped",
    });
  }, [inQueue, stop]);
  useEffect(() => { if (!inQueue) setPlaybackWatched("notebook", busy); }, [busy, inQueue]);
  useEffect(() => () => { if (!inQueue) setPlaybackWatched("notebook", false); }, [inQueue]);
  const requestStopAfterMeasure = useCallback(() => requestBoundary.current?.() ?? false, []);
  return { running, preparing, error, rows, position, measure, start, stop, requestStopAfterMeasure };
}
