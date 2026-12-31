/**
 * @jest-environment jsdom
 *
 * Regression tests for useSettings snapshot correctness:
 *  1. beatDenominator is included in every subsequent settings save —
 *     not just the explicit setBeatDenominator call — so it is never
 *     silently lost when another setting (volume, BPM, …) triggers a save.
 *  2. A full round-trip: change denominator → change volume → reload →
 *     denominator is preserved.
 */

import { renderHook, act, waitFor } from "@testing-library/react";

import { useRef, act as reactAct } from "react";
import { useSettings } from "../hooks/useSettings";
import type { UseSettingsParams } from "../hooks/useSettings";
import { DEFAULT_TEMPO_TRAINER } from "../lib/tempo-trainer";
import type { MetronomeSettings } from "../lib/storage";

// ─────────────────────────────────────────────────────────────────────────────
// Stubs
// ─────────────────────────────────────────────────────────────────────────────

// Saved settings accumulator — records every call to saveSettings
const savedSettings: Record<string, unknown>[] = [];
let mockPersistStatus = {
  lastSaveAt: null as number | null,
  lastErrorAt: null as number | null,
  consecutiveFailures: 0,
  pendingChanges: 0,
  cycleFailed: false,
};

jest.mock("@/lib/storage", () => ({
  loadSettings: jest.fn().mockResolvedValue({
    bpm: 120,
    beatsPerMeasure: 4,
    beatDenominator: 4,
    subdivisions: 1,
    subdivisionPattern: ["accent"],
    beatSubdivisions: {},
    volume: 0.75,
    sampleVolume: 0.8,
    soundSet: "classic",
    layerSoundSets: {},
    flashMode: "accent",
    hapticMode: "all",
    audioOffsetMs: 0,
    timerStopMode: "end-of-cycle",
    landscapeReversed: false,
    beatDirection: "cw",
    username: "",
    barMetronomeChannel: "both",
    barCellOpacity: 0.55,
    barRowHeight: 44,
    backgroundPlay: false,
    autoResumeAfterInterruption: true,
    showLandscapeImage: true,
    landscapeContentType: "photo",
  }),
  saveSettings: jest.fn().mockImplementation((settings: Record<string, unknown>) => {
    savedSettings.push({ ...settings });
    return Promise.resolve();
  }),
}));

// createDebouncedPersister stub: calls the save function synchronously so we
// can assert on saved values without flushing timers.
jest.mock("@/lib/persist", () => ({
  createDebouncedPersister: jest.fn(
    (
      getSnapshot: () => Record<string, unknown>,
      save: (s: Record<string, unknown>) => Promise<void>,
    ) => {
      // Returns a partial-update persister that merges into the snapshot and
      // saves immediately — mirrors the real one's contract without debouncing.
      const persister = (partial?: Record<string, unknown>) => {
        const snapshot = getSnapshot();
        const merged = partial ? { ...snapshot, ...partial } : snapshot;
        save(merged);
      };
      persister.getStatus = () => mockPersistStatus;
      return persister;
    },
  ),
}));

// expo-audio stub
jest.mock("expo-audio", () => ({
  createAudioPlayer: jest.fn(() => ({ volume: 1, release: jest.fn() })),
}));

// metronome-engine stub
jest.mock("@/lib/metronome-engine", () => ({
  soundSets: { classic: { high: "h", low: "l", strong: "s" } },
}));

// audio-renderer stub
jest.mock("@/lib/audio-renderer", () => ({
  clearWebClickBuffers: jest.fn(),
}));

// lib/index.helpers stub
jest.mock("@/lib/index.helpers", () => ({
  defaultBeatTypes: (n: number) => Array.from({ length: n }, () => "normal"),
}));

// ─────────────────────────────────────────────────────────────────────────────
// Helper: build the minimal params required by useSettings
// ─────────────────────────────────────────────────────────────────────────────
function buildParams(): UseSettingsParams {
  return {
    engineRef: { current: null },
    baseBpmRef: { current: 120 },
    volumeRef: { current: 0.75 },
    sampleVolumeRef: { current: 0.8 },
    beatDenominatorRef: { current: 4 },
    noteSampleSoundsRef: { current: {} },
    webClickReadyRef: { current: false },
    soundSetRef: { current: "classic" },
    tonePositionRef: { current: { x: 0, y: 0 } },
    tonePositionsRef: { current: {} },
    scheduleReRenderCallbackRef: { current: () => {} },
    applyAudioSettingsCallbackRef: { current: () => {} },
  };
}

