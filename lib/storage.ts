import { enqueueSettingsStorageOperation } from "./profile-identity";
import AsyncStorage from "@/lib/profile-storage";
import { DEFAULT_TEMPO_TRAINER, normalizeTempoTrainer, type TempoTrainerConfig } from "./tempo-trainer";
import {
  DEFAULT_PRACTICE_CAMERA_SETTINGS,
  type PracticeCameraSettings,
} from "./practice-camera-types";
import { sanitizePracticeCameraSettings } from "./practice-camera-state";
import * as Crypto from "expo-crypto";
import type { BeatType } from "./metronome-engine";
import { clampHapticOffsetMs } from "./metronome-engine-pure";
import { DEFAULT_THEME_COLOR, type ThemeColor } from "@/constants/colors";
import type { SampleChannel } from "./stereo-channel";
import type { BarRandomStrategy } from "./bar-random-session";
import { normalizeSampleChannel } from "./stereo-channel";
import { notifyStorageError } from "./storage-notifier";
import { logger } from "./logger";
import { sanitizeTonePosition, type TonePosition } from "./metronome-tone-dsp";
import { clampMetronomeVolume, MAX_METRONOME_VOLUME } from "./metronome-volume";
import { sanitizeSoundSetOverlays, type SoundSetOverlays } from "./sound-overlays";
import { sanitizeVoiceCountLanguage, sanitizeVoiceCountOutput, sanitizeVoiceCountSpeaker, type VoiceCountLanguage, type VoiceCountOutput, type VoiceCountSpeaker } from "./voice-count";
import {
  collectUnusedNoteTtsFiles,
  retainPendingNoteTtsReferences,
  withNoteTtsStorageLock,
} from "./note-tts-storage";

const SETTINGS_KEY = "metronome_settings";
const PRACTICE_BOOK_KEY = "practice_book";
const practiceBookListeners = new Set<(entries: PracticeEntry[]) => void>();
const FADE_OUT_KEY = "metronome_fade_out";
export const LEGACY_STAGE_SETTINGS_KEY = "stage_settings_v1";

export interface FadeOutSettings {
  enabled: boolean;
  audibleN: number;
  mutedM: number;
  audibleK: number;
}

const DEFAULT_FADE_OUT: FadeOutSettings = {
  enabled: false,
  audibleN: 8,
  mutedM: 4,
  audibleK: 4,
};

export function clampFadeOutMeasures(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.max(1, Math.min(64, Math.floor(v)));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export async function loadFadeOutSettings(): Promise<FadeOutSettings> {
  try {
    const data = await AsyncStorage.getItem(FADE_OUT_KEY);
    if (data) {
      const parsed: unknown = JSON.parse(data);
      if (!isPlainObject(parsed)) return DEFAULT_FADE_OUT;
      return {
        enabled: !!parsed.enabled,
        audibleN: clampFadeOutMeasures(
          typeof parsed.audibleN === "number" ? parsed.audibleN : DEFAULT_FADE_OUT.audibleN,
        ),
        mutedM: clampFadeOutMeasures(
          typeof parsed.mutedM === "number" ? parsed.mutedM : DEFAULT_FADE_OUT.mutedM,
        ),
        audibleK: clampFadeOutMeasures(
          typeof parsed.audibleK === "number" ? parsed.audibleK : DEFAULT_FADE_OUT.audibleK,
        ),
      };
    }
  } catch (e) {
    notifyStorageError({ key: FADE_OUT_KEY, operation: "load", error: e });
  }
  return DEFAULT_FADE_OUT;
}

export async function saveFadeOutSettings(s: FadeOutSettings): Promise<void> {
  try {
    const safe: FadeOutSettings = {
      enabled: !!s.enabled,
      audibleN: clampFadeOutMeasures(s.audibleN),
      mutedM: clampFadeOutMeasures(s.mutedM),
      audibleK: clampFadeOutMeasures(s.audibleK),
    };
    await AsyncStorage.setItem(FADE_OUT_KEY, JSON.stringify(safe));
  } catch (e) {
    notifyStorageError({ key: FADE_OUT_KEY, operation: "save", error: e });
  }
}

export type FlashMode = "all" | "accent" | "both" | "off";
export type HapticMode = "all" | "accent" | "off";
export type BuiltinSoundSet = "classic" | "woodblock" | "cowbell" | "digital" | "jamblock" | "sine" | "blip" | "clave" | "cajon" | "marimba" | "stick" | "tempo"
  | "clearClick" | "brightTick" | "sparkTap" | "crispSnap" | "roundTap" | "resonantTap" | "deepKnock" | "drySnap"
  | "kick" | "snare" | "clap" | "openhat" | "tom" | "crash" | "rimshot" | "triangle" | "hihat";
export type SoundSet = BuiltinSoundSet | "custom1" | "custom2" | "custom3";
export type MetronomeMode = "beat" | "bar" | "note" | "stage";

export type TutorialMode = "beat" | "bar" | "note" | "practice";
export type TutorialStatus = "new" | "in_progress" | "completed" | "skipped";

export interface TutorialModeState {
  contentVersion: number;
  status: TutorialStatus;
  completedSteps: string[];
}

export type TutorialState = Record<TutorialMode, TutorialModeState>;

export const TUTORIAL_CONTENT_VERSION = 2;
export const DEFAULT_TUTORIAL_STATE: TutorialState = {
  beat: { contentVersion: 0, status: "new", completedSteps: [] },
  bar: { contentVersion: 0, status: "new", completedSteps: [] },
  note: { contentVersion: 0, status: "new", completedSteps: [] },
  practice: { contentVersion: 0, status: "new", completedSteps: [] },
};

const TUTORIAL_STATE_KEY = "metronome_tutorial_state_v1";
const TUTORIAL_MODES: TutorialMode[] = ["beat", "bar", "note", "practice"];

function sanitizeTutorialModeState(value: unknown): TutorialModeState {
  if (!isPlainObject(value)) return { ...DEFAULT_TUTORIAL_STATE.beat };
  const status: TutorialStatus =
    value.status === "in_progress" || value.status === "completed" || value.status === "skipped"
      ? value.status
      : "new";
  const completedSteps = Array.isArray(value.completedSteps)
    ? value.completedSteps.filter((step): step is string => typeof step === "string").slice(0, 32)
    : [];
  return {
    contentVersion: typeof value.contentVersion === "number" && Number.isFinite(value.contentVersion)
      ? Math.max(0, Math.floor(value.contentVersion))
      : 0,
    status,
    completedSteps: [...new Set(completedSteps)],
  };
}

function cloneTutorialState(state: TutorialState): TutorialState {
  return Object.fromEntries(
    TUTORIAL_MODES.map((mode) => [mode, {
      contentVersion: state[mode].contentVersion,
      status: state[mode].status,
      completedSteps: [...state[mode].completedSteps],
    }]),
  ) as TutorialState;
}

export async function loadTutorialState(): Promise<TutorialState> {
  try {
    const raw = await AsyncStorage.getItem(TUTORIAL_STATE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        const state = cloneTutorialState(DEFAULT_TUTORIAL_STATE);
        for (const mode of TUTORIAL_MODES) {
          state[mode] = sanitizeTutorialModeState(parsed[mode]);
        }
        return state;
      }
    }
  } catch (e) {
    notifyStorageError({ key: TUTORIAL_STATE_KEY, operation: "load", error: e });
  }
  return cloneTutorialState(DEFAULT_TUTORIAL_STATE);
}

