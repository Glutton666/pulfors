import React, { useRef, useCallback, useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  TextInput,
  KeyboardAvoidingView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Alert } from "@/lib/alert";
import { Ionicons } from "@expo/vector-icons";
import { confirmDestructive } from "@/lib/confirm";
import * as Haptics from "expo-haptics";
import * as DocumentPicker from "expo-document-picker";
import {
  useAudioPlayer,
  useAudioRecorder,
  createAudioPlayer,
  RecordingPresets,
} from "expo-audio";
import { AnimatedModal } from "@/components/AnimatedModal";
import { acquireAudioSession, releaseAudioSession } from "@/lib/audio-session";
import { ensurePermission } from "@/lib/permissions";
import { loadCustomSoundSets, saveCustomSoundSets, SELECTABLE_SOUND_SETS } from "@/lib/storage";
import type { BuiltinSoundSet, SoundRole, CustomSoundSetConfig, CustomSoundSample } from "@/lib/storage";
import { soundSets } from "@/lib/metronome-engine";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { safePlay } from "@/lib/audio-utils";
import { logger } from "@/lib/logger";
import { useScale } from "@/lib/scale";
import Colors from "@/constants/colors";
import { SetupWizard } from "@/components/setup/SetupWizard";
import { SettingsGroup } from "@/components/setup/SettingsGroup";
import { useSetupDraft } from "@/hooks/useSetupDraft";
import { setupValuesMatch } from "@/lib/setup-drafts";
import {
  cleanupSetupDraftFiles,
  isSetupDraftFileToken,
  promoteSetupDraftFile,
  releaseSetupDraftFileLease,
  resolveSetupDraftFile,
  storeSetupDraftFile,
} from "@/lib/setup-draft-files";

interface CustomSoundSetEditorProps {
  visible: boolean;
  slot: string | null;
  customSoundSets: Record<string, CustomSoundSetConfig>;
  onCustomSoundSetsChange: (configs: Record<string, CustomSoundSetConfig>) => void;
  currentSoundSet: string;
  onSoundSetChange?: (ss: string) => void;
  onClose: () => void;
}

const defaultSample = (role: SoundRole): CustomSoundSample => ({
  type: "builtin",
  sourceSet: "classic",
  sourceRole: role,
  duration: 0.5,
});

const ROLE_OPTIONS: { value: SoundRole; label: string }[] = [
  { value: "strong", label: "STRONG" },
  { value: "high", label: "ACCENT" },
  { value: "low", label: "NORMAL" },
];
type SampleSlot = "strong" | "accent" | "normal";
type DraftSampleTokens = Record<SampleSlot, string | null>;

/**
 * 이 편집기는 Bar 모드 하단 패널에 항상 마운트돼 있고 `visible`은 모달 표시만
 * 제어한다. 본문이 마운트되는 순간 미리듣기용 useAudioPlayer를 33개(사운드셋
 * 11개 × 3역할) 한꺼번에 만들어서, 그 순간 ExoPlayer/AudioTrack이 33개 생긴다.
 * 기기의 AudioTrack 슬롯이 한계에 다다르면 재생용 풀 생성이
 * createTrack_l -12(no control block)로 실패해 무음이 된다
 * (2026-10-10 실기기: 재생 시작 62ms 안에 ExoPlayer 33개 생성 후 실패).
 * 그래서 열려 있을 때만(닫힘 애니메이션 동안만 잠깐 더) 본문을 마운트한다.
 */
export function CustomSoundSetEditor(props: CustomSoundSetEditorProps) {
  const [mounted, setMounted] = useState(props.visible);
  useEffect(() => {
    if (props.visible) {
      setMounted(true);
      return;
    }
    const timer = setTimeout(() => setMounted(false), 400);
    return () => clearTimeout(timer);
  }, [props.visible]);
  if (!mounted && !props.visible) return null;
  return <CustomSoundSetEditorBody {...props} />;
}