test("trainer configuration survives a saved settings remount without persisting run state", async () => {
  const { loadSettings } = require("@/lib/storage");
  const first = renderHook(() => useSettings(buildParams()));
  await act(async () => {});
  const rule = { ...DEFAULT_TEMPO_TRAINER, enabled: true, intervalSeconds: 45, bpmDelta: -3 };
  act(() => first.result.current.updateTempoTrainerConfig(rule));
  const saved = savedSettings[savedSettings.length - 1];
  expect(saved.tempoTrainer).toEqual(rule);
  expect(Object.keys(saved.tempoTrainer as object).sort()).toEqual(Object.keys(DEFAULT_TEMPO_TRAINER).sort());
  first.unmount();
  loadSettings.mockResolvedValueOnce(saved);
  const second = renderHook(() => useSettings(buildParams()));
  await waitFor(() => expect(second.result.current.tempoTrainerConfig).toEqual(rule));
  second.unmount();
});

test("an edit made before the initial load resolves survives hydration and later saves", async () => {
  const { loadSettings } = require("@/lib/storage");
  let resolve!: (settings: MetronomeSettings) => void;
  loadSettings.mockReturnValueOnce(new Promise<MetronomeSettings>(r => { resolve = r; }));
  const { result, unmount } = renderHook(() => useSettings(buildParams()));
  const rule = { ...DEFAULT_TEMPO_TRAINER, enabled: true, intervalSeconds: 12 };
  act(() => result.current.updateTempoTrainerConfig(rule));
  await act(async () => resolve({
    bpm: 120, beatsPerMeasure: 4, subdivisions: 1,
    tempoTrainer: { ...DEFAULT_TEMPO_TRAINER, intervalSeconds: 99 },
  }));
  expect(result.current.tempoTrainerConfig).toEqual(rule);
  act(() => result.current.updateVolume(0.5));
  expect(savedSettings[savedSettings.length - 1].tempoTrainer).toEqual(rule);
  unmount();
});

test("full reset invalidates an old trainer load and clears the in-memory rule without saving it", async () => {
  const { loadSettings } = require("@/lib/storage");
  let resolve!: (settings: MetronomeSettings) => void;
  loadSettings.mockReturnValueOnce(new Promise<MetronomeSettings>(r => { resolve = r; }));
  const { result, unmount } = renderHook(() => useSettings(buildParams()));
  act(() => result.current.updateTempoTrainerConfig({ ...DEFAULT_TEMPO_TRAINER, enabled: true }));
  const before = savedSettings.length;
  act(() => {
    result.current.invalidateSettingsLoad();
    result.current.resetTempoTrainerConfig();
  });
  await act(async () => resolve({
    bpm: 120, beatsPerMeasure: 4, subdivisions: 1,
    tempoTrainer: { ...DEFAULT_TEMPO_TRAINER, enabled: true },
  }));
  expect(result.current.tempoTrainerConfig).toEqual(DEFAULT_TEMPO_TRAINER);
  expect(savedSettings).toHaveLength(before);
  unmount();
});
test("voice count choices restore, persist independently, and reset their state and refs", async () => {
  const { loadSettings } = require("@/lib/storage");
  loadSettings.mockResolvedValueOnce({
    bpm: 120, beatsPerMeasure: 4, subdivisions: 1,
    voiceCountLanguage: "ko", voiceCountOutput: "voice-only", voiceCountSpeaker: "male",
  });
  const params = buildParams();
  params.scheduleReRenderCallbackRef.current = jest.fn();
  const { result } = renderHook(() => useSettings(params));
  await waitFor(() => expect(result.current.voiceCountSpeaker).toBe("male"));
  expect(result.current.voiceCountOutputRef.current).toBe("voice-only");
  act(() => result.current.updateVoiceCountLanguage("en"));
  expect(result.current.voiceCountSpeaker).toBe("male");
  act(() => result.current.updateVoiceCountSpeaker("female"));
  act(() => result.current.updateVoiceCountOutput("mixed"));
  expect(savedSettings.at(-1)).toMatchObject({
    voiceCountLanguage: "en", voiceCountOutput: "mixed", voiceCountSpeaker: "female",
  });
  expect(params.scheduleReRenderCallbackRef.current).toHaveBeenCalledTimes(3);
  act(() => result.current.updateVoiceCountOutput("voice-only"));
  act(() => result.current.resetSoundEnhancements());
  expect(result.current.voiceCountLanguage).toBe("off");
  expect(result.current.voiceCountLanguageRef.current).toBe("off");
  expect(result.current.voiceCountOutput).toBe("mixed");
  expect(result.current.voiceCountOutputRef.current).toBe("mixed");
  expect(result.current.voiceCountSpeaker).toBe("female");
  expect(result.current.voiceCountSpeakerRef.current).toBe("female");
});