export async function saveTutorialState(state: TutorialState): Promise<void> {
  try {
    await AsyncStorage.setItem(TUTORIAL_STATE_KEY, JSON.stringify(cloneTutorialState(state)));
  } catch (e) {
    notifyStorageError({ key: TUTORIAL_STATE_KEY, operation: "save", error: e });
    throw e;
  }
}

export async function updateTutorialMode(
  mode: TutorialMode,
  patch: Partial<TutorialModeState>,
): Promise<TutorialState> {
  const state = await loadTutorialState();
  state[mode] = sanitizeTutorialModeState({ ...state[mode], ...patch });
  await saveTutorialState(state);
  return state;
}

export async function resetTutorialState(mode?: TutorialMode): Promise<TutorialState> {
  const state = await loadTutorialState();
  if (mode) state[mode] = { ...DEFAULT_TUTORIAL_STATE[mode], completedSteps: [] };
  else {
    for (const entry of TUTORIAL_MODES) {
      state[entry] = { ...DEFAULT_TUTORIAL_STATE[entry], completedSteps: [] };
    }
  }
  await saveTutorialState(state);
  return state;
}

export type SoundRole = "strong" | "high" | "low";

export interface CustomSoundSample {
  type: "builtin" | "custom";
  sourceSet?: BuiltinSoundSet;
  sourceRole?: SoundRole;
  sampleUri?: string;
  sampleName?: string;
  duration: number;
}

export interface CustomSoundSetConfig {
  name: string;
  strong: CustomSoundSample;
  accent: CustomSoundSample;
  normal: CustomSoundSample;
}

const CUSTOM_SOUND_SETS_KEY = "metronome_custom_sound_sets";

function isSafeCustomSoundUri(uri: string): boolean {
  const raw = uri.split("#")[0];
  return (
    raw.startsWith("file://") ||
    raw.startsWith("asset://") ||
    raw.startsWith("blob:") ||
    raw.startsWith("data:")
  );
}

function sanitizeCustomSoundSample(sample: unknown): CustomSoundSample | null {
  if (typeof sample !== "object" || sample === null || Array.isArray(sample)) return null;
  const s = sample as Record<string, unknown>;
  const type = s.type === "builtin" || s.type === "custom" ? s.type : "builtin";
  const out: CustomSoundSample = {
    type,
    duration: typeof s.duration === "number" && isFinite(s.duration) ? s.duration : 0,
  };
  if (typeof s.sourceSet === "string") out.sourceSet = s.sourceSet as BuiltinSoundSet;
  if (typeof s.sourceRole === "string") out.sourceRole = s.sourceRole as SoundRole;
  if (typeof s.sampleUri === "string") {
    if (isSafeCustomSoundUri(s.sampleUri)) {
      out.sampleUri = s.sampleUri;
      if (typeof s.sampleName === "string") out.sampleName = s.sampleName;
    } else {
      out.type = "builtin";
    }
  } else if (typeof s.sampleName === "string") {
    out.sampleName = s.sampleName;
  }
  return out;
}