function CustomSoundSetEditorBody({
  visible,
  slot,
  customSoundSets,
  onCustomSoundSetsChange,
  currentSoundSet,
  onSoundSetChange,
  onClose,
}: CustomSoundSetEditorProps) {
  const { colors: C } = useTheme();
  const { t, language } = useLanguage();
  const insets = useSafeAreaInsets();
  const S = useScale();
  const ms = S.ms;

  const [customName, setCustomName] = useState("");
  const [customStrong, setCustomStrong] = useState<CustomSoundSample>(defaultSample("strong"));
  const [customAccent, setCustomAccent] = useState<CustomSoundSample>(defaultSample("high"));
  const [customNormal, setCustomNormal] = useState<CustomSoundSample>(defaultSample("low"));
  const [wizardStep, setWizardStep] = useState(0);
  const [previewBpm, setPreviewBpm] = useState(100);
  const [draftError, setDraftError] = useState("");
  const [audioPreparing, setAudioPreparing] = useState(false);
  const [draftTokens, setDraftTokens] = useState<DraftSampleTokens>({ strong: null, accent: null, normal: null });
  const [draftAudioFiles, setDraftAudioFiles] = useState<string[]>([]);
  const draftTokensRef = useRef(draftTokens);
  draftTokensRef.current = draftTokens;
  const restoreEpochRef = useRef(0);
  const activeSlotRef = useRef(slot);
  const [recordingSlot, setRecordingSlot] = useState<"strong" | "accent" | "normal" | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordDuration, setRecordDuration] = useState(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const previewStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const builtInPreviewRef = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const builtInPreviewListenerRef = useRef<{ remove: () => void } | null>(null);
  const builtInPreviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const builtInPreviewGenerationRef = useRef(0);
  const measureTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const customPreviewRef = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const toDraftSample = (sample: CustomSoundSample, role: SampleSlot): CustomSoundSample =>
    draftTokens[role] ? { ...sample, sampleUri: draftTokens[role]! } : sample;
  const draftSnapshot = {
    name: customName,
    strong: toDraftSample(customStrong, "strong"),
    accent: toDraftSample(customAccent, "accent"),
    normal: toDraftSample(customNormal, "normal"),
    audioFiles: draftAudioFiles,
    previewBpm,
    step: wizardStep,
  };
  const setupDraft = useSetupDraft({
    id: `custom-sound-set-${slot ?? "new"}`,
    enabled: visible && !!slot,
    snapshot: draftSnapshot,
    validate: (value: unknown): value is typeof draftSnapshot => {
      if (!value || typeof value !== "object") return false;
      const draft = value as typeof draftSnapshot;
      return typeof draft.name === "string" && !!draft.strong && !!draft.accent && !!draft.normal
        && (draft.step === undefined || (Number.isInteger(draft.step) && draft.step >= 0 && draft.step <= 5))
        && typeof draft.previewBpm === "number" && draft.previewBpm >= 30 && draft.previewBpm <= 300
        && Array.isArray(draft.audioFiles) && draft.audioFiles.every(isSetupDraftFileToken)
        && [draft.strong, draft.accent, draft.normal].every(sample =>
          (!sample.sampleUri || typeof sample.sampleUri === "string")
          && (!isSetupDraftFileToken(sample.sampleUri) || draft.audioFiles.includes(sample.sampleUri)));
    },
    restore: async value => {
      const epoch = ++restoreEpochRef.current;
      const tokens: DraftSampleTokens = {
        strong: isSetupDraftFileToken(value.strong.sampleUri) ? value.strong.sampleUri : null,
        accent: isSetupDraftFileToken(value.accent.sampleUri) ? value.accent.sampleUri : null,
        normal: isSetupDraftFileToken(value.normal.sampleUri) ? value.normal.sampleUri : null,
      };
      setAudioPreparing(true);
      const samples = {
        strong: tokens.strong ? { ...value.strong, sampleUri: undefined } : value.strong,
        accent: tokens.accent ? { ...value.accent, sampleUri: undefined } : value.accent,
        normal: tokens.normal ? { ...value.normal, sampleUri: undefined } : value.normal,
      };
      setCustomName(value.name);
      setCustomStrong(samples.strong);
      setCustomAccent(samples.accent);
      setCustomNormal(samples.normal);
      setPreviewBpm(value.previewBpm);
      setWizardStep(value.step ?? 0);
      setDraftTokens(tokens);
      draftTokensRef.current = tokens;
      setDraftAudioFiles(value.audioFiles);
      const tokenEntries = (Object.keys(tokens) as SampleSlot[]).filter(role => !!tokens[role]);
      const resolved: (readonly [SampleSlot, string])[] = [];
      try {
        for (const role of tokenEntries) resolved.push([role, await resolveSetupDraftFile(tokens[role]!)]);
      } catch (error) {
        tokenEntries.forEach(role => releaseSetupDraftFileLease(tokens[role]!));
        setAudioPreparing(false);
        throw error;
      }
      if (epoch !== restoreEpochRef.current) {
        tokenEntries.forEach(role => releaseSetupDraftFileLease(tokens[role]!));
        return;
      }
      const resolvedByRole = Object.fromEntries(resolved) as Partial<Record<SampleSlot, string>>;
      if (resolvedByRole.strong) setCustomStrong({ ...samples.strong, sampleUri: resolvedByRole.strong });
      if (resolvedByRole.accent) setCustomAccent({ ...samples.accent, sampleUri: resolvedByRole.accent });
      if (resolvedByRole.normal) setCustomNormal({ ...samples.normal, sampleUri: resolvedByRole.normal });
      setAudioPreparing(false);
    },
  });
  const clearSetupDraft = setupDraft.clear;
  const flushSetupDraft = setupDraft.flush;

  // 빌트인 미리듣기 플레이어 (21개)
  const classicStrong = useAudioPlayer(soundSets.classic.strong);
  const classicHigh   = useAudioPlayer(soundSets.classic.high);
  const classicLow    = useAudioPlayer(soundSets.classic.low);
  const woodblockStrong = useAudioPlayer(soundSets.woodblock.strong);
  const woodblockHigh   = useAudioPlayer(soundSets.woodblock.high);
  const woodblockLow    = useAudioPlayer(soundSets.woodblock.low);
  const cowbellStrong = useAudioPlayer(soundSets.cowbell.strong);
  const cowbellHigh   = useAudioPlayer(soundSets.cowbell.high);
  const cowbellLow    = useAudioPlayer(soundSets.cowbell.low);
  const digitalStrong = useAudioPlayer(soundSets.digital.strong);
  const digitalHigh   = useAudioPlayer(soundSets.digital.high);
  const digitalLow    = useAudioPlayer(soundSets.digital.low);
  const jamblockStrong = useAudioPlayer(soundSets.jamblock.strong);
  const jamblockHigh   = useAudioPlayer(soundSets.jamblock.high);
  const jamblockLow    = useAudioPlayer(soundSets.jamblock.low);
  const sineStrong = useAudioPlayer(soundSets.sine.strong);
  const sineHigh   = useAudioPlayer(soundSets.sine.high);
  const sineLow    = useAudioPlayer(soundSets.sine.low);
  const blipStrong = useAudioPlayer(soundSets.blip.strong);
  const blipHigh   = useAudioPlayer(soundSets.blip.high);
  const blipLow    = useAudioPlayer(soundSets.blip.low);
  const claveStrong = useAudioPlayer(soundSets.clave.strong);
  const claveHigh   = useAudioPlayer(soundSets.clave.high);
  const claveLow    = useAudioPlayer(soundSets.clave.low);
  const cajonStrong = useAudioPlayer(soundSets.cajon.strong);
  const cajonHigh   = useAudioPlayer(soundSets.cajon.high);
  const cajonLow    = useAudioPlayer(soundSets.cajon.low);
  const clearClickStrong = useAudioPlayer(soundSets.clearClick.strong);
  const clearClickHigh = useAudioPlayer(soundSets.clearClick.high);
  const clearClickLow = useAudioPlayer(soundSets.clearClick.low);
  const brightTickStrong = useAudioPlayer(soundSets.brightTick.strong);
  const brightTickHigh = useAudioPlayer(soundSets.brightTick.high);
  const brightTickLow = useAudioPlayer(soundSets.brightTick.low);
  const sparkTapStrong = useAudioPlayer(soundSets.sparkTap.strong);
  const sparkTapHigh = useAudioPlayer(soundSets.sparkTap.high);
  const sparkTapLow = useAudioPlayer(soundSets.sparkTap.low);
  const crispSnapStrong = useAudioPlayer(soundSets.crispSnap.strong);
  const crispSnapHigh = useAudioPlayer(soundSets.crispSnap.high);
  const crispSnapLow = useAudioPlayer(soundSets.crispSnap.low);
  const roundTapStrong = useAudioPlayer(soundSets.roundTap.strong);
  const roundTapHigh = useAudioPlayer(soundSets.roundTap.high);
  const roundTapLow = useAudioPlayer(soundSets.roundTap.low);
  const marimbaStrong = useAudioPlayer(soundSets.marimba.strong);
  const marimbaHigh   = useAudioPlayer(soundSets.marimba.high);
  const marimbaLow    = useAudioPlayer(soundSets.marimba.low);
  const stickStrong = useAudioPlayer(soundSets.stick.strong);
  const stickHigh   = useAudioPlayer(soundSets.stick.high);
  const stickLow    = useAudioPlayer(soundSets.stick.low);

  const previewPlayers: Partial<Record<BuiltinSoundSet, typeof classicStrong[]>> = {
    classic:   [classicStrong, classicHigh, classicLow],
    woodblock: [woodblockStrong, woodblockHigh, woodblockLow],
    cowbell:   [cowbellStrong, cowbellHigh, cowbellLow],
    digital:   [digitalStrong, digitalHigh, digitalLow],
    jamblock:  [jamblockStrong, jamblockHigh, jamblockLow],
    sine:      [sineStrong, sineHigh, sineLow],
    blip:      [blipStrong, blipHigh, blipLow],
    clave:     [claveStrong, claveHigh, claveLow],
    cajon:     [cajonStrong, cajonHigh, cajonLow],
    clearClick: [clearClickStrong, clearClickHigh, clearClickLow],
    brightTick: [brightTickStrong, brightTickHigh, brightTickLow],
    sparkTap: [sparkTapStrong, sparkTapHigh, sparkTapLow],
    crispSnap: [crispSnapStrong, crispSnapHigh, crispSnapLow],
    roundTap: [roundTapStrong, roundTapHigh, roundTapLow],
    marimba:   [marimbaStrong, marimbaHigh, marimbaLow],
    stick:     [stickStrong, stickHigh, stickLow],
  };
  const previewPlayersRef = useRef(previewPlayers);
  previewPlayersRef.current = previewPlayers;
  const stopOnDemandBuiltinPreview = useCallback(() => {
    builtInPreviewGenerationRef.current += 1;
    if (builtInPreviewTimerRef.current) clearTimeout(builtInPreviewTimerRef.current);
    builtInPreviewTimerRef.current = null;
    builtInPreviewListenerRef.current?.remove();
    builtInPreviewListenerRef.current = null;
    try { builtInPreviewRef.current?.pause(); builtInPreviewRef.current?.remove(); } catch {}
    builtInPreviewRef.current = null;
  }, []);

  const sampleRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const sampleRecorderRef = useRef(sampleRecorder);
  const sampleRecordingActiveRef = useRef(false);
  useEffect(() => { sampleRecorderRef.current = sampleRecorder; }, [sampleRecorder]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (previewStopTimerRef.current) clearTimeout(previewStopTimerRef.current);
      stopOnDemandBuiltinPreview();
      measureTimersRef.current.forEach(timer => clearTimeout(timer));
      try { customPreviewRef.current?.pause(); customPreviewRef.current?.remove(); } catch {}
      Object.values(draftTokensRef.current).forEach(token => { if (token) releaseSetupDraftFileLease(token); });
      Object.values(previewPlayersRef.current).forEach(players => players?.forEach(player => {
        try { player.pause(); } catch {}
      }));
      if (sampleRecordingActiveRef.current) {
        sampleRecordingActiveRef.current = false;
        try { void sampleRecorderRef.current.stop(); } catch {}
      }
      void releaseAudioSession("cseRec");
    };
  }, [stopOnDemandBuiltinPreview]);

  useEffect(() => {
    if (visible) return;
    ++restoreEpochRef.current;
    measureTimersRef.current.forEach(timer => clearTimeout(timer));
    measureTimersRef.current = [];
    if (previewStopTimerRef.current) clearTimeout(previewStopTimerRef.current);
    previewStopTimerRef.current = null;
    stopOnDemandBuiltinPreview();
    try { customPreviewRef.current?.pause(); customPreviewRef.current?.remove(); } catch {}
    customPreviewRef.current = null;
    Object.values(draftTokensRef.current).forEach(token => { if (token) releaseSetupDraftFileLease(token); });
    Object.values(previewPlayersRef.current).forEach(players => players?.forEach(player => {
      try { player.pause(); } catch {}
    }));
  }, [visible, stopOnDemandBuiltinPreview]);

  useEffect(() => {
    if (!visible || !slot) return;
    if (activeSlotRef.current !== slot) {
      activeSlotRef.current = slot;
      ++restoreEpochRef.current;
      setDraftTokens({ strong: null, accent: null, normal: null });
      draftTokensRef.current = { strong: null, accent: null, normal: null };
      setDraftAudioFiles([]);
      setAudioPreparing(false);
    }
    setWizardStep(0);
    setDraftError("");
    const existing = customSoundSets[slot];
    if (existing) {
      setCustomName(existing.name);
      setCustomStrong(existing.strong.type ? existing.strong : { ...existing.strong, type: "builtin" });
      setCustomAccent(existing.accent.type ? existing.accent : { ...existing.accent, type: "builtin" });
      setCustomNormal(existing.normal.type ? existing.normal : { ...existing.normal, type: "builtin" });
    } else {
      setCustomName(t("customSoundSet", "namePlaceholder"));
      setCustomStrong(defaultSample("strong"));
      setCustomAccent(defaultSample("high"));
      setCustomNormal(defaultSample("low"));
    }
    setRecordingSlot(null);
    setIsRecording(false);
  }, [visible, slot]); // eslint-disable-line react-hooks/exhaustive-deps

  const playCustomSampleUri = useCallback(async (uri: string, duration: number) => {
    stopOnDemandBuiltinPreview();
    if (previewStopTimerRef.current) {
      clearTimeout(previewStopTimerRef.current);
      previewStopTimerRef.current = null;
    }
    try {
      try { customPreviewRef.current?.pause(); customPreviewRef.current?.remove(); } catch {}
      const player = createAudioPlayer({ uri });
      customPreviewRef.current = player;
      safePlay(player, "cse.previewCustomUri");
      previewStopTimerRef.current = setTimeout(() => {
        try { player.pause(); player.remove(); } catch {}
        if (customPreviewRef.current === player) customPreviewRef.current = null;
        previewStopTimerRef.current = null;
      }, Math.max(150, duration * 1000));
    } catch (e) {
      logger.warn("CSE preview failed:", e);
    }
  }, [stopOnDemandBuiltinPreview]);

  const stopAllPreviews = useCallback(() => {
    measureTimersRef.current.forEach(timer => clearTimeout(timer));
    measureTimersRef.current = [];
    stopOnDemandBuiltinPreview();
    if (previewStopTimerRef.current) clearTimeout(previewStopTimerRef.current);
    previewStopTimerRef.current = null;
    try { customPreviewRef.current?.pause(); customPreviewRef.current?.remove(); } catch {}
    customPreviewRef.current = null;
    Object.values(previewPlayersRef.current).forEach(players => players?.forEach(player => {
      try { player.pause(); } catch {}
    }));
  }, [stopOnDemandBuiltinPreview]);

  const previewBuiltin = useCallback((sourceSet: BuiltinSoundSet, sourceRole: SoundRole) => {
    const players = previewPlayersRef.current[sourceSet];
    const idx = sourceRole === "strong" ? 0 : sourceRole === "high" ? 1 : 2;
    if (players?.[idx]) {
      stopOnDemandBuiltinPreview();
      try { players[idx].seekTo(0); } catch {}
      safePlay(players[idx], "cse.previewBuiltin");
      return;
    }
    const source = (soundSets as Partial<Record<BuiltinSoundSet, Partial<Record<SoundRole, number>>>>)[sourceSet]?.[sourceRole];
    if (source == null) return;
    stopOnDemandBuiltinPreview();
    try {
      const player = createAudioPlayer(source, { updateInterval: 80 });
      builtInPreviewRef.current = player;
      const generation = builtInPreviewGenerationRef.current;
      let started = false;
      const finish = () => {
        if (generation !== builtInPreviewGenerationRef.current) {
          try { player.remove(); } catch {}
          return;
        }
        stopOnDemandBuiltinPreview();
      };
      const subscription = player.addListener("playbackStatusUpdate", (status) => {
        if (generation !== builtInPreviewGenerationRef.current) return;
        if (!started && status.isLoaded && !status.isBuffering) {
          started = true;
          player.play();
        }
        if (started && status.didJustFinish) finish();
      });
      builtInPreviewListenerRef.current = subscription;
      builtInPreviewTimerRef.current = setTimeout(finish, 1400);
      if (player.isLoaded && !player.isBuffering) {
        started = true;
        player.play();
      }
    } catch (error) {
      logger.warn("CSE built-in preview failed:", error);
      stopOnDemandBuiltinPreview();
    }
  }, [stopOnDemandBuiltinPreview]);

  const playMeasure = useCallback(() => {
    stopAllPreviews();
    const order = [customStrong, customNormal, customAccent, customNormal];
    const pulse = 60000 / Math.max(30, Math.min(300, previewBpm));
    order.forEach((sample, index) => {
      measureTimersRef.current.push(setTimeout(() => {
        if (sample.type === "custom" && sample.sampleUri) void playCustomSampleUri(sample.sampleUri, sample.duration);
        else previewBuiltin(sample.sourceSet || "classic", sample.sourceRole || (index === 0 ? "strong" : index === 2 ? "high" : "low"));
      }, pulse * index));
    });
  }, [stopAllPreviews, customStrong, customNormal, customAccent, playCustomSampleUri, previewBuiltin, previewBpm]);

  const probeUriDuration = useCallback(async (uri: string): Promise<number> => {
    return new Promise((resolve) => {
      let resolved = false;
      const probe = createAudioPlayer({ uri });
      const finish = (sec: number) => {
        if (resolved) return;
        resolved = true;
        try { probe.remove(); } catch {}
        resolve(sec);
      };
      const startedAt = Date.now();
      const tick = setInterval(() => {
        const d = probe.duration;
        if (typeof d === "number" && d > 0 && isFinite(d)) { clearInterval(tick); finish(d); }
        else if (Date.now() - startedAt > 4000) { clearInterval(tick); finish(0); }
      }, 80);
    });
  }, []);

  const installDraftSample = useCallback(async (slt: SampleSlot, sample: CustomSoundSample, mimeType?: string) => {
    const epoch = restoreEpochRef.current;
    const replacedToken = draftTokensRef.current[slt];
    stopAllPreviews();
    setAudioPreparing(true);
    let token: string | null = null;
    try {
      if (!sample.sampleUri) throw new Error("Audio source is empty");
      token = await storeSetupDraftFile(sample.sampleUri, mimeType, { cleanupSource: true });
      if (epoch !== restoreEpochRef.current) {
        await cleanupSetupDraftFiles([token]);
        return;
      }
      setDraftAudioFiles(current => current.includes(token!) ? current : [...current, token!]);
      const tokens = { ...draftTokensRef.current, [slt]: token };
      draftTokensRef.current = tokens;
      setDraftTokens(tokens);
      if (replacedToken) releaseSetupDraftFileLease(replacedToken);
      const pendingSample = { ...sample, sampleUri: undefined };
      if (slt === "strong") setCustomStrong(pendingSample);
      else if (slt === "accent") setCustomAccent(pendingSample);
      else setCustomNormal(pendingSample);
      const playableUri = await resolveSetupDraftFile(token);
      if (epoch !== restoreEpochRef.current) {
        releaseSetupDraftFileLease(token);
        await cleanupSetupDraftFiles([token]);
        return;
      }
      const playableSample = { ...sample, sampleUri: playableUri };
      if (slt === "strong") setCustomStrong(playableSample);
      else if (slt === "accent") setCustomAccent(playableSample);
      else setCustomNormal(playableSample);
      setAudioPreparing(false);
    } catch (cause) {
      if (token && !draftTokensRef.current[slt]) {
        await cleanupSetupDraftFiles([token]).catch(() => {});
        setDraftAudioFiles(current => current.filter(item => item !== token));
      }
      setAudioPreparing(false);
      setDraftError(language === "ko" ? "오디오 임시본을 안전하게 보관하지 못했어요." : "Could not safely preserve this audio draft.");
      throw cause;
    }
  }, [language, stopAllPreviews]);

  const startSampleRecording = useCallback(async (slt: "strong" | "accent" | "normal") => {
    const ok = await ensurePermission("mic", t);
    if (!ok) return;
    setRecordingSlot(slt);
    let acquired = false;
    try {
      await acquireAudioSession("cseRec", "recording");
      acquired = true;
      await sampleRecorderRef.current.prepareToRecordAsync();
      sampleRecorderRef.current.record();
      sampleRecordingActiveRef.current = true;
      setIsRecording(true);
      setRecordDuration(0);
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const startTime = Date.now();
      recordTimerRef.current = setInterval(() => {
        const elapsed = (Date.now() - startTime) / 1000;
        setRecordDuration(elapsed);
        if (elapsed >= 3) stopSampleRecording(slt);
      }, 100);
    } catch (e) {
      logger.error("CSE recording failed:", e);
      setRecordingSlot(null);
      if (acquired) { try { await releaseAudioSession("cseRec"); } catch {} }
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const stopSampleRecording = useCallback(async (slt: "strong" | "accent" | "normal") => {
    if (recordTimerRef.current) { clearInterval(recordTimerRef.current); recordTimerRef.current = null; }
    if (!sampleRecordingActiveRef.current) { setIsRecording(false); setRecordingSlot(null); return; }
    setAudioPreparing(true);
    try {
      try { await sampleRecorderRef.current.stop(); }
      finally { sampleRecordingActiveRef.current = false; await releaseAudioSession("cseRec"); }
      const uri = sampleRecorderRef.current.uri;
      if (uri) {
        const rawDur = await probeUriDuration(uri);
        const dur = rawDur > 0 ? Math.min(3.0, Math.round(rawDur * 10) / 10) : 0.5;
        const sample: CustomSoundSample = { type: "custom", sampleUri: uri, sampleName: t("customSoundSet", "record"), duration: dur };
        await installDraftSample(slt, sample);
        if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch (e) { logger.error("CSE stop recording failed:", e); }
    setIsRecording(false);
    setRecordingSlot(null);
    setAudioPreparing(false);
  }, [t, probeUriDuration, installDraftSample]);

  const importSampleFile = useCallback(async (slt: "strong" | "accent" | "normal") => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ["audio/*"], copyToCacheDirectory: true });
      if (result.canceled || !result.assets || result.assets.length === 0) return;
      const asset = result.assets[0];
      const fileSizeMB = asset.size ? asset.size / (1024 * 1024) : 0;
      if (fileSizeMB > 50) { Alert.alert(t("customSoundSet", "importError")); return; }
      const rawDur = await probeUriDuration(asset.uri);
      const dur = rawDur > 0 ? Math.min(3.0, Math.round(rawDur * 10) / 10) : 0.5;
      const name = asset.name ? asset.name.replace(/\.[^.]+$/, "").substring(0, 12) : t("customSoundSet", "import");
      const sample: CustomSoundSample = { type: "custom", sampleUri: asset.uri, sampleName: name, duration: dur };
      await installDraftSample(slt, sample, asset.mimeType ?? undefined);
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      logger.error("CSE import failed:", e);
      Alert.alert(t("customSoundSet", "importError"));
    }
  }, [t, probeUriDuration, installDraftSample]);

  const handleSave = useCallback(() => {
    if (!slot) return;
    stopAllPreviews();
    void (async () => {
      setAudioPreparing(true);
      try {
        const persistSample = async (sample: CustomSoundSample, role: SampleSlot): Promise<CustomSoundSample> => {
          const token = draftTokensRef.current[role];
          if (sample.type !== "custom" || !token) return sample;
          const durableUri = await promoteSetupDraftFile(token);
          return { ...sample, sampleUri: durableUri };
        };
        const [strong, accent, normal] = await Promise.all([
          persistSample(customStrong, "strong"),
          persistSample(customAccent, "accent"),
          persistSample(customNormal, "normal"),
        ]);
        const updated = {
          ...customSoundSets,
          [slot]: {
            name: customName || t("customSoundSet", "namePlaceholder"),
            strong,
            accent,
            normal,
          },
        };
        await saveCustomSoundSets(updated);
        const verified = await loadCustomSoundSets();
        if (!setupValuesMatch(verified[slot], updated[slot])) {
          throw new Error("Sound set save could not be verified");
        }
        onCustomSoundSetsChange(updated);
        await clearSetupDraft();
        await cleanupSetupDraftFiles(draftAudioFiles);
        setDraftAudioFiles([]);
        setDraftTokens({ strong: null, accent: null, normal: null });
        draftTokensRef.current = { strong: null, accent: null, normal: null };
        setAudioPreparing(false);
        onClose();
      } catch {
        setAudioPreparing(false);
        setDraftError(language === "ko" ? "저장하지 못했어요. 임시본은 보존돼요." : "Could not save. Your draft is preserved.");
      }
    })();
  }, [slot, customName, customStrong, customAccent, customNormal, customSoundSets, onCustomSoundSetsChange, t, onClose, clearSetupDraft, draftAudioFiles, language, stopAllPreviews]);

  const closeWithDraft = useCallback(async () => {
    if (audioPreparing) {
      setDraftError(language === "ko" ? "오디오 임시본을 준비 중이에요. 잠시 후 닫아 주세요." : "Audio is still being preserved. Close again in a moment.");
      return;
    }
    if (recordingSlot && sampleRecordingActiveRef.current) {
      await stopSampleRecording(recordingSlot);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    stopAllPreviews();
    try { await flushSetupDraft(); }
    catch {
      setDraftError(language === "ko" ? "임시본을 저장하지 못했어요. 다시 시도해 주세요." : "Could not save the draft. Please try again.");
      return;
    }
    ++restoreEpochRef.current;
    onClose();
  }, [flushSetupDraft, language, onClose, recordingSlot, stopSampleRecording, stopAllPreviews, audioPreparing]);

  const handleDelete = useCallback(() => {
    if (!slot) return;
    stopAllPreviews();
    confirmDestructive(t("customSoundSet", "deleteConfirm"), {
      title: t("customSoundSet", "deleteTitle"),
      confirmText: t("customSoundSet", "delete"),
      cancelText: t("customSoundSet", "cancel"),
       onConfirm: () => {
         void (async () => {
          setAudioPreparing(true);
          try {
        const updated = { ...customSoundSets };
        delete updated[slot];
         await saveCustomSoundSets(updated);
         const verified = await loadCustomSoundSets();
         if (verified[slot]) throw new Error("Sound set deletion could not be verified");
        onCustomSoundSetsChange(updated);
         await clearSetupDraft();
         await cleanupSetupDraftFiles(draftAudioFiles);
         setDraftAudioFiles([]);
         setDraftTokens({ strong: null, accent: null, normal: null });
         draftTokensRef.current = { strong: null, accent: null, normal: null };
        if (currentSoundSet === slot) onSoundSetChange?.("classic");
         setAudioPreparing(false);
        onClose();
          } catch {
            setAudioPreparing(false);
            setDraftError(language === "ko" ? "삭제를 저장하지 못했어요. 다시 시도해 주세요." : "Could not save the deletion. Please try again.");
          }
         })();
      },
    });
  }, [slot, customSoundSets, onCustomSoundSetsChange, currentSoundSet, onSoundSetChange, t, onClose, clearSetupDraft, draftAudioFiles, language, stopAllPreviews]);

  const styles = makeStyles(C);

  const items: { label: string; state: CustomSoundSample; setter: (s: CustomSoundSample) => void; slot: "strong" | "accent" | "normal" }[] = [
    { label: t("customSoundSet", "strongSample"), state: customStrong, setter: setCustomStrong, slot: "strong" },
    { label: t("customSoundSet", "accentSample"), state: customAccent, setter: setCustomAccent, slot: "accent" },
    { label: t("customSoundSet", "normalSample"), state: customNormal, setter: setCustomNormal, slot: "normal" },
  ];

  const discardDraft = useCallback(async () => {
    const hadLoadError = !!setupDraft.error;
    try {
      ++restoreEpochRef.current;
      stopAllPreviews();
      if (recordingSlot && sampleRecordingActiveRef.current) {
        await stopSampleRecording(recordingSlot);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      await clearSetupDraft({ resume: !hadLoadError });
      await cleanupSetupDraftFiles([...new Set([
        ...draftAudioFiles,
        ...Object.values(draftTokensRef.current).filter(isSetupDraftFileToken),
      ])]);
      setDraftAudioFiles([]);
      setDraftTokens({ strong: null, accent: null, normal: null });
      draftTokensRef.current = { strong: null, accent: null, normal: null };
      setCustomName(t("customSoundSet", "namePlaceholder"));
      setCustomStrong(defaultSample("strong"));
      setCustomAccent(defaultSample("high"));
      setCustomNormal(defaultSample("low"));
      setWizardStep(0);
      setAudioPreparing(false);
      if (hadLoadError) await closeWithDraft();
    } catch {
      setDraftError(language === "ko" ? "임시본을 버리지 못했어요." : "Could not discard the draft.");
    }
  }, [clearSetupDraft, draftAudioFiles, stopAllPreviews, t, language, setupDraft.error, closeWithDraft, recordingSlot, stopSampleRecording]);

  if (!slot) return null;
  const isExisting = !!customSoundSets[slot];

  return (
    <AnimatedModal visible={visible} onRequestClose={() => { void closeWithDraft(); }} transparent>
      <View style={{
        flex: 1,
        backgroundColor: "rgba(10, 15, 18, 0.56)",
        paddingHorizontal: 12,
        paddingTop: Math.max(insets.top, 12),
        paddingBottom: Math.max(insets.bottom, 12),
      }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={language === "ko" ? "사운드 편집기 닫기" : "Close sound editor"}
        onPress={() => { void closeWithDraft(); }}
        style={StyleSheet.absoluteFill}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1, width: "100%", alignItems: "center", justifyContent: "center" }}
      >
      <View style={{
        width: "100%",
        maxWidth: 640,
        maxHeight: 900,
        flex: 1,
        minHeight: 0,
        padding: 16,
        borderRadius: 18,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: C.border,
        backgroundColor: C.surface,
        overflow: "hidden",
      }}>
      <View style={styles.header}>
        <Text style={styles.title}>{t("customSoundSet", "title")}</Text>
        <Pressable testID="custom-sound-close" accessibilityRole="button"
          accessibilityLabel={language === "ko" ? "사운드 편집기 닫기" : "Close sound editor"}
          onPress={() => { void closeWithDraft(); }} hitSlop={10}>
          <Ionicons name="close" size={ms(20, 0.4)} color={C.textSecondary} />
        </Pressable>
      </View>

      <View style={{ minHeight: 0, flex: 1, opacity: setupDraft.ready && !audioPreparing ? 1 : 0.5 }}>
      <View pointerEvents={(setupDraft.ready && !audioPreparing) || !!setupDraft.error ? "auto" : "none"} style={{ flex: 1, minHeight: 0 }}>
      <SetupWizard
        draftLoadFailed={setupDraft.error === "draft-load"}
        testID="custom-sound-setup"
        step={wizardStep}
        onStepChange={next => {
          stopAllPreviews();
          if (recordingSlot) void stopSampleRecording(recordingSlot);
          setWizardStep(next);
        }}
        onComplete={handleSave}
        onDiscard={() => { void discardDraft(); }}
        busy={audioPreparing || !setupDraft.ready}
        error={draftError || (setupDraft.error ? (language === "ko" ? "임시본을 불러오거나 저장하지 못했어요." : "Could not load or save this draft.") : undefined)}
        completeLabel={t("customSoundSet", "save")}
        steps={[
          { id: "name", title: language === "ko" ? "이름" : "Name", valid: !!customName.trim(), summary: customName || "—", content: <Text style={{ color: C.textSecondary }}>{language === "ko" ? "사운드 세트 이름을 정하세요." : "Give this sound set a name."}</Text> },
          { id: "strong", title: t("customSoundSet", "strongSample"), valid: customStrong.type === "builtin" || !!customStrong.sampleUri, summary: customStrong.type === "custom" ? customStrong.sampleName : `${customStrong.sourceSet ?? "classic"} / ${customStrong.sourceRole ?? "strong"}`, content: <Text style={{ color: C.textSecondary }}>{language === "ko" ? "스트롱 소리를 고르거나 녹음·파일을 사용하세요." : "Choose the strong sound, or record/import your own."}</Text> },
          { id: "accent", title: t("customSoundSet", "accentSample"), valid: customAccent.type === "builtin" || !!customAccent.sampleUri, summary: customAccent.type === "custom" ? customAccent.sampleName : `${customAccent.sourceSet ?? "classic"} / ${customAccent.sourceRole ?? "high"}`, content: <Text style={{ color: C.textSecondary }}>{language === "ko" ? "악센트 소리를 설정하세요." : "Set the accent sound."}</Text> },
          { id: "normal", title: t("customSoundSet", "normalSample"), valid: customNormal.type === "builtin" || !!customNormal.sampleUri, summary: customNormal.type === "custom" ? customNormal.sampleName : `${customNormal.sourceSet ?? "classic"} / ${customNormal.sourceRole ?? "low"}`, content: <Text style={{ color: C.textSecondary }}>{language === "ko" ? "노멀 소리를 설정한 뒤 전체 리듬을 미리 들어보세요." : "Set the normal sound and audition the complete pattern."}</Text> },
          { id: "preview", title: language === "ko" ? "리듬 미리듣기" : "Rhythm preview", summary: `${previewBpm} BPM`, content: null },
        ]}
        review={<Text style={{ color: C.textSecondary }}>{[customStrong, customAccent, customNormal].map(sample => sample.type === "custom" ? sample.sampleName : sample.sourceSet).join("  /  ")}</Text>}
      >
      <View style={{ gap: 12 }}>
        {/* 이름 */}
        {wizardStep === 0 && <View style={styles.nameRow}>
          <Text style={styles.fieldLabel}>{t("customSoundSet", "name")}</Text>
          <TextInput
            testID="custom-sound-name"
            style={styles.nameInput}
            value={customName}
            onChangeText={setCustomName}
            placeholder={t("customSoundSet", "namePlaceholder")}
            placeholderTextColor={C.textTertiary}
            maxLength={12}
          />
          {isExisting && <Pressable testID="custom-sound-delete-existing" style={styles.deleteBtn} onPress={handleDelete}>
            <Ionicons name="trash-outline" size={ms(14, 0.4)} color="#F85149" />
            <Text style={styles.deleteBtnText}>{t("customSoundSet", "delete")}</Text>
          </Pressable>}
        </View>}

        {/* STRONG / ACCENT / NORMAL */}
        {items.filter((_, index) => wizardStep === index + 1).map((item) => {
          const sampleType = item.state.type || "builtin";
          const isRecordingThis = recordingSlot === item.slot && isRecording;
          return (
            <SettingsGroup key={item.slot} testID={`sound-role-${item.slot}`} title={item.label}
              summary={item.state.type === "custom" ? item.state.sampleName : `${item.state.sourceSet ?? "classic"} · ${item.state.sourceRole ?? item.slot}`}>
            <View style={styles.sampleSection}>
              <View style={styles.sampleHeader}>
                <Text style={styles.sampleTitle}>{item.label}</Text>
                <Pressable
                  onPress={() => {
                    if (sampleType === "custom" && item.state.sampleUri) {
                      playCustomSampleUri(item.state.sampleUri, item.state.duration);
                    } else if (sampleType === "builtin" && item.state.sourceSet && item.state.sourceRole) {
                      previewBuiltin(item.state.sourceSet, item.state.sourceRole);
                    }
                  }}
                  style={styles.previewBtn}
                >
                  <Ionicons name="play" size={ms(14, 0.4)} color={C.accent} />
                </Pressable>
              </View>

              {/* 소스 타입 */}
              <View style={styles.pickerRow}>
                <Text style={styles.pickerLabel}>{t("customSoundSet", "source")}</Text>
                <View style={styles.chipRow}>
                  {(["builtin", "custom"] as const).map(tp => (
                    <Pressable
                      key={tp}
                      style={[styles.chip, sampleType === tp && { borderColor: C.accent, backgroundColor: C.accentDim }]}
                      onPress={() => {
                        item.setter({ ...item.state, type: tp });
                        if (Platform.OS !== "web") Haptics.selectionAsync();
                      }}
                    >
                      <Text style={[styles.chipText, sampleType === tp && { color: C.accent }]}>
                        {tp === "builtin" ? t("customSoundSet", "sourceBuiltin") : t("customSoundSet", "sourceCustom")}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {sampleType === "builtin" ? (
                <>
                  {/* 빌트인 사운드셋 선택 */}
                  <View style={styles.pickerRow}>
                    <Text style={styles.pickerLabel}>{t("customSoundSet", "source")}</Text>
                    <View style={styles.chipRow}>
                      {SELECTABLE_SOUND_SETS.map(bs => {
                        const active = item.state.sourceSet === bs;
                        return (
                          <Pressable
                            key={bs}
                            style={[styles.chip, active && { borderColor: C.accent, backgroundColor: C.accentDim }]}
                            onPress={() => {
                              item.setter({ ...item.state, type: "builtin", sourceSet: bs });
                              previewBuiltin(bs, item.state.sourceRole || (item.slot === "accent" ? "high" : item.slot === "normal" ? "low" : "strong"));
                              if (Platform.OS !== "web") Haptics.selectionAsync();
                            }}
                          >
                            <Text style={[styles.chipText, active && { color: C.accent }]}>{t("soundSets", bs as Parameters<typeof t>[1])}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                  {/* 역할 선택 */}
                  <View style={styles.pickerRow}>
                    <Text style={styles.pickerLabel}>{t("customSoundSet", "role")}</Text>
                    <View style={styles.chipRow}>
                      {ROLE_OPTIONS.map(ro => {
                        const active = item.state.sourceRole === ro.value;
                        return (
                          <Pressable
                            key={ro.value}
                            style={[styles.chip, active && { borderColor: C.accent, backgroundColor: C.accentDim }]}
                            onPress={() => {
                              item.setter({ ...item.state, type: "builtin", sourceRole: ro.value });
                              previewBuiltin(item.state.sourceSet || "classic", ro.value);
                              if (Platform.OS !== "web") Haptics.selectionAsync();
                            }}
                          >
                            <Text style={[styles.chipText, active && { color: C.accent }]}>{ro.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </>
              ) : (
                <>
                  {item.state.sampleUri ? (
                    <View style={styles.customSampleRow}>
                      <Ionicons name="musical-note" size={ms(14, 0.4)} color={C.accent} />
                      <Text style={styles.customSampleName} numberOfLines={1}>
                        {item.state.sampleName || t("customSoundSet", "sampleLoaded")}
                      </Text>
                      <Pressable
                        onPress={() => {
                          item.setter({ ...item.state, sampleUri: undefined, sampleName: undefined });
                          const tokens = { ...draftTokensRef.current, [item.slot]: null };
                          draftTokensRef.current = tokens;
                          setDraftTokens(tokens);
                        }}
                      >
                        <Ionicons name="close-circle" size={ms(16, 0.4)} color="#F85149" />
                      </Pressable>
                    </View>
                  ) : isRecordingThis ? (
                    <View style={styles.recordingRow}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <View style={[styles.recordingDot]} />
                        <Text style={styles.recordingText}>
                          {t("customSoundSet", "recording")} {recordDuration.toFixed(1)}s
                        </Text>
                      </View>
                      <Pressable
                        style={[styles.actionBtn, { backgroundColor: "#F85149" }]}
                        onPress={() => stopSampleRecording(item.slot)}
                      >
                        <Ionicons name="stop" size={ms(12, 0.4)} color="#fff" />
                        <Text style={styles.actionBtnText}>{t("customSoundSet", "stopRecord")}</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable
                        style={[styles.actionBtn, { flex: 1, borderColor: C.accent, borderWidth: 1, backgroundColor: C.accentDim }]}
                        onPress={() => startSampleRecording(item.slot)}
                      >
                        <Ionicons name="mic" size={ms(12, 0.4)} color={C.accent} />
                        <Text style={[styles.actionBtnText, { color: C.accent }]}>{t("customSoundSet", "record")}</Text>
                      </Pressable>
                      <Pressable
                        style={[styles.actionBtn, { flex: 1, borderColor: C.accent, borderWidth: 1, backgroundColor: C.accentDim }]}
                        onPress={() => importSampleFile(item.slot)}
                      >
                        <Ionicons name="folder-open" size={ms(12, 0.4)} color={C.accent} />
                        <Text style={[styles.actionBtnText, { color: C.accent }]}>{t("customSoundSet", "import")}</Text>
                      </Pressable>
                    </View>
                  )}
                </>
              )}

              {/* 재생 길이 */}
              <View style={styles.pickerRow}>
                <Text style={styles.pickerLabel}>{t("customSoundSet", "duration")}</Text>
                <Pressable
                  style={styles.durationBtn}
                  onPress={() => item.setter({ ...item.state, duration: Math.max(0.1, Math.round((item.state.duration - 0.1) * 10) / 10) })}
                >
                  <Ionicons name="remove" size={ms(12, 0.4)} color={C.text} />
                </Pressable>
                <Text style={[styles.durationValue, { color: C.accent }]}>{item.state.duration.toFixed(1)}s</Text>
                <Pressable
                  style={styles.durationBtn}
                  onPress={() => item.setter({ ...item.state, duration: Math.min(3.0, Math.round((item.state.duration + 0.1) * 10) / 10) })}
                >
                  <Ionicons name="add" size={ms(12, 0.4)} color={C.text} />
                </Pressable>
              </View>
            </View>
            </SettingsGroup>
          );
        })}

        {wizardStep === 4 && (
          <View style={[styles.sampleSection, { paddingVertical: 12 }]}>
            <Text style={styles.sampleTitle}>{language === "ko" ? "한 마디 미리듣기" : "Audition one full measure"}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
              <Pressable style={styles.durationBtn} onPress={() => setPreviewBpm(value => Math.max(30, value - 1))} accessibilityLabel={language === "ko" ? "미리듣기 템포 낮추기" : "Decrease preview tempo"}>
                <Ionicons name="remove" size={ms(12, 0.4)} color={C.text} />
              </Pressable>
              <TextInput
                accessibilityLabel={language === "ko" ? "미리듣기 BPM" : "Preview BPM"}
                value={String(previewBpm)}
                onChangeText={text => {
                  const value = Number(text.replace(/[^0-9]/g, ""));
                  if (Number.isFinite(value)) setPreviewBpm(Math.max(30, Math.min(300, value || 30)));
                }}
                keyboardType="number-pad"
                style={[styles.nameInput, { flex: 0, width: 72, textAlign: "center" }]}
                returnKeyType="done"
              />
              <Text style={styles.chipText}>BPM</Text>
              <Pressable style={styles.durationBtn} onPress={() => setPreviewBpm(value => Math.min(300, value + 1))} accessibilityLabel={language === "ko" ? "미리듣기 템포 높이기" : "Increase preview tempo"}>
                <Ionicons name="add" size={ms(12, 0.4)} color={C.text} />
              </Pressable>
            </View>
            <Pressable style={styles.previewBtn} onPress={playMeasure} accessibilityRole="button">
              <Ionicons name="play" size={ms(14, 0.4)} color={C.accent} />
              <Text style={styles.chipText}>{language === "ko" ? "스트롱 → 노멀 → 악센트 → 노멀" : "Strong → normal → accent → normal"}</Text>
            </Pressable>
          </View>
        )}

      </View>
      </SetupWizard>
      </View>
      </View>
      </View>
      </KeyboardAvoidingView>
      </View>
    </AnimatedModal>
  );
}

const makeStyles = (C: typeof Colors) => StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
  title: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: 15, color: C.text },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  fieldLabel: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 12, color: C.textSecondary, width: 48 },
  nameInput: {
    flex: 1, fontFamily: "SpaceGrotesk_400Regular", fontSize: 13, color: C.text,
    backgroundColor: C.surface, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6,
    borderWidth: 1, borderColor: C.border,
  },
  sampleSection: { gap: 6, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 10, marginBottom: 4 },
  sampleHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sampleTitle: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: 12, color: C.text },
  previewBtn: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: C.surface,
    alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border,
  },
  pickerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  pickerLabel: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 11, color: C.textTertiary, width: 44 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, flex: 1 },
  chip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface },
  chipText: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 10, color: C.textSecondary },
  customSampleRow: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: C.surface, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6,
    borderWidth: 1, borderColor: C.border,
  },
  customSampleName: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 11, color: C.text, flex: 1 },
  recordingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  recordingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#F85149" },
  recordingText: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 11, color: "#F85149" },
  actionBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8,
  },
  actionBtnText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: 11, color: "#fff" },
  durationBtn: {
    width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center",
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
  },
  durationValue: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: 12, minWidth: 32, textAlign: "center" },
  actions: { flexDirection: "row", gap: 10, marginTop: 16, marginBottom: 8 },
  deleteBtn: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8,
    borderWidth: 1, borderColor: "rgba(248,81,73,0.3)", backgroundColor: "rgba(248,81,73,0.08)",
  },
  deleteBtnText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: 12, color: "#F85149" },
  saveBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 4, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8,
  },
  saveBtnText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: 12 },
});
