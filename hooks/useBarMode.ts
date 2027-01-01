/**
 * useBarMode — bar mode domain hook extracted from useMetronomeScreen.
 *
 * Owns:
 *   - barRepeats, loopBlocks, barStartBeat, barLoopMode, blockPlayMode state
 *   - barStartBeatRef, barLoopModeRef, blockPlayModeRef (stable mirror refs)
 *   - barConfigRef (source of truth for bar setup; absorbs useBarConfig)
 *   - All bar-mode callbacks: handleBarModeChange, handleBarRepeatChange,
 *     handleLoopBlocksChange, handleBarReset, handleBarQuickSave, handleAddBar,
 *     handleDeleteBar, handleCopyBar, handleInsertBarAfter, handleReorderBar
 *
 * Interface with togglePlayPause (explicit, no direct engine coupling):
 *   - stopIfPlaying: () => void  — idempotent; stops engine + play state
 *   - isPlayingRef: RefObject<boolean> — read-only guard inside gesture callbacks
 */

import { useState, useRef, useEffect, useCallback } from "react";
import { Platform } from "react-native";
import * as Haptics from "expo-haptics";
import { toEngineBpm } from "@/lib/metronome-engine";
import type { BeatType, MetronomeEngine } from "@/lib/metronome-engine";
import type { BarRepeat, LoopBlock } from "@/components/BeatIndicator";
import type { MetronomeSettings } from "@/lib/storage";
import {
  addPracticeEntry,
  createPracticeEntry,
} from "@/lib/storage";
import type {
  BarConfig,
  DialConfig,
} from "@/lib/index.helpers";
import {
  defaultBeatTypes,
  createInitialBarConfig,
  applyLoopBlocksChange,
} from "@/lib/index.helpers";
import {
  saveNoteSamples,
  saveNoteSampleNames,
  saveNoteSampleSources,
  saveNoteSampleChannels,
  saveNoteSampleVolumes,
  saveNoteSampleSpeeds,
  saveNoteSampleMetroChannels,
  reindexSampleMapAfterBarDelete,
} from "@/lib/note-samples";
import type {
  NoteSampleMap,
  NoteSampleNameMap,
  NoteSampleSourceMap,
  NoteSampleChannelMap,
  NoteSampleVolumeMap,
  NoteSampleSpeedMap,
  NoteSampleMetroChannelMap,
} from "@/lib/note-samples";
import { releaseAll as releaseAllStereoArtifacts } from "@/lib/sample-cache";
import { applyDialConfigToEngine } from "@/lib/dial-engine-boundary";
import { captureBreadcrumb } from "@/lib/error-tracking";
import { trackEvent } from "@/lib/analytics";
import type { TranslationFn } from "@/lib/i18n";
import type { AudioPlayer as ExpoAudioPlayer } from "expo-audio";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

type SamplePlayState = Record<
  string,
  { playing: boolean; endTimer: ReturnType<typeof setTimeout> | null }
>;

interface BarClipboardSnapshot {
  beatType: BeatType;
  subdivisions: BeatType[];
  repeat: BarRepeat | null;
  samples: NoteSampleMap;
  names: NoteSampleNameMap;
  sources: NoteSampleSourceMap;
  channels: NoteSampleChannelMap;
  volumes: NoteSampleVolumeMap;
  speeds: NoteSampleSpeedMap;
  metroChannels: NoteSampleMetroChannelMap;
}

function cloneBarRepeat(repeat: BarRepeat | undefined): BarRepeat | null {
  if (!repeat) return null;
  return {
    ...repeat,
    layers: repeat.layers?.map((layer) => ({
      ...layer,
      subdivisions: layer.subdivisions ? [...layer.subdivisions] : undefined,
    })),
  };
}

function copyBarSampleEntries<T>(
  map: Record<string, T>,
  beatIndex: number,
): Record<string, T> {
  const prefix = `${beatIndex}-`;
  const result: Record<string, T> = {};
  for (const [key, value] of Object.entries(map)) {
    if (key.startsWith(prefix)) result[key.slice(prefix.length)] = value;
  }
  return result;
}

function insertBarSampleEntries<T>(
  map: Record<string, T>,
  insertAt: number,
  snapshot: Record<string, T>,
): Record<string, T> {
  const result: Record<string, T> = {};
  for (const [key, value] of Object.entries(map)) {
    const dashIndex = key.indexOf("-");
    const beatPart = dashIndex === -1 ? key : key.slice(0, dashIndex);
    const beat = Number(beatPart);
    if (!Number.isFinite(beat)) continue;
    const nextBeat = beat >= insertAt ? beat + 1 : beat;
    const suffix = dashIndex === -1 ? "" : key.slice(dashIndex);
    result[`${nextBeat}${suffix}`] = value;
  }
  for (const [suffix, value] of Object.entries(snapshot)) {
    result[`${insertAt}-${suffix}`] = value;
  }
  return result;
}

function insertBarMetroChannels(
  map: NoteSampleMetroChannelMap,
  insertAt: number,
  snapshot: NoteSampleMetroChannelMap,
): NoteSampleMetroChannelMap {
  const result: NoteSampleMetroChannelMap = {};
  for (const [key, value] of Object.entries(map)) {
    const beat = Number(key);
    if (!Number.isFinite(beat)) continue;
    result[String(beat >= insertAt ? beat + 1 : beat)] = value;
  }
  if (snapshot["0"] !== undefined) result[String(insertAt)] = snapshot["0"];
  return result;
}

function shiftLoopBlocksForInsertion(blocks: LoopBlock[], insertAt: number): LoopBlock[] {
  const shift = (beat: number) => (beat >= insertAt ? beat + 1 : beat);
  return blocks.map((block) => ({
    ...block,
    startBeat: shift(block.startBeat),
    endBeat: shift(block.endBeat),
    ownBeatTypes: block.ownBeatTypes
      ? Object.fromEntries(
          Object.entries(block.ownBeatTypes).map(([key, value]) => [
            shift(Number(key)),
            value,
          ]),
        )
      : undefined,
    ownSubdivisions: block.ownSubdivisions
      ? Object.fromEntries(
          Object.entries(block.ownSubdivisions).map(([key, value]) => [
            String(shift(Number(key))),
            [...value],
          ]),
        )
      : undefined,
  }));
}

function syncEngineBarBpmOverrides(
  engine: MetronomeEngine | null,
  repeats: Record<number, BarRepeat>,
  fallbackDenominator: 2 | 4 | 8,
): void {
  if (!engine) return;
  const overrides: Record<number, number> = {};
  for (const [key, repeat] of Object.entries(repeats)) {
    if (typeof repeat.bpm === "number" && repeat.bpm > 0) {
      overrides[Number(key)] = toEngineBpm(
        repeat.bpm,
        repeat.meterDenominator ?? fallbackDenominator,
      );
    }
  }
  engine.setAllBarBpmOverrides(overrides);
}

export interface UseBarModeParams {
  // ── Engine ────────────────────────────────────────────────────────────────
  engineRef: React.MutableRefObject<MetronomeEngine | null>;

  // ── Mode management ───────────────────────────────────────────────────────
  /** Proxy ref: get/set drives activeModeRef + setCoreMode */
  barModeRef: React.MutableRefObject<boolean>;
  setBarMode: (v: boolean) => void;
  /** Dial config ref (owned by useDialConfig; shared during mode swaps) */
  dialConfigRef: React.MutableRefObject<DialConfig>;