function sanitizeCustomSoundSetConfig(raw: unknown): CustomSoundSetConfig | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const strong = sanitizeCustomSoundSample(r.strong);
  const accent = sanitizeCustomSoundSample(r.accent);
  const normal = sanitizeCustomSoundSample(r.normal);
  if (!strong || !accent || !normal) return null;
  return {
    name: typeof r.name === "string" ? r.name : "",
    strong,
    accent,
    normal,
  };
}

export async function loadCustomSoundSets(): Promise<Record<string, CustomSoundSetConfig>> {
  try {
    const data = await AsyncStorage.getItem(CUSTOM_SOUND_SETS_KEY);
    if (data) {
      const parsed: unknown = JSON.parse(data);
      if (isPlainObject(parsed)) {
        const result: Record<string, CustomSoundSetConfig> = {};
        for (const [key, value] of Object.entries(parsed)) {
          const sanitized = sanitizeCustomSoundSetConfig(value);
          if (sanitized) result[key] = sanitized;
        }
        return result;
      }
    }
  } catch (e) {
    notifyStorageError({ key: CUSTOM_SOUND_SETS_KEY, operation: "load", error: e });
  }
  return {};
}

export async function saveCustomSoundSets(configs: Record<string, CustomSoundSetConfig>): Promise<void> {
  try {
    await AsyncStorage.setItem(CUSTOM_SOUND_SETS_KEY, JSON.stringify(configs));
  } catch (e) {
    notifyStorageError({ key: CUSTOM_SOUND_SETS_KEY, operation: "save", error: e });
  }
}

export const BUILTIN_SOUND_SETS: BuiltinSoundSet[] = ["classic", "woodblock", "cowbell", "digital", "jamblock", "sine", "blip", "clave", "cajon", "marimba", "stick", "tempo", "clearClick", "brightTick", "sparkTap", "crispSnap", "roundTap", "resonantTap", "deepKnock", "drySnap"];
// Keep legacy identifiers valid for saved practices and custom samples.
export const SELECTABLE_SOUND_SETS: BuiltinSoundSet[] = [
  ...BUILTIN_SOUND_SETS.filter((key) => !["marimba", "woodblock", "cowbell", "stick"].includes(key)),
];
export const CUSTOM_SOUND_SET_SLOTS: SoundSet[] = ["custom1", "custom2", "custom3"];

function sanitizeTonePositions(value: unknown): Partial<Record<SoundSet, TonePosition>> {
  if (!isPlainObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => [...BUILTIN_SOUND_SETS, ...CUSTOM_SOUND_SET_SLOTS].includes(key as SoundSet))
      .map(([key, position]) => [key, sanitizeTonePosition(isPlainObject(position) ? position : undefined)]),
  ) as Partial<Record<SoundSet, TonePosition>>;
}

export interface MetronomeSettings {
  tempoTrainer?: TempoTrainerConfig;
  bpm: number;
  beatTypes?: BeatType[];
  /** Legacy compatibility field. Circular writing is now always available. */
  circularSubdivisionEnabled?: boolean;
  beatsPerMeasure: number;
  subdivisions: number;
  subdivisionPattern?: BeatType[];
  beatSubdivisions?: Record<string, BeatType[]>;
  volume?: number;
  sampleVolume?: number;
  backgroundPlay?: boolean;
  playbackNotifications?: boolean;
  soundSet?: SoundSet;
  soundSetTonePositions?: Partial<Record<SoundSet, TonePosition>>;
  soundSetOverlays?: SoundSetOverlays;
  voiceCountLanguage?: VoiceCountLanguage;
  voiceCountOutput?: VoiceCountOutput;
  voiceCountSpeaker?: VoiceCountSpeaker;
  flashMode?: FlashMode;
  hapticMode?: HapticMode;
  audioOffsetMs?: number;
  /** Vibration motors lag per device, so this is shared by every mode. */
  hapticOffsetMs?: number;
  themeColor?: ThemeColor;
  timerStopMode?: "immediate" | "end-of-cycle";
  username?: string;
  primaryInstrumentId?: string;
  profilePhoto?: string | null;
  profileIdentityRevision?: string;
  profileRooms?: import("./practice-room").PracticeRoom[];
  landscapeReversed?: boolean;
  barLandscapeReversed?: boolean;
  showLandscapeImage?: boolean;
  landscapeContentType?: "photo" | "stats";
  beatDirection?: "cw" | "ccw";
  layerSoundSets?: Record<number, SoundSet>;
  barMetronomeChannel?: SampleChannel;
  autoResumeAfterInterruption?: boolean;
  /** Note queue next button: true makes a short press skip now and a long press wait. */
  noteNextSwapped?: boolean;
  barCellOpacity?: number;
  barRowHeight?: number;
  barStaffNotation?: boolean;
  beatDenominator?: 2 | 4 | 8;
  barRandomStrategy?: BarRandomStrategy;
  beatStaffNotation?: boolean;
  practiceCamera?: PracticeCameraSettings;
  /**
   * Per-mode overrides. The legacy top-level fields remain the migration
   * source and are intentionally kept for older builds.
   */
  modeSettings?: Partial<Record<MetronomeMode, ModeSettings>>;
}

