import { boostClickPCM, getWebAudioContext, getWebOutputDestination, playWebRenderedLoop, scheduleWebClickAt, type ScheduledWebAudio, type WebRenderedLoop } from "./audio-renderer";
import { BUILTIN_CLICK_SOURCE_GAIN } from "./audio-tone-snapshot";
import type { SampleChannel, MetroChannel } from "./stereo-channel";
import { alignVisualElapsedToAudio, getWebAudioPresentationTime } from "./web-audio-timing";

export type WebPCM = Float32Array | { left: Float32Array; right: Float32Array };

export interface WebOutputResource {
  stop: (atAudioTime?: number) => void;
  release: (atAudioTime?: number) => void;
  isRunning?: () => boolean;
  setVolume?: (volume: number, atAudioTime?: number) => void;
  getPositionSeconds?: () => number;
  getPresentedPositionSeconds?: () => number;
  getNextBoundaryTime?: () => number;
  getDurationSeconds?: () => number;
  endAtLoopBoundary?: (remainingSeconds: number, passSeconds: number) => void;
  onEnded?: (listener: () => void) => void;
}

/** Read the current output dynamically, including after a boundary replacement. */
export function createWebVisualTimingProvider(
  readPresentedPosition: () => number | undefined,
  mapAudioTimeToPerformance?: (audioTimeSeconds: number) => number | null | undefined,
) {
  return (elapsedMs: number, durationMs: number, rendered: boolean): number | null => {
    const ctx = getWebAudioContext();
    if (!ctx || ctx.state !== "running") return null;
    const outputDelayMs = (ctx.currentTime - getWebAudioPresentationTime(ctx)) * 1000;
    if (rendered) {
      const position = readPresentedPosition();
      return position !== undefined
        // Resolve the measure against graph phase first. Output latency can be
        // longer than half a fast measure, so it must not be circularly wrapped.
        ? alignVisualElapsedToAudio(elapsedMs, position * 1000 + outputDelayMs, durationMs) - outputDelayMs
        : null;
    }
    // Use the same clock mapping as click reservations. AudioContext can pause
    // or start advancing later than performance.now(); subtracting latency alone
    // silently assumes those two clocks have never diverged.
    const presentedPerformanceMs = mapAudioTimeToPerformance?.(getWebAudioPresentationTime(ctx));
    return presentedPerformanceMs !== null && presentedPerformanceMs !== undefined && Number.isFinite(presentedPerformanceMs)
      ? elapsedMs + presentedPerformanceMs - performance.now()
      : elapsedMs - outputDelayMs;
  };
}