  // ── Explicit stop-playback interface (no direct togglePlayPause coupling) ─
  /**
   * Idempotent: stops engine, rendered audio, resets play state.
   * No-op when not playing. Replaces the inline `if (isPlaying) { ... }`
   * blocks in handleBarModeChange so useBarMode has no dependency on
   * stopRenderedAudio / clearSamplePlayStates / setIsPlaying / setIsPreparing.
   */
  stopIfPlaying: () => void;
  /** Read-only ref — used to gate gesture callbacks without creating deps. */
  isPlayingRef: React.MutableRefObject<boolean>;

  // ── Shared beat state (both dial + bar use these) ─────────────────────────
  beatsPerMeasure: number;
  setBeatsPerMeasure: React.Dispatch<React.SetStateAction<number>>;
  beatTypes: BeatType[];
  setBeatTypes: React.Dispatch<React.SetStateAction<BeatType[]>>;
  beatSubdivisions: Record<string, BeatType[]>;
  setBeatSubdivisions: React.Dispatch<
    React.SetStateAction<Record<string, BeatType[]>>
  >;
  subdivisionPattern: BeatType[];
  setSubdivisionPattern: React.Dispatch<React.SetStateAction<BeatType[]>>;

  // ── Note samples (shared with note mode) ─────────────────────────────────
  noteSamples: NoteSampleMap;
  setNoteSamples: React.Dispatch<React.SetStateAction<NoteSampleMap>>;
  noteSamplesRef: React.MutableRefObject<NoteSampleMap>;
  noteSampleNames: NoteSampleNameMap;
  setNoteSampleNames: React.Dispatch<React.SetStateAction<NoteSampleNameMap>>;
  noteSampleNamesRef: React.MutableRefObject<NoteSampleNameMap>;
  noteSampleSources: NoteSampleSourceMap;
  setNoteSampleSources: React.Dispatch<
    React.SetStateAction<NoteSampleSourceMap>
  >;
  noteSampleSourcesRef: React.MutableRefObject<NoteSampleSourceMap>;
  noteSampleChannels: NoteSampleChannelMap;
  setNoteSampleChannels: React.Dispatch<
    React.SetStateAction<NoteSampleChannelMap>
  >;
  noteSampleChannelsRef: React.MutableRefObject<NoteSampleChannelMap>;
  noteSampleVolumes: NoteSampleVolumeMap;
  setNoteSampleVolumes: React.Dispatch<React.SetStateAction<NoteSampleVolumeMap>>;
  noteSampleVolumesRef: React.MutableRefObject<NoteSampleVolumeMap>;
  noteSampleSpeeds: NoteSampleSpeedMap;
  setNoteSampleSpeeds: React.Dispatch<React.SetStateAction<NoteSampleSpeedMap>>;
  noteSampleSpeedsRef: React.MutableRefObject<NoteSampleSpeedMap>;
  setNoteSampleMetroChannels: React.Dispatch<
    React.SetStateAction<NoteSampleMetroChannelMap>
  >;
  noteSampleMetroChannelsRef: React.MutableRefObject<NoteSampleMetroChannelMap>;
  /** Expo Audio players keyed by beat index string */
  noteSampleSoundsRef: React.MutableRefObject<Record<string, ExpoAudioPlayer>>;
  /** Live playback tracker for note sample players */
  samplePlayStateRef: React.MutableRefObject<SamplePlayState>;
  /** Pre-warms note sample audio players */
  preloadNoteSampleSounds: (samples: NoteSampleMap) => void;

  // ── BPM / denominator ──────────────────────────────────────────────────────
  /** Called whenever bar-mode BPM changes — updates the engine + global BPM state. */
  onBarBpmChange: (bpm: number) => void;
  beatDenominatorRef: React.MutableRefObject<2 | 4 | 8>;

  // ── Settings ──────────────────────────────────────────────────────────────
  username: string;
  staffNotation?: import("@/lib/storage").PracticeEntry["staffNotation"];
  persistSettings: (s: Partial<MetronomeSettings>) => void;

  // ── Audio pipeline ────────────────────────────────────────────────────────
  scheduleReRender: () => void;

  // ── i18n ──────────────────────────────────────────────────────────────────
  t: TranslationFn;
}

export interface UseBarModeResult {
  // ── Bar config ref (source of truth for the bar setup) ────────────────────
  barConfigRef: React.MutableRefObject<BarConfig>;

  // ── State ─────────────────────────────────────────────────────────────────
  /** Bar-mode's own BPM, independent of global beat-mode BPM. */
  barBpm: number;
  setBarBpm: React.Dispatch<React.SetStateAction<number>>;
  barBpmRef: React.MutableRefObject<number>;
  barRepeats: Record<number, BarRepeat>;
  setBarRepeats: React.Dispatch<React.SetStateAction<Record<number, BarRepeat>>>;
  loopBlocks: LoopBlock[];
  setLoopBlocks: React.Dispatch<React.SetStateAction<LoopBlock[]>>;
  barStartBeat: number | null;
  setBarStartBeat: React.Dispatch<React.SetStateAction<number | null>>;
  barLoopMode: "loop" | "once";
  setBarLoopMode: React.Dispatch<React.SetStateAction<"loop" | "once">>;
  blockPlayMode: "sequential" | "loop" | "random";
  setBlockPlayMode: React.Dispatch<
    React.SetStateAction<"sequential" | "loop" | "random">
  >;

  // ── Stable mirror refs ────────────────────────────────────────────────────
  barStartBeatRef: React.MutableRefObject<number | null>;
  barLoopModeRef: React.MutableRefObject<"loop" | "once">;
  blockPlayModeRef: React.MutableRefObject<"sequential" | "loop" | "random">;