export interface ModeSettings {
  volume?: number;
  sampleVolume?: number;
  soundSet?: SoundSet;
  soundSetTonePositions?: Partial<Record<SoundSet, TonePosition>>;
  layerSoundSets?: Record<number, SoundSet>;
  flashMode?: FlashMode;
  hapticMode?: HapticMode;
  audioOffsetMs?: number;
  timerStopMode?: "immediate" | "end-of-cycle";
  landscapeReversed?: boolean;
  barLandscapeReversed?: boolean;
  showLandscapeImage?: boolean;
  beatDirection?: "cw" | "ccw";
  barMetronomeChannel?: SampleChannel;
  barCellOpacity?: number;
  barRowHeight?: number;
  barStaffNotation?: boolean;
  beatStaffNotation?: boolean;
  barRandomStrategy?: BarRandomStrategy;
  stageOptions?: StageSettings;
  practiceCamera?: PracticeCameraSettings;
}

export interface StageSettings {
  theme: "dark" | "light";
  countdown: 0 | 1 | 2 | 4;
  autoAdvance: boolean;
  keepAwake: boolean;
  scoreHighlight: "top" | "center" | "bottom";
  keyMappings: Partial<Record<string, string>>;
}

export const DEFAULT_STAGE_SETTINGS: StageSettings = {
  theme: "dark",
  countdown: 0,
  autoAdvance: true,
  keepAwake: true,
  scoreHighlight: "center",
  keyMappings: {},
};

function sanitizeStageSettings(value: unknown): Partial<StageSettings> {
  if (!isPlainObject(value)) return {};
  const result: Partial<StageSettings> = {};
  if (value.theme === "dark" || value.theme === "light") result.theme = value.theme;
  if (value.countdown === 0 || value.countdown === 1 || value.countdown === 2 || value.countdown === 4) {
    result.countdown = value.countdown;
  }
  if (typeof value.autoAdvance === "boolean") result.autoAdvance = value.autoAdvance;
  if (typeof value.keepAwake === "boolean") result.keepAwake = value.keepAwake;
  if (value.scoreHighlight === "top" || value.scoreHighlight === "center" || value.scoreHighlight === "bottom") {
    result.scoreHighlight = value.scoreHighlight;
  }
  if (isPlainObject(value.keyMappings)) {
    result.keyMappings = Object.fromEntries(
      Object.entries(value.keyMappings).filter(
        ([key, entryId]) => /^[0-9]$/.test(key) && typeof entryId === "string",
      ),
    ) as Partial<Record<string, string>>;
  }
  return result;
}

const DEFAULT_SETTINGS: MetronomeSettings = {
  tempoTrainer: DEFAULT_TEMPO_TRAINER,
  bpm: 120,
  beatsPerMeasure: 4,
  subdivisions: 1,
  subdivisionPattern: ["accent"],
  beatSubdivisions: {},
  volume: 0.8,
  sampleVolume: 0.8,
  backgroundPlay: true,
  playbackNotifications: false,
  soundSet: "classic",
  soundSetTonePositions: {},
  soundSetOverlays: {},
  voiceCountLanguage: "off",
  voiceCountOutput: "mixed",
  voiceCountSpeaker: "female",
  flashMode: "accent",
  hapticMode: "all",
  audioOffsetMs: 0,
  hapticOffsetMs: 0,
  themeColor: DEFAULT_THEME_COLOR,
  timerStopMode: "end-of-cycle",
  username: "",
  primaryInstrumentId: undefined,
  landscapeReversed: false,
  barLandscapeReversed: false,
  showLandscapeImage: true,
  landscapeContentType: "photo",
  beatDirection: "cw",
  barMetronomeChannel: "both",
  autoResumeAfterInterruption: true,
  barCellOpacity: 0.55,
  barRowHeight: 44,
  barStaffNotation: false,
  barRandomStrategy: "independent",
  beatStaffNotation: false,
  circularSubdivisionEnabled: true,
  practiceCamera: { ...DEFAULT_PRACTICE_CAMERA_SETTINGS },
};

function readMetronomeVolume(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? clampMetronomeVolume(value) : undefined;
}

function isOutOfRangeMetronomeVolume(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && (value < 0 || value > MAX_METRONOME_VOLUME);
}

