import { NATIVE_FRAME_MS } from "./native-frame";
import { preciseTimers } from "./precise-timers";
import { fireBeatHaptic } from "./beat-haptics";
import { Platform } from "react-native";
import { findVisualTick, visualTickInterval, type PlaybackVisual } from "./playback-visual";
import type {
  BeatType,
  HapticMode,
  BarRepeatSpec,
  DurationEndMode,
  ScheduledTick,
  LoopBlockData,
  ScheduleInputs,
  EmitState,
  BlockEmitCacheHandle,
  ProgressInfo,
} from "./metronome-engine-pure";
import {
  pureGetBeatDur,
  pureGetSubPattern,
  pureCalcSinglePassDur,
  pureAddBarWithRepeat,
  pureEmitBeatsInRange,
  pureEmitBlock,
  pureProcessBlock,
  pureProcessOuterCached,
  pureEmitStackedBlockTicks,
  toEngineBpm,
  clampHapticOffsetMs,
} from "./metronome-engine-pure";

/** Vertices this close together are felt as one vibration; a second one would only blur it. */
const PULSE_HAPTIC_JOIN_MS = 15;

// ── 순수 스케줄링 함수·타입은 metronome-engine-pure.ts에서 가져와 re-export ──
export * from "./metronome-engine-pure";

export const soundSets = {
  tempo: {
    high: require("@/assets/sounds/tempo-high.wav"),
    low: require("@/assets/sounds/tempo-low.wav"),
    strong: require("@/assets/sounds/tempo-strong.wav"),
  },
  classic: {
    high: require("@/assets/sounds/click-high.wav"),
    low: require("@/assets/sounds/click-low.wav"),
    strong: require("@/assets/sounds/click-strong.wav"),
  },
  woodblock: {
    high: require("@/assets/sounds/woodblock-high.wav"),
    low: require("@/assets/sounds/woodblock-low.wav"),
    strong: require("@/assets/sounds/woodblock-strong.wav"),
  },
  cowbell: {
    high: require("@/assets/sounds/cowbell-high.wav"),
    low: require("@/assets/sounds/cowbell-low.wav"),
    strong: require("@/assets/sounds/cowbell-strong.wav"),
  },
  digital: {
    high: require("@/assets/sounds/digital-high.wav"),
    low: require("@/assets/sounds/digital-low.wav"),
    strong: require("@/assets/sounds/digital-strong.wav"),
  },
  jamblock: {
    high: require("@/assets/sounds/jamblock-high.wav"),
    low: require("@/assets/sounds/jamblock-low.wav"),
    strong: require("@/assets/sounds/jamblock-strong.wav"),
  },
  sine: {
    high: require("@/assets/sounds/sine-high.wav"),
    low: require("@/assets/sounds/sine-low.wav"),
    strong: require("@/assets/sounds/sine-strong.wav"),
  },
  blip: {
    high: require("@/assets/sounds/blip-high.wav"),
    low: require("@/assets/sounds/blip-low.wav"),
    strong: require("@/assets/sounds/blip-strong.wav"),
  },
  clave: {
    high: require("@/assets/sounds/clave-high.wav"),
    low: require("@/assets/sounds/clave-low.wav"),
    strong: require("@/assets/sounds/clave-strong.wav"),
  },
  cajon: {
    high: require("@/assets/sounds/cajon-high.wav"),
    low: require("@/assets/sounds/cajon-low.wav"),
    strong: require("@/assets/sounds/cajon-strong.wav"),
  },
  clearClick: {
    high: require("@/assets/sounds/recorded-roles/clearClick-accent.wav"),
    low: require("@/assets/sounds/recorded-roles/clearClick-normal.wav"),
    strong: require("@/assets/sounds/recorded-roles/clearClick-strong.wav"),
  },
  brightTick: {
    high: require("@/assets/sounds/recorded-roles/brightTick-accent.wav"),
    low: require("@/assets/sounds/recorded-roles/brightTick-normal.wav"),
    strong: require("@/assets/sounds/recorded-roles/brightTick-strong.wav"),
  },
  sparkTap: {
    high: require("@/assets/sounds/recorded-roles/sparkTap-accent.wav"),
    low: require("@/assets/sounds/recorded-roles/sparkTap-normal.wav"),
    strong: require("@/assets/sounds/recorded-roles/sparkTap-strong.wav"),
  },
  crispSnap: {
    high: require("@/assets/sounds/recorded-roles/crispSnap-accent.wav"),
    low: require("@/assets/sounds/recorded-roles/crispSnap-normal.wav"),
    strong: require("@/assets/sounds/recorded-roles/crispSnap-strong.wav"),
  },
  roundTap: {
    high: require("@/assets/sounds/recorded-roles/roundTap-accent.wav"),
    low: require("@/assets/sounds/recorded-roles/roundTap-normal.wav"),
    strong: require("@/assets/sounds/recorded-roles/roundTap-strong.wav"),
  },
  resonantTap: {
    high: require("@/assets/sounds/recorded-roles/resonantTap-accent.wav"),
    low: require("@/assets/sounds/recorded-roles/resonantTap-normal.wav"),
    strong: require("@/assets/sounds/recorded-roles/resonantTap-strong.wav"),
  },
  deepKnock: {
    high: require("@/assets/sounds/recorded-roles/deepKnock-accent.wav"),
    low: require("@/assets/sounds/recorded-roles/deepKnock-normal.wav"),
    strong: require("@/assets/sounds/recorded-roles/deepKnock-strong.wav"),
  },
  drySnap: {
    high: require("@/assets/sounds/recorded-roles/drySnap-accent.wav"),
    low: require("@/assets/sounds/recorded-roles/drySnap-normal.wav"),
    strong: require("@/assets/sounds/recorded-roles/drySnap-strong.wav"),
  },
  marimba: {
    high: require("@/assets/sounds/marimba-high.wav"),
    low: require("@/assets/sounds/marimba-low.wav"),
    strong: require("@/assets/sounds/marimba-strong.wav"),
  },
  stick: {
    high: require("@/assets/sounds/stick-high.wav"),
    low: require("@/assets/sounds/stick-low.wav"),
    strong: require("@/assets/sounds/stick-strong.wav"),
  },
};

/** The user's own recorded strikes, shaped by scripts/rudiment-strikes.py. Only rudiment exercises use them. */
export const exerciseSounds = {
  rudimentR: {
    strong: require("@/assets/sounds/rudiment/accent-r.wav"),
    high: require("@/assets/sounds/rudiment/tap-r.wav"),
    low: require("@/assets/sounds/rudiment/light-r.wav"),
  },
  rudimentL: {
    strong: require("@/assets/sounds/rudiment/accent-l.wav"),
    high: require("@/assets/sounds/rudiment/tap-l.wav"),
    low: require("@/assets/sounds/rudiment/light-l.wav"),
  },
};

/**
 * Drum-machine sounds used exclusively by the drum pad.
 * Kept separate from soundSets so they don't appear in the metronome sound picker.
 */
export const drumPadSounds = {
  kick: {
    strong: require("@/assets/sounds/kick-strong.wav"),
    high: require("@/assets/sounds/kick-high.wav"),
    low: require("@/assets/sounds/kick-low.wav"),
  },
  snare: {
    strong: require("@/assets/sounds/snare-strong.wav"),
    high: require("@/assets/sounds/snare-high.wav"),
    low: require("@/assets/sounds/snare-low.wav"),
  },
  clap: {
    strong: require("@/assets/sounds/clap-strong.wav"),
    high: require("@/assets/sounds/clap-high.wav"),
    low: require("@/assets/sounds/clap-low.wav"),
  },
  openhat: {
    strong: require("@/assets/sounds/openhat-strong.wav"),
    high: require("@/assets/sounds/openhat-high.wav"),
    low: require("@/assets/sounds/openhat-low.wav"),
  },
  tom: {
    strong: require("@/assets/sounds/tom-strong.wav"),
    high: require("@/assets/sounds/tom-high.wav"),
    low: require("@/assets/sounds/tom-low.wav"),
  },
  crash: {
    strong: require("@/assets/sounds/crash-strong.wav"),
    high: require("@/assets/sounds/crash-high.wav"),
    low: require("@/assets/sounds/crash-low.wav"),
  },
  rimshot: {
    strong: require("@/assets/sounds/rimshot-strong.wav"),
    high: require("@/assets/sounds/rimshot-high.wav"),
    low: require("@/assets/sounds/rimshot-low.wav"),
  },
  triangle: {
    strong: require("@/assets/sounds/triangle-strong.wav"),
    high: require("@/assets/sounds/triangle-high.wav"),
    low: require("@/assets/sounds/triangle-low.wav"),
  },
  hihat: {
    strong: require("@/assets/sounds/hihat-strong.wav"),
    high: require("@/assets/sounds/hihat-high.wav"),
    low: require("@/assets/sounds/hihat-low.wav"),
  },
};

export const highClickSource = soundSets.classic.high;
export const lowClickSource = soundSets.classic.low;
export const strongClickSource = soundSets.classic.strong;

// Previews and exports create their own engines, so they start from the
// current setting instead of each caller having to pass it along.
let defaultDurationEndMode: DurationEndMode = "end-of-cycle";
export function setDefaultDurationEndMode(mode: DurationEndMode): void {
  defaultDurationEndMode = mode;
}