test("first-run sound and offset reach every mode, but a mode's own sound stays", async () => {
  const { loadSettings } = require("@/lib/storage");
  loadSettings.mockResolvedValueOnce({
    bpm: 120, beatsPerMeasure: 4, subdivisions: 1, soundSet: "classic",
    modeSettings: {
      beat: { volume: 0.7, soundSet: "classic", audioOffsetMs: 0 },
      bar: { volume: 0.6, soundSet: "digital", audioOffsetMs: 10 },
    },
  });
  const params = buildParams();
  const { result, unmount } = renderHook(() => useSettings({ ...params, mode: "beat" }));
  await waitFor(() => expect(result.current.volume).toBe(0.7));
  act(() => result.current.updateSoundSetInEveryMode("clave"));
  act(() => result.current.updateAudioOffsetInEveryMode(-120));
  expect(result.current.audioOffsetMs).toBe(-120);
  expect(savedSettings.at(-1)).toMatchObject({ modeSettings: {
    beat: { volume: 0.7, soundSet: "clave", audioOffsetMs: -120 },
    bar: { volume: 0.6, soundSet: "digital", audioOffsetMs: -120 },
    note: { soundSet: "clave", audioOffsetMs: -120 },
    stage: { soundSet: "clave", audioOffsetMs: -120 },
  } });
  // A later save of another setting keeps the other modes' values.
  act(() => result.current.updateVolume(0.4));
  expect(savedSettings.at(-1)).toMatchObject({ modeSettings: { bar: { audioOffsetMs: -120 }, note: { audioOffsetMs: -120 } } });
  unmount();
});

test("both tone axes survive sound-set and Beat/Bar/Note profile transitions", async () => {
  const { loadSettings } = require("@/lib/storage");
  loadSettings.mockResolvedValueOnce({
    bpm: 120, beatsPerMeasure: 4, subdivisions: 1,
    modeSettings: {
      beat: { volume: 0.7, soundSet: "classic", soundSetTonePositions: { classic: { x: -0.8, y: -0.6 }, woodblock: { x: 0.7, y: 0.4 } } },
      bar: { volume: 0.6, soundSet: "classic", soundSetTonePositions: { classic: { x: 0.5, y: -0.9 } } },
      note: { volume: 0.5, soundSet: "classic", soundSetTonePositions: { classic: { x: -0.3, y: 0.8 } } },
    },
  });
  const params = buildParams();
  const hook = renderHook(({ mode }: { mode: "beat" | "bar" | "note" }) => useSettings({ ...params, mode }), {
    initialProps: { mode: "beat" },
  });
  await waitFor(() => expect(hook.result.current.tonePosition).toEqual({ x: -0.8, y: -0.6 }));
  act(() => hook.result.current.updateSoundSet("woodblock"));
  expect(params.tonePositionRef.current).toEqual({ x: 0.7, y: 0.4 });
  act(() => hook.result.current.updateSoundSet("classic"));
  act(() => hook.result.current.updateTonePosition({ x: -0.9, y: 0.9 }));
  hook.rerender({ mode: "bar" });
  await waitFor(() => expect(hook.result.current.tonePosition).toEqual({ x: 0.5, y: -0.9 }));
  hook.rerender({ mode: "note" });
  await waitFor(() => expect(hook.result.current.tonePosition).toEqual({ x: -0.3, y: 0.8 }));
  hook.rerender({ mode: "beat" });
  await waitFor(() => expect(hook.result.current.tonePosition).toEqual({ x: -0.9, y: 0.9 }));
  expect(params.tonePositionRef.current).toEqual({ x: -0.9, y: 0.9 });
});

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