function normalizeSettingsVolumes(settings: MetronomeSettings): MetronomeSettings {
  const { beatIndicatorStyle: obsoleteIndicator, ...current } =
    settings as MetronomeSettings & { beatIndicatorStyle?: unknown };
  const normalized: MetronomeSettings = {
    ...current, tempoTrainer: normalizeTempoTrainer(settings.tempoTrainer),
  };
  const volume = readMetronomeVolume(settings.volume);
  if (volume !== undefined) normalized.volume = volume;
  if (isPlainObject(settings.modeSettings)) {
    normalized.modeSettings = Object.fromEntries(
      Object.entries(settings.modeSettings).map(([mode, value]) => {
        if (!isPlainObject(value)) return [mode, value];
        const profileVolume = readMetronomeVolume(value.volume);
        return [mode, profileVolume === undefined ? value : { ...value, volume: profileVolume }];
      }),
    ) as MetronomeSettings["modeSettings"];
  }
  if (obsoleteIndicator === "flow") {
    normalized.beatStaffNotation = true;
    normalized.modeSettings = {
      ...normalized.modeSettings,
      beat: { ...normalized.modeSettings?.beat, beatStaffNotation: true },
    };
  }
  return normalized;
}

export async function loadSettings(): Promise<MetronomeSettings> {
  try {
    const [data, legacyStageData, customSoundSets] = await Promise.all([
      AsyncStorage.getItem(SETTINGS_KEY),
      AsyncStorage.getItem(LEGACY_STAGE_SETTINGS_KEY),
      loadCustomSoundSets(),
    ]);
    if (data) {
      const parsed: unknown = JSON.parse(data);
      if (!isPlainObject(parsed)) return DEFAULT_SETTINGS;
      const savedProfiles = isPlainObject(parsed.modeSettings) ? parsed.modeSettings : {};
      const needsVolumeMigration = isOutOfRangeMetronomeVolume(parsed.volume)
        || Object.values(savedProfiles).some(
          (profile) => isPlainObject(profile) && isOutOfRangeMetronomeVolume(profile.volume),
        );
      const merged = normalizeSettingsVolumes({ ...DEFAULT_SETTINGS, ...parsed } as MetronomeSettings);
      merged.tempoTrainer = normalizeTempoTrainer(parsed.tempoTrainer);
      merged.hapticOffsetMs = clampHapticOffsetMs(parsed.hapticOffsetMs);
      merged.practiceCamera = sanitizePracticeCameraSettings(parsed.practiceCamera);
      merged.volume = readMetronomeVolume(merged.volume) ?? DEFAULT_SETTINGS.volume;
      // Ignore legacy opt-out values, including ones restored from old backups.
      merged.circularSubdivisionEnabled = true;
      if (Array.isArray(parsed.beatTypes) && parsed.beatTypes.length === merged.beatsPerMeasure
        && parsed.beatTypes.every((type) => ["strong", "accent", "normal", "mute"].includes(type))) {
        merged.beatTypes = [...parsed.beatTypes] as BeatType[];
      } else {
        delete merged.beatTypes;
      }
      merged.primaryInstrumentId = typeof merged.primaryInstrumentId === "string"
          ? merged.primaryInstrumentId
          : undefined;
      merged.soundSetTonePositions = sanitizeTonePositions(merged.soundSetTonePositions);
      merged.voiceCountLanguage = sanitizeVoiceCountLanguage(parsed.voiceCountLanguage);
      merged.voiceCountOutput = sanitizeVoiceCountOutput(parsed.voiceCountOutput);
      merged.voiceCountSpeaker = sanitizeVoiceCountSpeaker(parsed.voiceCountSpeaker);
      merged.soundSetOverlays = sanitizeSoundSetOverlays(parsed.soundSetOverlays, [
        ...BUILTIN_SOUND_SETS, ...CUSTOM_SOUND_SET_SLOTS.filter(key => !!customSoundSets[key]),
      ]);
      merged.barMetronomeChannel = normalizeSampleChannel(merged.barMetronomeChannel);
      const legacyProfile: ModeSettings = {
        volume: merged.volume,
        sampleVolume: merged.sampleVolume,
        soundSet: merged.soundSet,
        soundSetTonePositions: merged.soundSetTonePositions,
        layerSoundSets: merged.layerSoundSets,
        flashMode: merged.flashMode,
        hapticMode: merged.hapticMode,
        audioOffsetMs: merged.audioOffsetMs,
        timerStopMode: merged.timerStopMode,
        landscapeReversed: merged.landscapeReversed,
        barLandscapeReversed: merged.barLandscapeReversed,
        showLandscapeImage: merged.showLandscapeImage,
        beatDirection: merged.beatDirection,
        barMetronomeChannel: merged.barMetronomeChannel,
        barCellOpacity: merged.barCellOpacity,
        barRowHeight: merged.barRowHeight,
        barStaffNotation: merged.barStaffNotation,
        barRandomStrategy: merged.barRandomStrategy,
        beatStaffNotation: merged.beatStaffNotation,
      };
      merged.modeSettings = {};
      for (const mode of ["beat", "bar", "note", "stage"] as MetronomeMode[]) {
        const saved = isPlainObject(savedProfiles[mode]) ? savedProfiles[mode] : {};
        const profile = {
          ...legacyProfile, ...saved,
          ...(mode === "beat" && parsed.beatIndicatorStyle === "flow" ? { beatStaffNotation: true } : {}),
        } as ModeSettings;
        profile.volume = readMetronomeVolume(profile.volume) ?? merged.volume;
        profile.soundSetTonePositions = sanitizeTonePositions(profile.soundSetTonePositions);
        profile.barMetronomeChannel = normalizeSampleChannel(profile.barMetronomeChannel);
        if (mode === "stage") {
          let legacyStageOptions: Partial<StageSettings> = {};
          if (legacyStageData) {
            try {
              legacyStageOptions = sanitizeStageSettings(JSON.parse(legacyStageData));
            } catch {}
          }
          profile.stageOptions = {
            ...DEFAULT_STAGE_SETTINGS,
            ...legacyStageOptions,
            ...sanitizeStageSettings(profile.stageOptions),
          };
        }
        merged.modeSettings[mode] = profile;
      }
      const savedStageProfile = isPlainObject(savedProfiles.stage) ? savedProfiles.stage : {};
      if ((legacyStageData && !isPlainObject(savedStageProfile.stageOptions)) || needsVolumeMigration || Object.hasOwn(parsed, "beatIndicatorStyle")) {
        void saveSettings(merged, { notifyOnError: false }).catch(() => {});
      }
      return merged;
    }
  } catch (e) {
    notifyStorageError({ key: SETTINGS_KEY, operation: "load", error: e });
  }
  let legacyStageOptions: Partial<StageSettings> = {};
  try {
    const raw = await AsyncStorage.getItem(LEGACY_STAGE_SETTINGS_KEY);
    if (raw) legacyStageOptions = sanitizeStageSettings(JSON.parse(raw));
  } catch {}
  return {
    ...DEFAULT_SETTINGS,
    modeSettings: {
      stage: {
        stageOptions: {
          ...DEFAULT_STAGE_SETTINGS,
          ...legacyStageOptions,
        },
      },
    },
  };
}