export class MetronomeEngine {
  private static readonly REALTIME_LOOKAHEAD_MS = 160;
  private timerId: ReturnType<typeof setTimeout> | null = null;
  private rafId: number | null = null;
  private isRunning = false;
  private bpm = 120;
  private halfTime = false;
  private beatsPerMeasure = 4;
  private currentBeat = 0;
  private currentSubBeat = 0;
  private beatTypes: BeatType[] = ["accent", "normal", "normal", "normal"];
  private beatSubdivisions: Map<number, BeatType[]> = new Map();
  private onBeat: ((beat: number, isAccent: boolean) => void) | null = null;
  private onSubBeat: ((beat: number, subBeat: number) => void) | null = null;
  private onMeasureComplete: (() => void) | null = null;
  private stopAfterMeasure = false;
  private onStopScheduled: ((remainingMs: number, passMs: number) => void) | null = null;
  private repeatUntilSkipped = false;
  private durationEndMode: DurationEndMode = defaultDurationEndMode;
  private playStrongClick: (() => void) | null = null;
  private playHighClick: (() => void) | null = null;
  private playLowClick: (() => void) | null = null;
  private playCustomSample: ((beat: number, subBeat: number) => boolean) | null = null;
  private hapticMode: HapticMode = "all";
  private audioOffsetMs: number = 0;
  private requestedAudioOffsetMs: number = 0;
  /** Haptics only: negative fires earlier than the beat, positive later. */
  private hapticOffsetMs: number = 0;
  /** Next tick still owed a haptic. Runs ahead of scheduleIndex, even into the next pass. */
  private hapticIndex = 0;
  /** The same for what the screen shows. */
  private displayIndex = 0;
  private outputDelayProvider: (() => number) | null = null;
  private onBeatSounded: ((beat: number, isAccent: boolean) => void) | null = null;
  private loopBlocks: { startBeat: number; endBeat: number; type: "count" | "duration"; value: number; jumpToBlock?: number; jumpCount?: number; bpm?: number; soundSet?: string; layerOf?: number; ownBeatTypes?: Record<number, string>; ownSubdivisions?: Record<string, string[]> }[] = [];
  private blockPlayMode: "sequential" | "loop" | "random" = "loop";
  private randomBarOrder: number[] | null = null;
  private barRepeats: Map<number, BarRepeatSpec> = new Map();
  private barBpmOverrides: Map<number, number> = new Map();
  private preRenderedAudio = false;
  private visualTimingProvider: ((elapsedMs: number, durationMs: number, rendered: boolean) => number | null) | null = null;
  // 폴리곤 모드처럼 엔진 타이밍/콜백은 유지하면서 기본 클릭만 끌 때 사용한다.
  // bar-layer 클릭은 독립 채널이므로 이 플래그의 영향을 받지 않는다.
  private baseClickMuted = false;
  private beatDueAt = 0;
  private cancelPreciseLoop: (() => void) | null = null;
  private pulseHaptic: { due: number; strong: boolean } | null = null;
  private pendingMeasureStartAction: (() => void) | null = null;
  private onProgress: ((info: ProgressInfo) => void) | null = null;
  private onScheduleRebuild: (() => void) | null = null;

  private schedule: ScheduledTick[] = [];
  private cachedSchedule: ScheduledTick[] | null = null;
  private cachedMeasureDurationMs = 0;
  private scheduleDirty = true;
  private scheduleIndex = 0;
  private upcomingRandomSchedule: { ticks: ScheduledTick[]; durationMs: number } | null = null;
  private measureStartTime = 0;
  private measureDurationMs = 0;
  private measureCount = 0;
  private anchorWallTime = 0;
  private anchorMeasureCount = 0;
  private anchorMeasureDurationMs = 0;
  /** Later than this and a beat is passed over on return instead of played late. */
  private static readonly MISSED_BEAT_MS = 150;
  private pendingOffsetTimers: Set<ReturnType<typeof setTimeout>> = new Set();
  private realtimeAudioScheduler: ((tick: ScheduledTick, atPerformanceTime: number) => boolean) | null = null;
  private clearRealtimeAudio: (() => void) | null = null;
  private realtimeScheduledTicks = new Set<ScheduledTick>();
  private hasRealtimeAudioOutput = false;
  private visualGeneration = 0;
  private lastVisual: PlaybackVisual | null = null;
  private lastVisualAt = 0;

  private static readonly SCHEDULE_CACHE_MAX = 16;
  private scheduleCache: Map<string, { ticks: ScheduledTick[]; durationMs: number }> = new Map();
  private lastScheduleCacheHit = false;

  private static readonly BLOCK_CACHE_MAX = 64;
  private blockEmitCache: Map<string, { ticks: ScheduledTick[]; durMs: number }> = new Map();
  private lastBlockCacheReused = 0;
  private lastBlockCacheBuilt = 0;

  setAudioCallbacks(playHigh: () => void, playLow: () => void, playStrong?: () => void) {
    this.playHighClick = playHigh;
    this.playLowClick = playLow;
    this.playStrongClick = playStrong || null;
  }

  private externalBeatClock: (() => { measure: number; bpm: number; elapsed: number } | null) | null = null;
  private externalMeasure = -1;

  /** Output drives display only; it has already scheduled/mixed the clicks. */
  setExternalBeatClock(provider: (() => { measure: number; bpm: number; elapsed: number } | null) | null) {
    this.externalBeatClock = provider;
    this.externalMeasure = -1;
  }

  private playLayerClick: ((layerIndex: number, role: "high" | "low" | "strong", soundSet?: string) => void) | null = null;
  private playBlockClick: ((blockIndex: number, role: "high" | "low" | "strong") => void) | null = null;
  private onClickEmitted: ((at: number) => void) | null = null;

  setOnClickEmitted(cb: ((at: number) => void) | null) {
    this.onClickEmitted = cb;
  }

  setLayerAudioCallback(cb: (layerIndex: number, role: "high" | "low" | "strong", soundSet?: string) => void) {
    this.playLayerClick = cb;
  }

  setBlockAudioCallback(cb: (blockIndex: number, role: "high" | "low" | "strong") => void) {
    this.playBlockClick = cb;
  }

  setCustomSampleCallback(callback: ((beat: number, subBeat: number) => boolean) | null) {
    this.playCustomSample = callback;
  }

  setHapticMode(mode: HapticMode) {
    this.hapticMode = mode;
  }

  /** How late the rendered output is heard, in ms. Asked on every beat, so keep it cheap. */
  setOutputDelayProvider(provider: (() => number) | null) {
    this.outputDelayProvider = provider;
  }

  /** The running pass on the engine's own time, for comparing with a rendered output. */
  getRenderedClock(): { startMs: number; durationMs: number } | null {
    if (!this.isRunning || !this.preRenderedAudio || this.externalBeatClock) return null;
    return { startMs: this.measureStartTime, durationMs: this.measureDurationMs };
  }

  setHapticOffsetMs(offset: number) {
    this.hapticOffsetMs = clampHapticOffsetMs(offset);
  }

  setAudioOffsetMs(offset: number) {
    this.requestedAudioOffsetMs = Number.isFinite(offset) ? Math.max(-200, Math.min(200, offset)) : 0;
    // Web visuals support the full UI range; keep native's existing timing bound.
    const limit = this.visualTimingProvider ? 200 : 100;
    this.audioOffsetMs = Math.max(-limit, Math.min(limit, this.requestedAudioOffsetMs));
  }

  /** Read-only visual alignment; never seek audio or change its scheduling epoch. */
  setVisualTimingProvider(
    provider: ((elapsedMs: number, durationMs: number, rendered: boolean) => number | null) | null,
  ) {
    this.visualTimingProvider = provider;
    this.setAudioOffsetMs(this.requestedAudioOffsetMs);
  }

  setPreRenderedAudio(enabled: boolean) {
    if (enabled) this.clearRealtimeAudioQueue();
    this.preRenderedAudio = enabled;
  }

  setRealtimeAudioScheduler(
    scheduler: ((tick: ScheduledTick, atPerformanceTime: number) => boolean) | null,
    clear?: (() => void) | null,
  ) {
    this.clearRealtimeAudioQueue();
    this.realtimeAudioScheduler = scheduler;
    this.clearRealtimeAudio = clear ?? null;
  }

  private clearRealtimeAudioQueue() {
    this.realtimeScheduledTicks.clear();
    this.hasRealtimeAudioOutput = false;
    try { this.clearRealtimeAudio?.(); } catch {}
  }

  private advanceRealtimeAudioQueue() {
    // Sources reserved on the AudioContext clock may still be starting when the
    // JS scheduler crosses the measure boundary (especially with a positive
    // audio offset). Let those sources finish naturally; only forget the old
    // tick identities so the new measure can reserve its own schedule.
    this.realtimeScheduledTicks.clear();
  }

  /** Inside onBeat for live clicks: when this beat was meant to sound (performance.now()). */
  getBeatDueAt(): number {
    return this.beatDueAt;
  }

  /**
   * 기본 메트로놈 클릭과 연결된 샘플만 음소거한다.
   * onBeat/onSubBeat 콜백은 계속 발화하므로 폴리곤의 자체 스케줄링은 유지된다.
   */
  setBaseClickMuted(muted: boolean) {
    this.baseClickMuted = muted;
  }

  setPendingMeasureStartAction(action: (() => void) | null) {
    this.pendingMeasureStartAction = action;
  }

  setOnBeat(callback: (beat: number, isAccent: boolean) => void) {
    this.onBeat = callback;
  }

  /** Main beats at the moment they sound, whatever the screen's offset. */
  setOnBeatSounded(callback: ((beat: number, isAccent: boolean) => void) | null) {
    this.onBeatSounded = callback;
  }

  setOnSubBeat(callback: ((beat: number, subBeat: number) => void) | null) {
    this.onSubBeat = callback;
  }

  setOnMeasureComplete(callback: (() => void) | null) {
    this.onMeasureComplete = callback;
  }

  setOnScheduleRebuild(callback: (() => void) | null) {
    this.onScheduleRebuild = callback;
  }

  requestStopAfterMeasure() {
    if (!this.isRunning) return;
    this.stopAfterMeasure = true;
    this.endLoopedOutputAtStop();
  }

  /**
   * Looped audio outputs repeat on their own clock, so a stop decided only by
   * this engine's timer lets the first click of the next pass through. The
   * listener ends the output itself, `remainingMs` from now, one pass being `passMs`.
   */
  setOnStopScheduled(callback: ((remainingMs: number, passMs: number) => void) | null) {
    this.onStopScheduled = callback;
  }

  /** True while the running pass is the last one. */
  isStopScheduled(): boolean {
    return this.isRunning && this.shouldStopAtMeasureBoundary();
  }

  /** Call after publishing a looped output for the running measure. */
  endLoopedOutputAtStop() {
    if (!this.isRunning || !this.shouldStopAtMeasureBoundary()) return;
    this.onStopScheduled?.(Math.max(0,
      this.measureStartTime + this.measureDurationMs - performance.now()), this.measureDurationMs);
  }

  /**
   * Repeat the current configured Note entry. An internal end marker ends a
   * pass, not the queue item. A user's explicit stop-after-pass still wins.
   */
  setRepeatUntilSkipped(enabled: boolean) {
    if (this.repeatUntilSkipped === enabled) return;
    this.repeatUntilSkipped = enabled;
    this.invalidateScheduleCache();
  }

  getBeatsPerMeasure() {
    return this.beatsPerMeasure;
  }

  getCurrentBeat() {
    return this.currentBeat;
  }

  /** Sample at the screen frame, not at the earlier timer callback. Audio is untouched. */
  /** Position in the running cycle, so attached media can restart on the first beat. */
  getCyclePosition(): { elapsedMs: number; remainingMs: number } | null {
    if (!this.isRunning || this.measureDurationMs <= 0) return null;
    const cycle = this.measureDurationMs;
    // Just before a boundary the next cycle can already be open: elapsed is then negative.
    const elapsedMs = ((this.getElapsed() % cycle) + cycle) % cycle;
    return { elapsedMs, remainingMs: cycle - elapsedMs };
  }

