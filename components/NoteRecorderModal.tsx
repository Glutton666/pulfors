import React, { useState, useRef, useCallback, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  PanResponder,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  useWindowDimensions,
} from "react-native";
import { Alert } from "@/lib/alert";
import { AnimatedModal } from "@/components/AnimatedModal";
import { ensurePermission } from "@/lib/permissions";
import { Ionicons } from "@expo/vector-icons";
import {
  useAudioRecorder,
  useAudioPlayer,
  createAudioPlayer,
  RecordingPresets,
  IOSOutputFormat,
  AudioQuality,
  type RecordingOptions,
} from "expo-audio";
import { acquireAudioSession, releaseAudioSession } from "@/lib/audio-session";
import * as Haptics from "expo-haptics";
import * as DocumentPicker from "expo-document-picker";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
} from "react-native-reanimated";
import Colors from "@/constants/colors";
import { Radius, FontSize, Spacing } from "@/constants/tokens";
import { useTheme } from "@/contexts/ThemeContext";
import { onAccentColor } from "@/lib/color-contrast";
import { useLanguage } from "@/contexts/LanguageContext";
import type { SampleSource } from "@/lib/note-samples";
import type { SampleChannel, MetroChannel } from "@/lib/stereo-channel";
import { buildPreviewUri } from "@/lib/note-preview";
import { soundSets } from "@/lib/metronome-engine";
import type { BuiltinSoundSet } from "@/lib/storage";
import { safePlay } from "@/lib/audio-utils";
import { captureBreadcrumb } from "@/lib/error-tracking";
import { decodeSampleFile } from "@/lib/audio-renderer";
import { motionDuration, useReducedMotion } from "@/hooks/useReducedMotion";
import type { RecorderKeyboardActions } from "@/lib/keyboard-bindings";
import { registerSampleTempoTap } from "@/lib/sample-tap-tempo";
import { NoteTtsPanel } from "@/components/NoteTtsPanel";
import { getNoteTtsCopy } from "@/components/note-tts-copy";
import { useNoteTts } from "@/hooks/useNoteTts";
import { startNotePreview } from "@/lib/note-preview-playback";
import { SetupWizard } from "@/components/setup/SetupWizard";
import { useSetupDraft } from "@/hooks/useSetupDraft";
import {
  cleanupPromotedSetupDraftFile,
  cleanupSetupDraftFiles,
  isSetupDraftFileToken,
  promoteSetupDraftFile,
  releaseSetupDraftFileLease,
  resolveSetupDraftFile,
  storeSetupDraftFile,
} from "@/lib/setup-draft-files";

type Phase = "idle" | "countdown" | "recording" | "trimming" | "loading" | "tts";

interface NoteRecorderModalProps {
  allowTts?: boolean;
  visible: boolean;
  onClose: () => void;
  onSave: (uri: string, name: string, source: SampleSource, channel: SampleChannel, metronomeChannel: MetroChannel, sampleGain?: number, sampleSpeed?: number, onDurablySaved?: (saved: boolean) => void) => void | boolean | Promise<void | boolean>;
  onDelete: () => void;
  beatIndex: number;
  subIndex: number;
  hasExisting: boolean;
  slotIndex?: 0 | 1 | 2;
  slotHasSample?: (slot: 0 | 1 | 2) => boolean;
  onSelectSlot?: (slot: 0 | 1 | 2) => void;
  existingUri?: string;
  existingSource?: SampleSource;
  existingName?: string;
  existingChannel?: SampleChannel;
  existingVolume?: number;
  existingSpeed?: number;
  existingMetronomeChannel?: MetroChannel;
  bpm: number;
  beatsPerMeasure?: number;
  soundSet?: BuiltinSoundSet;
  onApplyPreviewBpm?: (bpm: number) => void;
  keyboardActionsRef?: React.MutableRefObject<RecorderKeyboardActions | null>;
}

const MAX_RECORD_SECONDS = 10;
const COUNTDOWN_BEATS = 4;

// iOS records WAV, while Android/web use their platform defaults. All supported
// formats are decoded locally when the user explicitly requests BPM analysis.
const WAV_RECORDING_OPTIONS: RecordingOptions = {
  extension: ".wav",
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 44100 * 16,
  android: {
    outputFormat: "default",
    audioEncoder: "default",
  },
  ios: {
    extension: ".wav",
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.MAX,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: "audio/webm",
    bitsPerSecond: 128000,
  },
};

const RECORDER_OPTIONS: RecordingOptions =
  Platform.OS === "ios" ? WAV_RECORDING_OPTIONS : RecordingPresets.HIGH_QUALITY;