export interface SaveSettingsOptions {
  /**
   * Use false when a caller owns its own recovery UI (for example, the
   * debounced settings persister). This avoids a blocking global Alert for
   * every retry attempt while preserving the rejected Promise.
   */
  notifyOnError?: boolean;
}

// Settings writes and a full storage reset must use one queue.  Otherwise an
// already-started write can finish after AsyncStorage.clear() and resurrect a
// stale metronome_settings value.
let pendingSettings: MetronomeSettings | null = null;
let settingsDebounceTimer: ReturnType<typeof setTimeout> | null = null;
const SETTINGS_DEBOUNCE_MS = 400;


export async function saveSettings(
  settings: MetronomeSettings,
  options: SaveSettingsOptions = {},
): Promise<void> {
  return enqueueSettingsStorageOperation(async () => {
    try {
      const raw = await AsyncStorage.getItem(SETTINGS_KEY);
      const previous = raw ? JSON.parse(raw) : {};
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettingsVolumes({
        ...settings,
        ...(previous.profileIdentityRevision && previous.profileIdentityRevision !== settings.profileIdentityRevision
          ? { username: previous.username, primaryInstrumentId: previous.primaryInstrumentId,
            profileIdentityRevision: previous.profileIdentityRevision } : {}),
        profilePhoto: Object.hasOwn(previous, "profilePhoto") ? previous.profilePhoto : settings.profilePhoto,
        profileRooms: previous.profileRooms ?? settings.profileRooms,
      })));
    } catch (e) {
      if (options.notifyOnError !== false) {
        notifyStorageError({ key: SETTINGS_KEY, operation: "save", error: e });
      }
      throw e;
    }
  });
}

/**
 * Clears all persisted app data only after settings writes that were already
 * in flight have settled. New settings writes queue behind the clear.
 */
export function clearAllAppStorage(): Promise<void> {
  if (settingsDebounceTimer) {
    clearTimeout(settingsDebounceTimer);
    settingsDebounceTimer = null;
  }
  pendingSettings = null;
  return enqueueSettingsStorageOperation(async () => {
    await AsyncStorage.clear();
  });
}

export function saveSettingsDebounced(settings: MetronomeSettings): void {
  pendingSettings = settings;
  if (settingsDebounceTimer) clearTimeout(settingsDebounceTimer);
  settingsDebounceTimer = setTimeout(() => {
    const toWrite = pendingSettings;
    pendingSettings = null;
    settingsDebounceTimer = null;
    if (toWrite) {
      saveSettings(toWrite).catch(() => {});
    }
  }, SETTINGS_DEBOUNCE_MS);
}

export async function flushPendingSettings(): Promise<void> {
  if (settingsDebounceTimer) {
    clearTimeout(settingsDebounceTimer);
    settingsDebounceTimer = null;
  }
  if (pendingSettings) {
    const toWrite = pendingSettings;
    pendingSettings = null;
    try {
      await saveSettings(toWrite);
    } catch {}
  }
}