  getPlaybackVisual(): PlaybackVisual | null {
    if (!this.isRunning) return null;
    const callbackPosition = () => this.lastVisual && {
      ...this.lastVisual, ageMs: Math.max(0, performance.now() - this.lastVisualAt),
      sampledAtMs: performance.now(),
    };
    // Native/Polygon callback-driven audio must retain its actual callback timing.
    if (this.measureDurationMs <= 0 || (!this.preRenderedAudio && (!this.hasRealtimeAudioOutput || this.baseClickMuted))) return callbackPosition();
    let elapsed = this.getElapsed() + (this.visualTimingProvider ? 0 : this.displayLeadMs());
    if (elapsed < 0) return callbackPosition(); // early rollover: final slot still audible
    let pass = this.measureCount;
    if (elapsed >= this.measureDurationMs) {
      // Only a known repeating schedule can be extrapolated after a stalled JS turn.
      // Random passes and finite sessions must wait for their real boundary handoff.
      if (this.shouldStopAtMeasureBoundary() || this.blockPlayMode === "random" || this.scheduleDirty ||
        this.pendingMeasureStartAction || (!this.repeatUntilSkipped && this.schedule[this.schedule.length - 1]?.stopAfterThis)) return callbackPosition();
      pass += Math.floor(elapsed / this.measureDurationMs);
      elapsed %= this.measureDurationMs;
    }
    const index = findVisualTick(this.schedule, elapsed);
    if (index < 0) return callbackPosition();
    const tick = this.schedule[index];
    const pulseId = `${this.visualGeneration}:${pass}:${index}`;
    return {
      beat: tick.beat, subBeat: tick.subBeat, type: tick.type,
      intervalMs: visualTickInterval(this.schedule, index, this.measureDurationMs),
      ageMs: Math.max(0, elapsed - tick.time),
      pulseId, sampledAtMs: performance.now(),
      deliveredAtMs: pulseId === this.lastVisual?.pulseId ? this.lastVisualAt : undefined,
    };
  }

  private invalidateScheduleCache() {
    this.scheduleDirty = true;
    this.cachedSchedule = null;
    this.upcomingRandomSchedule = null;
  }