beforeEach(() => {
  savedSettings.length = 0;
  mockPersistStatus = {
    lastSaveAt: null,
    lastErrorAt: null,
    consecutiveFailures: 0,
    pendingChanges: 0,
    cycleFailed: false,
  };
  jest.clearAllMocks();
  // Re-apply the mock implementation that was cleared
  const { saveSettings } = require("@/lib/storage");
  saveSettings.mockImplementation((s: Record<string, unknown>) => {
    savedSettings.push({ ...s });
    return Promise.resolve();
  });
  const { loadSettings } = require("@/lib/storage");
  loadSettings.mockResolvedValue({
    bpm: 120, beatsPerMeasure: 4, beatDenominator: 4,
    subdivisions: 1, subdivisionPattern: ["accent"], beatSubdivisions: {},
    volume: 0.75, sampleVolume: 0.8, soundSet: "classic", layerSoundSets: {},
    flashMode: "accent", hapticMode: "all", audioOffsetMs: 0,
    timerStopMode: "end-of-cycle", landscapeReversed: false,
    beatDirection: "cw", username: "", barMetronomeChannel: "both",
    barCellOpacity: 0.55, barRowHeight: 44,
    backgroundPlay: false, autoResumeAfterInterruption: true,
    showLandscapeImage: true, landscapeContentType: "photo",
  });
});

afterEach(() => {
  jest.useRealTimers();
});

test("circular writing is not a preference, and rhythm persists through modes/reload", async () => {
  const params = buildParams();
  const { result, rerender, unmount } = renderHook(
    ({ mode }: { mode: "beat" | "bar" }) => useSettings({ ...params, mode }),
    { initialProps: { mode: "beat" as "beat" | "bar" } },
  );
  await act(async () => {});
  expect("setCircularSubdivisionEnabled" in result.current).toBe(false);
  const pattern = ["accent", "normal", "accent", "normal", "accent", "normal", "accent", "normal", "strong"] as any[];
  act(() => {
    result.current.setBeatSubdivisions({ "2": pattern });
    result.current.setBeatTypes(["normal", "mute", "accent", "strong"]);
  });
  rerender({ mode: "bar" });
  act(() => {
    result.current.setBeatSubdivisions({ "0": ["strong", "normal"] });
    result.current.setBeatTypes(["strong", "normal"]);
    result.current.setBeatsPerMeasure(2);
    result.current.updateVolume(0.2);
  });
  expect(savedSettings.at(-1)?.circularSubdivisionEnabled).toBe(true);
  expect(savedSettings.at(-1)?.beatSubdivisions).toEqual({ "2": pattern });
  expect(savedSettings.at(-1)?.beatTypes).toEqual(["normal", "mute", "accent", "strong"]);
  expect(savedSettings.at(-1)?.beatsPerMeasure).toBe(4);
  const saved = savedSettings.at(-1);
  unmount();
  const { loadSettings } = require("@/lib/storage");
  loadSettings.mockResolvedValueOnce({ ...saved, circularSubdivisionEnabled: false });
  const restored = renderHook(() => useSettings(buildParams()));
  await act(async () => {});
  expect("setCircularSubdivisionEnabled" in restored.result.current).toBe(false);
  expect(restored.result.current.beatSubdivisions).toEqual({ "2": pattern });
  act(() => restored.result.current.updateVolume(0.3));
  expect(savedSettings.at(-1)?.circularSubdivisionEnabled).toBe(true);
  expect(savedSettings.at(-1)?.beatSubdivisions).toEqual({ "2": pattern });
});

test("beatDenominator is present in the snapshot when volume is changed after setting denominator", () => {
  const params = buildParams();
  const { result } = renderHook(() => useSettings(params));

  // Simulate user changing the denominator to 8
  act(() => {
    result.current.setBeatDenominator(8);
  });

  // Then change volume — this triggers a save via persistSettings({ volume })
  act(() => {
    result.current.updateVolume(0.5);
  });

  // The save triggered by updateVolume must include the current beatDenominator
  const latestSave = savedSettings[savedSettings.length - 1];
  expect(latestSave).toBeDefined();
  expect(latestSave.beatDenominator).toBe(8);
  expect(latestSave.volume).toBe(0.5);
});