export interface BarLayer {
  beatType: BeatType;
  subdivisions?: BeatType[];
  soundSet?: SoundSet;
}

export interface BarRepeatEntry {
  type: "count" | "duration";
  value: number;
  /** Optional per-bar BPM override picked up by engine.setAllBarBpmOverrides. */
  bpm?: number;
  /** Optional per-bar meter. Missing values preserve legacy default behavior. */
  meterNumerator?: number;
  meterDenominator?: 2 | 4 | 8;
  /** N회 부호: 최대 N번까지만 재생, 소진 후 건너뜀 */
  voltaMax?: number;
  /** 끝 부호: 모든 N회 조건 소진 시 정지 지점 */
  isEnd?: boolean;
  /** →N 점프 출발지 쌍 ID */
  jumpFromId?: number;
  /** ←N 점프 목적지 쌍 ID */
  jumpToId?: number;
  /** 바 단위 레이어 목록 */
  layers?: BarLayer[];
}

export interface LoopBlockEntry {
  startBeat: number;
  endBeat: number;
  type: "count" | "duration";
  value: number;
  soundSet?: SoundSet;
  layerOf?: number;
  ownBeatTypes?: Record<number, BeatType>;
  ownSubdivisions?: Record<string, BeatType[]>;
}

export interface NoteImageCrop {
  scale: number;
  x: number;
  y: number;
  /** Width divided by height for the framing viewport. Legacy crops omit it. */
  aspectRatio?: number;
}

export interface PracticeEntry {
  id: string;
  label: string;
  createdAt: number;
  createdBy?: string;
  mode?: "beat" | "bar" | "note" | "score" | "rhythm" | "notebook";
  bpm: number;
  beatsPerMeasure: number;
  beatTypes: BeatType[];
  beatSubdivisions: Record<string, BeatType[]>;
  barRepeats: Record<number, BarRepeatEntry>;
  loopBlocks?: LoopBlockEntry[];
  /** Block playback mode used in bar mode practice. */
  blockPlayMode?: "sequential" | "loop" | "random";
  /** Exact source-bar order recorded by a random bar session. */
  randomBarOrder?: number[];
  barLoopMode: "loop" | "once";
  subdivisionPattern: BeatType[];
  barClockMode?: "stopwatch" | "timer";
  barTimerDuration?: number;
  /** Present when the entry was saved while shown as staff notation. */
  staffNotation?: { denominator: 2 | 4 | 8 };
  noteSamples?: Record<string, string>;
  noteSampleNames?: Record<string, string>;
  noteSampleSources?: Record<string, "recording" | "import">;
  noteSampleChannels?: Record<string, "both" | "left" | "right">;
  /** Per-sample gain (0–1); absent values are treated as 100% for compatibility. */
  noteSampleVolumes?: Record<string, number>;
  /** Per-sample playback rate, where 1 is the original speed. */
  noteSampleSpeeds?: Record<string, number>;
  noteQueueEntryIds?: string[];
  notePlayMode?: "once" | "loop" | "random";
  noteQueueEntries?: PracticeEntry[];
  /** Video belongs to this queue item snapshot, not the source practice entry. */
  noteVideo?: import("./note-video").NoteVideoAttachment;
  imageUri?: string;
  /** Normalized framing used by Note mode's practice image. */
  imageCrop?: NoteImageCrop;
  scoreId?: string;
  /** Self-contained, read-only notebook used by a Note queue item. */
  queueNotebook?: import("./note-queue-notebook").NoteQueueNotebook;
  /** Self-contained rhythm performance, notation edits and practice settings. */
  rhythmDocument?: import("./rhythm-lab/types").RhythmDocument;
}

// === 컨트롤 패드 매핑 ============================================
// 노트 모드의 3x3 컨트롤 패드 슬롯 → PracticeEntry.id 매핑.
// 빈 칸은 null. 매핑된 ID가 더 이상 존재하지 않으면 UI에서 "missing"으로 표시한다.
const CONTROL_PAD_MAPPING_KEY = "metronome_control_pad_mapping_v1";
export const CONTROL_PAD_SLOT_COUNT = 9;
export type ControlPadMapping = (string | null)[];

export function createEmptyControlPadMapping(): ControlPadMapping {
  return Array(CONTROL_PAD_SLOT_COUNT).fill(null);
}

function normalizeControlPadMapping(input: unknown): ControlPadMapping {
  const out = createEmptyControlPadMapping();
  if (Array.isArray(input)) {
    for (let i = 0; i < CONTROL_PAD_SLOT_COUNT; i++) {
      const v = input[i];
      out[i] = typeof v === "string" && v.length > 0 ? v : null;
    }
  }
  return out;
}

export async function loadControlPadMapping(): Promise<ControlPadMapping> {
  try {
    const data = await AsyncStorage.getItem(CONTROL_PAD_MAPPING_KEY);
    if (data) return normalizeControlPadMapping(JSON.parse(data));
  } catch (e) {
    notifyStorageError({ key: CONTROL_PAD_MAPPING_KEY, operation: "load", error: e });
  }
  return createEmptyControlPadMapping();
}