export function NoteRecorderModal({
  allowTts = false,
  visible,
  onClose,
  onSave,
  onDelete,
  beatIndex,
  subIndex,
  hasExisting,
  slotIndex = 0,
  slotHasSample,
  onSelectSlot,
  existingUri,
  existingSource = "recording",
  existingName,
  existingChannel = "both",
  existingVolume = 1,
  existingSpeed = 1,
  existingMetronomeChannel,
  bpm,
  beatsPerMeasure = 4,
  soundSet = "classic",
  onApplyPreviewBpm,
  keyboardActionsRef,
}: NoteRecorderModalProps) {
  const { colors: C } = useTheme();
  const styles = make_styles(C);
  const { t, language } = useLanguage();
  const ttsCopy = getNoteTtsCopy(language);
  const { width: winW, height: winH } = useWindowDimensions();
  const reduceMotion = useReducedMotion();

  const [phase, setPhase] = useState<Phase>("idle");
  const [countdownValue, setCountdownValue] = useState(1);
  const [recordDuration, setRecordDuration] = useState(0);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [sampleName, setSampleName] = useState("");
  const [keyboardSourceIndex, setKeyboardSourceIndex] = useState<0 | 1 | 2>(0);
  const [isTtsDraft, setIsTtsDraft] = useState(false);
  const saveTargetKey = `${visible}-${beatIndex}-${subIndex}-${slotIndex}`;
  const saveOwnerRef = useRef({ key: saveTargetKey });
  if (saveOwnerRef.current.key !== saveTargetKey) saveOwnerRef.current = { key: saveTargetKey };
  const saveOwner = saveOwnerRef.current;
  const sourceTypeRef = useRef<SampleSource>("recording");
  const [channel, setChannel] = useState<SampleChannel>(existingChannel);
  const [metronomeChannel, setMetronomeChannel] = useState<MetroChannel>(existingMetronomeChannel ?? "both");
  const [sampleGain, setSampleGain] = useState(Math.max(0, Math.min(1, existingVolume)));
  const [sampleSpeed, setSampleSpeed] = useState(Math.max(0.5, Math.min(2, existingSpeed)));
  const [wizardStep, setWizardStep] = useState(0);
  const restoredAudioUri = useRef<string | null>(null);
  const [commitError, setCommitError] = useState("");
  const [localBpm, setLocalBpm] = useState(bpm);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(1);
  const [audioDuration, setAudioDuration] = useState(0);
  const [draftAudioRef, setDraftAudioRef] = useState<string | null>(null);
  const [draftAudioFiles, setDraftAudioFiles] = useState<string[]>([]);
  const [audioPreparing, setAudioPreparing] = useState(false);
  const audioAdoptionEpochRef = useRef(0);
  const ttsSourceUriRef = useRef<string | null>(null);

  const draftSnapshot = {
    audioRef: draftAudioRef,
    audioFiles: draftAudioFiles,
    name: sampleName,
    step: wizardStep,
    source: sourceTypeRef.current,
    isTts: isTtsDraft,
    channel,
    metronomeChannel,
    gain: sampleGain,
    speed: sampleSpeed,
    bpm: localBpm,
    trimStart,
    trimEnd,
    duration: audioDuration,
  };
  const setupDraft = useSetupDraft({
    id: `note-sample-${beatIndex}-${subIndex}-${slotIndex}`,
    enabled: visible,
    snapshot: draftSnapshot,
    validate: (value: unknown): value is typeof draftSnapshot => {
      if (!value || typeof value !== "object") return false;
      const item = value as typeof draftSnapshot;
      return (item.audioRef === null || isSetupDraftFileToken(item.audioRef))
        && (item.step === undefined || (Number.isInteger(item.step) && item.step >= 0 && item.step <= 4))
        && Array.isArray(item.audioFiles) && item.audioFiles.every(isSetupDraftFileToken)
        && (item.audioRef === null || item.audioFiles.includes(item.audioRef))
        && typeof item.name === "string" && typeof item.trimStart === "number"
        && typeof item.trimEnd === "number" && typeof item.duration === "number"
        && typeof item.bpm === "number" && typeof item.gain === "number"
        && typeof item.speed === "number"
        && typeof item.isTts === "boolean"
        && ["recording", "import"].includes(item.source)
        && ["both", "left", "right"].includes(item.channel)
        && ["both", "left", "right", "off"].includes(item.metronomeChannel);
    },
    restore: async value => {
      const epoch = ++audioAdoptionEpochRef.current;
      setDraftAudioRef(value.audioRef);
      setDraftAudioFiles(value.audioFiles);
      setRecordedUri(null);
      setAudioPreparing(!!value.audioRef);
      if (value.audioRef && value.duration > 0) {
        setAudioDuration(value.duration);
        setTrimStart(value.trimStart);
        setTrimEnd(value.trimEnd);
        setPhase("trimming");
      }
      setSampleName(value.name);
      setWizardStep(value.audioRef ? value.step ?? 0 : 0);
      sourceTypeRef.current = value.source;
      setIsTtsDraft(value.isTts);
      setChannel(value.channel);
      setMetronomeChannel(value.metronomeChannel);
      setSampleGain(value.gain);
      setSampleSpeed(value.speed);
      setLocalBpm(value.bpm);
      if (value.audioRef) {
        try {
          const uri = await resolveSetupDraftFile(value.audioRef);
          if (epoch !== audioAdoptionEpochRef.current) {
            releaseSetupDraftFileLease(value.audioRef);
            return;
          }
          restoredAudioUri.current = uri;
          setRecordedUri(uri);
          setAudioPreparing(false);
        } catch (error) {
          setAudioPreparing(false);
          throw error;
        }
      } else setAudioPreparing(false);
    },
  });
  const clearSetupDraft = setupDraft.clear;
  const flushSetupDraft = setupDraft.flush;

  const adoptDraftAudio = useCallback(async (sourceUri: string, mimeType?: string, cleanupSource = false) => {
    const epoch = ++audioAdoptionEpochRef.current;
    setAudioPreparing(true);
    setRecordedUri(null);
    try {
      const token = await storeSetupDraftFile(sourceUri, mimeType, { cleanupSource });
      if (epoch !== audioAdoptionEpochRef.current) {
        await cleanupSetupDraftFiles([token]);
        return null;
      }
      setDraftAudioFiles(current => current.includes(token) ? current : [...current, token]);
      setDraftAudioRef(token);
      const uri = await resolveSetupDraftFile(token);
      if (epoch !== audioAdoptionEpochRef.current) {
        releaseSetupDraftFileLease(token);
        return null;
      }
      setRecordedUri(uri);
      setAudioPreparing(false);
      return token;
    } catch (cause) {
      setAudioPreparing(false);
      setCommitError(language === "ko"
        ? "오디오 임시본을 안전하게 보관하지 못했습니다. 다시 시도해 주세요."
        : "Could not safely preserve the audio draft. Please try again.");
      throw cause;
    }
  }, [language]);

  useEffect(() => {
    if (!visible || !draftAudioRef) return;
    return () => releaseSetupDraftFileLease(draftAudioRef);
  }, [visible, draftAudioRef]);

  useEffect(() => {
    if (visible) {
      setChannel(existingChannel);
      setMetronomeChannel(existingMetronomeChannel ?? "both");
      setSampleGain(Math.max(0, Math.min(1, existingVolume)));
      setSampleSpeed(Math.max(0.5, Math.min(2, existingSpeed)));
      setKeyboardSourceIndex(0);
    }
  }, [visible, existingChannel, existingMetronomeChannel, existingVolume, existingSpeed]);

  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [autoPreview, setAutoPreview] = useState(true);
  const [pressToast, setPressToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 채널별로 미리듣기용 stereo wav uri를 캐시. recordedUri 변경 시 무효화.
  const previewStereoCacheRef = useRef<{ left?: string; right?: string }>({});
  const previewTokenRef = useRef(0);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const tempoTapTimesRef = useRef<number[]>([]);

  const recorder = useAudioRecorder(RECORDER_OPTIONS);
  const recorderRef = useRef(recorder);
  useEffect(() => { recorderRef.current = recorder; }, [recorder]);

  const clickSource = (soundSets as Record<string, typeof soundSets.classic>)[soundSet]?.low ?? soundSets.classic.low;
  const clickPlayer = useAudioPlayer(clickSource);
  const clickPlayerRef = useRef(clickPlayer);
  useEffect(() => { clickPlayerRef.current = clickPlayer; }, [clickPlayer]);
  const previewPlayer = useAudioPlayer(null);
  const previewPlayerRef = useRef(previewPlayer);
  useEffect(() => { previewPlayerRef.current = previewPlayer; }, [previewPlayer]);

  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const metronomeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const previewWatchRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Guards against double-cleanup: handleClose sets this true so the
  // useEffect([visible]) branch skips a redundant cleanup() call.
  const closedByHandleRef = useRef(false);
  const recordingActiveRef = useRef(false);
  const recordingSessionOwnedRef = useRef(false);
  const clickTokenRef = useRef(0);
  const releaseRecordingSession = useCallback(async () => {
    if (!recordingSessionOwnedRef.current) return;
    recordingSessionOwnedRef.current = false;
    await releaseAudioSession("noteRecorderModal");
  }, []);

  const countScale = useSharedValue(1);
  const countOpacity = useSharedValue(1);

  const cleanup = useCallback(async () => {
    ++clickTokenRef.current;
    ++previewTokenRef.current;
    try { clickPlayerRef.current.pause(); } catch {}
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      clearTimeout(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (metronomeTimerRef.current) {
      clearInterval(metronomeTimerRef.current);
      metronomeTimerRef.current = null;
    }
    if (previewWatchRef.current) {
      clearInterval(previewWatchRef.current);
      previewWatchRef.current = null;
    }
    if (recordingActiveRef.current) {
      try { await recorderRef.current.stop(); } catch {}
      recordingActiveRef.current = false;
    }
    try { previewPlayerRef.current.pause(); } catch {}
    try {
      await releaseRecordingSession();
    } catch {}
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setPressToast(null);
  }, [releaseRecordingSession]);

  const updateSampleSpeed = useCallback((next: number) => {
    setSampleSpeed(Math.max(0.5, Math.min(2, Math.round(next * 20) / 20)));
  }, []);

  const playClick = useCallback(async () => {
    const token = clickTokenRef.current;
    try {
      await clickPlayer.seekTo(0);
      if (token === clickTokenRef.current) safePlay(clickPlayer, "noteRecorder.click");
    } catch (e) {
      captureBreadcrumb({ category: "noteRecorder", message: "Preview click failed", level: "warning", data: { error: String(e) } });
    }
  }, [clickPlayer]);

  const startMetronomeClicks = useCallback((currentBpm: number) => {
    if (metronomeTimerRef.current) clearInterval(metronomeTimerRef.current);
    const interval = 60000 / currentBpm;
    playClick();
    metronomeTimerRef.current = setInterval(() => {
      playClick();
    }, interval);
  }, [playClick]);

  const stopMetronomeClicks = useCallback(() => {
    ++clickTokenRef.current;
    if (metronomeTimerRef.current) {
      clearInterval(metronomeTimerRef.current);
      metronomeTimerRef.current = null;
    }
    try { clickPlayer.pause(); } catch {}
  }, [clickPlayer]);

  const resetTempoTaps = useCallback(() => {
    tempoTapTimesRef.current = [];
  }, []);

  const handleSampleTempoTap = useCallback(() => {
    const result = registerSampleTempoTap(tempoTapTimesRef.current, Date.now());
    tempoTapTimesRef.current = result.tapTimes;
    if (result.bpm !== null) {
      setLocalBpm(result.bpm);
    }
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }, []);

  useEffect(() => {
    if (!visible) {
      ++audioAdoptionEpochRef.current;
      // Skip cleanup() if handleClose already ran it — calling it twice would
      // double-invoke releaseAudioSession and fire its metronome-resume path
      // a second time with stale state.
      if (!closedByHandleRef.current) {
        cleanup();
      }
      closedByHandleRef.current = false;
      setPhase("idle");
      setCountdownValue(1);
      setRecordDuration(0);
      setRecordedUri(null);
      setTrimStart(0);
      setTrimEnd(1);
      setAudioDuration(0);
      setIsPlayingPreview(false);
      setPreviewError(null);
      setSampleName("");
      previewStereoCacheRef.current = {};
      previewTokenRef.current += 1;
      resetTempoTaps();
    } else {
      setSampleName(existingName || "");
      setLocalBpm(bpm);
      resetTempoTaps();
    }
  }, [visible, cleanup, existingName, bpm, resetTempoTaps]);

  useEffect(() => {
    // recordedUri 변경 시 채널별 stereo 캐시 무효화.
    previewStereoCacheRef.current = {};
    resetTempoTaps();
    if (recordedUri && restoredAudioUri.current === recordedUri) restoredAudioUri.current = null;
    else if (recordedUri) setWizardStep(1);
    restoredAudioUri.current = null;
  }, [recordedUri, resetTempoTaps]);

  const prepareRecording = useCallback(async () => {
    try {
      recordingSessionOwnedRef.current = true;
      await acquireAudioSession("noteRecorderModal", "recording");
      if (!recordingSessionOwnedRef.current) return;
      await recorderRef.current.prepareToRecordAsync();
    } catch (e) {
      captureBreadcrumb({ category: "noteRecorder", message: "prepareToRecord failed", level: "error", data: { error: String(e) } });
      // prepare가 실패하면 녹음은 시작되지 않으므로 세션을 즉시 회복한다.
      try { await releaseRecordingSession(); } catch {}
    }
  }, [releaseRecordingSession]);

  const startCountdownRef = useRef<() => Promise<void>>(async () => {});
  const startCountdown = useCallback(async () => {
    const ok = await ensurePermission("mic", t, {
      pendingAction: () => { void startCountdownRef.current(); },
    });
    if (!ok) return;

    sourceTypeRef.current = "recording";
    setPhase("countdown");
    setCountdownValue(1);
    let count = 1;
    const interval = 60000 / bpm;

    prepareRecording();

    const tick = () => {
      if (Platform.OS !== "web") {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }
      if (reduceMotion) {
        // Keep the current countdown number fully visible, but do not
        // animate its scale or opacity for motion-sensitive users.
        countScale.value = 1;
        countOpacity.value = 1;
      } else {
        countScale.value = 0.5;
        countOpacity.value = 0;
        countScale.value = withSpring(1, { damping: 8, stiffness: 300 });
        countOpacity.value = withTiming(1, { duration: motionDuration(200, reduceMotion) });
      }
      playClick();
    };

    tick();

    const doTick = () => {
      count++;
      if (count <= COUNTDOWN_BEATS) {
        setCountdownValue(count);
        tick();
        countdownTimerRef.current = setTimeout(doTick, interval);
      } else {
        startRecording();
      }
    };

    countdownTimerRef.current = setTimeout(doTick, interval);
  }, [bpm, playClick, prepareRecording, reduceMotion, t]);
  useEffect(() => { startCountdownRef.current = startCountdown; }, [startCountdown]);

  const startRecording = useCallback(async () => {
    try {
      try {
        await recorderRef.current.prepareToRecordAsync();
      } catch {}

      recorderRef.current.record();
      recordingActiveRef.current = true;
      setPhase("recording");
      setRecordDuration(0);

      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }

      startMetronomeClicks(bpm);

      const startTime = Date.now();
      recordTimerRef.current = setInterval(() => {
        const elapsed = (Date.now() - startTime) / 1000;
        setRecordDuration(elapsed);
        if (elapsed >= MAX_RECORD_SECONDS) {
          stopRecording();
        }
      }, 100);
    } catch (e) {
      captureBreadcrumb({ category: "noteRecorder", message: "startRecording failed", level: "error", data: { error: String(e) } });
      setPhase("idle");
      recordingActiveRef.current = false;
      // record() 자체가 실패하면 prepareRecording에서 잡고 있던 세션이 남으므로
      // 여기서 명시적으로 회복한다.
      try { await releaseRecordingSession(); } catch {}
    }
  }, [bpm, startMetronomeClicks, releaseRecordingSession]);

  const probeDurationSec = useCallback(async (uri: string): Promise<number> => {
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
        if (typeof d === "number" && d > 0 && isFinite(d)) {
          clearInterval(tick);
          finish(d);
        } else if (Date.now() - startedAt > 4000) {
          clearInterval(tick);
          finish(0);
        }
      }, 80);
    });
  }, []);

  const handleEditExisting = useCallback(async () => {
    if (!existingUri) return;
    const [rawUri, trimFragment] = existingUri.split("#t=");
    setPhase("loading");
    setLoadingMessage(t("noteRecorder", "loadingAudio"));
    const durationSec = await probeDurationSec(rawUri);
    if (durationSec <= 0) {
      Alert.alert(t("noteRecorder", "error"), t("noteRecorder", "loadError"));
      setPhase("idle");
      setLoadingMessage("");
      return;
    }
    let startMs = 0;
    let endMs = durationSec * 1000;
    if (trimFragment) {
      const [savedStart, savedEnd] = trimFragment.split(",").map(Number);
      if (Number.isFinite(savedStart) && savedStart >= 0) startMs = savedStart;
      if (Number.isFinite(savedEnd) && savedEnd > startMs) endMs = savedEnd;
    }
    sourceTypeRef.current = existingSource;
    try { await adoptDraftAudio(rawUri); }
    catch {
      Alert.alert(t("noteRecorder", "error"), language === "ko" ? "오디오 임시본을 보관하지 못했습니다." : "Could not preserve this audio in the draft.");
      setPhase("idle");
      setLoadingMessage("");
      return;
    }
    setAudioDuration(durationSec);
    setTrimStart(Math.max(0, Math.min(1, startMs / (durationSec * 1000))));
    setTrimEnd(Math.max(0, Math.min(1, endMs / (durationSec * 1000))));
    setLoadingMessage("");
    setPhase("trimming");
  }, [existingSource, existingUri, probeDurationSec, t, adoptDraftAudio, language]);

  const stopRecording = useCallback(async () => {
    stopMetronomeClicks();
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }

    try {
      await recorderRef.current.stop();
      recordingActiveRef.current = false;
      const uri = recorderRef.current.uri;
      await releaseRecordingSession();

      if (uri) {
        const dur = await probeDurationSec(uri);
        await adoptDraftAudio(uri, undefined, true);
        if (dur > 0) {
          setAudioDuration(dur);
          setTrimEnd(1);
        }
        setPhase("trimming");
        if (Platform.OS !== "web") {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
      } else {
        setPhase("idle");
      }
    } catch (e) {
      captureBreadcrumb({ category: "noteRecorder", message: "stopRecording failed", level: "error", data: { error: String(e) } });
      setPhase("idle");
      // 에러로 stop이 실패해도 세션은 반드시 회복.
      try { await releaseRecordingSession(); } catch {}
    }
  }, [probeDurationSec, stopMetronomeClicks, releaseRecordingSession, adoptDraftAudio]);

  const stopPreview = useCallback(() => {
    // Invalidate previews still waiting for channel conversion/seek/load.
    previewTokenRef.current += 1;
    if (previewWatchRef.current) {
      clearInterval(previewWatchRef.current);
      previewWatchRef.current = null;
    }
    if (metronomeTimerRef.current) {
      clearInterval(metronomeTimerRef.current);
      metronomeTimerRef.current = null;
    }
    stopMetronomeClicks();
    try { previewPlayerRef.current.pause(); } catch {}
    setIsPlayingPreview(false);
  }, [stopMetronomeClicks]);

  const tts = useNoteTts(
    visible && allowTts,
    `${beatIndex}-${subIndex}-${slotIndex}`,
    (result, text) => {
      sourceTypeRef.current = "import";
      ttsSourceUriRef.current = result.uri;
      setSampleName(text.slice(0, 30));
      void adoptDraftAudio(result.uri).then(token => {
        if (!token) return;
        setAudioDuration(result.duration);
        setTrimStart(0);
        setTrimEnd(1);
        setIsTtsDraft(true);
        setPhase("trimming");
      }).catch(() => setCommitError(language === "ko"
        ? "생성한 소리를 임시본으로 보관하지 못했습니다."
        : "Could not preserve generated audio in the draft."));
    },
    stopPreview,
  );
  const openTts = useCallback(() => {
    if (!allowTts) return;
    tts.reset();
    setRecordedUri(null);
    setAudioDuration(0);
    setIsTtsDraft(false);
    setPhase("tts");
    void tts.loadVoices();
  }, [allowTts, tts.reset, tts.loadVoices]);
  const leaveTts = useCallback(() => {
    tts.reset();
    setPhase("idle");
  }, [tts.reset]);
  useEffect(() => {
    if (!allowTts && phase === "tts") leaveTts();
  }, [allowTts, phase, leaveTts]);
  const activeTargetRef = useRef(`${beatIndex}-${subIndex}-${slotIndex}`);
  // A new slot/target must never inherit a draft or eventual generation result.
  useEffect(() => {
    const target = `${beatIndex}-${subIndex}-${slotIndex}`;
    if (activeTargetRef.current !== target) {
      activeTargetRef.current = target;
      ++audioAdoptionEpochRef.current;
      setDraftAudioRef(null);
      setDraftAudioFiles([]);
      setAudioPreparing(false);
      ttsSourceUriRef.current = null;
    }
    setPhase("idle");
    setRecordedUri(null);
    setAudioDuration(0);
    setIsTtsDraft(false);
  }, [visible, beatIndex, subIndex, slotIndex]);

  const playPreview = useCallback(async () => {
    if (!recordedUri || audioDuration === 0) return;

    stopPreview();
    setPreviewError(null);
    const token = ++previewTokenRef.current;

    try {
      // 채널 적용: left/right인 경우 mono → stereo wav를 만들어 그 uri를 재생.
      // 같은 채널을 반복 재생할 때는 캐시된 stereo uri를 재사용한다.
      let effectiveUri = recordedUri;
      if (channel !== "both") {
        const cache = previewStereoCacheRef.current;
        const cached = channel === "left" ? cache.left : cache.right;
        if (cached) {
          effectiveUri = cached;
        } else {
          const built = await buildPreviewUri(recordedUri, channel);
          if (token !== previewTokenRef.current) return;
          effectiveUri = built;
          if (built !== recordedUri) {
            if (channel === "left") cache.left = built;
            else cache.right = built;
          }
        }
      }

      if (token !== previewTokenRef.current) return;
      const player = previewPlayerRef.current;

      const startSec = trimStart * audioDuration;
      const endSec = trimEnd * audioDuration;

      const started = await startNotePreview(player, effectiveUri, startSec, () => token !== previewTokenRef.current, () => {
        player.volume = sampleGain;
        player.shouldCorrectPitch = false;
        player.setPlaybackRate(sampleSpeed);
      });
      if (!started || token !== previewTokenRef.current) return;
      setIsPlayingPreview(true);

      // 1/1 클릭: 미리듣기 시작과 동시에 한 마디 간격으로 클릭 (메트로놈 채널이 off가 아닐 때만)
      if (metronomeChannel !== "off") {
        playClick();
        const measureMs = Math.round((60000 / localBpm) * beatsPerMeasure);
        metronomeTimerRef.current = setInterval(() => {
          playClick();
        }, measureMs);
      }

      const startedAt = Date.now();
      const expectedDurMs = Math.max(50, ((endSec - startSec) * 1000) / sampleSpeed);
      previewWatchRef.current = setInterval(() => {
        try {
          const ct = player.currentTime;
          const elapsed = Date.now() - startedAt;
          if ((typeof ct === "number" && ct >= endSec) || elapsed > expectedDurMs + 600) {
            stopPreview();
          }
        } catch {
          stopPreview();
        }
      }, 50);
    } catch (e) {
      if (token !== previewTokenRef.current) return;
      captureBreadcrumb({ category: "noteRecorder", message: "playPreview failed", level: "warning", data: { error: String(e) } });
      stopPreview();
      const code = e instanceof Error ? e.message : "";
      setPreviewError(code === "previewSeek" ? ttsCopy.previewSeek : code === "previewPlay" ? ttsCopy.previewPlay : ttsCopy.previewLoad);
    }
  }, [recordedUri, trimStart, trimEnd, audioDuration, channel, metronomeChannel, localBpm, beatsPerMeasure, sampleGain, sampleSpeed, playClick, stopMetronomeClicks, stopPreview, ttsCopy]);

  const playPreviewRef = useRef(playPreview);
  useEffect(() => { playPreviewRef.current = playPreview; }, [playPreview]);

  const stopPreviewRef = useRef(stopPreview);
  useEffect(() => { stopPreviewRef.current = stopPreview; }, [stopPreview]);

  const togglePreview = useCallback(() => {
    if (isPlayingPreview) {
      stopPreviewRef.current();
    } else {
      void playPreviewRef.current();
    }
  }, [isPlayingPreview]);

  const handleSlideEnd = useCallback(() => {
    if (autoPreview) {
      void playPreviewRef.current();
    }
  }, [autoPreview]);

  const doSave = useCallback(async (finalMetronomeChannel: MetroChannel) => {
    if (!recordedUri || saveOwnerRef.current !== saveOwner || closedByHandleRef.current) return;
    setCommitError("");
    stopPreview();
    const settleDraftSave = ttsSourceUriRef.current
      ? tts.beginCommit(ttsSourceUriRef.current)
      : (() => {});
    let promotedUri: string | null = null;
    try {
      if (!draftAudioRef) throw new Error("Draft audio reference is missing");
      const durableUri = await promoteSetupDraftFile(draftAudioRef);
      promotedUri = durableUri;
      let saved: void | boolean;
      if (audioDuration > 0) {
        const startMs = Math.floor(trimStart * audioDuration * 1000);
        const endMs = Math.floor(trimEnd * audioDuration * 1000);
        saved = await onSave(`${durableUri}#t=${startMs},${endMs}`, sampleName, sourceTypeRef.current, channel, finalMetronomeChannel, sampleGain, sampleSpeed, settleDraftSave);
      } else {
        saved = await onSave(durableUri, sampleName, sourceTypeRef.current, channel, finalMetronomeChannel, sampleGain, sampleSpeed, settleDraftSave);
      }
      settleDraftSave(saved !== false);
      if (saved !== false) {
        await clearSetupDraft();
        await cleanupSetupDraftFiles(draftAudioFiles);
        setDraftAudioFiles([]);
        setDraftAudioRef(null);
        ttsSourceUriRef.current = null;
      } else {
        if (promotedUri) await cleanupPromotedSetupDraftFile(promotedUri);
        setCommitError(language === "ko" ? "샘플을 저장하지 못했습니다. 임시본은 보존됩니다." : "Could not save the sample. Your draft is preserved.");
      }
    } catch (error) {
      settleDraftSave(false);
      setCommitError(language === "ko" ? "샘플을 저장하지 못했습니다. 임시본은 보존됩니다." : "Could not save the sample. Your draft is preserved.");
      captureBreadcrumb({ category: "noteRecorder", message: "sample save failed", level: "warning", data: { error: String(error) } });
    }
  }, [recordedUri, trimStart, trimEnd, audioDuration, onSave, sampleName, channel, sampleGain, sampleSpeed, tts.beginCommit, saveOwner, clearSetupDraft, draftAudioRef, draftAudioFiles, language, stopPreview]);

  const handleSave = useCallback(() => {
    if (!recordedUri) return;

    const proceedWithChannel = () => {
      const existing = existingMetronomeChannel ?? "both";
      if (metronomeChannel === existing) {
        doSave(metronomeChannel);
        return;
      }

      const title = t("noteRecorder", "syncMetroChannelTitle");
      const message = t("noteRecorder", "syncMetroChannelMsg");
      const applyText = t("noteRecorder", "syncMetroChannelApply");
      const keepText = t("noteRecorder", "syncMetroChannelKeep");

      if (Platform.OS === "web") {
        const applyChange = window.confirm(`${title}\n\n${message}`);
        doSave(applyChange ? metronomeChannel : existing);
        return;
      }

      Alert.alert(title, message, [
        { text: keepText, style: "cancel", onPress: () => doSave(existing) },
        { text: applyText, onPress: () => doSave(metronomeChannel) },
      ]);
    };

    if (localBpm !== bpm) {
      const bpmTitle = t("noteRecorder", "applyPreviewBpmTitle");
      const bpmMsg = t("noteRecorder", "applyPreviewBpmMsg").replace("{bpm}", String(localBpm));
      const applyText = t("noteRecorder", "syncMetroChannelApply");
      const keepText = t("noteRecorder", "syncMetroChannelKeep");

      if (Platform.OS === "web") {
        const apply = window.confirm(`${bpmTitle}\n\n${bpmMsg}`);
        if (apply && onApplyPreviewBpm) onApplyPreviewBpm(localBpm);
        proceedWithChannel();
        return;
      }

      Alert.alert(bpmTitle, bpmMsg, [
        { text: keepText, style: "cancel", onPress: () => proceedWithChannel() },
        {
          text: applyText,
          onPress: () => {
            if (onApplyPreviewBpm) onApplyPreviewBpm(localBpm);
            proceedWithChannel();
          },
        },
      ]);
      return;
    }

    proceedWithChannel();
  }, [recordedUri, metronomeChannel, existingMetronomeChannel, doSave, t, localBpm, bpm, onApplyPreviewBpm]);

  const MAX_DURATION_SEC = 600;
  const MAX_FILE_SIZE_MB = 50;

  const handleImportFile = useCallback(async () => {
    try {
      sourceTypeRef.current = "import";
      setPhase("loading");
      setLoadingProgress(0);
      setLoadingMessage(t("noteRecorder", "selectingFile"));

      const result = await DocumentPicker.getDocumentAsync({
        type: ["audio/*"],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        setPhase("idle");
        setLoadingMessage("");
        return;
      }

      const asset = result.assets[0];
      const fileUri = asset.uri;
      const fileSizeMB = asset.size ? asset.size / (1024 * 1024) : 0;

      if (fileSizeMB > MAX_FILE_SIZE_MB) {
        Alert.alert(t("noteRecorder", "fileTooLarge"), t("noteRecorder", "fileTooLargeMsg").replace("{size}", String(MAX_FILE_SIZE_MB)).replace("{actual}", String(Math.round(fileSizeMB))));
        setPhase("idle");
        setLoadingMessage("");
        return;
      }

      setLoadingMessage(t("noteRecorder", "loadingAudio"));
      setLoadingProgress(0.2);

      const progressInterval = setInterval(() => {
        setLoadingProgress((prev) => Math.min(prev + 0.05, 0.85));
      }, 500);

      const durationSec = await probeDurationSec(fileUri);

      clearInterval(progressInterval);
      setLoadingProgress(0.95);

      if (durationSec > 0) {
        if (durationSec > MAX_DURATION_SEC) {
          Alert.alert(
            t("noteRecorder", "tooLongTitle"),
            t("noteRecorder", "tooLongMsg").replace("{0}", String(Math.floor(durationSec / 60))).replace("{1}", String(Math.round(durationSec % 60)))
          );
          setPhase("idle");
          setLoadingMessage("");
          setLoadingProgress(0);
          return;
        }

        setLoadingProgress(1);
        setLoadingMessage(t("noteRecorder", "ready"));

        await adoptDraftAudio(fileUri, asset.mimeType, true);
        setAudioDuration(durationSec);
        setTrimStart(0);
        setTrimEnd(1);
        setPhase("trimming");
        setLoadingMessage("");
        setLoadingProgress(0);
        if (Platform.OS !== "web") {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
      } else {
        Alert.alert(t("noteRecorder", "error"), t("noteRecorder", "loadError"));
        setPhase("idle");
        setLoadingMessage("");
        setLoadingProgress(0);
      }
    } catch (e) {
      captureBreadcrumb({ category: "noteRecorder", message: "importAudio failed", level: "error", data: { error: String(e) } });
      Alert.alert(t("noteRecorder", "error"), t("noteRecorder", "importError"));
      setPhase("idle");
      setLoadingMessage("");
      setLoadingProgress(0);
    }
  }, [t, probeDurationSec, adoptDraftAudio, language]);

  const handleDelete = useCallback(() => {
    onDelete();
    void (async () => {
      try {
        await clearSetupDraft();
        await cleanupSetupDraftFiles(draftAudioFiles);
      } catch { setCommitError(language === "ko" ? "임시본을 정리하지 못했습니다." : "Could not clear the setup draft."); }
    })();
  }, [onDelete, clearSetupDraft, cleanupSetupDraftFiles, draftAudioFiles, language]);

  const handleClose = useCallback(async () => {
    if (audioPreparing) {
      Alert.alert(t("noteRecorder", "error"), language === "ko" ? "오디오 임시본을 준비 중입니다. 잠시 후 닫아 주세요." : "Audio is still being preserved. Please close again in a moment.");
      return;
    }
    saveOwnerRef.current = { key: "closed" };
    tts.reset();
    closedByHandleRef.current = true;
    try { await flushSetupDraft(); } catch {
      Alert.alert(t("noteRecorder", "error"), language === "ko" ? "임시본을 저장하지 못했습니다. 다시 시도해 주세요." : "Could not save the draft. Please try again.");
      closedByHandleRef.current = false;
      return;
    }
    await cleanup();
    onClose();
  }, [cleanup, onClose, tts.reset, flushSetupDraft, t, language, audioPreparing]);

  const discardSetupDraft = useCallback(async () => {
    const hadLoadError = !!setupDraft.error;
    try {
      ++audioAdoptionEpochRef.current;
      await cleanup();
      await clearSetupDraft({ resume: !hadLoadError });
      await cleanupSetupDraftFiles(draftAudioFiles);
      stopPreview();
      tts.reset();
      setRecordedUri(null);
      setDraftAudioRef(null);
      setDraftAudioFiles([]);
      setAudioPreparing(false);
      setAudioDuration(0);
      setSampleName("");
      setPhase("idle");
      setWizardStep(0);
      if (hadLoadError) await handleClose();
    } catch {
      Alert.alert(t("noteRecorder", "error"), language === "ko" ? "임시본을 버리지 못했습니다." : "Could not discard the draft.");
    }
  }, [clearSetupDraft, cleanupSetupDraftFiles, draftAudioFiles, stopPreview, tts.reset, t, language, setupDraft.error, handleClose, cleanup]);

  useEffect(() => {
    if (!keyboardActionsRef) return;
    keyboardActionsRef.current = {
      isActive: () => visible,
      moveSelection: (direction) => {
        const count = allowTts ? 3 : 2;
        setKeyboardSourceIndex((current) => ((current + (direction < 0 ? count - 1 : 1)) % count) as 0 | 1 | 2);
      },
      confirm: () => {
        if (!visible || !setupDraft.ready || phase !== "idle") return;
        if (keyboardSourceIndex === 0) {
          void startCountdown();
        } else if (keyboardSourceIndex === 1) {
          void handleImportFile();
        } else {
          openTts();
        }
      },
      cancel: () => {
        void handleClose();
      },
    };
    return () => {
      keyboardActionsRef.current = null;
    };
  }, [
    handleClose,
    handleImportFile,
    keyboardActionsRef,
    keyboardSourceIndex,
    phase,
    startCountdown,
    visible,
    openTts,
    allowTts,
    setupDraft.ready,
  ]);

  const countAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: countScale.value }],
    opacity: countOpacity.value,
  }));

  const formatTime = (seconds: number) => {
    const s = Math.floor(seconds);
    const ms = Math.floor((seconds % 1) * 10);
    return `${s}.${ms}`;
  };

  const formatMinSec = (totalSeconds: number) => {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s < 10 ? "0" : ""}${s.toFixed(2)}`;
  };

  const parseMinSec = (text: string): number | null => {
    const cleaned = text.trim();
    if (cleaned.includes(":")) {
      const [minPart, secPart] = cleaned.split(":");
      const mins = parseInt(minPart, 10);
      const secs = parseFloat(secPart);
      if (isNaN(mins) || isNaN(secs)) return null;
      return mins * 60 + secs;
    }
    const val = parseFloat(cleaned);
    if (isNaN(val)) return null;
    return val;
  };

  const [startTimeText, setStartTimeText] = useState("");
  const [endTimeText, setEndTimeText] = useState("");
  const [editingStart, setEditingStart] = useState(false);
  const [editingEnd, setEditingEnd] = useState(false);

  useEffect(() => {
    if (phase === "trimming" && audioDuration > 0) {
      if (!editingStart) setStartTimeText(formatMinSec(trimStart * audioDuration));
      if (!editingEnd) setEndTimeText(formatMinSec(trimEnd * audioDuration));
    }
  }, [phase, trimStart, trimEnd, audioDuration, editingStart, editingEnd]);

  const applyStartTime = useCallback(() => {
    setEditingStart(false);
    if (audioDuration <= 0) return;
    const parsed = parseMinSec(startTimeText);
    if (parsed === null || parsed < 0) return;
    const ratio = Math.max(0, Math.min(parsed / audioDuration, trimEnd - 0.01));
    setTrimStart(ratio);
  }, [startTimeText, audioDuration, trimEnd]);

  const applyEndTime = useCallback(() => {
    setEditingEnd(false);
    if (audioDuration <= 0) return;
    const parsed = parseMinSec(endTimeText);
    if (parsed === null || parsed < 0) return;
    const ratio = Math.min(1, Math.max(parsed / audioDuration, trimStart + 0.01));
    setTrimEnd(ratio);
  }, [endTimeText, audioDuration, trimStart]);

  // Decode a lightweight amplitude envelope for an honest trim preview. Some
  // compressed formats cannot be decoded locally; the empty state still shows
  // a clear selection track instead of pretending a waveform was found.
  useEffect(() => {
    let cancelled = false;
    if (phase !== "trimming" || !recordedUri) {
      setWaveformPeaks([]);
      return;
    }
    void decodeSampleFile(recordedUri).then((pcm) => {
      if (cancelled || !pcm?.length) return;
      const columns = 56;
      const bucket = Math.max(1, Math.floor(pcm.length / columns));
      const peaks = Array.from({ length: columns }, (_, column) => {
        let peak = 0;
        const start = column * bucket;
        const end = Math.min(pcm.length, start + bucket);
        for (let i = start; i < end; i += 1) peak = Math.max(peak, Math.abs(pcm[i]));
        return Math.max(0.08, Math.min(1, peak));
      });
      const max = Math.max(...peaks, 0.01);
      if (!cancelled) setWaveformPeaks(peaks.map((peak) => Math.max(0.08, peak / max)));
    }).catch(() => {
      if (!cancelled) setWaveformPeaks([]);
    });
    return () => { cancelled = true; };
  }, [phase, recordedUri]);

  const trimStartDisplay = (trimStart * audioDuration).toFixed(2);
  const trimEndDisplay = (trimEnd * audioDuration).toFixed(2);
  const trimDuration = ((trimEnd - trimStart) * audioDuration).toFixed(2);

  return (
    <AnimatedModal visible={visible} transparent onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} accessibilityLabel={language === "ko" ? "닫기" : "Close"} />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={0}
          style={styles.keyboardAvoiding}
        >
          <View style={[styles.container, { backgroundColor: C.surface, maxHeight: Math.round(winH * 0.9) }]}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: C.text }]}>
                {t("noteRecorder", "beatNote").replace("{0}", String(beatIndex + 1)).replace("{1}", String(subIndex + 1))}
              </Text>
              <Pressable onPress={handleClose} hitSlop={12}>
                <Ionicons name="close" size={22} color={C.textSecondary} />
              </Pressable>
            </View>
            <View pointerEvents={(setupDraft.ready && !audioPreparing) || !!setupDraft.error ? "auto" : "none"} style={{ flex: 1, minHeight: 0 }}>
            <SetupWizard
              draftLoadFailed={setupDraft.error === "draft-load"}
              testID="note-recorder-setup"
              step={wizardStep}
              onStepChange={next => {
                stopPreview();
                setWizardStep(next);
                if (next === 0 && recordedUri) setPhase("idle");
                else if (next > 0 && recordedUri) setPhase("trimming");
              }}
              onComplete={handleSave}
              onDiscard={() => { void discardSetupDraft(); }}
              busy={audioPreparing || !setupDraft.ready}
              error={commitError || (setupDraft.error ? (language === "ko" ? "임시본을 불러오거나 저장하지 못했습니다." : "Could not load or save this draft.") : undefined)}
              completeLabel={t("noteRecorder", "save")}
              steps={[
                { id: "source", title: language === "ko" ? "슬롯과 소리" : "Slot & sound", summary: sampleName || (recordedUri ? (language === "ko" ? "소리 준비됨" : "Audio ready") : (language === "ko" ? "녹음·파일·음성 중 선택" : "Record, import, or use voice")), valid: !!recordedUri, content: <Text style={{ color: C.textSecondary }}>{language === "ko" ? "샘플 슬롯을 고르고 녹음, 파일 또는 기존 음성 도구를 선택하세요." : "Choose a sample slot, then record, import audio, or use the voice tool."}</Text> },
                { id: "trim", title: language === "ko" ? "트림" : "Trim", summary: recordedUri ? `${trimStartDisplay}s – ${trimEndDisplay}s` : undefined, valid: !!recordedUri && trimEnd > trimStart, content: <Text style={{ color: C.textSecondary }}>{language === "ko" ? "파형 핸들을 움직여 사용할 구간을 정하세요." : "Drag the waveform handles to choose the usable section."}</Text> },
                { id: "preview", title: language === "ko" ? "미리듣기와 저장" : "Preview & save", summary: `${localBpm} BPM · ${channel} · ${sampleName || (language === "ko" ? "이름 없음" : "Untitled")}`, valid: !!recordedUri && trimEnd > trimStart, content: <Text style={{ color: C.textSecondary }}>{language === "ko" ? "채널, 메트로놈, BPM과 탭 템포를 확인하고 이름을 붙이세요." : "Check channel, metronome, BPM and tap tempo, then name the sample."}</Text> },
                { id: "name", title: language === "ko" ? "이름과 저장" : "Name & save", summary: sampleName || (language === "ko" ? "이름 없음" : "Untitled"), valid: !!recordedUri && trimEnd > trimStart, content: null },
              ]}
              review={<Text style={{ color: C.textSecondary }}>{language === "ko" ? "저장 전 기존 샘플은 변경되지 않습니다." : "Your existing sample stays untouched until you finish saving."}</Text>}
            >
              <>
            {onSelectSlot && phase === "idle" && (
              <View style={{ paddingBottom: Spacing.sm }}>
                <Text style={{ color: C.textSecondary, fontSize: FontSize.caption, marginBottom: 5 }}>{t("noteRecorder", "sampleSlots").replace("{0}", String([0, 1, 2].filter((slot) => slotHasSample?.(slot as 0 | 1 | 2)).length))}</Text>
                <View style={{ flexDirection: "row", gap: 6 }}>
                {[0, 1, 2].map((slot) => {
                  const s = slot as 0 | 1 | 2;
                  const occupied = slotHasSample?.(s) ?? false;
                  return (
                    <Pressable
                      key={s}
                      onPress={() => onSelectSlot(s)}
                      accessibilityLabel={(occupied
                        ? t("noteRecorder", "sampleSlotSaved")
                        : t("noteRecorder", "sampleSlotEmpty")).replace("{0}", String(s + 1))}
                      style={{ flex: 1, paddingVertical: Spacing.sm, borderRadius: Radius.sm, alignItems: "center", backgroundColor: s === slotIndex ? C.accent : C.surfaceLight, borderWidth: 1, borderColor: s === slotIndex ? C.accent : C.border }}
                    >
                      <Text style={{ color: s === slotIndex ? onAccentColor(C.accent) : C.text, fontWeight: "600", fontSize: FontSize.caption }}>
                        {s + 1}{occupied ? " ✓" : ""}
                      </Text>
                    </Pressable>
                  );
                })}
                </View>
              </View>
            )}
            <View style={{ flexShrink: 1, minHeight: 0 }}>

          {phase === "idle" && wizardStep === 0 && (
            <View style={styles.content}>
              {!hasExisting && <View style={styles.sourceRow}>
                <Pressable
                  style={[
                    styles.sourceButton,
                    {
                      backgroundColor: keyboardSourceIndex === 0 ? C.accent : C.surfaceLight,
                      borderColor: keyboardSourceIndex === 0 ? C.accent : C.border,
                      borderWidth: 1,
                    },
                  ]}
                  onPress={startCountdown}
                >
                  <Ionicons name="mic" size={24} color={keyboardSourceIndex === 0 ? onAccentColor(C.accent) : C.text} />
                  <Text style={[styles.sourceButtonText, { color: keyboardSourceIndex === 0 ? onAccentColor(C.accent) : C.text }]}>{t("noteRecorder", "record")}</Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.sourceButton,
                    {
                      backgroundColor: keyboardSourceIndex === 1 ? C.accent : C.surfaceLight,
                      borderColor: keyboardSourceIndex === 1 ? C.accent : C.border,
                      borderWidth: 1,
                    },
                  ]}
                  onPress={handleImportFile}
                >
                  <Ionicons name="musical-notes" size={24} color={keyboardSourceIndex === 1 ? onAccentColor(C.accent) : C.text} />
                  <Text style={[styles.sourceButtonText, { color: keyboardSourceIndex === 1 ? onAccentColor(C.accent) : C.text }]}>{t("noteRecorder", "import")}</Text>
                </Pressable>
              </View>}
              {allowTts && <Pressable
                testID="note-recorder-tts"
                accessibilityRole="button"
                accessibilityLabel={ttsCopy.title}
                style={[styles.sourceButton, { width: "100%", borderColor: keyboardSourceIndex === 2 ? C.accent : C.border, borderWidth: 1 }]}
                onPress={openTts}
              >
                <Ionicons name="text-outline" size={20} color={C.text} />
                <Text style={[styles.sourceButtonText, { color: C.text }]}>{ttsCopy.title}</Text>
              </Pressable>}
              {hasExisting && (
                <>
                  <Pressable style={[styles.sourceButton, { width: "100%", borderColor: C.border, borderWidth: 1 }]} onPress={handleEditExisting}>
                    <Ionicons name="create-outline" size={20} color={C.text} />
                    <Text style={[styles.sourceButtonText, { color: C.text }]}>{t("noteRecorder", "editSample")}</Text>
                  </Pressable>
                  <Pressable style={styles.deleteButton} onPress={handleDelete}>
                    <Ionicons name="trash-outline" size={18} color="#FF6B6B" />
                    <Text style={[styles.deleteText]}>{t("noteRecorder", "removeSample")}</Text>
                  </Pressable>
                </>
              )}
            </View>
          )}

          {phase === "tts" && (
            <View style={{ padding: Spacing.lg }}>
              <NoteTtsPanel
                text={tts.text} onTextChange={tts.changeText}
                voices={tts.voices} voiceId={tts.voiceId} onVoiceChange={tts.changeVoice}
                status={tts.status} error={tts.error}
                onGenerate={() => { void tts.generate(); }} onCancel={tts.reset}
                onRetry={() => { void tts.loadVoices(); }} onBack={leaveTts}
              />
            </View>
          )}

          {phase === "loading" && wizardStep === 0 && (
            <View style={styles.content}>
              <ActivityIndicator size="large" color={C.accent} />
              <Text style={styles.hintText}>{loadingMessage || t("noteRecorder", "loadingAudio")}</Text>
              {loadingProgress > 0 && (
                <View style={{ width: "80%", height: 4, backgroundColor: C.overlay10, borderRadius: 2, marginTop: 12, overflow: "hidden" }}>
                  <View style={{ width: `${Math.round(loadingProgress * 100)}%` as any, height: "100%", backgroundColor: C.accent, borderRadius: 2 }} />
                </View>
              )}
              {loadingProgress > 0 && (
                <Text style={[styles.hintText, { fontSize: FontSize.caption, marginTop: 6 }]}>{Math.round(loadingProgress * 100)}%</Text>
              )}
            </View>
          )}

          {phase === "countdown" && wizardStep === 0 && (
            <View style={styles.content}>
              <Animated.View style={[styles.countdownCircle, { borderColor: C.accent }, countAnimStyle]}>
                <Text style={[styles.countdownText, { color: C.accent }]}>{countdownValue}</Text>
              </Animated.View>
              <Text style={styles.hintText}>{t("noteRecorder", "getReady")}</Text>
            </View>
          )}

          {phase === "recording" && wizardStep === 0 && (
            <View style={styles.content}>
              <View style={styles.recordingIndicator}>
                <View style={[styles.recordDot, { backgroundColor: "#FF4444" }]} />
                <Text style={styles.recordingTimeText}>{formatTime(recordDuration)}s</Text>
              </View>
              <View style={styles.recordingBar}>
                <View
                  style={[
                    styles.recordingProgress,
                    { width: `${(recordDuration / MAX_RECORD_SECONDS) * 100}%`, backgroundColor: "#FF4444" },
                  ]}
                />
              </View>
              <Text style={styles.hintText}>{t("noteRecorder", "maxSeconds").replace("{0}", String(MAX_RECORD_SECONDS))}</Text>
              <Pressable
                style={[styles.stopButton, { backgroundColor: "#FF4444" }]}
                onPress={stopRecording}
              >
                <Ionicons name="stop" size={24} color={C.white} />
                <Text style={styles.recordButtonText}>{t("noteRecorder", "stop")}</Text>
              </Pressable>
            </View>
          )}

          {phase === "trimming" && recordedUri && (
            <View style={styles.content}>
              {wizardStep === 1 && <>
              {isTtsDraft && (
                <Pressable testID="note-tts-edit" accessibilityRole="button" onPress={openTts}
                  style={[styles.sourceButton, { borderColor: C.border, borderWidth: 1 }]}>
                  <Ionicons name="text-outline" size={18} color={C.text} />
                  <Text style={[styles.sourceButtonText, { color: C.text }]}>{ttsCopy.regenerate}</Text>
                </Pressable>
              )}
              <Text style={styles.sectionLabel}>{t("noteRecorder", "trimAudio")}</Text>
              <Text style={styles.trimInfo}>
                {t("noteRecorder", "duration").replace("{0}", trimDuration)}
              </Text>

              <View style={styles.trimTimeInputRow}>
                <View style={styles.trimTimeInputGroup}>
                  <Text style={styles.trimTimeLabel}>{t("noteRecorder", "trimStart")}</Text>
                  <TextInput
                    style={[styles.trimTimeInput, { borderColor: C.accent + "60" }]}
                    value={startTimeText}
                    onChangeText={setStartTimeText}
                    onFocus={() => setEditingStart(true)}
                    onBlur={applyStartTime}
                    onSubmitEditing={applyStartTime}
                    keyboardType="decimal-pad"
                    placeholder="0:00.00"
                    placeholderTextColor={C.textTertiary}
                    returnKeyType="done"
                  />
                </View>
                <Text style={styles.trimTimeSeparator}>—</Text>
                <View style={styles.trimTimeInputGroup}>
                  <Text style={styles.trimTimeLabel}>{t("noteRecorder", "trimEnd")}</Text>
                  <TextInput
                    style={[styles.trimTimeInput, { borderColor: C.accent + "60" }]}
                    value={endTimeText}
                    onChangeText={setEndTimeText}
                    onFocus={() => setEditingEnd(true)}
                    onBlur={applyEndTime}
                    onSubmitEditing={applyEndTime}
                    keyboardType="decimal-pad"
                    placeholder="0:00.00"
                    placeholderTextColor={C.textTertiary}
                    returnKeyType="done"
                  />
                </View>
              </View>

              <View style={styles.trimContainer}>
                <View style={styles.waveformBar}>
                  <View style={styles.waveformPeaks} pointerEvents="none">
                    {waveformPeaks.map((peak, index) => (
                      <View
                        key={index}
                        style={{
                          width: `${100 / waveformPeaks.length}%`,
                          height: `${Math.round(16 + peak * 84)}%`,
                          backgroundColor: C.textSecondary + "80",
                        }}
                      />
                    ))}
                  </View>
                  <View
                    style={[
                      styles.trimRegion,
                      {
                        left: `${trimStart * 100}%`,
                        width: `${(trimEnd - trimStart) * 100}%`,
                        backgroundColor: C.accent + "40",
                        borderColor: C.accent,
                      },
                    ]}
                  />
                  {channel !== "both" && (
                    <View
                      pointerEvents="none"
                      style={[
                        styles.channelOverlay,
                        {
                          left: `${trimStart * 100}%`,
                          width: `${(trimEnd - trimStart) * 100}%`,
                        },
                        channel === "left" ? { top: 0, bottom: "50%" } : { top: "50%", bottom: 0 },
                        { backgroundColor: C.accent + "55" },
                      ]}
                    />
                  )}
                  <TrimHandle
                    value={trimStart}
                    onChange={(v) => { setTrimStart(Math.min(v, trimEnd - 0.05)); setEditingStart(false); }}
                    onSlideEnd={handleSlideEnd}
                    color={C.accent}
                    side="left"
                  />
                  <TrimHandle
                    value={trimEnd}
                    onChange={(v) => { setTrimEnd(Math.max(v, trimStart + 0.05)); setEditingEnd(false); }}
                    onSlideEnd={handleSlideEnd}
                    color={C.accent}
                    side="right"
                  />
                </View>
              </View>

              <View style={{ marginTop: Spacing.md }}>
                <Text style={{ color: C.textSecondary, fontSize: FontSize.small, marginBottom: Spacing.xs, textAlign: "center" }}>
                  {`Audio volume · ${Math.round(sampleGain * 100)}%`}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.sm }}>
                  <Pressable
                    onPress={() => setSampleGain((value) => Math.max(0, Math.round((value - 0.1) * 10) / 10))}
                    style={[styles.volumeStepButton, { backgroundColor: C.surfaceLight }]}
                    accessibilityLabel="Decrease audio volume"
                  >
                    <Ionicons name="remove" size={18} color={C.text} />
                  </Pressable>
                  <View style={{ flex: 1, height: Spacing.sm, borderRadius: Radius.xs, overflow: "hidden", backgroundColor: C.overlay10 }}>
                    <View style={{ width: `${sampleGain * 100}%`, height: "100%", backgroundColor: C.accent }} />
                  </View>
                  <Pressable
                    onPress={() => setSampleGain((value) => Math.min(1, Math.round((value + 0.1) * 10) / 10))}
                    style={[styles.volumeStepButton, { backgroundColor: C.surfaceLight }]}
                    accessibilityLabel="Increase audio volume"
                  >
                    <Ionicons name="add" size={18} color={C.text} />
                  </Pressable>
                </View>
              </View>

              <View style={{ marginTop: Spacing.md }}>
                <Text style={{ color: C.textSecondary, fontSize: FontSize.small, marginBottom: Spacing.xs, textAlign: "center" }}>
                  {`Sample speed · ${Math.round(sampleSpeed * 100)}%`}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.sm }}>
                  <Pressable
                    onPress={() => updateSampleSpeed(sampleSpeed - 0.05)}
                    style={[styles.volumeStepButton, { backgroundColor: C.surfaceLight }]}
                    accessibilityLabel="Decrease sample speed"
                  >
                    <Ionicons name="remove" size={18} color={C.text} />
                  </Pressable>
                  <View style={{ flex: 1, height: Spacing.sm, borderRadius: Radius.xs, overflow: "hidden", backgroundColor: C.overlay10 }}>
                    <View style={{ width: `${((sampleSpeed - 0.5) / 1.5) * 100}%`, height: "100%", backgroundColor: C.accent }} />
                  </View>
                  <Pressable
                    onPress={() => updateSampleSpeed(sampleSpeed + 0.05)}
                    style={[styles.volumeStepButton, { backgroundColor: C.surfaceLight }]}
                    accessibilityLabel="Increase sample speed"
                  >
                    <Ionicons name="add" size={18} color={C.text} />
                  </Pressable>
                </View>
              </View>

              <View style={{ flexDirection: "row", justifyContent: "center", gap: Spacing.xs, marginTop: Spacing.sm, alignSelf: "stretch" }}>
                {(["both", "left", "right"] as const).map((opt) => {
                  const active = channel === opt;
                  const label = opt === "left" ? t("noteRecorder", "channel_left") : opt === "right" ? t("noteRecorder", "channel_right") : t("noteRecorder", "channel_both");
                  return (
                    <Pressable
                      key={opt}
                      onPress={() => setChannel(opt)}
                      style={{
                        flex: 1,
                        paddingVertical: Spacing.sm,
                        borderRadius: Radius.md,
                        borderWidth: 1,
                        borderColor: active ? C.accent : C.border,
                        backgroundColor: active ? C.accentDim : C.surface,
                        alignItems: "center",
                      }}
                    >
                      <Text style={{ color: active ? C.accent : C.textSecondary, fontSize: FontSize.small }}>{label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              </>}

              {wizardStep === 2 && <>
              {previewError ? <Text testID="note-recorder-preview-error" accessibilityRole="alert" style={{ color: C.text }}>{previewError}</Text> : null}
              <View style={styles.trimActions}>
                <Pressable
                  style={[styles.previewBtn, { borderColor: autoPreview ? C.accent : C.textSecondary }]}
                  onPress={togglePreview}
                  testID="note-recorder-preview"
                  onLongPress={() => {
                    setAutoPreview((prev) => {
                      const next = !prev;
                      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
                      setPressToast(t("noteRecorder", next ? "autoPreviewOnToast" : "autoPreviewOffToast"));
                      toastTimerRef.current = setTimeout(() => setPressToast(null), 1800);
                      if (Platform.OS !== "web") {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      }
                      return next;
                    });
                  }}
                  delayLongPress={400}
                >
                  <Ionicons
                    name={isPlayingPreview ? "pause" : "play"}
                    size={18}
                    color={autoPreview ? C.accent : C.textSecondary}
                  />
                  <Text style={[styles.previewBtnText, { color: autoPreview ? C.accent : C.textSecondary }]}>
                    {isPlayingPreview ? t("noteRecorder", "playing") : t("noteRecorder", "previewBtn")}
                  </Text>
                </Pressable>
              </View>

              {pressToast && (
                <View style={{ alignItems: "center", marginTop: Spacing.xxs }}>
                  <Text style={{ color: C.accent, fontSize: FontSize.caption }}>{pressToast}</Text>
                </View>
              )}
              {!pressToast && (
                <Text style={{ color: C.textTertiary, fontSize: FontSize.caption, textAlign: "center", marginTop: Spacing.xxs }}>
                  {t("noteRecorder", "autoPreviewLongPressHint")}
                </Text>
              )}

              <View style={{ marginTop: Spacing.sm }}>
                <Text style={{ color: C.textSecondary, fontSize: FontSize.small, marginBottom: Spacing.xs, textAlign: "center" }}>
                  {t("noteRecorder", "metronomeChannel")}
                </Text>
                <View style={{ flexDirection: "row", justifyContent: "center", gap: Spacing.xs, alignSelf: "stretch" }}>
                  {(["both", "left", "right"] as const).map((opt) => {
                    const active = metronomeChannel === opt;
                    const label = opt === "left" ? t("noteRecorder", "channel_left") : opt === "right" ? t("noteRecorder", "channel_right") : t("noteRecorder", "channel_both");
                    return (
                      <Pressable
                        key={opt}
                        onPress={() => setMetronomeChannel((prev) => (prev === opt ? "off" : opt))}
                        style={{
                          flex: 1,
                          paddingVertical: Spacing.sm,
                          borderRadius: Radius.md,
                          borderWidth: 1,
                          borderColor: active ? C.accent : C.border,
                          backgroundColor: active ? C.accentDim : C.surface,
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ color: active ? C.accent : C.textSecondary, fontSize: FontSize.small }}>{label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {metronomeChannel === "off" && (
                  <Text style={{ color: C.textTertiary, fontSize: FontSize.caption, textAlign: "center", marginTop: Spacing.xs }}>
                    {t("noteRecorder", "channel_off")}
                  </Text>
                )}
              </View>

              {metronomeChannel !== "off" && (
                <>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: Spacing.sm, marginTop: Spacing.sm }}>
                    <Text style={{ color: C.textSecondary, fontSize: FontSize.small }}>{t("noteRecorder", "previewBpm")}</Text>
                    <Pressable
                      onPress={() => setLocalBpm((v) => Math.max(30, v - 1))}
                      onLongPress={() => setLocalBpm((v) => Math.max(30, v - 5))}
                      hitSlop={8}
                      style={{ width: 28, height: 28, borderRadius: Radius.sm, backgroundColor: C.surfaceLight, alignItems: "center", justifyContent: "center" }}
                    >
                      <Ionicons name="remove" size={16} color={C.text} />
                    </Pressable>
                    <Text style={{ color: C.text, fontSize: FontSize.body, fontWeight: "600" as const, minWidth: 36, textAlign: "center" }}>{localBpm}</Text>
                    <Pressable
                      onPress={() => setLocalBpm((v) => Math.min(300, v + 1))}
                      onLongPress={() => setLocalBpm((v) => Math.min(300, v + 5))}
                      hitSlop={8}
                      style={{ width: 28, height: 28, borderRadius: Radius.sm, backgroundColor: C.surfaceLight, alignItems: "center", justifyContent: "center" }}
                    >
                      <Ionicons name="add" size={16} color={C.text} />
                    </Pressable>
                    <Pressable
                      onPress={handleSampleTempoTap}
                      accessibilityRole="button"
                      accessibilityLabel={t("noteRecorder", "tapTempoAccessibility")}
                      accessibilityHint={t("noteRecorder", "tapTempoHint")}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                        minHeight: 36,
                        paddingHorizontal: Spacing.md,
                        paddingVertical: Spacing.xs,
                        borderRadius: Radius.md,
                        backgroundColor: C.accentDim,
                        borderWidth: 1,
                        borderColor: C.accent,
                      }}
                      hitSlop={6}
                    >
                      <Ionicons name="finger-print-outline" size={17} color={C.accent} />
                      <Text style={{ color: C.accent, fontSize: FontSize.small, fontWeight: "600" as const }}>
                        {t("noteRecorder", "tapTempo")}
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={{ color: C.textTertiary, fontSize: FontSize.caption, textAlign: "center", marginTop: Spacing.xs, paddingHorizontal: Spacing.sm }}>
                    {t("noteRecorder", "tapTempoHint")}
                  </Text>

                </>
              )}

              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: Spacing.sm }}>
                <Ionicons name="headset-outline" size={14} color={C.textTertiary} />
                <Text style={{ color: C.textTertiary, fontSize: FontSize.caption }}>
                  {t("noteRecorder", "headphonesHint")}
                </Text>
              </View>

              </>}
              {wizardStep === 3 && <View style={styles.nameInputRow}>
                <Ionicons name="pricetag-outline" size={14} color={C.textSecondary} />
                <TextInput
                  testID="note-recorder-name"
                  style={[styles.nameInput, { borderColor: C.accent + "40" }]}
                  value={sampleName}
                  onChangeText={setSampleName}
                  placeholder={t("noteRecorder", "sampleName")}
                  placeholderTextColor={C.textTertiary}
                  returnKeyType="done"
                  maxLength={30}
                />
              </View>}
            </View>
          )}
            </View>
            </>
            </SetupWizard>
          </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </AnimatedModal>
  );
}

function TrimHandle({
  value,
  onChange,
  onSlideEnd,
  color,
  side,
}: {
  value: number;
  onChange: (v: number) => void;
  onSlideEnd?: () => void;
  color: string;
  side: "left" | "right";
}) {
  const onSlideEndRef = useRef(onSlideEnd);
  useEffect(() => { onSlideEndRef.current = onSlideEnd; }, [onSlideEnd]);
  const { colors: C } = useTheme();
  const styles = make_styles(C);
  const containerRef = useRef<View>(null);
  const layoutRef = useRef({ x: 0, width: 0 });

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        containerRef.current?.measureInWindow((x, _y, width) => {
          layoutRef.current = { x, width };
        });
      },
      onPanResponderMove: (e: any) => {
        const { x, width } = layoutRef.current;
        if (width === 0) return;
        const pageX = e.nativeEvent.pageX;
        const ratio = Math.max(0, Math.min(1, (pageX - x) / width));
        onChange(ratio);
      },
      onPanResponderRelease: () => {
        try { onSlideEndRef.current?.(); } catch {}
      },
      onPanResponderTerminate: () => {
        try { onSlideEndRef.current?.(); } catch {}
      },
    })
  ).current;

  return (
    <View
      ref={containerRef}
      style={[StyleSheet.absoluteFill]}
      pointerEvents="box-none"
    >
      <View
        {...panResponder.panHandlers}
        style={[
          styles.trimHandle,
          {
            left: `${value * 100}%`,
            marginLeft: side === "left" ? -10 : -10,
            backgroundColor: color,
          },
        ]}
      >
        <View style={styles.trimHandleLine} />
      </View>
    </View>
  );
}

const make_styles = (C: typeof Colors) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  keyboardAvoiding: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  container: {
    width: "100%",
    maxWidth: 480,
    borderRadius: 16,
    padding: 20,
    flexShrink: 1,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
  },
  title: {
    color: C.text,
    fontSize: 16,
    fontWeight: "700",
  },
  content: {
    alignItems: "center",
    gap: 16,
  },
  sourceRow: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
  },
  sourceButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 18,
    borderRadius: 14,
  },
  sourceButtonText: {
    color: C.white,
    fontSize: 14,
    fontWeight: "600",
  },
  recordButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 30,
  },
  recordButtonText: {
    color: C.white,
    fontSize: 16,
    fontWeight: "600",
  },
  deleteButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: Spacing.sm,
  },
  deleteText: {
    color: "#FF6B6B",
    fontSize: 14,
  },
  countdownCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3,
    justifyContent: "center",
    alignItems: "center",
  },
  countdownText: {
    fontSize: 36,
    fontWeight: "800",
    color: C.text,
  },
  hintText: {
    color: C.textSecondary,
    fontSize: 13,
  },
  recordingIndicator: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  recordDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  recordingTimeText: {
    color: C.text,
    fontSize: 24,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  recordingBar: {
    width: "100%",
    height: 6,
    backgroundColor: C.surfaceLight,
    borderRadius: 3,
    overflow: "hidden",
  },
  recordingProgress: {
    height: "100%",
    borderRadius: 3,
  },
  stopButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 24,
  },
  sectionLabel: {
    color: C.text,
    fontSize: 14,
    fontWeight: "600",
    alignSelf: "flex-start",
  },
  trimInfo: {
    color: C.textSecondary,
    fontSize: FontSize.small,
    fontVariant: ["tabular-nums"],
    alignSelf: "flex-start",
  },
  trimTimeInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    width: "100%",
  },
  trimTimeInputGroup: {
    flex: 1,
    gap: Spacing.xs,
  },
  trimTimeLabel: {
    color: C.textSecondary,
    fontSize: FontSize.caption,
    fontWeight: "600",
  },
  trimTimeInput: {
    backgroundColor: C.surfaceLight,
    color: C.text,
    fontSize: 14,
    fontVariant: ["tabular-nums"],
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 10,
    paddingVertical: Spacing.sm,
    textAlign: "center",
  },
  trimTimeSeparator: {
    color: C.textSecondary,
    fontSize: 16,
    marginTop: 18,
  },
  trimContainer: {
    width: "100%",
    height: 60,
    justifyContent: "center",
  },
  waveformBar: {
    width: "100%",
    height: 40,
    backgroundColor: C.surfaceLight,
    borderRadius: Radius.sm,
    overflow: "visible",
    position: "relative",
  },
    waveformPeaks: {
      ...StyleSheet.absoluteFillObject,
      flexDirection: "row",
      alignItems: "center",
      opacity: 0.65,
    },
    volumeStepButton: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: "center",
      justifyContent: "center",
    },
  trimRegion: {
    position: "absolute",
    top: 0,
    bottom: 0,
    borderWidth: 1,
    borderRadius: Radius.xs,
  },
  channelOverlay: {
    position: "absolute",
    borderRadius: Radius.xs,
  },
  trimHandle: {
    position: "absolute",
    top: -4,
    width: 20,
    height: 48,
    borderRadius: Radius.xs,
    justifyContent: "center",
    alignItems: "center",
  },
  trimHandleLine: {
    width: 2,
    height: 20,
    backgroundColor: C.textSecondary,
    borderRadius: 1,
  },
  trimActions: {
    flexDirection: "row",
    gap: 12,
  },
  previewBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
  },
  previewBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: C.text,
  },
  nameInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    width: "100%",
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  nameInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: Spacing.sm,
    color: C.text,
    fontSize: 13,
  },
  saveRow: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
    marginTop: Spacing.xs,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: C.surfaceLight,
    alignItems: "center",
  },
  cancelBtnText: {
    color: C.textSecondary,
    fontSize: 14,
    fontWeight: "600",
  },
  saveBtn: {
    flex: 1,
    flexDirection: "row",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  saveBtnText: {
    color: C.white,
    fontSize: 14,
    fontWeight: "600",
  },
});