  // ── Callbacks ─────────────────────────────────────────────────────────────
  handleBarModeChange: (toBarMode: boolean) => void;
  /** Shows the Beat mode setup again after something else used the shared fields. */
  showDialProfile: () => void;
  /** Sets bar-mode BPM, updates engine and notifies parent via onBarBpmChange. */
  handleBarBpmChange: (newBpm: number) => void;
  handleBarRepeatChange: (beat: number, repeat: BarRepeat | null) => void;
  handleBarMeterChange: (
    beat: number,
    meter: { numerator: number; denominator: 2 | 4 | 8 },
  ) => void;
  handleLoopBlocksChange: (blocks: LoopBlock[]) => void;
  handleBarReset: () => void;
  handleBarQuickSave: () => Promise<boolean>;
  handleAddBar: (draftRepeat?: BarRepeat, draftPattern?: BeatType[]) => void;
  /** Copies a single bar into the in-memory keyboard clipboard. */
  copyBarToClipboard: (beatIndex: number) => boolean;
  /** Inserts the keyboard clipboard after the supplied bar, or appends when null. */
  pasteBarFromClipboard: (afterBeatIndex: number | null) => number | null;
  handleDeleteBar: (beatIndex: number) => void;
  handleCopyBar: (beatIndex: number) => void;
  handleInsertBarAfter: (beatIndex: number) => void;
  handleReorderBar: (fromIndex: number, toIndex: number) => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────────────────

export function useBarMode(p: UseBarModeParams): UseBarModeResult {
  // ── Bar config ref (absorbs useBarConfig) ──────────────────────────────────
  const barConfigRef = useRef<BarConfig>(createInitialBarConfig(4));

  // ── State ──────────────────────────────────────────────────────────────────
  /** Bar-mode BPM — independent of global beat-mode BPM. Seeded by useMetronomeScreen
   *  wrapper (which calls setBarBpm / sets barBpmRef) before entering bar mode. */
  const [barBpm, setBarBpm] = useState<number>(120);
  const barBpmRef = useRef<number>(120);
  useEffect(() => { barBpmRef.current = barBpm; }, [barBpm]);

  const [barRepeats, setBarRepeats] = useState<Record<number, BarRepeat>>({});
  const [loopBlocks, setLoopBlocks] = useState<LoopBlock[]>([]);
  const [barStartBeat, setBarStartBeat] = useState<number | null>(null);
  const [barLoopMode, setBarLoopModeState] = useState<"loop" | "once">("once");
  const [blockPlayMode, setBlockPlayModeState] = useState<
    "sequential" | "loop" | "random"
  >("loop");
  const barClipboardRef = useRef<BarClipboardSnapshot | null>(null);

  // ── Stable mirror refs ─────────────────────────────────────────────────────
  const barStartBeatRef = useRef<number | null>(barStartBeat);
  useEffect(() => {
    barStartBeatRef.current = barStartBeat;
  }, [barStartBeat]);

  const barLoopModeRef = useRef<"loop" | "once">(barLoopMode);
  useEffect(() => {
    barLoopModeRef.current = barLoopMode;
  }, [barLoopMode]);

  const blockPlayModeRef = useRef<"sequential" | "loop" | "random">(
    blockPlayMode,
  );
  useEffect(() => {
    blockPlayModeRef.current = blockPlayMode;
  }, [blockPlayMode]);

  const setBarLoopMode = useCallback<React.Dispatch<React.SetStateAction<"loop" | "once">>>(
    (nextOrUpdater) => {
      const next = typeof nextOrUpdater === "function"
        ? nextOrUpdater(barLoopModeRef.current)
        : nextOrUpdater;
      barLoopModeRef.current = next;
      barConfigRef.current.barLoopMode = next;
      setBarLoopModeState(next);
    },
    [],
  );

  const setBlockPlayMode = useCallback<
    React.Dispatch<React.SetStateAction<"sequential" | "loop" | "random">>
  >(
    (nextOrUpdater) => {
      const next = typeof nextOrUpdater === "function"
        ? nextOrUpdater(blockPlayModeRef.current)
        : nextOrUpdater;
      blockPlayModeRef.current = next;
      barConfigRef.current.blockPlayMode = next;
      setBlockPlayModeState(next);
      p.engineRef.current?.setBlockPlayMode(next);
    },
    [p.engineRef],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // handleBarBpmChange
  // ─────────────────────────────────────────────────────────────────────────

  const handleBarBpmChange = useCallback((newBpm: number) => {
    const clamped = Math.max(20, Math.min(300, newBpm));
    setBarBpm(clamped);
    barBpmRef.current = clamped;
    p.onBarBpmChange(clamped);
  }, [p.onBarBpmChange]);

  // ─────────────────────────────────────────────────────────────────────────
  // handleBarModeChange
  // ─────────────────────────────────────────────────────────────────────────

  /** Shows the Beat mode setup again after bars or a note queue item used the shared fields. */
  const showDialProfile = useCallback(() => {
    const dc = p.dialConfigRef.current;
    p.setBeatsPerMeasure(dc.beatsPerMeasure);
    p.setBeatTypes([...dc.beatTypes]);
    p.setBeatSubdivisions({ ...dc.beatSubdivisions });
    p.setSubdivisionPattern([...(dc.subdivisionPattern ?? ["accent"])]);
    setBarRepeats({});
    setLoopBlocks([]);
    p.setNoteSamples({ ...dc.noteSamples });
    p.noteSamplesRef.current = { ...dc.noteSamples };
    p.setNoteSampleNames({ ...dc.noteSampleNames });
    p.noteSampleNamesRef.current = { ...dc.noteSampleNames };
    p.setNoteSampleSources({ ...dc.noteSampleSources });
    p.noteSampleSourcesRef.current = { ...dc.noteSampleSources };
    p.setNoteSampleChannels({ ...(dc.noteSampleChannels || {}) });
    p.noteSampleChannelsRef.current = { ...(dc.noteSampleChannels || {}) };
    p.setNoteSampleVolumes({ ...(dc.noteSampleVolumes || {}) });
    p.noteSampleVolumesRef.current = { ...(dc.noteSampleVolumes || {}) };
    p.setNoteSampleSpeeds({ ...(dc.noteSampleSpeeds || {}) });
    p.noteSampleSpeedsRef.current = { ...(dc.noteSampleSpeeds || {}) };
    if (p.engineRef.current) applyDialConfigToEngine(p.engineRef.current, dc);
  }, []);

  const handleBarModeChange = useCallback(
    (toBarMode: boolean) => {
      const engine = p.engineRef.current;
      if (!engine) return;

      // Explicit interface with togglePlayPause — no direct engine.stop() call.
      p.stopIfPlaying();
      setBarStartBeat(null);

      if (toBarMode) {
        // The dial ref is canonical and is updated synchronously by every Beat
        // editor. Do not rebuild it from React state here: an edit and mode
        // switch can occur in the same event before that state commits.
        const savedBarConfig = barConfigRef.current;
        if (savedBarConfig.hasBeenConfigured) {
          // A bar session is a persistent editing surface. Restoring this
          // snapshot is essential: bar-specific meter/BPM and repeat data must
          // not fall back to the global defaults merely because the user
          // visited another mode.
          const savedRepeats = { ...savedBarConfig.barRepeats };
          const savedBlocks = [...savedBarConfig.loopBlocks];
          const bpmOverrides: Record<number, number> = {};
          for (const [key, repeat] of Object.entries(savedRepeats)) {
            if (typeof repeat.bpm === "number" && repeat.bpm > 0) {
              bpmOverrides[Number(key)] = toEngineBpm(
                repeat.bpm,
                repeat.meterDenominator ?? p.beatDenominatorRef.current,
              );
            }
          }

          p.setBeatsPerMeasure(savedBarConfig.beatsPerMeasure);
          p.setBeatTypes([...savedBarConfig.beatTypes]);
          p.setBeatSubdivisions({ ...savedBarConfig.beatSubdivisions });
          p.setSubdivisionPattern([...(savedBarConfig.subdivisionPattern ?? ["accent"])]);
          setBarRepeats(savedRepeats);
          setLoopBlocks(savedBlocks);
          setBarLoopMode(savedBarConfig.barLoopMode);
          setBlockPlayMode(savedBarConfig.blockPlayMode);
          p.setNoteSamples({ ...savedBarConfig.noteSamples });
          p.noteSamplesRef.current = { ...savedBarConfig.noteSamples };
          p.setNoteSampleNames({ ...savedBarConfig.noteSampleNames });
          p.noteSampleNamesRef.current = { ...savedBarConfig.noteSampleNames };
          p.setNoteSampleSources({ ...savedBarConfig.noteSampleSources });
          p.noteSampleSourcesRef.current = { ...savedBarConfig.noteSampleSources };
          p.setNoteSampleChannels({ ...savedBarConfig.noteSampleChannels });
          p.noteSampleChannelsRef.current = { ...savedBarConfig.noteSampleChannels };
          p.setNoteSampleVolumes({ ...(savedBarConfig.noteSampleVolumes || {}) });
          p.noteSampleVolumesRef.current = { ...(savedBarConfig.noteSampleVolumes || {}) };
          p.setNoteSampleSpeeds({ ...(savedBarConfig.noteSampleSpeeds || {}) });
          p.noteSampleSpeedsRef.current = { ...(savedBarConfig.noteSampleSpeeds || {}) };
          p.setNoteSampleMetroChannels({ ...(savedBarConfig.noteSampleMetroChannels ?? {}) });
          p.noteSampleMetroChannelsRef.current = { ...(savedBarConfig.noteSampleMetroChannels ?? {}) };

          engine.setBeatsPerMeasure(savedBarConfig.beatsPerMeasure);
          engine.setBeatTypes([...savedBarConfig.beatTypes]);
          engine.setAllBeatSubdivisions({ ...savedBarConfig.beatSubdivisions });
          engine.setLoopBlocks(savedBlocks);
          engine.setBlockPlayMode(savedBarConfig.blockPlayMode);
          engine.setAllBarRepeats(savedRepeats);
          engine.setAllBarBpmOverrides(bpmOverrides);
        } else {
          // First visit: start with an empty bar canvas.
          barConfigRef.current = {
            ...savedBarConfig,
            beatsPerMeasure: 0,
            beatTypes: [],
            beatSubdivisions: {},
            subdivisionPattern: ["accent"],
            barRepeats: {},
            loopBlocks: [],
            barClockMode: "stopwatch",
            barTimerDuration: 180,
            noteSamples: {},
            noteSampleNames: {},
            noteSampleSources: {},
            noteSampleChannels: {},
            noteSampleVolumes: {},
            noteSampleSpeeds: {},
            barLoopMode: "once",
            blockPlayMode: "loop",
            hasBeenConfigured: true,
          };
          p.setBeatsPerMeasure(0);
          p.setBeatTypes([]);
          p.setBeatSubdivisions({});
          p.setSubdivisionPattern(["accent"]);
          setBarRepeats({});
          setLoopBlocks([]);
          setBarLoopMode("once");
          p.setNoteSamples({});
          p.noteSamplesRef.current = {};
          p.setNoteSampleNames({});
          p.noteSampleNamesRef.current = {};
          p.setNoteSampleSources({});
          p.noteSampleSourcesRef.current = {};
          p.setNoteSampleChannels({});
          p.noteSampleChannelsRef.current = {};
          p.setNoteSampleVolumes({});
          p.noteSampleVolumesRef.current = {};
          p.setNoteSampleSpeeds({});
          p.noteSampleSpeedsRef.current = {};
          p.setNoteSampleMetroChannels({});
          p.noteSampleMetroChannelsRef.current = {};
          engine.setBeatsPerMeasure(0);
          engine.setBeatTypes([]);
          engine.setAllBeatSubdivisions({});
          engine.clearLoopBlocks();
          engine.clearBarRepeats();
          engine.clearBarBpmOverrides();
        }
      } else {
        // Bar editors update barConfigRef synchronously. Preserve that canonical
        // snapshot and restore the independent dial profile from its own ref.
        showDialProfile();
      }

      void releaseAllStereoArtifacts();
      engine.flushSchedule();
      p.setBarMode(toBarMode);
    },
    // p.stopIfPlaying / p.setBarMode / p.dialConfigRef are stable.
    // Reactive values that affect the snapshot are included.
    [
      p.beatsPerMeasure,
      p.beatTypes,
      p.beatSubdivisions,
      p.noteSamples,
      p.noteSampleNames,
      p.noteSampleSources,
      p.noteSampleChannels,
      p.noteSampleVolumes,
      p.noteSampleSpeeds,
      barRepeats,
      loopBlocks,
      barLoopMode,
      blockPlayMode,
    ],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // handleBarRepeatChange
  // ─────────────────────────────────────────────────────────────────────────

  const handleBarRepeatChange = useCallback(
    (beat: number, repeat: BarRepeat | null) => {
      setBarRepeats((prev) => {
        const next = { ...prev };
        if (repeat) {
          next[beat] = repeat;
        } else {
          delete next[beat];
        }
        barConfigRef.current.barRepeats = { ...next };
        p.engineRef.current?.setBarRepeat(beat, repeat);
        p.engineRef.current?.setBarBpmOverride(
          beat,
          repeat?.bpm != null
            ? toEngineBpm(
                repeat.bpm,
                repeat.meterDenominator ?? p.beatDenominatorRef.current,
              )
            : null,
        );
        return next;
      });
      p.scheduleReRender();
    },
    [p.scheduleReRender],
  );

  const handleBarMeterChange = useCallback(
    (
      beat: number,
      meter: { numerator: number; denominator: 2 | 4 | 8 },
    ) => {
      const existing = barRepeats[beat] ?? { type: "count" as const, value: 1 };
      const next: BarRepeat = {
        ...existing,
        meterNumerator: Math.max(1, Math.min(16, Math.round(meter.numerator))),
        meterDenominator: meter.denominator,
      };
      handleBarRepeatChange(beat, next);
    },
    [barRepeats, handleBarRepeatChange],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // handleLoopBlocksChange
  // ─────────────────────────────────────────────────────────────────────────

  const handleLoopBlocksChange = useCallback(
    (blocks: LoopBlock[]) => {
      setLoopBlocks(blocks);
      applyLoopBlocksChange(
        p.engineRef.current ?? null,
        barConfigRef.current,
        p.scheduleReRender,
        blocks,
      );
    },
    [p.scheduleReRender],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // handleBarQuickSave
  // ─────────────────────────────────────────────────────────────────────────

  const handleBarQuickSave = useCallback(async (): Promise<boolean> => {
    try {
      const config = {
        mode: "bar" as const,
        bpm: barBpm,
        beatsPerMeasure: p.beatsPerMeasure,
        beatTypes: [...p.beatTypes],
        beatSubdivisions: { ...p.beatSubdivisions },
        barRepeats: { ...barRepeats },
        loopBlocks: [...loopBlocks],
        barLoopMode: barLoopMode as "loop" | "once",
        blockPlayMode: blockPlayMode as "sequential" | "loop" | "random",
        subdivisionPattern: [...p.subdivisionPattern],
        barClockMode: barConfigRef.current.barClockMode,
        barTimerDuration: barConfigRef.current.barTimerDuration,
        ...(p.staffNotation ? { staffNotation: p.staffNotation } : {}),
        noteSamples: { ...p.noteSamples },
        noteSampleNames: { ...p.noteSampleNames },
        noteSampleSources: { ...p.noteSampleSources },
        noteSampleChannels: { ...p.noteSampleChannels },
        noteSampleVolumes: { ...p.noteSampleVolumes },
        noteSampleSpeeds: { ...p.noteSampleSpeeds },
      };
      const now = new Date();
      const label = `Bar ${p.beatsPerMeasure}/${barBpm} ${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`;
      const entry = createPracticeEntry(label, config, p.username);
      await addPracticeEntry(entry);
      trackEvent("practice_entry_saved", { mode: "bar", bpm: barBpm });
      if (Platform.OS !== "web")
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return true;
    } catch (e) {
      captureBreadcrumb({
        category: "practice-book",
        message: "Quick save error",
        level: "warning",
        data: { error: String(e) },
      });
      return false;
    }
  }, [
    barBpm,
    p.beatsPerMeasure,
    p.beatTypes,
    p.beatSubdivisions,
    p.subdivisionPattern,
    p.username,
    p.staffNotation?.denominator,
    p.noteSamples,
    p.noteSampleNames,
    p.noteSampleSources,
    p.noteSampleChannels,
    p.noteSampleVolumes,
    p.noteSampleSpeeds,
    barRepeats,
    loopBlocks,
    barLoopMode,
    blockPlayMode,
  ]);

  // ─────────────────────────────────────────────────────────────────────────
  // handleAddBar
  // ─────────────────────────────────────────────────────────────────────────

  const handleAddBar = useCallback(
    (draftRepeat?: BarRepeat, draftPattern?: BeatType[]) => {
      if (p.beatsPerMeasure >= 16) return;
      const newBeat = p.beatsPerMeasure;
      const newBeats = p.beatsPerMeasure + 1;
      const newTypes: BeatType[] = [...p.beatTypes, "normal"];
      p.setBeatsPerMeasure(newBeats);
      p.setBeatTypes(newTypes);
      p.engineRef.current?.setBeatsPerMeasure(newBeats);
      p.engineRef.current?.setBeatTypes(newTypes);
      const currentPattern = draftPattern ?? p.subdivisionPattern;
      const newSubs = { ...p.beatSubdivisions };
      if (
        currentPattern.length > 1 ||
        (currentPattern.length === 1 && currentPattern[0] !== "normal")
      ) {
        newSubs[String(newBeat)] = [...currentPattern];
        p.engineRef.current?.setBeatSubdivision(newBeat, [...currentPattern]);
      }
      p.setBeatSubdivisions(newSubs);
      const newRepeat: BarRepeat = draftRepeat
        ? {
            ...draftRepeat,
            type: draftRepeat.type,
            value: draftRepeat.value,
            bpm: draftRepeat.bpm ?? barBpmRef.current,
            meterNumerator: 1,
            meterDenominator: draftRepeat.meterDenominator ?? p.beatDenominatorRef.current,
          }
        : (() => {
            const srcLayers =
              barStartBeat !== null
                ? (barRepeats[barStartBeat]?.layers ?? [])
                : [];
            return {
              type: "count",
              value: 1,
              bpm: barBpmRef.current,
              meterNumerator: 1,
              meterDenominator: p.beatDenominatorRef.current,
              layers: srcLayers.length
                ? srcLayers.map((l) => ({ ...l }))
                : [],
            };
          })();
      setBarRepeats((prev) => ({ ...prev, [newBeat]: newRepeat }));
      barConfigRef.current.beatsPerMeasure = newBeats;
      barConfigRef.current.beatTypes = newTypes;
      barConfigRef.current.beatSubdivisions = newSubs;
      barConfigRef.current.barRepeats = {
        ...barConfigRef.current.barRepeats,
        [newBeat]: newRepeat,
      };
       p.engineRef.current?.setBarRepeat(newBeat, newRepeat);
       p.engineRef.current?.setBarBpmOverride(
         newBeat,
         toEngineBpm(newRepeat.bpm!, newRepeat.meterDenominator!),
       );
      if (Platform.OS !== "web")
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [
      p.beatsPerMeasure,
      p.beatTypes,
      p.beatSubdivisions,
      p.subdivisionPattern,
      barStartBeat,
      barRepeats,
    ],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // Keyboard clipboard
  // ─────────────────────────────────────────────────────────────────────────

  const copyBarToClipboard = useCallback(
    (beatIndex: number): boolean => {
      if (p.isPlayingRef.current || beatIndex < 0 || beatIndex >= p.beatsPerMeasure) {
        return false;
      }
      const repeat = cloneBarRepeat(barRepeats[beatIndex]);
      barClipboardRef.current = {
        beatType: p.beatTypes[beatIndex] ?? "normal",
        subdivisions: [...(p.beatSubdivisions[String(beatIndex)] ?? [])],
        repeat,
        samples: copyBarSampleEntries(p.noteSamplesRef.current, beatIndex),
        names: copyBarSampleEntries(p.noteSampleNamesRef.current, beatIndex),
        sources: copyBarSampleEntries(p.noteSampleSourcesRef.current, beatIndex),
        channels: copyBarSampleEntries(p.noteSampleChannelsRef.current, beatIndex),
        volumes: copyBarSampleEntries(p.noteSampleVolumesRef.current, beatIndex),
        speeds: copyBarSampleEntries(p.noteSampleSpeedsRef.current, beatIndex),
        metroChannels: p.noteSampleMetroChannelsRef.current[String(beatIndex)] !== undefined
          ? { "0": p.noteSampleMetroChannelsRef.current[String(beatIndex)] }
          : {},
      };
      return true;
    },
    [
      barRepeats,
      p.beatsPerMeasure,
      p.beatSubdivisions,
      p.beatTypes,
      p.noteSampleChannelsRef,
      p.noteSampleMetroChannelsRef,
      p.noteSampleNamesRef,
      p.noteSampleSourcesRef,
      p.noteSampleSpeedsRef,
      p.noteSampleVolumesRef,
      p.noteSamplesRef,
    ],
  );

  const pasteBarFromClipboard = useCallback(
    (afterBeatIndex: number | null): number | null => {
      const snapshot = barClipboardRef.current;
      if (
        p.isPlayingRef.current ||
        snapshot === null ||
        p.beatsPerMeasure >= 16 ||
        (afterBeatIndex !== null &&
          (afterBeatIndex < 0 || afterBeatIndex >= p.beatsPerMeasure))
      ) {
        return null;
      }

      const insertAt = afterBeatIndex === null
        ? p.beatsPerMeasure
        : afterBeatIndex + 1;
      const newBeats = p.beatsPerMeasure + 1;
      const newTypes = [
        ...p.beatTypes.slice(0, insertAt),
        snapshot.beatType,
        ...p.beatTypes.slice(insertAt),
      ];
      const newSubs: Record<string, BeatType[]> = {};
      for (const [key, value] of Object.entries(p.beatSubdivisions)) {
        const beat = Number(key);
        if (!Number.isFinite(beat)) continue;
        newSubs[String(beat >= insertAt ? beat + 1 : beat)] = [...value];
      }
      if (snapshot.subdivisions.length > 0) {
        newSubs[String(insertAt)] = [...snapshot.subdivisions];
      }

      const newRepeats: Record<number, BarRepeat> = {};
      for (const [key, value] of Object.entries(barRepeats)) {
        const beat = Number(key);
        if (!Number.isFinite(beat)) continue;
        newRepeats[beat >= insertAt ? beat + 1 : beat] = cloneBarRepeat(value)!;
      }
      if (snapshot.repeat) {
        newRepeats[insertAt] = cloneBarRepeat(snapshot.repeat)!;
      }

      const newBlocks = shiftLoopBlocksForInsertion(loopBlocks, insertAt);
      const newSamples = insertBarSampleEntries(
        p.noteSamplesRef.current,
        insertAt,
        snapshot.samples,
      );
      const newNames = insertBarSampleEntries(
        p.noteSampleNamesRef.current,
        insertAt,
        snapshot.names,
      );
      const newSources = insertBarSampleEntries(
        p.noteSampleSourcesRef.current,
        insertAt,
        snapshot.sources,
      );
      const newChannels = insertBarSampleEntries(
        p.noteSampleChannelsRef.current,
        insertAt,
        snapshot.channels,
      );
      const newVolumes = insertBarSampleEntries(
        p.noteSampleVolumesRef.current,
        insertAt,
        snapshot.volumes,
      );
      const newSpeeds = insertBarSampleEntries(
        p.noteSampleSpeedsRef.current,
        insertAt,
        snapshot.speeds,
      );
      const newMetroChannels = insertBarMetroChannels(
        p.noteSampleMetroChannelsRef.current,
        insertAt,
        snapshot.metroChannels,
      );

      p.setBeatsPerMeasure(newBeats);
      p.setBeatTypes(newTypes);
      p.setBeatSubdivisions(newSubs);
      setBarRepeats(newRepeats);
      setLoopBlocks(newBlocks);
      p.setNoteSamples(newSamples);
      p.noteSamplesRef.current = newSamples;
      p.setNoteSampleNames(newNames);
      p.noteSampleNamesRef.current = newNames;
      p.setNoteSampleSources(newSources);
      p.noteSampleSourcesRef.current = newSources;
      p.setNoteSampleChannels(newChannels);
      p.noteSampleChannelsRef.current = newChannels;
      p.setNoteSampleVolumes(newVolumes);
      p.noteSampleVolumesRef.current = newVolumes;
      p.setNoteSampleSpeeds(newSpeeds);
      p.noteSampleSpeedsRef.current = newSpeeds;
      p.setNoteSampleMetroChannels(newMetroChannels);
      p.noteSampleMetroChannelsRef.current = newMetroChannels;

      const config = barConfigRef.current;
      config.beatsPerMeasure = newBeats;
      config.beatTypes = [...newTypes];
      config.beatSubdivisions = { ...newSubs };
      config.barRepeats = { ...newRepeats };
      config.loopBlocks = [...newBlocks];
      config.noteSamples = { ...newSamples };
      config.noteSampleNames = { ...newNames };
      config.noteSampleSources = { ...newSources };
      config.noteSampleChannels = { ...newChannels };
      config.noteSampleVolumes = { ...newVolumes };
      config.noteSampleSpeeds = { ...newSpeeds };
      config.noteSampleMetroChannels = { ...newMetroChannels };

      const engine = p.engineRef.current;
      engine?.setBeatsPerMeasure(newBeats);
      engine?.setBeatTypes(newTypes);
      engine?.setAllBeatSubdivisions(newSubs);
      engine?.setAllBarRepeats(newRepeats);
      engine?.setLoopBlocks(newBlocks);
      syncEngineBarBpmOverrides(engine, newRepeats, p.beatDenominatorRef.current);
      p.preloadNoteSampleSounds(newSamples);
      void saveNoteSamples(newSamples);
      void saveNoteSampleNames(newNames);
      void saveNoteSampleSources(newSources);
      void saveNoteSampleChannels(newChannels);
      void saveNoteSampleVolumes(newVolumes);
      void saveNoteSampleSpeeds(newSpeeds);
      void saveNoteSampleMetroChannels(newMetroChannels);
      p.scheduleReRender();
      return insertAt;
    },
    [
      barRepeats,
      loopBlocks,
      p.beatSubdivisions,
      p.beatTypes,
      p.beatsPerMeasure,
      p.engineRef,
      p.noteSampleChannelsRef,
      p.noteSampleMetroChannelsRef,
      p.noteSampleNamesRef,
      p.noteSampleSourcesRef,
      p.noteSampleSpeedsRef,
      p.noteSampleVolumesRef,
      p.noteSamplesRef,
      p.preloadNoteSampleSounds,
      p.scheduleReRender,
    ],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // handleCopyBar
  // ─────────────────────────────────────────────────────────────────────────

  const handleCopyBar = useCallback(
    (beatIndex: number) => {
      if (p.isPlayingRef.current) return;
      if (p.beatsPerMeasure >= 16) return;
      const srcType = p.beatTypes[beatIndex] ?? "strong";
      const srcSub = p.beatSubdivisions[String(beatIndex)] ?? [];
      const srcRepeat = barRepeats[beatIndex];
      const newBeat = p.beatsPerMeasure;
      const newTypes = [...p.beatTypes, srcType];
      const newSubs = { ...p.beatSubdivisions };
      if (srcSub.length > 0) newSubs[String(newBeat)] = [...srcSub];
      const newRepeats = { ...barRepeats };
       newRepeats[newBeat] = {
         ...(srcRepeat ?? {}),
         type: srcRepeat?.type ?? "count",
         value: srcRepeat?.value ?? 1,
         bpm: srcRepeat?.bpm ?? barBpmRef.current,
         meterNumerator: 1,
         meterDenominator: srcRepeat?.meterDenominator ?? p.beatDenominatorRef.current,
         layers: srcRepeat?.layers
           ? srcRepeat.layers.map((l) => ({ ...l }))
           : undefined,
       };
      p.setBeatsPerMeasure(p.beatsPerMeasure + 1);
      p.setBeatTypes(newTypes);
      p.setBeatSubdivisions(newSubs);
      setBarRepeats(newRepeats);
      p.engineRef.current?.setBeatsPerMeasure(p.beatsPerMeasure + 1);
      p.engineRef.current?.setBeatTypes(newTypes);
      p.engineRef.current?.setAllBeatSubdivisions(newSubs);
      p.engineRef.current?.setAllBarRepeats(newRepeats);
       syncEngineBarBpmOverrides(
         p.engineRef.current,
         newRepeats,
         p.beatDenominatorRef.current,
       );
      barConfigRef.current.beatsPerMeasure = p.beatsPerMeasure + 1;
      barConfigRef.current.beatTypes = newTypes;
      barConfigRef.current.beatSubdivisions = newSubs;
      barConfigRef.current.barRepeats = newRepeats;
      if (Platform.OS !== "web")
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [p.beatTypes, p.beatSubdivisions, p.beatsPerMeasure, barRepeats],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // handleInsertBarAfter
  // ─────────────────────────────────────────────────────────────────────────

  const handleInsertBarAfter = useCallback(
    (beatIndex: number) => {
      if (p.isPlayingRef.current) return;
      if (p.beatsPerMeasure >= 16) return;
      const insertAt = beatIndex + 1;
      const srcType = p.beatTypes[beatIndex] ?? "normal";
      const srcSub = p.beatSubdivisions[String(beatIndex)] ?? [];
      const srcRepeat = barRepeats[beatIndex];

      const newTypes = [
        ...p.beatTypes.slice(0, insertAt),
        srcType,
        ...p.beatTypes.slice(insertAt),
      ];

      const newSubs: Record<string, BeatType[]> = {};
      for (const [k, v] of Object.entries(p.beatSubdivisions)) {
        const ki = Number(k);
        if (ki < insertAt) newSubs[String(ki)] = v;
        else newSubs[String(ki + 1)] = v;
      }
      if (srcSub.length > 0) newSubs[String(insertAt)] = [...srcSub];

      const newRepeats: Record<number, BarRepeat> = {};
      for (const [k, v] of Object.entries(barRepeats)) {
        const ki = Number(k);
        if (ki < insertAt) newRepeats[ki] = v;
        else newRepeats[ki + 1] = v;
      }
       newRepeats[insertAt] = {
         ...(srcRepeat ?? {}),
         type: srcRepeat?.type ?? "count",
         value: srcRepeat?.value ?? 1,
         bpm: srcRepeat?.bpm ?? barBpmRef.current,
         meterNumerator: 1,
         meterDenominator: srcRepeat?.meterDenominator ?? p.beatDenominatorRef.current,
         layers: srcRepeat?.layers
           ? srcRepeat.layers.map((l) => ({ ...l }))
           : undefined,
       };

      const shiftUp = (b: number) => (b >= insertAt ? b + 1 : b);
      const newBlocks = loopBlocks.map((lb) => {
        const newOwnBeatTypes: Record<number, BeatType> = {};
        for (const [k, v] of Object.entries(lb.ownBeatTypes ?? {})) {
          newOwnBeatTypes[shiftUp(Number(k))] = v as BeatType;
        }
        const newOwnSubdivisions: Record<string, BeatType[]> = {};
        for (const [k, v] of Object.entries(lb.ownSubdivisions ?? {})) {
          newOwnSubdivisions[String(shiftUp(Number(k)))] = v as BeatType[];
        }
        return {
          ...lb,
          startBeat: shiftUp(lb.startBeat),
          endBeat: shiftUp(lb.endBeat),
          ownBeatTypes: newOwnBeatTypes,
          ownSubdivisions: newOwnSubdivisions,
        };
      });

      const newBeats = p.beatsPerMeasure + 1;
      p.setBeatsPerMeasure(newBeats);
      p.setBeatTypes(newTypes);
      p.setBeatSubdivisions(newSubs);
      setBarRepeats(newRepeats);
      setLoopBlocks(newBlocks);
      p.engineRef.current?.setBeatsPerMeasure(newBeats);
      p.engineRef.current?.setBeatTypes(newTypes);
      p.engineRef.current?.setAllBeatSubdivisions(newSubs);
      p.engineRef.current?.setAllBarRepeats(newRepeats);
       syncEngineBarBpmOverrides(
         p.engineRef.current,
         newRepeats,
         p.beatDenominatorRef.current,
       );
      p.engineRef.current?.setLoopBlocks(newBlocks);
      barConfigRef.current.beatsPerMeasure = newBeats;
      barConfigRef.current.beatTypes = newTypes;
      barConfigRef.current.beatSubdivisions = newSubs;
      barConfigRef.current.barRepeats = newRepeats;
      barConfigRef.current.loopBlocks = newBlocks;
      if (Platform.OS !== "web")
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [p.beatsPerMeasure, p.beatTypes, p.beatSubdivisions, barRepeats, loopBlocks],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // handleDeleteBar
  // ─────────────────────────────────────────────────────────────────────────

  const handleDeleteBar = useCallback(
    (beatIndex: number) => {
      const newBeats = p.beatsPerMeasure - 1;
      const newTypes = p.beatTypes.filter((_, i) => i !== beatIndex);
      const newSubs: Record<string, BeatType[]> = {};
      for (const [k, v] of Object.entries(p.beatSubdivisions)) {
        const ki = Number(k);
        if (ki < beatIndex) newSubs[String(ki)] = v;
        else if (ki > beatIndex) newSubs[String(ki - 1)] = v;
      }
      const newRepeats: Record<number, BarRepeat> = {};
      for (const [k, v] of Object.entries(barRepeats)) {
        const ki = Number(k);
        if (ki < beatIndex) newRepeats[ki] = v;
        else if (ki > beatIndex) newRepeats[ki - 1] = v;
      }
      const shiftBeat = (b: number) => (b < beatIndex ? b : b - 1);
      const newBlocks = loopBlocks
        .map((lb) => {
          const newStart =
            lb.startBeat < beatIndex
              ? lb.startBeat
              : lb.startBeat > beatIndex
                ? lb.startBeat - 1
                : lb.endBeat > beatIndex
                  ? lb.startBeat
                  : -1;
          const newEnd =
            lb.endBeat < beatIndex
              ? lb.endBeat
              : lb.endBeat > beatIndex
                ? lb.endBeat - 1
                : lb.startBeat < beatIndex
                  ? lb.endBeat - 1
                  : -1;
          if (newStart < 0 || newEnd < 0 || newStart > newEnd) return null;
          const newOwnBeatTypes: Record<number, BeatType> = {};
          for (const [k, v] of Object.entries(lb.ownBeatTypes ?? {})) {
            const ki = Number(k);
            if (ki !== beatIndex) newOwnBeatTypes[shiftBeat(ki)] = v as BeatType;
          }
          const newOwnSubdivisions: Record<string, BeatType[]> = {};
          for (const [k, v] of Object.entries(lb.ownSubdivisions ?? {})) {
            const ki = Number(k);
            if (ki !== beatIndex)
              newOwnSubdivisions[String(shiftBeat(ki))] = v as BeatType[];
          }
          return {
            ...lb,
            startBeat: newStart,
            endBeat: newEnd,
            ownBeatTypes: newOwnBeatTypes,
            ownSubdivisions: newOwnSubdivisions,
          };
        })
        .filter((b): b is NonNullable<typeof b> => b !== null);

      // beatSubdivisions/barRepeats/loopBlocks와 마찬가지로 노트 샘플 관련
      // 맵들도 같이 재인덱싱해야 한다. 이걸 안 하면 삭제된 바에 붙어있던
      // 샘플이 그대로 남아, 인덱스가 한 칸씩 당겨진 다른 바에 잘못
      // 붙어버린다 (2026-08-24 실기기에서 확인 — 샘플 바 삭제 후 무음이
      // 계속되고, 재시작해도 유지되는 원인이었다). noteSampleSoundsRef의
      // 캐시된 플레이어도 preloadNoteSampleSounds가 새 맵 기준으로 정리한다.
      const newNoteSamples = reindexSampleMapAfterBarDelete(p.noteSamplesRef.current, beatIndex);
      const newNoteSampleNames = reindexSampleMapAfterBarDelete(p.noteSampleNamesRef.current, beatIndex);
      const newNoteSampleSources = reindexSampleMapAfterBarDelete(p.noteSampleSourcesRef.current, beatIndex);
      const newNoteSampleChannels = reindexSampleMapAfterBarDelete(p.noteSampleChannelsRef.current, beatIndex);
      const newNoteSampleVolumes = reindexSampleMapAfterBarDelete(p.noteSampleVolumesRef.current, beatIndex);
      const newNoteSampleSpeeds = reindexSampleMapAfterBarDelete(p.noteSampleSpeedsRef.current, beatIndex);
      const newNoteSampleMetroChannels = reindexSampleMapAfterBarDelete(p.noteSampleMetroChannelsRef.current, beatIndex);

      p.setNoteSamples(newNoteSamples);
      p.noteSamplesRef.current = newNoteSamples;
      p.setNoteSampleNames(newNoteSampleNames);
      p.noteSampleNamesRef.current = newNoteSampleNames;
      p.setNoteSampleSources(newNoteSampleSources);
      p.noteSampleSourcesRef.current = newNoteSampleSources;
      p.setNoteSampleChannels(newNoteSampleChannels);
      p.noteSampleChannelsRef.current = newNoteSampleChannels;
      p.setNoteSampleVolumes(newNoteSampleVolumes);
      p.noteSampleVolumesRef.current = newNoteSampleVolumes;
      p.setNoteSampleSpeeds(newNoteSampleSpeeds);
      p.noteSampleSpeedsRef.current = newNoteSampleSpeeds;
      p.setNoteSampleMetroChannels(newNoteSampleMetroChannels);
      p.noteSampleMetroChannelsRef.current = newNoteSampleMetroChannels;
      void saveNoteSamples(newNoteSamples);
      void saveNoteSampleNames(newNoteSampleNames);
      void saveNoteSampleSources(newNoteSampleSources);
      void saveNoteSampleChannels(newNoteSampleChannels);
      void saveNoteSampleVolumes(newNoteSampleVolumes);
      void saveNoteSampleSpeeds(newNoteSampleSpeeds);
      void saveNoteSampleMetroChannels(newNoteSampleMetroChannels);
      void p.preloadNoteSampleSounds(newNoteSamples);

      p.setBeatsPerMeasure(newBeats);
      p.setBeatTypes(newTypes);
      p.setBeatSubdivisions(newSubs);
      setBarRepeats(newRepeats);
      setLoopBlocks(newBlocks);
      p.engineRef.current?.setBeatsPerMeasure(newBeats);
      p.engineRef.current?.setBeatTypes(newTypes);
      p.engineRef.current?.setAllBeatSubdivisions(newSubs);
      p.engineRef.current?.setAllBarRepeats(newRepeats);
       syncEngineBarBpmOverrides(
         p.engineRef.current,
         newRepeats,
         p.beatDenominatorRef.current,
       );
      p.engineRef.current?.setLoopBlocks(newBlocks);
      if (barStartBeat !== null) {
        if (barStartBeat === beatIndex) setBarStartBeat(null);
        else if (barStartBeat > beatIndex) setBarStartBeat(barStartBeat - 1);
      }
      barConfigRef.current.beatsPerMeasure = newBeats;
      barConfigRef.current.beatTypes = newTypes;
      barConfigRef.current.beatSubdivisions = newSubs;
      barConfigRef.current.barRepeats = newRepeats;
      barConfigRef.current.loopBlocks = newBlocks;
      barConfigRef.current.noteSamples = { ...newNoteSamples };
      barConfigRef.current.noteSampleNames = { ...newNoteSampleNames };
      barConfigRef.current.noteSampleSources = { ...newNoteSampleSources };
      barConfigRef.current.noteSampleChannels = { ...newNoteSampleChannels };
      barConfigRef.current.noteSampleVolumes = { ...newNoteSampleVolumes };
      barConfigRef.current.noteSampleSpeeds = { ...newNoteSampleSpeeds };
      barConfigRef.current.noteSampleMetroChannels = { ...newNoteSampleMetroChannels };
      if (Platform.OS !== "web")
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    },
    [
      p.beatsPerMeasure,
      p.beatTypes,
      p.beatSubdivisions,
      barRepeats,
      barStartBeat,
      loopBlocks,
    ],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // handleReorderBar
  // ─────────────────────────────────────────────────────────────────────────

  const handleReorderBar = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;

      const reindex = (b: number): number => {
        if (b === fromIndex) return toIndex;
        if (fromIndex < toIndex && b > fromIndex && b <= toIndex) return b - 1;
        if (fromIndex > toIndex && b >= toIndex && b < fromIndex) return b + 1;
        return b;
      };

      const newTypes = [...p.beatTypes];
      const [moved] = newTypes.splice(fromIndex, 1);
      newTypes.splice(toIndex, 0, moved);

      const newSubs: Record<string, BeatType[]> = {};
      for (const [k, v] of Object.entries(p.beatSubdivisions)) {
        newSubs[String(reindex(Number(k)))] = v;
      }

      const newRepeats: Record<number, BarRepeat> = {};
      for (const [k, v] of Object.entries(barRepeats)) {
        newRepeats[reindex(Number(k))] = v as BarRepeat;
      }

      const newBlocks = loopBlocks.map((lb) => {
        const newStart = reindex(lb.startBeat);
        const newEnd = reindex(lb.endBeat);
        const newOwnBeatTypes: Record<number, BeatType> = {};
        for (const [k, v] of Object.entries(lb.ownBeatTypes ?? {})) {
          newOwnBeatTypes[reindex(Number(k))] = v as BeatType;
        }
        const newOwnSubdivisions: Record<string, BeatType[]> = {};
        for (const [k, v] of Object.entries(lb.ownSubdivisions ?? {})) {
          newOwnSubdivisions[String(reindex(Number(k)))] = v as BeatType[];
        }
        return {
          ...lb,
          startBeat: Math.min(newStart, newEnd),
          endBeat: Math.max(newStart, newEnd),
          ownBeatTypes: newOwnBeatTypes,
          ownSubdivisions: newOwnSubdivisions,
        };
      });

      p.setBeatTypes(newTypes);
      p.setBeatSubdivisions(newSubs);
      setBarRepeats(newRepeats);
      setLoopBlocks(newBlocks);
      p.engineRef.current?.setBeatTypes(newTypes);
      p.engineRef.current?.setAllBeatSubdivisions(newSubs);
      p.engineRef.current?.setAllBarRepeats(newRepeats);
       syncEngineBarBpmOverrides(
         p.engineRef.current,
         newRepeats,
         p.beatDenominatorRef.current,
       );
      p.engineRef.current?.setLoopBlocks(newBlocks);

      if (barStartBeat !== null) setBarStartBeat(reindex(barStartBeat));

      barConfigRef.current.beatTypes = newTypes;
      barConfigRef.current.beatSubdivisions = newSubs;
      barConfigRef.current.barRepeats = newRepeats;
      barConfigRef.current.loopBlocks = newBlocks;
    },
    [p.beatTypes, p.beatSubdivisions, barRepeats, loopBlocks, barStartBeat],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // handleBarReset
  // ─────────────────────────────────────────────────────────────────────────

  const handleBarReset = useCallback(() => {
    const engine = p.engineRef.current;
    const beats = barConfigRef.current.beatsPerMeasure || 4;
    const newTypes = defaultBeatTypes(beats);
    p.setBeatTypes(newTypes);
    p.setBeatSubdivisions({});
    // The editor renders this staging pattern while stopped. Keep it aligned
    // with the engine state we are about to reset below.
    p.setSubdivisionPattern(["accent"]);
    setBarRepeats({});
    setLoopBlocks([]);
    setBarStartBeat(null);
    setBarLoopMode("once");
    p.setNoteSamples({});
    p.noteSamplesRef.current = {};
    p.setNoteSampleNames({});
    p.noteSampleNamesRef.current = {};
    p.setNoteSampleSources({});
    p.noteSampleSourcesRef.current = {};
    p.setNoteSampleChannels({});
    p.noteSampleChannelsRef.current = {};
    p.setNoteSampleVolumes({});
    p.noteSampleVolumesRef.current = {};
    p.setNoteSampleSpeeds({});
    p.noteSampleSpeedsRef.current = {};
    p.setNoteSampleMetroChannels({});
    p.noteSampleMetroChannelsRef.current = {};
    for (const [, st] of Object.entries(p.samplePlayStateRef.current)) {
      if (st.endTimer) clearTimeout(st.endTimer);
    }
    p.samplePlayStateRef.current = {};
    for (const player of Object.values(p.noteSampleSoundsRef.current)) {
      try {
        player.pause();
      } catch {}
      try {
        player.release();
      } catch {}
    }
    p.noteSampleSoundsRef.current = {};
    void releaseAllStereoArtifacts();
    saveNoteSamples({});
    saveNoteSampleNames({});
    saveNoteSampleSources({});
    saveNoteSampleChannels({});
    saveNoteSampleVolumes({});
    saveNoteSampleSpeeds({});
    saveNoteSampleMetroChannels({});
    barConfigRef.current = {
      beatsPerMeasure: beats,
      beatTypes: [...newTypes],
      beatSubdivisions: {},
      barRepeats: {},
      loopBlocks: [],
      barClockMode: "stopwatch",
      barTimerDuration: 180,
      noteSamples: {},
      noteSampleNames: {},
      noteSampleSources: {},
      noteSampleChannels: {},
      noteSampleVolumes: {},
      noteSampleSpeeds: {},
      noteSampleMetroChannels: {},
      barLoopMode: "once",
      blockPlayMode: "loop",
      hasBeenConfigured: true,
    };
    if (engine) {
      engine.setBeatTypes([...newTypes]);
      engine.setAllBeatSubdivisions({});
      engine.setAllBarRepeats({});
      engine.clearLoopBlocks();
      engine.setAllBarBpmOverrides({});
    }
  }, []); // stable: only refs + stable setters used

  // ─────────────────────────────────────────────────────────────────────────
  // Return
  // ─────────────────────────────────────────────────────────────────────────

  return {
    barConfigRef,
    barBpm,
    setBarBpm,
    barBpmRef,
    barRepeats,
    setBarRepeats,
    loopBlocks,
    setLoopBlocks,
    barStartBeat,
    setBarStartBeat,
    barLoopMode,
    setBarLoopMode,
    blockPlayMode,
    setBlockPlayMode,
    barStartBeatRef,
    barLoopModeRef,
    blockPlayModeRef,
    handleBarModeChange,
    showDialProfile,
    handleBarBpmChange,
    handleBarRepeatChange,
    handleBarMeterChange,
    handleLoopBlocksChange,
    handleBarReset,
    handleBarQuickSave,
    handleAddBar,
    copyBarToClipboard,
    pasteBarFromClipboard,
    handleDeleteBar,
    handleCopyBar,
    handleInsertBarAfter,
    handleReorderBar,
  };
}