  setBpm(bpm: number) {
    this.bpm = Math.max(20, Math.min(300, bpm));
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  setBeatsPerMeasure(beats: number) {
    this.beatsPerMeasure = beats;
    this.currentBeat = 0;
    this.currentSubBeat = 0;
    for (const key of this.beatSubdivisions.keys()) {
      if (key >= beats) {
        this.beatSubdivisions.delete(key);
      }
    }
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  setBeatTypes(types: BeatType[]) {
    this.beatTypes = types;
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  getBeatTypes(): BeatType[] {
    return this.beatTypes;
  }

  setBeatSubdivision(beatIndex: number, pattern: BeatType[] | null) {
    if (pattern === null || pattern.length <= 1) {
      this.beatSubdivisions.delete(beatIndex);
    } else {
      this.beatSubdivisions.set(beatIndex, [...pattern]);
    }
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  getBeatSubdivision(beatIndex: number): BeatType[] | null {
    return this.beatSubdivisions.get(beatIndex) || null;
  }

  getAllBeatSubdivisions(): Record<string, BeatType[]> {
    const result: Record<string, BeatType[]> = {};
    for (const [key, value] of this.beatSubdivisions.entries()) {
      result[String(key)] = [...value];
    }
    return result;
  }

  setAllBeatSubdivisions(subs: Record<string, BeatType[]>) {
    this.beatSubdivisions.clear();
    for (const [key, value] of Object.entries(subs)) {
      // A single cell is the beat itself, not a subdivision. Persisted legacy
      // values such as { "0": ["accent"] } must not invisibly override the
      // visible beatTypes array during playback.
      if (value.length > 1) {
        this.beatSubdivisions.set(Number(key), [...value]);
      }
    }
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  setLoopBlocks(blocks: { startBeat: number; endBeat: number; type: "count" | "duration"; value: number; jumpToBlock?: number; jumpCount?: number; bpm?: number; soundSet?: string; layerOf?: number; ownBeatTypes?: Record<number, string>; ownSubdivisions?: Record<string, string[]> }[]) {
    this.loopBlocks = blocks.map(b => ({ ...b }));
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  /** Call while stopped: audio already rendered for a running pass keeps its old length. */
  setDurationEndMode(mode: DurationEndMode) {
    if (this.durationEndMode === mode) return;
    this.durationEndMode = mode;
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  setBlockPlayMode(mode: "sequential" | "loop" | "random") {
    this.blockPlayMode = mode;
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  /**
   * Uses a caller-owned random bar sequence for the next schedule. This is
   * separate from block randomization so a session can preview and replay the
   * exact same order without changing normal loop-block behavior.
   */
  setRandomBarOrder(order: number[] | null) {
    this.randomBarOrder = order?.filter(index => Number.isInteger(index) && index >= 0) ?? null;
    this.invalidateScheduleCache();
  }

  /**
   * Builds the deterministic schedule for a caller-owned random-Bar order
   * without publishing it as the active schedule or consuming the active
   * random generator. The caller can prepare audio from this snapshot before
   * installing the exact same order at the measure boundary.
   */
  previewScheduleForRandomBarOrder(
    order: number[],
  ): { ticks: ScheduledTick[]; durationMs: number } {
    const normalizedOrder = order.filter(index =>
      Number.isInteger(index) && index >= 0 && index < this.beatsPerMeasure,
    );
    if (normalizedOrder.length === 0) {
      throw new RangeError("A random Bar preview requires at least one valid source beat.");
    }

    const previousOrder = this.randomBarOrder;
    const previousDuration = this.measureDurationMs;
    const previousBlockCache = new Map(this.blockEmitCache);
    const previousBlockCacheBuilt = this.lastBlockCacheBuilt;
    const previousBlockCacheReused = this.lastBlockCacheReused;
    const previousScheduleCacheHit = this.lastScheduleCacheHit;
    try {
      // Build directly rather than through buildScheduleMemoized(): the
      // supplied order is deterministic and must not enter/evict active cache
      // entries or select a nondeterministic random pass.
      this.randomBarOrder = [...normalizedOrder];
      const ticks = this.buildSchedule().map(tick => ({ ...tick }));
      return { ticks, durationMs: this.measureDurationMs };
    } finally {
      this.randomBarOrder = previousOrder;
      this.measureDurationMs = previousDuration;
      this.blockEmitCache.clear();
      for (const [key, value] of previousBlockCache) {
        this.blockEmitCache.set(key, value);
      }
      this.lastBlockCacheBuilt = previousBlockCacheBuilt;
      this.lastBlockCacheReused = previousBlockCacheReused;
      this.lastScheduleCacheHit = previousScheduleCacheHit;
    }
  }

  clearLoopBlocks() {
    this.loopBlocks = [];
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  getLoopBlocks() {
    return this.loopBlocks.map(b => ({ ...b }));
  }

  getBlockPlayMode() {
    return this.blockPlayMode;
  }

  getAllBarRepeats(): Record<number, BarRepeatSpec> {
    const result: Record<number, BarRepeatSpec> = {};
    for (const [k, v] of this.barRepeats.entries()) {
      result[k] = { ...v, layers: v.layers ? v.layers.map(l => ({ ...l })) : undefined };
    }
    return result;
  }

  /**
   * 특정 바(beat)의 BPM 오버라이드를 설정한다.
   * @param bpm 반드시 `toEngineBpm(displayBpm, denominator)` 로 변환한
   *            quarter-note BPM 값을 전달해야 한다.
   *            null을 전달하면 해당 바의 오버라이드가 해제된다.
   */
  setBarBpmOverride(beat: number, bpm: number | null) {
    if (bpm !== null) {
      this.barBpmOverrides.set(beat, Math.max(20, Math.min(300, bpm)));
    } else {
      this.barBpmOverrides.delete(beat);
    }
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  /**
   * 모든 바의 BPM 오버라이드를 일괄 교체한다.
   * @param overrides 바 인덱스 → quarter-note BPM 맵.
   *                 값은 반드시 `toEngineBpm(displayBpm, denominator)` 로 변환한
   *                 엔진 내부 단위이어야 한다.
   */
  setAllBarBpmOverrides(overrides: Record<number, number>) {
    this.barBpmOverrides.clear();
    for (const [key, value] of Object.entries(overrides)) {
      this.barBpmOverrides.set(Number(key), Math.max(20, Math.min(300, value)));
    }
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  clearBarBpmOverrides() {
    this.barBpmOverrides.clear();
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  getBarBpmOverrides(): Record<number, number> {
    const result: Record<number, number> = {};
    for (const [key, value] of this.barBpmOverrides.entries()) {
      result[key] = value;
    }
    return result;
  }

  setOnProgress(callback: ((info: ProgressInfo) => void) | null) {
    this.onProgress = callback;
  }

  setBarRepeat(beat: number, repeat: BarRepeatSpec | null) {
    if (repeat) {
      this.barRepeats.set(beat, { ...repeat, layers: repeat.layers ? repeat.layers.map(l => ({ ...l })) : undefined });
    } else {
      this.barRepeats.delete(beat);
    }
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  setAllBarRepeats(repeats: Record<number, BarRepeatSpec>) {
    this.barRepeats.clear();
    for (const [key, value] of Object.entries(repeats)) {
      this.barRepeats.set(Number(key), { ...value, layers: value.layers ? value.layers.map(l => ({ ...l })) : undefined });
    }
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  clearBarRepeats() {
    this.barRepeats.clear();
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  getBpm() {
    return this.bpm;
  }

  buildScheduleOnly() {
    this.schedule = this.buildScheduleMemoized();
    this.cachedSchedule = this.schedule;
    this.cachedMeasureDurationMs = this.measureDurationMs;
    this.scheduleDirty = false;
    this.scheduleIndex = 0;
  }

  /**
   * Drop any pre-built schedule and cache so that the next start (or
   * getScheduleInfo) rebuilds from the current configuration. Use after
   * mode switches or config changes that should not carry over leftover
   * ticks. Does NOT stop a running engine.
   */
  flushSchedule() {
    this.invalidateScheduleCache();
    this.schedule = [];
    this.scheduleIndex = 0;
  }

  getScheduleInfo(): { ticks: ScheduledTick[]; durationMs: number } {
    if (this.schedule.length === 0 || this.scheduleDirty) {
      this.buildScheduleOnly();
    }
    return {
      ticks: this.schedule.slice(),
      durationMs: this.measureDurationMs,
    };
  }

  /**
   * Note video transport owns the clock. Do not start the regular timer. The
   * vibration waits for the moment the click is heard, like presentPulse().
   */
  emitVideoClick(tick: ScheduledTick, outputDelayMs = 0) {
    if (tick.layerIndex === 0) this.currentBeat = tick.beat;
    const strong = tick.type === "strong";
    this.playTickAudio(tick.beat, tick.subBeat, strong, strong || tick.type === "accent",
      tick.type === "mute", tick.layerIndex, tick.blockIndex, tick.layerSoundSet);
    if (Platform.OS === "web") return;
    const id = setTimeout(() => {
      this.pendingOffsetTimers.delete(id);
      this.fireHapticFor(tick);
    }, Math.max(0, outputDelayMs - this.requestedAudioOffsetMs + this.hapticOffsetMs));
    this.pendingOffsetTimers.add(id);
  }

  /** Length of one displayed beat at the given tempo, including the half-time setting. */
  getDisplayBeatMs(displayBpm: number, denominator: 2 | 4 | 8): number {
    return 60000 / (toEngineBpm(displayBpm, denominator) * (this.halfTime ? 0.5 : 1));
  }

  emitVideoCountIn(beat: number) {
    this.currentBeat = beat;
    if (beat === 0) this.playStrongClick?.();
    else this.playLowClick?.();
  }

  /**
   * Preselects and returns the next nondeterministic random Bar pass without
   * advancing the active schedule. Calling this repeatedly before rollover
   * returns the same pass; rollover consumes it without calling the RNG again.
   *
   * Consumers preparing audio for the next pass should call this while the
   * current pass is active, then use the returned ticks and duration together.
   * Returns null for non-random schedules and caller-supplied random orders.
   */
  getUpcomingRandomScheduleInfo(): { ticks: ScheduledTick[]; durationMs: number } | null {
    if (!this.isRandomNonDeterministic() || this.randomBarOrder?.length) return null;
    if (this.schedule.length === 0 || this.scheduleDirty) {
      this.buildScheduleOnly();
    }
    if (!this.upcomingRandomSchedule) {
      const currentDuration = this.measureDurationMs;
      const ticks = this.buildScheduleMemoized().map(tick => ({ ...tick }));
      this.upcomingRandomSchedule = {
        ticks,
        durationMs: this.measureDurationMs,
      };
      // Building a preview must not alter the active pass's duration.
      this.measureDurationMs = currentDuration;
    }
    return {
      ticks: this.upcomingRandomSchedule.ticks.map(tick => ({ ...tick })),
      durationMs: this.upcomingRandomSchedule.durationMs,
    };
  }

  getIsRunning() {
    return this.isRunning;
  }

  setHalfTime(enabled: boolean) {
    this.halfTime = enabled;
    this.invalidateScheduleCache();
    if (this.isRunning) {
      this.rebuildSchedule();
    }
  }

  getHapticMode(): HapticMode {
    return this.hapticMode;
  }

  getHalfTime() {
    return this.halfTime;
  }

  private computeOuterBlockFingerprint(
    outerSortedIdx: number,
    sortedBlocks: typeof this.loopBlocks,
    origToSorted: Map<number, number>,
    sortedToOrig: Map<number, number>,
  ): string | null {
    const block = sortedBlocks[outerSortedIdx];
    if (!block || block.layerOf !== undefined) return null;

    const involvedSorted = new Set<number>();
    const stack = [outerSortedIdx];
    while (stack.length) {
      const sIdx = stack.pop()!;
      if (involvedSorted.has(sIdx)) continue;
      involvedSorted.add(sIdx);
      const blk = sortedBlocks[sIdx];
      const origIdx = sortedToOrig.get(sIdx) ?? sIdx;
      const startB = blk.startBeat;
      const endB = blk.endBeat;
      for (let s = 0; s < sortedBlocks.length; s++) {
        if (s === sIdx) continue;
        const ob = sortedBlocks[s];
        if (ob.layerOf === undefined && ob.startBeat >= startB && ob.endBeat <= endB) {
          if (!involvedSorted.has(s)) stack.push(s);
        }
      }
      for (let s = 0; s < sortedBlocks.length; s++) {
        const ob = sortedBlocks[s];
        if (ob.layerOf === origIdx && !involvedSorted.has(s)) stack.push(s);
      }
      if (blk.jumpToBlock !== undefined && blk.jumpToBlock !== null) {
        const jSorted = origToSorted.get(blk.jumpToBlock);
        if (jSorted !== undefined && !involvedSorted.has(jSorted)) stack.push(jSorted);
      }
    }

    const involvedList = [...involvedSorted].sort((a, b) => a - b);
    const blocksData = involvedList.map(s => [sortedToOrig.get(s) ?? s, sortedBlocks[s]] as const);

    let minBeat = block.startBeat;
    let maxBeat = Math.min(block.endBeat, this.beatsPerMeasure - 1);
    for (const s of involvedList) {
      const b = sortedBlocks[s];
      minBeat = Math.min(minBeat, b.startBeat);
      maxBeat = Math.max(maxBeat, Math.min(b.endBeat, this.beatsPerMeasure - 1));
    }
    if (minBeat < 0) minBeat = 0;
    if (maxBeat < minBeat) maxBeat = minBeat;

    const btSlice = this.beatTypes.slice(minBeat, maxBeat + 1);
    const subs: [number, BeatType[]][] = [];
    const reps: [number, BarRepeatSpec][] = [];
    const ovs: [number, number][] = [];
    for (let b = minBeat; b <= maxBeat; b++) {
      const s = this.beatSubdivisions.get(b);
      if (s) subs.push([b, s]);
      const r = this.barRepeats.get(b);
      if (r) reps.push([b, r]);
      const o = this.barBpmOverrides.get(b);
      if (o !== undefined) ovs.push([b, o]);
    }

    // Safety note: `reps` contains the full BarRepeatSpec for each beat,
    // including jumpFromId and jumpToId.  These are *structural/behavioral*
    // fields — two bars with different jump IDs produce genuinely different
    // playback outcomes — so including them in the fingerprint is intentional
    // and prevents false cache hits between different jump configurations.
    // They are NOT opaque object-reference IDs; their values encode the jump
    // target relationship directly (matching jumpFromId === jumpToId pairs),
    // so content-equal configurations naturally produce equal fingerprints.
    return JSON.stringify({
      bpm: this.bpm,
      ht: this.halfTime,
      bpm_: this.beatsPerMeasure,
      btStart: minBeat,
      bt: btSlice,
      sub: subs,
      rep: reps,
      ov: ovs,
      blks: blocksData,
      entry: sortedToOrig.get(outerSortedIdx) ?? outerSortedIdx,
      end: this.durationEndMode,
    });
  }

  private prepareScheduleInputs(): ScheduleInputs {
    const filteredWithOrigIdx = this.loopBlocks
      .map((b, i) => ({ block: b as LoopBlockData, origIdx: i }))
      .filter(({ block: b }) => b.startBeat < this.beatsPerMeasure && b.endBeat >= b.startBeat)
      .sort((a, b) => a.block.startBeat - b.block.startBeat);
    const sortedBlocks = filteredWithOrigIdx.map(e => e.block);
    const origToSorted = new Map<number, number>();
    const sortedToOrig = new Map<number, number>();
    filteredWithOrigIdx.forEach((e, sortedIdx) => {
      origToSorted.set(e.origIdx, sortedIdx);
      sortedToOrig.set(sortedIdx, e.origIdx);
    });
    const startBeatToBlocks = new Map<number, number[]>();
    sortedBlocks.forEach((blk, idx) => {
      const arr = startBeatToBlocks.get(blk.startBeat);
      if (arr) arr.push(idx);
      else startBeatToBlocks.set(blk.startBeat, [idx]);
    });
    return {
      bpm: this.bpm,
      halfTime: this.halfTime,
      beatsPerMeasure: this.beatsPerMeasure,
      beatTypes: this.beatTypes,
      beatSubdivisions: this.beatSubdivisions,
      barRepeats: this.barRepeats,
      barBpmOverrides: this.barBpmOverrides,
      sortedBlocks,
      origToSorted,
      sortedToOrig,
      startBeatToBlocks,
      loopBlocks: this.loopBlocks as LoopBlockData[],
      durationEndMode: this.durationEndMode,
    };
  }

  private buildSchedule(): ScheduledTick[] {
    this.lastBlockCacheReused = 0;
    this.lastBlockCacheBuilt = 0;

    const inputs = this.prepareScheduleInputs();
    const { sortedBlocks, origToSorted, sortedToOrig, startBeatToBlocks } = inputs;

    const state: EmitState = {
      ticks: [],
      time: 0,
      jump: { iteration: 0, total: 0, sourceBlockIndex: -1 },
    };
    const ticks = state.ticks;
    const durCache = new Map<string, number>();
    const jumpProcessed = new Set<number>();

    const cacheHandle: BlockEmitCacheHandle = {
      cache: this.blockEmitCache,
      cacheMax: MetronomeEngine.BLOCK_CACHE_MAX,
      computeFingerprint: (outerSortedIdx: number) =>
        this.computeOuterBlockFingerprint(outerSortedIdx, sortedBlocks, origToSorted, sortedToOrig),
      onReuse: () => { this.lastBlockCacheReused++; },
      onBuild: () => { this.lastBlockCacheBuilt++; },
    };
    const processOuterCached = (outerIdx: number) =>
      pureProcessOuterCached(inputs, state, durCache, jumpProcessed, cacheHandle, outerIdx);

    if (this.blockPlayMode === "random" && this.randomBarOrder?.length) {
      let candidateCount = this.beatsPerMeasure;
      for (let beat = 0; beat < this.beatsPerMeasure; beat++) {
        if (inputs.barRepeats.get(beat)?.isEnd) {
          candidateCount = beat + 1;
          break;
        }
      }
      const suppliedOrder = this.randomBarOrder.filter(beat => beat < candidateCount);
      for (let sequenceIndex = 0; sequenceIndex < suppliedOrder.length; sequenceIndex += 1) {
        const beat = suppliedOrder[sequenceIndex];
        const firstTick = state.ticks.length;
        const outerIdx = sortedBlocks.findIndex((block, index) => {
          if (block.layerOf !== undefined || block.startBeat !== beat) return false;
          return !sortedBlocks.some((other, otherIndex) =>
            otherIndex !== index &&
            other.layerOf === undefined &&
            other.startBeat <= block.startBeat &&
            other.endBeat >= block.endBeat &&
            (other.startBeat < block.startBeat || other.endBeat > block.endBeat)
          );
        });
        if (outerIdx >= 0) {
          jumpProcessed.clear();
          processOuterCached(outerIdx);
        } else {
          pureAddBarWithRepeat(inputs, state, beat, 0, -1, 1);
        }
        for (let tickIndex = firstTick; tickIndex < state.ticks.length; tickIndex += 1) {
          state.ticks[tickIndex].randomSequenceIndex = sequenceIndex;
        }
      }
    } else if (this.blockPlayMode === "random") {
      const outerBlocks: number[] = [];
      for (let idx = 0; idx < sortedBlocks.length; idx++) {
        const blk = sortedBlocks[idx];
        if (blk.layerOf !== undefined) continue;
        const isNested = sortedBlocks.some((ob, oi) =>
          oi !== idx && ob.layerOf === undefined && ob.startBeat <= blk.startBeat && ob.endBeat >= blk.endBeat
        );
        if (!isNested) outerBlocks.push(idx);
      }
      const covered = new Set<number>();
      outerBlocks.forEach(index => {
        const block = sortedBlocks[index];
        for (let beat = block.startBeat; beat <= Math.min(block.endBeat, this.beatsPerMeasure - 1); beat += 1) {
          covered.add(beat);
        }
      });
      const units: { beat: number; outerIdx?: number }[] = [
        ...outerBlocks.map(outerIdx => ({ beat: sortedBlocks[outerIdx].startBeat, outerIdx })),
        ...Array.from({ length: this.beatsPerMeasure }, (_, beat) => beat)
          .filter(beat => !covered.has(beat))
          .map(beat => ({ beat })),
      ].sort((a, b) => a.beat - b.beat);
      if (outerBlocks.length === 0) {
        let candidateCount = this.beatsPerMeasure;
        for (let beat = 0; beat < this.beatsPerMeasure; beat += 1) {
          if (inputs.barRepeats.get(beat)?.isEnd) {
            candidateCount = beat + 1;
            break;
          }
        }
        const shuffledBeats = Array.from({ length: candidateCount }, (_, beat) => beat);
        for (let index = shuffledBeats.length - 1; index > 0; index -= 1) {
          const swap = Math.floor(Math.random() * (index + 1));
          [shuffledBeats[index], shuffledBeats[swap]] = [shuffledBeats[swap], shuffledBeats[index]];
        }
        shuffledBeats.forEach((beat, sequenceIndex) => {
          const firstTick = state.ticks.length;
          pureAddBarWithRepeat(inputs, state, beat, 0, -1, 1);
          for (let tickIndex = firstTick; tickIndex < state.ticks.length; tickIndex += 1) {
            state.ticks[tickIndex].randomSequenceIndex = sequenceIndex;
          }
        });
      } else if (units.length > 0) {
        const unit = units[Math.floor(Math.random() * units.length)];
        if (unit.outerIdx !== undefined) processOuterCached(unit.outerIdx);
        else pureAddBarWithRepeat(inputs, state, unit.beat, 0, -1, 1);
      } else {
        pureAddBarWithRepeat(inputs, state, 0, 0, -1, 1);
      }
    } else {
      const processed = new Set<number>();
      let beat = 0;
      while (beat < this.beatsPerMeasure) {
        let outerIdx = -1;
        let outerSpan = -1;
        const candidates = startBeatToBlocks.get(beat);
        if (candidates) {
          for (const idx of candidates) {
            if (!processed.has(idx) && !jumpProcessed.has(idx) && sortedBlocks[idx].layerOf === undefined) {
              const blk = sortedBlocks[idx];
              const isNested = sortedBlocks.some((ob, oi) =>
                oi !== idx && ob.layerOf === undefined && ob.startBeat <= blk.startBeat && ob.endBeat >= blk.endBeat && !processed.has(oi) && !jumpProcessed.has(oi)
              );
              if (!isNested) {
                const span = blk.endBeat - blk.startBeat;
                if (span > outerSpan) {
                  outerSpan = span;
                  outerIdx = idx;
                }
              }
            }
          }
        }
        if (outerIdx >= 0) {
          const block = sortedBlocks[outerIdx];
          const endBeat = Math.min(block.endBeat, this.beatsPerMeasure - 1);
          processOuterCached(outerIdx);
          for (let bi = 0; bi < sortedBlocks.length; bi++) {
            if (sortedBlocks[bi].startBeat >= block.startBeat && sortedBlocks[bi].endBeat <= endBeat) {
              processed.add(bi);
            }
          }
          beat = endBeat + 1;
        } else {
          if (candidates && candidates.some(idx => jumpProcessed.has(idx))) {
            const jumpedBlock = sortedBlocks[candidates.find(idx => jumpProcessed.has(idx))!];
            beat = Math.min(jumpedBlock.endBeat + 1, this.beatsPerMeasure);
          } else {
            pureAddBarWithRepeat(inputs, state, beat, 0, -1, 1);
            const barRepEnd = inputs.barRepeats.get(beat);
            if (barRepEnd?.isEnd) {
              if (state.ticks.length > 0) {
                state.ticks[state.ticks.length - 1] = {
                  ...state.ticks[state.ticks.length - 1],
                  stopAfterThis: true,
                  endBarOffsetMs: state.time - state.ticks[state.ticks.length - 1].time,
                };
              }
              break;
            }
            beat++;
          }
        }
      }
    }

    this.measureDurationMs = state.time;
    ticks.sort((a, b) => a.time - b.time);
    if (this.repeatUntilSkipped) {
      const end = ticks.findIndex((tick) => tick.stopAfterThis);
      if (end >= 0) {
        const endTick = ticks[end];
        this.measureDurationMs = endTick.time + (endTick.endBarOffsetMs ?? 0);
        // Keep any layer covering the ending bar, but not ticks beyond that
        // bar. The rendered audio and the tracking clock get the same pass.
        const tail = ticks.findIndex((tick) => tick.time >= this.measureDurationMs);
        if (tail >= 0) ticks.length = tail;
      }
    }
    return ticks;
  }

  private isRandomNonDeterministic(): boolean {
    if (this.blockPlayMode !== "random") return false;
    let outerCount = 0;
    for (const blk of this.loopBlocks) {
      if (blk.layerOf !== undefined) continue;
      if (blk.startBeat >= this.beatsPerMeasure || blk.endBeat < blk.startBeat) continue;
      const isNested = this.loopBlocks.some(ob =>
        ob !== blk && ob.layerOf === undefined &&
        ob.startBeat <= blk.startBeat && ob.endBeat >= blk.endBeat
      );
      if (!isNested) {
        outerCount++;
        if (outerCount >= 2) return true;
      }
    }
    if (outerCount > 0) return false;
    let candidateCount = this.beatsPerMeasure;
    for (let beat = 0; beat < this.beatsPerMeasure; beat++) {
      if (this.barRepeats.get(beat)?.isEnd) {
        candidateCount = beat + 1;
        break;
      }
    }
    return candidateCount >= 2;
  }

  private computeScheduleCacheKey(): string {
    const subKeys = [...this.beatSubdivisions.keys()].sort((a, b) => a - b);
    const subs: [number, BeatType[]][] = subKeys.map(k => [k, this.beatSubdivisions.get(k)!]);
    const repKeys = [...this.barRepeats.keys()].sort((a, b) => a - b);
    const reps: [number, BarRepeatSpec][] = repKeys.map(k => [k, this.barRepeats.get(k)!]);
    const ovKeys = [...this.barBpmOverrides.keys()].sort((a, b) => a - b);
    const ovs: [number, number][] = ovKeys.map(k => [k, this.barBpmOverrides.get(k)!]);
    return JSON.stringify({
      bpm: this.bpm,
      ht: this.halfTime,
      bpm_: this.beatsPerMeasure,
      bt: this.beatTypes,
      sub: subs,
      rep: reps,
      ov: ovs,
      lb: this.loopBlocks,
      mode: this.blockPlayMode,
      repeatUntilSkipped: this.repeatUntilSkipped,
      end: this.durationEndMode,
    });
  }

  private buildScheduleMemoized(): ScheduledTick[] {
    if (this.isRandomNonDeterministic()) {
      this.lastScheduleCacheHit = false;
      return this.buildSchedule();
    }
    const key = this.computeScheduleCacheKey();
    const cached = this.scheduleCache.get(key);
    if (cached) {
      this.scheduleCache.delete(key);
      this.scheduleCache.set(key, cached);
      this.measureDurationMs = cached.durationMs;
      this.lastScheduleCacheHit = true;
      return cached.ticks;
    }
    const ticks = this.buildSchedule();
    const durationMs = this.measureDurationMs;
    for (const t of ticks) Object.freeze(t);
    Object.freeze(ticks);
    this.scheduleCache.set(key, { ticks, durationMs });
    while (this.scheduleCache.size > MetronomeEngine.SCHEDULE_CACHE_MAX) {
      const firstKey = this.scheduleCache.keys().next().value;
      if (firstKey === undefined) break;
      this.scheduleCache.delete(firstKey);
    }
    this.lastScheduleCacheHit = false;
    return ticks;
  }

  /** @internal 테스트용. 마지막 buildScheduleMemoized 호출이 캐시 적중이었는지 */
  _wasLastBuildCacheHit(): boolean {
    return this.lastScheduleCacheHit;
  }

  /** @internal 테스트용. 현재 캐시 항목 수 */
  _getScheduleCacheSize(): number {
    return this.scheduleCache.size;
  }

  /** @internal 테스트용. 블록 단위 캐시 항목 수 */
  _getBlockCacheSize(): number {
    return this.blockEmitCache.size;
  }

  /** @internal 테스트용. 마지막 buildSchedule에서 블록 캐시 적중으로 재사용된 outer block 수 */
  _getLastBlockCacheReused(): number {
    return this.lastBlockCacheReused;
  }

  /** @internal 테스트용. 마지막 buildSchedule에서 블록 캐시에 새로 저장된 outer block 수 */
  _getLastBlockCacheBuilt(): number {
    return this.lastBlockCacheBuilt;
  }

  private rebuildSchedule() {
    this.clearRealtimeAudioQueue();
    const oldSchedule = this.schedule;
    const oldIndex = this.scheduleIndex;
    const hapticsAhead = Math.max(0, this.hapticIndex - oldIndex);
    const displaysAhead = Math.max(0, this.displayIndex - oldIndex);
    const oldMeasureStartTime = this.measureStartTime;
    const oldMeasureDurationMs = this.measureDurationMs;

    this.schedule = this.buildScheduleMemoized();
    this.cachedSchedule = this.schedule;
    this.cachedMeasureDurationMs = this.measureDurationMs;
    this.scheduleDirty = false;

    if (oldSchedule.length > 0 && this.schedule.length > 0) {
      const lastFiredOldIdx = oldIndex - 1;
      if (lastFiredOldIdx >= 0 && lastFiredOldIdx < oldSchedule.length) {
        const lastFiredTick = oldSchedule[lastFiredOldIdx];
        const lastFiredAbsTime = oldMeasureStartTime + lastFiredTick.time;
        let newLastIdx = -1;
        for (let i = 0; i < this.schedule.length; i++) {
          if (this.schedule[i].beat === lastFiredTick.beat && this.schedule[i].subBeat === lastFiredTick.subBeat) {
            newLastIdx = i;
            break;
          }
        }
        if (newLastIdx >= 0) {
          this.measureStartTime = lastFiredAbsTime - this.schedule[newLastIdx].time;
          this.scheduleIndex = newLastIdx + 1;
          if (this.scheduleIndex >= this.schedule.length) {
            this.scheduleIndex = 0;
            this.measureStartTime += this.measureDurationMs;
          }
        } else {
          this.scheduleIndex = Math.min(oldIndex, this.schedule.length - 1);
        }
      } else if (oldIndex === 0) {
        this.scheduleIndex = 0;
      } else {
        this.scheduleIndex = 0;
        this.measureStartTime = oldMeasureStartTime + (oldMeasureDurationMs || this.measureDurationMs);
      }
    }
    // Beats already felt or shown stay so, and an edit cannot repeat them.
    this.hapticIndex = this.scheduleIndex + hapticsAhead;
    this.displayIndex = this.scheduleIndex + displaysAhead;

    // 마디 중간에 schedule이 재구성됐으니 anchor를 현재 measureStartTime/durationMs에
    // 다시 고정한다. 새 길이가 바뀌었어도 이후 마디 진행은 안정적인 절대 기준으로 누적된다.
    this.anchorWallTime = this.measureStartTime;
    this.anchorMeasureCount = this.measureCount;
    this.anchorMeasureDurationMs = this.measureDurationMs;

    if (this.preRenderedAudio) {
      // takeover 핸드셰이크: 외부 콜백이 등록되어 있다면 콜백이 책임지고 player를
      // 정리하고 명시적으로 setPreRenderedAudio(false)를 호출해야 한다. 그 사이에는
      // preRenderedAudio가 true로 유지되어 fireTick의 실시간 발화가 short-circuit된다.
      // (동기 콜백이라 보통은 즉시 false로 떨어지지만, 비동기 정리 중에도 이중 발화가
      //  나지 않도록 자동 false 전환을 제거했다.)
      if (this.onScheduleRebuild) {
        this.onScheduleRebuild();
      } else {
        this.preRenderedAudio = false;
      }
    }
  }

  private playTickAudio(beat: number, subBeat: number, isStrong: boolean, isAccent: boolean, isMute: boolean, layerIndex: number = 0, blockIndex: number = -1, layerSoundSet?: string) {
    // scheduleOffsetCallback에서 지연 발화될 때 preRenderedAudio가 이미 true로
    // 전환됐을 수 있다. 이 경우 rendered 오디오가 동일한 클릭을 재생하므로
    // per-tick 발화를 건너뛰어 이중 재생(double-play)을 방지한다.
    if (this.preRenderedAudio) return;
    // 폴리곤 모드에서는 엔진의 base-layer 클릭(및 연결 샘플)만 억제한다.
    // 비트 콜백은 playTickAudio 전에 실행되므로 폴리곤 자체 사운드는 별도 재생된다.
    const suppressBaseAudio = this.baseClickMuted && layerIndex === 0;
    if (!isMute && !suppressBaseAudio) {
      try {
        if (layerIndex > 0 && this.playLayerClick) {
          const role = isStrong ? "strong" : isAccent ? "high" : "low";
          this.playLayerClick(layerIndex, role, layerSoundSet);
        } else if (blockIndex >= 0 && this.loopBlocks[blockIndex]?.soundSet && this.playBlockClick) {
          const role = isStrong ? "strong" : isAccent ? "high" : "low";
          this.playBlockClick(blockIndex, role);
        } else {
          if (isStrong) {
            this.playStrongClick?.();
          } else if (isAccent) {
            this.playHighClick?.();
          } else {
            this.playLowClick?.();
          }
        }
      } catch (e) {}
    }
    if (!suppressBaseAudio && this.playCustomSample) {
      this.playCustomSample(beat, subBeat);
    }
  }

  private fireTickHaptic(isMute: boolean, isStrong: boolean, isAccent: boolean, isMainBeat: boolean) {
    if (!isMute && Platform.OS !== "web" && this.hapticMode !== "off") {
      const shouldHaptic = this.hapticMode === "all" || (this.hapticMode === "accent" && isAccent);
      if (shouldHaptic) {
        fireBeatHaptic(isStrong || isAccent ? "strong" : isMainBeat ? "normal" : "light");
      }
    }
  }

  /**
   * How far the screen and vibration run ahead of the sound, negative for behind.
   * Rendered native audio cannot be moved once it plays, so the audio offset
   * moves these instead. The engine itself stays on the audio's own time, which
   * is what decides measure ends, stops and hand-overs.
   * With a visual timing provider getElapsed() already contains both the output's
   * delay and the offset. Otherwise the measured delay comes off here, and the
   * offset is a fine adjustment on top of it.
   */
  private displayLeadMs(): number {
    if (Platform.OS === "web" || !this.preRenderedAudio) return 0;
    if (this.visualTimingProvider && !this.externalBeatClock) return 0;
    return this.requestedAudioOffsetMs - (this.outputDelayProvider?.() ?? 0);
  }

  /** How far the haptic sits from the moment fireTick runs for the tick. */
  private hapticShiftMs(independentAudio: boolean): number {
    // Live clicks sound at the tick itself, so a negative audio offset delays the beat felt.
    return this.hapticOffsetMs - this.displayLeadMs() +
      (independentAudio ? 0 : Math.max(0, -this.audioOffsetMs));
  }

  private hapticLeadMs(): number {
    if (Platform.OS === "web" || this.hapticMode === "off") return 0;
    return Math.max(0, -this.hapticShiftMs(this.preRenderedAudio || this.hasRealtimeAudioOutput));
  }

  /** The tick at a cursor that runs ahead, looking past the measure end only when the next pass is certain. */
  private tickAhead(index: number): { tick: ScheduledTick; time: number; index: number; pass: number } | null {
    const count = this.schedule.length;
    if (index > 0 && index <= count && this.schedule[index - 1].stopAfterThis && !this.repeatUntilSkipped) return null;
    if (index < count) {
      return { tick: this.schedule[index], time: this.schedule[index].time, index, pass: this.measureCount };
    }
    const next = index - count;
    if (
      next >= count || this.scheduleDirty || this.blockPlayMode === "random" ||
      this.pendingMeasureStartAction || this.shouldStopAtMeasureBoundary() ||
      // The output may change tempo at its next measure; only its first beat is certain.
      (this.externalBeatClock && next > 0)
    ) return null;
    return {
      tick: this.schedule[next], time: this.measureDurationMs + this.schedule[next].time,
      index: next, pass: this.measureCount + 1,
    };
  }

  private fireAhead(elapsed: number) {
    const hapticLead = this.hapticLeadMs();
    if (hapticLead > 0) {
      for (let due = this.tickAhead(this.hapticIndex); due && due.time - hapticLead <= elapsed + 1; due = this.tickAhead(this.hapticIndex)) {
        this.hapticIndex++;
        this.fireHapticFor(due.tick);
      }
    }
    const displayLead = this.displayLeadMs();
    if (displayLead > 0) {
      for (let due = this.tickAhead(this.displayIndex); due && due.time - displayLead <= elapsed + 1; due = this.tickAhead(this.displayIndex)) {
        this.displayIndex++;
        this.showTick(due.tick, due.index, due.pass);
      }
    }
  }

  /** Elapsed time at which something ahead of the sound is due next. */
  private nextAheadAt(): number {
    const hapticLead = this.hapticLeadMs();
    const displayLead = this.displayLeadMs();
    return Math.min(
      hapticLead > 0 ? (this.tickAhead(this.hapticIndex)?.time ?? Infinity) - hapticLead : Infinity,
      displayLead > 0 ? (this.tickAhead(this.displayIndex)?.time ?? Infinity) - displayLead : Infinity,
    );
  }

  private fireHapticFor(tick: ScheduledTick) {
    // Polygon only borrows these beats as a clock; its vertices vibrate through presentPulse().
    if (this.baseClickMuted && tick.layerIndex === 0) return;
    const isStrong = tick.type === "strong";
    this.fireTickHaptic(tick.type === "mute", isStrong, isStrong || tick.type === "accent", tick.isMainBeat);
  }

  /**
   * Show and vibrate one Polygon vertex whose sound was just started, at the time
   * that sound is heard. Vertices of several layers that meet share one vibration.
   */
  presentPulse(type: BeatType, outputDelayMs: number, show: () => void) {
    const shift = Platform.OS === "web" ? 0 : outputDelayMs - this.requestedAudioOffsetMs;
    if (shift > 0) this.scheduleOffsetCallback(show, shift);
    else show();

    const strong = type === "strong" || type === "accent";
    if (Platform.OS === "web" || type === "mute" || this.hapticMode === "off") return;
    if (this.hapticMode === "accent" && !strong) return;
    const delay = Math.max(0, shift + this.hapticOffsetMs);
    const due = performance.now() + delay;
    const last = this.pulseHaptic;
    if (last && Math.abs(due - last.due) <= PULSE_HAPTIC_JOIN_MS) {
      last.strong ||= strong;
      return;
    }
    const pulse = { due, strong };
    this.pulseHaptic = pulse;
    this.scheduleOffsetCallback(() => fireBeatHaptic(pulse.strong ? "strong" : "normal"), delay);
  }

  /** Hand one tick to the screen. */
  private showTick(tick: ScheduledTick, index: number, pass: number) {
    const isLayerTick = tick.layerIndex > 0;
    const isAccent = tick.type === "accent" || tick.type === "strong";
    if (!isLayerTick) {
      this.currentBeat = tick.beat;
      this.currentSubBeat = tick.subBeat;
      this.lastVisualAt = performance.now();
      this.lastVisual = {
        beat: tick.beat, subBeat: tick.subBeat, type: tick.type, ageMs: 0,
        intervalMs: index >= 0 ? visualTickInterval(this.schedule, index, this.measureDurationMs) : 500,
        pulseId: `${this.visualGeneration}:${pass}:${index}`,
        deliveredAtMs: this.lastVisualAt,
      };
    }

    if (!isLayerTick) {
      this.onSubBeat?.(tick.beat, tick.subBeat);
      if (tick.isMainBeat) {
        this.onBeat?.(tick.beat, isAccent);
      }
    }

    if (tick.isMainBeat && this.onProgress) {
      if (isLayerTick) {
        this.onProgress({
          beat: this.currentBeat,
          barRepeatCurrent: tick.barRepeatIteration,
          barRepeatTotal: tick.barRepeatTotal,
          blockIndex: tick.blockIndex,
          blockRepeatCurrent: tick.repeatIteration,
          blockRepeatTotal: tick.blockRepeatTotal,
          jumpCurrent: tick.jumpIteration,
          jumpTotal: tick.jumpTotal,
          jumpSourceBlockIndex: tick.jumpSourceBlockIndex >= 0 ? tick.jumpSourceBlockIndex : undefined,
          layerIndex: tick.layerIndex,
          layerBeat: tick.layerBeat,
          randomSequenceIndex: tick.randomSequenceIndex,
        });
      } else {
        this.onProgress({
          beat: tick.beat,
          barRepeatCurrent: tick.barRepeatIteration,
          barRepeatTotal: tick.barRepeatTotal,
          blockIndex: tick.blockIndex,
          blockRepeatCurrent: tick.repeatIteration,
          blockRepeatTotal: tick.blockRepeatTotal,
          jumpCurrent: tick.jumpIteration,
          jumpTotal: tick.jumpTotal,
          jumpSourceBlockIndex: tick.jumpSourceBlockIndex >= 0 ? tick.jumpSourceBlockIndex : undefined,
          randomSequenceIndex: tick.randomSequenceIndex,
        });
      }
    }
  }

  private fireTick(tick: ScheduledTick) {
    this.beatDueAt = this.measureStartTime + tick.time;
    const independentAudio = this.preRenderedAudio || this.realtimeScheduledTicks.has(tick);
    const hapticShift = this.hapticShiftMs(independentAudio);
    const hapticOwed = this.hapticIndex <= this.scheduleIndex;
    const fireHaptic = () => {
      if (!hapticOwed) return;
      if (hapticShift > 0) this.scheduleOffsetCallback(() => this.fireHapticFor(tick), hapticShift);
      else this.fireHapticFor(tick);
    };
    // The sound already runs on its own clock, so nothing below may hold the haptic back.
    if (independentAudio) fireHaptic();

    const isStrong = tick.type === "strong";
    const isAccent = tick.type === "accent" || isStrong;
    const isMute = tick.type === "mute";
    if (tick.isMainBeat && tick.layerIndex === 0) this.onBeatSounded?.(tick.beat, isAccent);

    if (this.displayIndex <= this.scheduleIndex) {
      const index = this.schedule[this.scheduleIndex] === tick ? this.scheduleIndex : -1;
      const pass = this.measureCount;
      const displayDelay = -this.displayLeadMs();
      if (displayDelay > 0) this.scheduleOffsetCallback(() => this.showTick(tick, index, pass), displayDelay);
      else this.showTick(tick, index, pass);
    }

    const offset = this.audioOffsetMs;
    const realtimeAudioWasScheduled = this.realtimeScheduledTicks.delete(tick);

    // 가청 클릭 발화 통지 — mute가 아닌 모든 경로(일반/레이어/블록/프리렌더)에 대해
    // 동기적으로 한 번씩 호출된다. audioOffsetMs는 시각/햅틱 타이밍 보정용이므로 무시한다.
    if (!isMute && this.onClickEmitted) {
      try { this.onClickEmitted(Date.now()); } catch {}
    }

    if (this.preRenderedAudio || realtimeAudioWasScheduled) {
      if (this.playCustomSample) {
        this.playCustomSample(tick.beat, tick.subBeat);
      }
    } else if (offset > 0) {
      fireHaptic();
      const li = tick.layerIndex;
      const bi = tick.blockIndex;
      const lss = tick.layerSoundSet;
      this.scheduleOffsetCallback(
        () => this.playTickAudio(tick.beat, tick.subBeat, isStrong, isAccent, isMute, li, bi, lss),
        offset,
      );
    } else {
      this.playTickAudio(tick.beat, tick.subBeat, isStrong, isAccent, isMute, tick.layerIndex, tick.blockIndex, tick.layerSoundSet);
      fireHaptic();
    }
  }

  private scheduleOffsetCallback(fn: () => void, delay: number) {
    let id: ReturnType<typeof setTimeout>;
    id = setTimeout(() => {
      this.pendingOffsetTimers.delete(id);
      if (!this.isRunning) return;
      fn();
    }, delay);
    this.pendingOffsetTimers.add(id);
  }

  private clearPendingOffsetTimers() {
    for (const id of this.pendingOffsetTimers) {
      clearTimeout(id);
    }
    this.pendingOffsetTimers.clear();
    this.pulseHaptic = null;
  }

  private rolloverToNextMeasure() {
    this.hapticIndex = Math.max(0, this.hapticIndex - this.schedule.length);
    this.displayIndex = Math.max(0, this.displayIndex - this.schedule.length);
    this.advanceRealtimeAudioQueue();
    this.onMeasureComplete?.();
    this.measureCount += 1;
    this.measureStartTime =
      this.anchorWallTime +
      (this.measureCount - this.anchorMeasureCount) * this.anchorMeasureDurationMs;
    const preselectedRandom = !this.randomBarOrder?.length &&
      this.upcomingRandomSchedule;
    if (preselectedRandom) {
      this.schedule = preselectedRandom.ticks;
      this.measureDurationMs = preselectedRandom.durationMs;
      this.cachedSchedule = this.schedule;
      this.cachedMeasureDurationMs = this.measureDurationMs;
      this.upcomingRandomSchedule = null;
      if (this.preRenderedAudio) {
        if (this.onScheduleRebuild) {
          this.onScheduleRebuild();
        } else {
          this.preRenderedAudio = false;
        }
      }
      this.scheduleDirty = false;
    } else if (this.scheduleDirty || !this.cachedSchedule || this.blockPlayMode === "random") {
      this.schedule = this.buildScheduleMemoized();
      if (this.blockPlayMode !== "random") {
        this.cachedSchedule = this.schedule;
        this.cachedMeasureDurationMs = this.measureDurationMs;
      } else if (this.preRenderedAudio) {
        // A rendered player contains the previous random pass and would keep
        // looping that old order. Hand audio back to live tick playback as
        // soon as the next shuffled pass has been built.
        if (this.onScheduleRebuild) {
          this.onScheduleRebuild();
        } else {
          this.preRenderedAudio = false;
        }
      }
      this.scheduleDirty = false;
    } else {
      this.schedule = this.cachedSchedule;
      this.measureDurationMs = this.cachedMeasureDurationMs;
    }
    // 마디 길이가 바뀌면 anchor를 새 길이의 시작점으로 다시 고정한다.
    if (this.measureDurationMs !== this.anchorMeasureDurationMs) {
      this.anchorWallTime = this.measureStartTime;
      this.anchorMeasureCount = this.measureCount;
      this.anchorMeasureDurationMs = this.measureDurationMs;
    }
    this.scheduleIndex = 0;
  }

  private shouldStopAtMeasureBoundary() {
    return this.stopAfterMeasure ||
      (!this.repeatUntilSkipped && this.blockPlayMode === "sequential" && this.loopBlocks.length > 0);
  }

  private finishMeasureBoundaryStop() {
    this.stopAfterMeasure = false;
    this.stop();
    this.onMeasureComplete?.();
  }

  private getElapsed(): number {
    const elapsed = performance.now() - this.measureStartTime;
    // Callback-driven audio (e.g. Polygon/native) must not be delayed together
    // with its visuals. Only independently clocked output can be compensated.
    if (!this.preRenderedAudio && (!this.hasRealtimeAudioOutput || this.baseClickMuted)) return elapsed;
    const aligned = this.visualTimingProvider?.(elapsed, this.measureDurationMs, this.preRenderedAudio);
    // Positive means sound follows the display; negative means display follows sound.
    // Move only the web visual clock, never the pre-rendered PCM/audio deadlines.
    return aligned !== null && aligned !== undefined && Number.isFinite(aligned)
      ? aligned + this.audioOffsetMs : elapsed;
  }

  getMeasureElapsedMs(): number {
    if (!this.isRunning) return 0;
    return this.getElapsed();
  }

  getMeasureDurationMs(): number {
    return this.measureDurationMs;
  }

  /** stop() 후에도 보존되는 현재 마디 시작 시각 (performance.now 기준) */
  getMeasureStartTime(): number {
    return this.measureStartTime;
  }

  /**
   * Re-anchor visual/progress scheduling to an external master timeline.
   * The caller supplies a phase within the current measure; audio playback is
   * never sought or restarted. This is used only while pre-rendered output owns
   * the audible timeline.
   */
  syncToMeasureElapsedMs(elapsedMs: number, thresholdMs = 40): boolean {
    if (!this.isRunning || !this.preRenderedAudio || this.measureDurationMs <= 0) return false;
    const normalized = ((elapsedMs % this.measureDurationMs) + this.measureDurationMs) % this.measureDurationMs;
    const current = ((this.getMeasureElapsedMs() % this.measureDurationMs) + this.measureDurationMs) % this.measureDurationMs;
    let delta = normalized - current;
    if (delta > this.measureDurationMs / 2) delta -= this.measureDurationMs;
    if (delta < -this.measureDurationMs / 2) delta += this.measureDurationMs;
    if (Math.abs(delta) < thresholdMs) return false;

    this.measureStartTime = performance.now() - normalized;
    this.anchorWallTime = this.measureStartTime;
    this.anchorMeasureCount = this.measureCount;
    this.anchorMeasureDurationMs = this.measureDurationMs;
    const nextIndex = this.schedule.findIndex((tick) => tick.time > normalized + 1);
    this.scheduleIndex = nextIndex >= 0 ? nextIndex : this.schedule.length;
    this.hapticIndex = this.scheduleIndex;
    this.displayIndex = this.scheduleIndex;
    return true;
  }

  private loop = () => {
    if (!this.isRunning) return;

    const external = this.externalBeatClock?.();
    if (external && external.measure !== this.externalMeasure) {
      if (this.externalMeasure >= 0 && this.shouldStopAtMeasureBoundary()) {
        this.finishMeasureBoundaryStop();
        return;
      }
      const completed = this.externalMeasure >= 0;
      this.externalMeasure = external.measure;
      this.hapticIndex = Math.max(0, this.hapticIndex - this.schedule.length);
      this.displayIndex = Math.max(0, this.displayIndex - this.schedule.length);
      if (this.bpm !== external.bpm) {
        this.bpm = external.bpm;
        this.invalidateScheduleCache();
        this.schedule = this.buildScheduleMemoized();
      }
      this.measureStartTime = performance.now() - external.elapsed * 1000;
      this.anchorWallTime = this.measureStartTime;
      this.anchorMeasureCount = this.measureCount;
      this.anchorMeasureDurationMs = this.measureDurationMs;
      this.scheduleIndex = 0;
      if (completed) { this.measureCount++; this.onMeasureComplete?.(); }
      if (!this.isRunning) return;
    }
    if (this.pendingMeasureStartAction && this.scheduleIndex === 0) {
      const action = this.pendingMeasureStartAction;
      this.pendingMeasureStartAction = null;
      action();
    }

    const now = performance.now();
    this.fillRealtimeAudioLookAhead(now);
    const elapsed = external ? external.elapsed * 1000 : this.getElapsed();

    // The last scheduled tick is an onset, not the end of the measure. A
    // finite playback must keep the scheduler alive until the true boundary
    // so the final beat retains its full duration before the completion
    // callback starts the next Note queue entry.
    if (
      this.scheduleIndex >= this.schedule.length &&
      this.shouldStopAtMeasureBoundary() &&
      elapsed + 1 >= this.measureDurationMs
    ) {
      this.finishMeasureBoundaryStop();
      return;
    }

    this.fireAhead(elapsed);

    while (this.isRunning && this.scheduleIndex < this.schedule.length) {
      const tick = this.schedule[this.scheduleIndex];
      if (tick.time > elapsed + 1) break;

      this.fireTick(tick);
      this.scheduleIndex++;
      this.hapticIndex = Math.max(this.hapticIndex, this.scheduleIndex);
      this.displayIndex = Math.max(this.displayIndex, this.scheduleIndex);

      // isEnd 심볼 — volta 소진 후 전체 정지
      if (tick.stopAfterThis && !this.repeatUntilSkipped && this.isRunning) {
        this.stop();
        this.onMeasureComplete?.();
        return;
      }

      if (this.scheduleIndex >= this.schedule.length) {
        if (this.externalBeatClock || this.shouldStopAtMeasureBoundary()) {
          // scheduleNext() will wake the loop at the actual measure boundary.
          break;
        }
        this.rolloverToNextMeasure();
        break;
      }
    }

    if (this.isRunning) {
      this.scheduleNext();
      // A vertex may follow this beat by less than a native timer can tell apart.
      if (this.baseClickMuted) preciseTimers.flush();
    }
  };

  private fillRealtimeAudioLookAhead(now: number) {
    if (this.preRenderedAudio || !this.realtimeAudioScheduler) return;
    const visualLead = this.visualTimingProvider ? Math.max(0, this.audioOffsetMs) : 0;
    const horizon = now + MetronomeEngine.REALTIME_LOOKAHEAD_MS + visualLead;
    for (let i = this.scheduleIndex; i < this.schedule.length; i++) {
      const tick = this.schedule[i];
      const at = this.measureStartTime + tick.time + (this.visualTimingProvider ? 0 : Math.max(0, this.audioOffsetMs));
      if (at > horizon) break;
      const hasSpecializedAudio =
        tick.layerIndex > 0 ||
        (tick.blockIndex >= 0 && Boolean(this.loopBlocks[tick.blockIndex]?.soundSet));
      const baseAudioSuppressed = this.baseClickMuted && tick.layerIndex === 0;
      if (
        tick.type === "mute" ||
        hasSpecializedAudio ||
        baseAudioSuppressed ||
        this.realtimeScheduledTicks.has(tick)
      ) continue;
      try {
        if (this.realtimeAudioScheduler(tick, at)) {
          this.realtimeScheduledTicks.add(tick);
          this.hasRealtimeAudioOutput = true;
        }
      } catch {}
    }
  }

  private scheduleNext() {
    const aheadAt = this.nextAheadAt();
    const nextTick = this.schedule[this.scheduleIndex];
    if (!nextTick) {
      if (this.externalBeatClock || this.shouldStopAtMeasureBoundary()) {
        const wait = Math.max(0, Math.min(this.measureDurationMs, aheadAt) - this.getElapsed());
        this.timerId = setTimeout(this.loop, wait);
      }
      return;
    }
    const wait = Math.min(nextTick.time, aheadAt) - this.getElapsed();

    if (wait > 100) {
      this.timerId = setTimeout(this.loop, wait - 80);
    } else if (NATIVE_FRAME_MS > 0 && this.baseClickMuted && !this.preRenderedAudio) {
      // Polygon's vertices are timed from these beats, so they share one precise queue.
      this.cancelPreciseLoop?.();
      this.cancelPreciseLoop = preciseTimers.add(this.measureStartTime + nextTick.time, this.loop);
    } else if (wait > 25) {
      this.timerId = setTimeout(this.loop, wait - 16);
    } else {
      // wait ≤ 25ms: RAF는 프레임 경계(~16ms)에 고정되어 틱이 최대 ~12ms 늦게
      // 발화될 수 있다. setTimeout(0)은 다음 이벤트 루프 반복(~1ms)에 실행되므로
      // wait이 얼마든 무조건 setTimeout(0)으로 통일한다.
      this.timerId = setTimeout(this.loop, 0);
    }
  }

  private rafLoop = () => {
    this.rafId = null;
    if (!this.isRunning) return;
    this.loop();
  };

  private scheduleRAF() {
    if (this.rafId !== null) return;
    if (typeof requestAnimationFrame !== "undefined") {
      this.rafId = requestAnimationFrame(this.rafLoop);
    } else {
      this.timerId = setTimeout(this.loop, 0);
    }
  }

  private cancelRAF() {
    if (this.rafId !== null) {
      if (typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(this.rafId);
      }
      this.rafId = null;
    }
  }

  start(arg?: number | { startFromBeat?: number; startAtPerformanceTime?: number; measureStartAt?: number }) {
    if (this.isRunning) return;
    this.visualGeneration += 1;
    this.lastVisual = null;
    let startFromBeat: number | undefined;
    let startAtPerformanceTime: number | undefined;
    let measureStartAt: number | undefined;
    if (typeof arg === "number") {
      startFromBeat = arg;
    } else if (arg && typeof arg === "object") {
      startFromBeat = arg.startFromBeat;
      startAtPerformanceTime = arg.startAtPerformanceTime;
      measureStartAt = arg.measureStartAt;
    }

    if (
      typeof startAtPerformanceTime === "number" &&
      Number.isFinite(startAtPerformanceTime)
    ) {
      const now =
        typeof performance !== "undefined" && typeof performance.now === "function"
          ? performance.now()
          : Date.now();
      const delay = startAtPerformanceTime - now;
      if (delay > 0) {
        if (this.timerId) {
          clearTimeout(this.timerId);
          this.timerId = null;
        }
        this.timerId = setTimeout(() => {
          this.timerId = null;
          this.start({ startFromBeat });
        }, delay);
        return;
      }
    }

    if (this.timerId) { clearTimeout(this.timerId); this.timerId = null; }
    this.cancelPreciseLoop?.();
    this.cancelRAF();
    this.isRunning = true;
    if (this.schedule.length === 0 || this.scheduleDirty) {
      this.buildScheduleOnly();
    }

    if (startFromBeat !== undefined && startFromBeat > 0 && startFromBeat < this.beatsPerMeasure) {
      const idx = this.schedule.findIndex(t => t.beat === startFromBeat && t.subBeat === 0);
      if (idx >= 0) {
        this.scheduleIndex = idx;
        this.currentBeat = startFromBeat;
        this.currentSubBeat = 0;
        const timeOffset = this.schedule[idx].time;
        this.measureStartTime = performance.now() - timeOffset;
      } else {
        this.scheduleIndex = 0;
        this.currentBeat = 0;
        this.currentSubBeat = 0;
        this.measureStartTime = performance.now();
      }
    } else {
      this.currentBeat = 0;
      this.currentSubBeat = 0;
      this.scheduleIndex = 0;
      // measureStartAt이 주어지면 그 시각을 마디 기준점으로 사용.
      // 이 값이 미래라면 loop()의 elapsed < 0 → 모든 tick이 대기 상태가 되어
      // 정확한 wall-clock 시각에 비트 1이 발화된다 (seamless 전환용).
      this.measureStartTime = (typeof measureStartAt === "number" && Number.isFinite(measureStartAt))
        ? measureStartAt
        : performance.now();
    }
    // 절대 기준선 anchor 초기화. 이후 매 마디 시작 시각은
    // anchorWallTime + (measureCount - anchorMeasureCount) * anchorMeasureDurationMs
    // 로 재계산되어 누적 부동소수점 drift가 발생하지 않는다.
    this.measureCount = 0;
    this.anchorWallTime = this.measureStartTime;
    this.anchorMeasureCount = 0;
    this.anchorMeasureDurationMs = this.measureDurationMs;
    this.hapticIndex = this.scheduleIndex;
    this.displayIndex = this.scheduleIndex;
    this.loop();
  }

  stop() {
    this.setExternalBeatClock(null);
    this.isRunning = false;
    this.stopAfterMeasure = false;
    this.setRepeatUntilSkipped(false);
    this.upcomingRandomSchedule = null;
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.cancelPreciseLoop?.();
    this.cancelRAF();
    this.clearPendingOffsetTimers();
    this.clearRealtimeAudioQueue();
    this.pendingMeasureStartAction = null;
    this.currentBeat = 0;
    this.currentSubBeat = 0;
    this.schedule = [];
    this.scheduleIndex = 0;
  }

  /**
   * Called when the app comes back to the front. The beat grid never moves: the
   * sound kept its own time. Beats missed while timers were held are passed over
   * silently, and a loop that kept up is left exactly as it is.
   */
  resyncTiming() {
    if (!this.isRunning || this.externalBeatClock || this.schedule.length === 0) return;
    const late = () => {
      const next = this.schedule[this.scheduleIndex];
      return this.getElapsed() - (next ? next.time : this.measureDurationMs);
    };
    if (late() <= MetronomeEngine.MISSED_BEAT_MS) return;
    while (this.isRunning && late() > MetronomeEngine.MISSED_BEAT_MS) {
      const next = this.schedule[this.scheduleIndex];
      if (next) {
        // The loop itself has to reach the beat that ends playback.
        if (next.stopAfterThis && !this.repeatUntilSkipped) return;
        this.realtimeScheduledTicks.delete(next);
        this.scheduleIndex++;
        this.hapticIndex = Math.max(this.hapticIndex, this.scheduleIndex);
        this.displayIndex = Math.max(this.displayIndex, this.scheduleIndex);
      } else if (this.shouldStopAtMeasureBoundary() || this.measureDurationMs <= 0) {
        return;
      } else {
        this.rolloverToNextMeasure();
        if (this.schedule.length === 0) return;
      }
    }
  }

  cleanup() {
    this.stop();
  }
}