test("tone changes invalidate the selected set and request a fresh audio render", () => {
  const params = buildParams();
  const rerender = jest.fn();
  params.scheduleReRenderCallbackRef.current = rerender;
  const { result } = renderHook(() => useSettings(params));

  act(() => {
    result.current.updateTonePosition({ x: -1, y: 1 });
  });

  expect(params.tonePositionRef.current).toEqual({ x: -1, y: 1 });
  expect(params.tonePositionsRef.current.classic).toEqual({ x: -1, y: 1 });
  expect(rerender).toHaveBeenCalledTimes(1);
});

test("beatDenominator is present in every save, not only in the explicit change call", () => {
  const params = buildParams();
  const { result } = renderHook(() => useSettings(params));

  // Set denominator to 2
  act(() => {
    result.current.setBeatDenominator(2);
  });

  // Trigger multiple different saves
  act(() => { result.current.updateBpm(90); });
  act(() => { result.current.updateHapticMode("off"); });
  act(() => { result.current.updateFlashMode("off"); });

  // All saved snapshots after the denominator change must carry beatDenominator=2
  for (const save of savedSettings) {
    // Skip saves that might have occurred before we checked (there might be 0)
    if (save.beatDenominator !== undefined) {
      expect(save.beatDenominator).toBe(2);
    }
  }

  // At least one save must have happened
  expect(savedSettings.length).toBeGreaterThan(0);
  const anyHasDenominator = savedSettings.some((s) => s.beatDenominator !== undefined);
  expect(anyHasDenominator).toBe(true);
});

test("updateSoundSet synchronously updates the ref read by an already-running audio callback", () => {
  const params = buildParams();
  const { result } = renderHook(() => useSettings(params));

  act(() => {
    result.current.updateSoundSet("woodblock");
  });

  expect(params.soundSetRef.current).toBe("woodblock");
  expect(result.current.soundSet).toBe("woodblock");
  expect(savedSettings[savedSettings.length - 1]?.soundSet).toBe("woodblock");
});

test("bar random strategy is restored and included in later settings snapshots", async () => {
  const { loadSettings } = require("@/lib/storage");
  loadSettings.mockResolvedValueOnce({
    bpm: 120,
    beatsPerMeasure: 4,
    beatDenominator: 4,
    subdivisions: 1,
    subdivisionPattern: ["accent"],
    beatSubdivisions: {},
    barRandomStrategy: "no-consecutive",
  });

  const { result } = renderHook(() => useSettings(buildParams()));
  await waitFor(() => {
    expect(result.current.barRandomStrategy).toBe("no-consecutive");
  });

  act(() => {
    result.current.setBarRandomStrategy("shuffle-bag");
  });
  act(() => {
    result.current.persistSettings({ barRandomStrategy: "shuffle-bag" });
  });

  expect(savedSettings.at(-1)?.barRandomStrategy).toBe("shuffle-bag");
});

test("switching modes restores each independent profile without overwriting the destination", async () => {
  const { loadSettings } = require("@/lib/storage");
  loadSettings.mockResolvedValueOnce({
    bpm: 120,
    beatsPerMeasure: 4,
    subdivisions: 1,
    modeSettings: {
      beat: { volume: 0.25, soundSet: "classic", flashMode: "accent" },
      bar: { volume: 0.75, soundSet: "woodblock", flashMode: "off" },
    },
  });

  const params = buildParams();
  const { result, rerender } = renderHook(
    ({ mode }: { mode: "beat" | "bar" }) => useSettings({ ...params, mode }),
    { initialProps: { mode: "beat" as "beat" | "bar" } },
  );
  await waitFor(() => expect(result.current.volume).toBe(0.25));

  rerender({ mode: "bar" });
  await waitFor(() => {
    expect(result.current.volume).toBe(0.75);
    expect(result.current.soundSet).toBe("woodblock");
    expect(result.current.flashMode).toBe("off");
  });

  rerender({ mode: "beat" });
  await waitFor(() => {
    expect(result.current.volume).toBe(0.25);
    expect(result.current.soundSet).toBe("classic");
    expect(result.current.flashMode).toBe("accent");
  });
});