export async function saveControlPadMapping(mapping: ControlPadMapping): Promise<void> {
  try {
    await AsyncStorage.setItem(CONTROL_PAD_MAPPING_KEY, JSON.stringify(normalizeControlPadMapping(mapping)));
  } catch (e) {
    notifyStorageError({ key: CONTROL_PAD_MAPPING_KEY, operation: "save", error: e });
  }
}

const QUICK_ADD_KEY = "metronome_quick_add_v1";

export async function loadQuickAddList(): Promise<PracticeEntry[]> {
  try {
    const data = await AsyncStorage.getItem(QUICK_ADD_KEY);
    if (data) {
      const parsed: unknown = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed.filter((e) => isPlainObject(e)) as unknown as PracticeEntry[];
    }
  } catch (e) {
    notifyStorageError({ key: QUICK_ADD_KEY, operation: "load", error: e });
  }
  return [];
}

export async function saveQuickAddList(list: PracticeEntry[]): Promise<void> {
  try {
    await AsyncStorage.setItem(QUICK_ADD_KEY, JSON.stringify(list));
  } catch (e) {
    notifyStorageError({ key: QUICK_ADD_KEY, operation: "save", error: e });
  }
}

function parsePracticeBook(data: string | null): PracticeEntry[] {
  try {
    const parsed: unknown = data ? JSON.parse(data) : [];
    if (Array.isArray(parsed)) return parsed.filter((e) => isPlainObject(e)) as unknown as PracticeEntry[];
  } catch (e) {
    logger.warn("Failed to load practice book:", e);
  }
  return [];
}

export async function loadPracticeBook(): Promise<PracticeEntry[]> {
  try {
    return parsePracticeBook(await AsyncStorage.getItem(PRACTICE_BOOK_KEY));
  } catch (e) {
    logger.warn("Failed to load practice book:", e);
    return [];
  }
}

export async function savePracticeBook(entries: PracticeEntry[], options?: { throwOnError?: boolean }): Promise<void> {
  const releasePending = retainPendingNoteTtsReferences(entries);
  let saved = false;
  try {
    await withNoteTtsStorageLock(async () => {
      const serialized = JSON.stringify(entries);
      await AsyncStorage.setItem(PRACTICE_BOOK_KEY, serialized);
      saved = true;
      const snapshot = JSON.parse(serialized) as PracticeEntry[];
      for (const listener of practiceBookListeners) {
        try {
          listener(snapshot);
        } catch (e) {
          logger.warn("Practice book listener failed:", e);
        }
      }
    });
  } catch (e) {
    logger.warn("Failed to save practice book:", e);
    if (options?.throwOnError) throw e;
  } finally {
    releasePending();
  }
  if (saved) void collectUnusedNoteTtsFiles();
}

let practiceBookQueue: Promise<unknown> = Promise.resolve();

/**
 * One reader-then-writer of the practice notebook at a time. Reading the book,
 * adding to it and writing it back outside this queue drops whatever another
 * save wrote in between. Do not nest calls.
 */
export function withPracticeBookLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = practiceBookQueue.then(operation);
  practiceBookQueue = result.catch(() => undefined);
  return result;
}

/** Changes the stored notebook, whatever the caller has on screen. Rejects when nothing was saved. */
export function updatePracticeBook(change: (entries: PracticeEntry[]) => PracticeEntry[]): Promise<PracticeEntry[]> {
  return withPracticeBookLock(async () => {
    // A failed read must not look like an empty notebook that is safe to replace.
    const next = change(parsePracticeBook(await AsyncStorage.getItem(PRACTICE_BOOK_KEY)));
    await savePracticeBook(next, { throwOnError: true });
    return next;
  });
}

export async function addPracticeEntry(entry: PracticeEntry): Promise<void> {
  const releasePending = retainPendingNoteTtsReferences([entry]);
  try {
    await updatePracticeBook((entries) => [entry, ...entries]);
  } finally {
    releasePending();
  }
}

/** For callers without a failure message of their own: shows the common one. */
export async function tryAddPracticeEntry(entry: PracticeEntry): Promise<boolean> {
  try {
    await addPracticeEntry(entry);
    return true;
  } catch (error) {
    notifyStorageError({ key: PRACTICE_BOOK_KEY, operation: "save", error });
    return false;
  }
}

export function subscribePracticeBook(
  listener: (entries: PracticeEntry[]) => void,
): () => void {
  practiceBookListeners.add(listener);
  return () => practiceBookListeners.delete(listener);
}

export async function runStorageMigrations(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CONTROL_PAD_MAPPING_KEY);
    await AsyncStorage.removeItem(QUICK_ADD_KEY);
  } catch {}
}

export function createPracticeEntry(
  label: string,
  config: Omit<PracticeEntry, "id" | "label" | "createdAt">,
  createdBy?: string
): PracticeEntry {
  return {
    id: Crypto.randomUUID(),
    label,
    createdAt: Date.now(),
    ...(createdBy ? { createdBy } : {}),
    ...config,
  };
}