/** Adapter around Web Audio output primitives. No resource is retained globally. */
export function createWebAudioOutput() {
  const rendered = (
    pcm: WebPCM,
    volume = 1,
    channel: SampleChannel = "both",
    startAtAudioTime?: number,
    startOffsetSeconds = 0,
  ): WebOutputResource => {
    const endedListeners = new Set<() => void>();
    const ctx = getWebAudioContext();
    let boundaryTimer: ReturnType<typeof setTimeout> | null = null;
    let completionReported = false;
    const reportCompletion = () => {
      if (completionReported) return;
      completionReported = true;
      endedListeners.forEach((listener) => listener());
    };
    const loop = playWebRenderedLoop(
      pcm as any,
      reportCompletion,
      channel,
      volume,
      startAtAudioTime,
      true,
      startOffsetSeconds,
    );
    let stopKind: "none" | "scheduled" | "immediate" = "none";
    let released = false;
    const stop = (atAudioTime?: number) => {
      if (boundaryTimer) {
        clearTimeout(boundaryTimer);
        boundaryTimer = null;
      }
      loop.stop(atAudioTime);
      if (ctx && atAudioTime !== undefined && atAudioTime > ctx.currentTime) {
        stopKind = "scheduled";
        boundaryTimer = setTimeout(
          reportCompletion,
          Math.max(0, (atAudioTime - ctx.currentTime) * 1000) + 20,
        );
      } else {
        stopKind = "immediate";
      }
    };
    const release = (atAudioTime?: number) => {
      if (released) return;
      released = true;
      if (boundaryTimer && atAudioTime === undefined) {
        clearTimeout(boundaryTimer);
        boundaryTimer = null;
      }
      if (stopKind !== "immediate") stop(atAudioTime);
    };
    return {
      stop,
      release,
      isRunning: () => loop.isRunning(),
      setVolume: loop.setVolume,
      getPositionSeconds: loop.getPositionSeconds,
      getPresentedPositionSeconds: loop.getPresentedPositionSeconds,
      getNextBoundaryTime: loop.getNextBoundaryTime,
      getDurationSeconds: loop.getDurationSeconds,
      endAtLoopBoundary: loop.endAtLoopBoundary,
      onEnded: (listener) => { endedListeners.add(listener); },
    };
  };

  const click = (
    role: "strong" | "high" | "low",
    channel: MetroChannel = "both",
    gain = 1,
    when?: number,
  ): WebOutputResource | null => {
    const source = scheduleWebClickAt(role, channel, gain, when);
    return source ? scheduled(source) : null;
  };

  /** `volume` includes BUILTIN_CLICK_SOURCE_GAIN, like the `gain` of `click`. */
  const pcmRealtime = (
    sourcePCM: WebPCM,
    volume = 1,
    channel: SampleChannel = "both",
    when?: number,
  ): WebOutputResource | null => {
    const ctx = getWebAudioContext();
    if (!ctx) return null;
    try {
      const pcm = boostClickPCM(sourcePCM);
      const stereo = !(pcm instanceof Float32Array);
      const length = stereo
        ? Math.min(pcm.left.length, pcm.right.length)
        : pcm.length;
      if (!length) return null;
      const buffer = ctx.createBuffer(stereo ? 2 : 1, length, ctx.sampleRate);
      buffer.getChannelData(0).set(stereo ? pcm.left.subarray(0, length) : pcm);
      if (stereo) buffer.getChannelData(1).set(pcm.right.subarray(0, length));
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(4, volume)) / BUILTIN_CLICK_SOURCE_GAIN;
      source.buffer = buffer;
      source.connect(gain);
      if (!stereo && channel !== "both" && typeof ctx.createStereoPanner === "function") {
        const panner = ctx.createStereoPanner();
        panner.pan.value = channel === "left" ? -1 : 1;
        gain.connect(panner);
        panner.connect(getWebOutputDestination(ctx));
      } else {
        gain.connect(getWebOutputDestination(ctx));
      }
      let released = false;
      const endedListeners = new Set<() => void>();
      const release = () => {
        if (released) return;
        released = true;
        try { source.stop(); } catch {}
        try { source.disconnect(); } catch {}
        try { gain.disconnect(); } catch {}
      };
      source.onended = () => {
        try { source.disconnect(); } catch {}
        try { gain.disconnect(); } catch {}
        endedListeners.forEach((listener) => listener());
      };
      source.start(Math.max(ctx.currentTime, when ?? ctx.currentTime));
      return {
        stop: release,
        release,
        isRunning: () => !released && ctx.state === "running",
        onEnded: (listener) => { endedListeners.add(listener); },
      };
    } catch {
      return null;
    }
  };

  return { rendered, click, pcmRealtime };
}

function scheduled(source: ScheduledWebAudio): WebOutputResource {
  let released = false;
  const endedListeners = new Set<() => void>();
  source.onEnded?.(() => endedListeners.forEach((listener) => listener()));
  const release = () => {
    if (released) return;
    released = true;
    source.cancel();
  };
  return { stop: release, release, onEnded: (listener) => { endedListeners.add(listener); } };
}

export type WebAudioOutput = ReturnType<typeof createWebAudioOutput>;
export type WebRenderedResource = WebRenderedLoop;