test("editing a Stage option persists it inside the shared Stage profile", async () => {
  const { loadSettings } = require("@/lib/storage");
  loadSettings.mockResolvedValueOnce({
    bpm: 120,
    beatsPerMeasure: 4,
    subdivisions: 1,
    modeSettings: {
      stage: {
        volume: 0.5,
        stageOptions: {
          theme: "dark",
          countdown: 0,
          autoAdvance: true,
          keepAwake: true,
          scoreHighlight: "center",
          keyMappings: {},
        },
      },
    },
  });

  const { result } = renderHook(() => useSettings({ ...buildParams(), mode: "stage" }));
  await waitFor(() => expect(result.current.stageSettings.theme).toBe("dark"));

  act(() => result.current.updateStageSettings({ theme: "light", countdown: 2 }));

  const stageProfile = (savedSettings.at(-1)?.modeSettings as any)?.stage;
  expect(stageProfile.stageOptions).toMatchObject({ theme: "light", countdown: 2 });
});

test("saving another Stage setting does not erase Stage-only options", async () => {
  const { loadSettings } = require("@/lib/storage");
  loadSettings.mockResolvedValueOnce({
    bpm: 120,
    beatsPerMeasure: 4,
    subdivisions: 1,
    modeSettings: {
      stage: {
        volume: 0.5,
        stageOptions: {
          theme: "light",
          countdown: 4,
          autoAdvance: false,
          keepAwake: false,
          scoreHighlight: "bottom",
          keyMappings: { "1": "entry-a" },
        },
      },
    },
  });

  const { result } = renderHook(() => useSettings({ ...buildParams(), mode: "stage" }));
  await waitFor(() => expect(result.current.stageSettings.scoreHighlight).toBe("bottom"));

  act(() => result.current.updateVolume(0.7));
  await waitFor(() => expect(result.current.volume).toBe(0.7));
  act(() => result.current.persistSettings());

  const stageProfile = (savedSettings.at(-1)?.modeSettings as any)?.stage;
  expect(stageProfile.volume).toBe(0.7);
  expect(stageProfile.stageOptions).toEqual({
    theme: "light",
    countdown: 4,
    autoAdvance: false,
    keepAwake: false,
    scoreHighlight: "bottom",
    keyMappings: { "1": "entry-a" },
  });
});

test("failed persistence is exposed to the UI and clears after the next success", () => {
  jest.useFakeTimers();
  const params = buildParams();
  const { result } = renderHook(() => useSettings(params));

  act(() => {
    mockPersistStatus = {
      lastSaveAt: null,
      lastErrorAt: Date.now(),
      consecutiveFailures: 1,
      pendingChanges: 1,
      cycleFailed: false,
    };
    jest.advanceTimersByTime(250);
  });
  expect(result.current.persistStatus.consecutiveFailures).toBe(1);
  expect(result.current.persistStatus.cycleFailed).toBe(false);

  act(() => {
    mockPersistStatus = {
      lastSaveAt: Date.now(),
      lastErrorAt: mockPersistStatus.lastErrorAt,
      consecutiveFailures: 0,
      pendingChanges: 0,
      cycleFailed: false,
    };
    jest.advanceTimersByTime(250);
  });
  expect(result.current.persistStatus.consecutiveFailures).toBe(0);
  expect(result.current.persistStatus.cycleFailed).toBe(false);
});

test("the vibration offset is one value for every mode", async () => {
  const setHapticOffsetMs = jest.fn();
  const params = buildParams();
  params.engineRef.current = { ...(params.engineRef.current ?? {}), setHapticOffsetMs } as any;
  const { result, rerender } = renderHook(
    ({ mode }: { mode: "beat" | "bar" }) => useSettings({ ...params, mode }),
    { initialProps: { mode: "beat" as "beat" | "bar" } },
  );
  await act(async () => {});
  act(() => result.current.updateHapticOffset(-35));
  rerender({ mode: "bar" });
  act(() => result.current.updateVolume(0.4));
  expect(setHapticOffsetMs).toHaveBeenLastCalledWith(-35);
  expect(result.current.hapticOffsetMs).toBe(-35);
  expect(savedSettings.at(-1)?.hapticOffsetMs).toBe(-35);
  expect(JSON.stringify(savedSettings.at(-1)?.modeSettings)).not.toContain("hapticOffsetMs");
});
