import React, { useCallback, useEffect, useLayoutEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  Pressable,
  View,
  Text,
  StyleSheet,
  Platform,
  FlatList,
  ScrollView,
  type NativeSyntheticEvent,
  type NativeTouchEvent,
  type PointerEvent,
  type ViewProps,
} from "react-native";
import { releaseSpareAudioPools } from "@/lib/spare-audio-pools";
import { Alert } from "@/lib/alert";
import { AnimatedModal } from "@/components/AnimatedModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "expo-haptics";
import {
  useAudioPlayer,
  useAudioRecorder,
  RecordingPresets,
  type AudioPlayer,
  type AudioSource,
} from "expo-audio";
import { acquireAudioSession, releaseAudioSession } from "@/lib/audio-session";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useScale } from "@/lib/scale";
import { drumPadSize } from "@/lib/landscape-side-layout";
import { Radius, Spacing, FontSize } from "@/constants/tokens";
import { ensurePermission } from "@/lib/permissions";
import { safePlay } from "@/lib/audio-utils";
import { useSetupDraft } from "@/hooks/useSetupDraft";
import { SetupWizard } from "@/components/setup/SetupWizard";
import { setupValuesMatch } from "@/lib/setup-drafts";
import { getActiveProfileId } from "@/lib/profiles";
import {
  cleanupPromotedSetupDraftFile,
  cleanupSetupDraftFiles,
  isSetupDraftFileToken,
  promoteSetupDraftFile,
  releaseSetupDraftFileLease,
  resolveSetupDraftFile,
  storeSetupDraftFile,
} from "@/lib/setup-draft-files";
import {
  DRUM_PAD_COUNT,
  DRUM_KIT_COLS,
  type DrumKitMapping,
  type DrumPadConfig,
  loadDrumKitMapping,
  saveDrumKitMapping,
  createDefaultDrumKitMapping,
  listBuiltinPadOptions,
  getBuiltinPadModule,
  normalizeDrumKitMapping,
} from "@/lib/drum-kit";
import { resolveWebAssetUrl } from "@/lib/audio-renderer";
import { SampleExtractionModal } from "@/components/sample-extraction/SampleExtractionModal";
import type { ExtractedSample } from "@/lib/extracted-sample-types";
import {
  type BuiltinSoundSet,
  type SoundRole,
  type CustomSoundSetConfig,
} from "@/lib/storage";

export interface DrumKitModalProps {
  visible: boolean;
  onClose: () => void;
  onCustomSoundSetsChange?: (sets: Record<string, CustomSoundSetConfig>) => void;
}
type DrumKitSetupSnapshot = { mapping: DrumKitMapping; retiredTokens: string[] };

interface DrumPadHandle {
  play: () => void;
  stop: () => void;
}

interface DrumPadProps {
  index: number;
  config: DrumPadConfig | null;
  bgColor: string;
  borderColor: string;
  textColor: string;
  textTertiary: string;
  accent: string;
  flashing: boolean;
  pressed: boolean;
  size: number;
}

function padSourceToAudioSource(config: DrumPadConfig): AudioSource | null {
  if (config.source.type === "builtin") {
    return getBuiltinPadModule(config.source.setName, config.source.role) as unknown as AudioSource;
  }
  return { uri: config.source.uri };
}

type Translate = ReturnType<typeof useLanguage>["t"];

const builtinSetLabel = (t: Translate, setName: BuiltinSoundSet) => t("soundSets", setName as keyof typeof import("@/lib/i18n.data").translations.soundSets) || setName;
const builtinRoleLabel = (t: Translate, role: SoundRole) =>
  t("beatTypes", role === "strong" ? "strong" : role === "high" ? "accent" : "normal");
const builtinPadLabel = (t: Translate, source: { setName: BuiltinSoundSet; role: SoundRole }) =>
  `${builtinSetLabel(t, source.setName)} · ${builtinRoleLabel(t, source.role)}`;

async function cleanupDraftSource(uri: string): Promise<void> {
  if (isSetupDraftFileToken(uri)) await cleanupSetupDraftFiles([uri]);
  else await FileSystem.deleteAsync(uri, { idempotent: true });
}

function DraftPreview({ config, label, accent, active, onFailure }: {
  config: DrumPadConfig | null; label: string; accent: string; active: boolean; onFailure: (error: unknown) => void;
}) {
  const player = useAudioPlayer(null) as AudioPlayer;
  useEffect(() => {
    if (!active || !config) return;
    let live = true;
    const draftToken = config.source.type !== "builtin" && isSetupDraftFileToken(config.source.uri) ? config.source.uri : null;
    if (config.source.type === "builtin" && Platform.OS === "web") {
      const uri = resolveWebAssetUrl(getBuiltinPadModule(config.source.setName, config.source.role));
      if (uri) {
        try { player.replace({ uri }); } catch (error) { onFailure(error); }
      } else onFailure(new Error("Preview sound is unavailable"));
      return () => { live = false; try { player.pause(); } catch {} };
    }
    void (async () => {
      try {
        if (config.source.type === "builtin") {
          if (live) player.replace(padSourceToAudioSource(config)!);
          return;
        }
        const uri = draftToken ? await resolveSetupDraftFile(draftToken) : config.source.uri;
        if (live && uri) player.replace({ uri });
        else if (draftToken) releaseSetupDraftFileLease(draftToken);
      } catch (error) { if (live) onFailure(error); }
    })();
    return () => {
      live = false;
      try { player.pause(); } catch {}
      if (draftToken) releaseSetupDraftFileLease(draftToken);
    };
  }, [active, config, player, onFailure]);
  return <Pressable accessibilityRole="button" testID="drum-kit-preview" onPress={() => {
    try { player.seekTo(0); } catch {}
    safePlay(player, "drumKit.preview");
  }} style={{ minHeight: 46, justifyContent: "center", padding: 12, borderWidth: 1, borderColor: accent, borderRadius: 10 }}>
    <Text style={{ color: accent, fontWeight: "700" }}>{label}</Text>
  </Pressable>;
}

const DrumPad = React.memo(React.forwardRef<DrumPadHandle, DrumPadProps>(function DrumPad(
  { index, config, bgColor, borderColor, textColor, textTertiary, accent, flashing, pressed, size },
  ref,
) {
  const player = useAudioPlayer(null) as AudioPlayer;
  const { t } = useLanguage();
  const lastSourceRef = useRef<string>("");

  useEffect(() => {
    if (!config) { lastSourceRef.current = ""; return; }
    const key = config.source.type === "builtin"
      ? `b:${config.source.setName}:${config.source.role}`
      : `${config.source.type}:${config.source.uri}`;
    if (key === lastSourceRef.current) return;
    lastSourceRef.current = key;

    if (Platform.OS === "web" && config.source.type === "builtin") {
      // On web, Asset.fromModule().uri may be empty; resolve via Metro's unstable_path API
      const mod = getBuiltinPadModule(config.source.setName, config.source.role);
      const uri = resolveWebAssetUrl(mod as number);
      if (uri) try { player.replace({ uri }); } catch {}
      return;
    }

    const src = padSourceToAudioSource(config);
    if (!src) return;
    try { player.replace(src); } catch {}
  }, [config, player]);

  useImperativeHandle(ref, () => ({
    play() {
      if (!config) return;
      try { player.seekTo(0); } catch {}
      safePlay(player, "drumKit.pad");
    },
    stop() { try { player.pause(); } catch {} },
  }), [config, player]);

  const label = !config ? "" : config.source.type === "builtin"
    ? builtinSetLabel(t, config.source.setName)
    : (config.source.name || (config.source.type === "recording" ? "REC" : "FILE"));
  const labelScale = Math.max(1, Math.min(1.5, size / 80));

  return (
    <View
      pointerEvents="none"
      style={[
        styles.pad,
        {
          width: size, height: size,
          backgroundColor: flashing ? accent + "55" : bgColor,
          borderColor: flashing ? accent : borderColor,
          opacity: pressed ? 0.7 : 1,
        },
        !config && { borderStyle: "dashed" as const },
      ]}
      testID={`drum-pad-${index}`}
    >
      {!config ? (
        <Ionicons name="add" size={Math.max(18, size * 0.35)} color={textTertiary} />
      ) : (
        <>
          <Text style={[styles.padLabel, { color: textColor, fontSize: FontSize.caption * labelScale }]} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
          {config.source.type === "builtin" && (
            <Text style={[styles.padLabel, { color: textTertiary, fontSize: FontSize.micro * labelScale }]} numberOfLines={1} adjustsFontSizeToFit>
              {builtinRoleLabel(t, config.source.role)}
            </Text>
          )}
          {config.source.type !== "builtin" && (
            <Ionicons
              name={config.source.type === "recording" ? "mic" : "document-text-outline"}
              size={Math.max(10, size * 0.18)}
              color={textTertiary}
              style={{ marginTop: Spacing.xxs }}
            />
          )}
        </>
      )}
    </View>
  );
}));

export function DrumKitModal({ visible, onClose, onCustomSoundSetsChange }: DrumKitModalProps) {
  const { colors: C } = useTheme();
  const { t, language } = useLanguage();
  const insets = useSafeAreaInsets();
  const S = useScale();
  // Phone-sized web views leave room for a phone's own bars; wide windows have none.
  const webTopInset = Platform.OS === "web" && !S.isTablet ? 67 : 0;
  const webBottomInset = Platform.OS === "web" && !S.isTablet ? 34 : 0;

  const [mapping, setMapping] = useState<DrumKitMapping>(createDefaultDrumKitMapping());
  const [showSoundLibrary, setShowSoundLibrary] = useState(false);
  useEffect(() => { if (!visible) setShowSoundLibrary(false); }, [visible]);
  // Before the pads load their own 16 players.
  useLayoutEffect(() => { if (visible) releaseSpareAudioPools(); }, [visible]);
  const [retiredTokens, setRetiredTokens] = useState<string[]>([]);
  const [savedMapping, setSavedMapping] = useState<DrumKitMapping>(createDefaultDrumKitMapping());
  const [flashingPads, setFlashingPads] = useState<Set<number>>(new Set());
  const [pressedPads, setPressedPads] = useState<Set<number>>(new Set());
  const [assignSlot, setAssignSlot] = useState<number | null>(null);
  const [showBuiltinPicker, setShowBuiltinPicker] = useState(false);
  const [pendingConfig, setPendingConfig] = useState<DrumPadConfig | null>(null);
  const [assignWizardStep, setAssignWizardStep] = useState(0);
  const [assignmentChosen, setAssignmentChosen] = useState(false);
  const restoredDraft = useRef(false);
  const kitDraft = useSetupDraft<DrumKitSetupSnapshot>({
    id: `drum-kit:${getActiveProfileId()}`,
    enabled: visible,
    snapshot: { mapping, retiredTokens },
    restore: value => { restoredDraft.current = true; setMapping(normalizeDrumKitMapping(value.mapping)); setRetiredTokens(value.retiredTokens); },
    validate: (value): value is DrumKitSetupSnapshot => !!value && typeof value === "object" &&
      Array.isArray((value as DrumKitSetupSnapshot).mapping) && (value as DrumKitSetupSnapshot).mapping.length === DRUM_PAD_COUNT &&
      (value as DrumKitSetupSnapshot).mapping.every(pad => pad === null || !!pad && typeof pad === "object" && !!pad.source) &&
      Array.isArray((value as DrumKitSetupSnapshot).retiredTokens) &&
      (value as DrumKitSetupSnapshot).retiredTokens.every(token => typeof token === "string" && isSetupDraftFileToken(token)),
  });
  const padAssignmentDraft = useSetupDraft<{ slot: number | null; config: DrumPadConfig | null; step: number; chosen?: boolean }>({
    id: `drum-pad-assignment:${getActiveProfileId()}`,
    enabled: visible,
    snapshot: { slot: assignSlot, config: pendingConfig, step: assignWizardStep, chosen: assignmentChosen },
    restore: value => {
      setAssignSlot(value.slot);
      setPendingConfig(value.config);
      setAssignWizardStep(value.step);
      setAssignmentChosen(value.chosen ?? (value.step > 0 || value.config !== null));
    },
    validate: (value): value is { slot: number | null; config: DrumPadConfig | null; step: number; chosen?: boolean } => !!value &&
      typeof value === "object" && (value as {slot?: unknown}).slot !== undefined &&
      ((value as {slot: unknown}).slot === null || Number.isInteger((value as {slot: number}).slot) && (value as {slot: number}).slot >= 0 && (value as {slot: number}).slot < DRUM_PAD_COUNT) &&
      Number.isInteger((value as {step?: unknown}).step) && (value as {step: number}).step >= 0 && (value as {step: number}).step <= 2 &&
      ((value as {chosen?: unknown}).chosen === undefined || typeof (value as {chosen?: unknown}).chosen === "boolean"),
  });
  const [commitError, setCommitError] = useState("");
  const onPreviewFailure = useCallback((error: unknown) => setCommitError(String(error)), []);
  const pendingTokenCleanup = useRef<string[]>([]);

  const padRefs = useRef<{ current: DrumPadHandle | null }[]>(
    Array.from({ length: DRUM_PAD_COUNT }, () => ({ current: null }))
  );
  const activeTouches = useRef<Map<string, number>>(new Map());
  const flashTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const longPressTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const padSizeRef = useRef(0);
  const recordingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const assignmentGeneration = useRef(0);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderRef = useRef(recorder);
  useEffect(() => { recorderRef.current = recorder; }, [recorder]);
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const cleanupCapture = useCallback(() => {
    assignmentGeneration.current++;
    const pending = recordingTimerRef.current !== null;
    if (recordingTimerRef.current) { clearTimeout(recordingTimerRef.current); recordingTimerRef.current = null; }
    if (!pending) return;
    void (async () => {
      try { await recorderRef.current.stop(); } catch {}
      const uri = recorderRef.current.uri;
      if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
      setIsRecordingMic(false);
      await releaseAudioSession("drumKitRec").catch(() => {});
    })();
  }, []);

  useEffect(() => {
    if (!visible) return;
    restoredDraft.current = false;
    void loadDrumKitMapping().then((m) => {
      setSavedMapping(m);
      if (!restoredDraft.current) setMapping(m);
    });
  }, [visible]);

  const persistMapping = useCallback(async (next: DrumKitMapping) => {
    setMapping(next);
  }, []);
  const cleanupTimers = useCallback(() => {
    flashTimers.current.forEach((t) => clearTimeout(t));
    flashTimers.current.clear();
    longPressTimers.current.forEach((t) => clearTimeout(t));
    longPressTimers.current.clear();
  }, []);
  const closeModal = useCallback(async () => {
    try {
      if (kitDraft.ready) await kitDraft.flush();
      if (padAssignmentDraft.ready) await padAssignmentDraft.flush();
    } catch { setCommitError(t("drumKit", "pickerError")); return; }
    cleanupTimers();
    assignmentGeneration.current++;
    padRefs.current.forEach(pad => pad.current?.stop());
    if (recordingTimerRef.current) { clearTimeout(recordingTimerRef.current); recordingTimerRef.current = null; }
    if (isRecordingMic) {
      try { await recorderRef.current.stop(); } catch {}
      const uri = recorderRef.current.uri;
      if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
      setIsRecordingMic(false);
      await releaseAudioSession("drumKitRec").catch(() => {});
    }
    onClose();
  }, [kitDraft, padAssignmentDraft, onClose, t, cleanupTimers, isRecordingMic]);
  const saveKitDraft = useCallback(async () => {
    setCommitError("");
    const promoted: string[] = [];
    const tokens = [...new Set([
      ...pendingTokenCleanup.current,
      ...retiredTokens,
      ...mapping.flatMap(p => p && p.source.type !== "builtin" && isSetupDraftFileToken(p.source.uri) ? [p.source.uri] : []),
    ])];
    let persisted = false;
    try {
      const committed: DrumKitMapping = await Promise.all(mapping.map(async pad => {
        if (!pad || pad.source.type === "builtin" || !isSetupDraftFileToken(pad.source.uri)) return pad;
        const uri = await promoteSetupDraftFile(pad.source.uri);
        if (!uri) throw new Error("Could not promote setup audio");
        promoted.push(uri);
        return { source: { ...pad.source, uri } };
      }));
      await saveDrumKitMapping(committed);
      const verified = await loadDrumKitMapping();
      if (!setupValuesMatch(normalizeDrumKitMapping(verified), normalizeDrumKitMapping(committed))) {
        throw new Error("Saved pad assignments could not be verified");
      }
      persisted = true;
      pendingTokenCleanup.current = tokens;
      setMapping(committed);
      setSavedMapping(committed);
      await kitDraft.clear();
      await padAssignmentDraft.clear();
      await cleanupSetupDraftFiles(pendingTokenCleanup.current);
      pendingTokenCleanup.current = [];
      setRetiredTokens([]);
      await closeModal();
    } catch (e) {
      if (!persisted) await Promise.all(promoted.map(uri => cleanupPromotedSetupDraftFile(uri).catch(() => {})));
      setCommitError(String(e));
    }
  }, [mapping, retiredTokens, kitDraft, padAssignmentDraft, closeModal]);
  const discardKitDraft = useCallback(async () => {
    setCommitError("");
    try {
      await kitDraft.clear();
      await padAssignmentDraft.clear();
      await cleanupSetupDraftFiles(pendingTokenCleanup.current);
      pendingTokenCleanup.current = [];
      const retained = new Set(savedMapping.flatMap(p => p && p.source.type !== "builtin" ? [p.source.uri] : []));
      const abandoned = new Set(mapping.flatMap(p => p && p.source.type !== "builtin" && !retained.has(p.source.uri) ? [p.source.uri] : []));
      retiredTokens.forEach(token => abandoned.add(token));
      if (pendingConfig?.source.type !== "builtin" && pendingConfig?.source.uri && !retained.has(pendingConfig.source.uri)) {
        abandoned.add(pendingConfig.source.uri);
      }
      await Promise.all([...abandoned].map(uri => cleanupDraftSource(uri).catch(() => {})));
      setMapping(savedMapping);
      setPendingConfig(null);
      setAssignSlot(null);
      setAssignWizardStep(0);
      setAssignmentChosen(false);
      await closeModal();
    } catch (e) { setCommitError(String(e)); }
  }, [kitDraft, padAssignmentDraft, savedMapping, mapping, pendingConfig, retiredTokens, closeModal]);

  useEffect(() => {
    const padHandles = padRefs.current;
    if (!visible) {
      cleanupTimers();
      padHandles.forEach(pad => pad.current?.stop());
      cleanupCapture();
      setFlashingPads(new Set());
      setPressedPads(new Set());
      activeTouches.current.clear();
      setAssignSlot(null);
      setShowBuiltinPicker(false);
    }
    return () => {
      cleanupTimers();
      cleanupCapture();
      padHandles.forEach(pad => pad.current?.stop());
    };
  }, [visible, cleanupTimers, cleanupCapture]);

  const hitPadIndex = useCallback((x: number, y: number): number => {
    const ps = padSizeRef.current;
    const step = ps + Spacing.sm;
    const col = Math.floor(x / step);
    const row = Math.floor(y / step);
    if (col < 0 || col >= DRUM_KIT_COLS || row < 0) return -1;
    if ((x - col * step) > ps || (y - row * step) > ps) return -1;
    const idx = row * DRUM_KIT_COLS + col;
    return idx >= 0 && idx < DRUM_PAD_COUNT ? idx : -1;
  }, []);

  const triggerPad = useCallback((padIdx: number) => {
    padRefs.current[padIdx]?.current?.play();
    setFlashingPads((prev) => new Set([...prev, padIdx]));
    const existing = flashTimers.current.get(padIdx);
    if (existing) clearTimeout(existing);
    const ft = setTimeout(() => {
      setFlashingPads((prev) => { const n = new Set(prev); n.delete(padIdx); return n; });
      flashTimers.current.delete(padIdx);
    }, 120);
    flashTimers.current.set(padIdx, ft);
    if (Platform.OS !== "web") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  }, []);

  const releasePad = useCallback((touchId: string) => {
    const padIdx = activeTouches.current.get(touchId);
    activeTouches.current.delete(touchId);
    if (padIdx === undefined) return;
    setPressedPads((prev) => { const n = new Set(prev); n.delete(padIdx); return n; });
    const lpt = longPressTimers.current.get(padIdx);
    if (lpt) { clearTimeout(lpt); longPressTimers.current.delete(padIdx); }
  }, []);

  const pressPad = useCallback((touchId: string, x: number, y: number) => {
    if (!kitDraft.ready || kitDraft.error || !padAssignmentDraft.ready || padAssignmentDraft.error) return;
    if (activeTouches.current.has(touchId)) return;
    const padIdx = hitPadIndex(x, y);
    if (padIdx < 0) return;
    activeTouches.current.set(touchId, padIdx);
    setPressedPads((prev) => new Set([...prev, padIdx]));
    triggerPad(padIdx);
    const lpt = setTimeout(() => {
      setAssignSlot(padIdx);
      setPendingConfig(null);
      setAssignmentChosen(false);
      setAssignWizardStep(0);
      longPressTimers.current.delete(padIdx);
    }, 400);
    longPressTimers.current.set(padIdx, lpt);
  }, [hitPadIndex, triggerPad, kitDraft.ready, kitDraft.error, padAssignmentDraft.ready, padAssignmentDraft.error]);

  const gridHandlers = useMemo<ViewProps>(() => {
    if (Platform.OS === "web") {
      // Browser touches carry no locationX/locationY, and a mouse sends no touches at all.
      const release = (e: PointerEvent) => releasePad(String(e.nativeEvent.pointerId));
      return {
        onPointerDown: (e) => {
          const { pointerId, button, clientX, clientY } = e.nativeEvent;
          if (button !== 0) return;
          const grid = (e.currentTarget as unknown as HTMLElement).getBoundingClientRect();
          pressPad(String(pointerId), clientX - grid.left, clientY - grid.top);
        },
        onPointerUp: release,
        onPointerLeave: release,
        onPointerCancel: release,
      };
    }
    const release = (e: NativeSyntheticEvent<NativeTouchEvent>) => {
      for (const touch of e.nativeEvent.changedTouches) releasePad(touch.identifier);
    };
    return {
      onTouchStart: (e) => {
        for (const touch of e.nativeEvent.changedTouches) pressPad(touch.identifier, touch.locationX, touch.locationY);
      },
      onTouchEnd: release,
      onTouchCancel: release,
    };
  }, [pressPad, releasePad]);

  const updatePendingConfig = useCallback(async (next: DrumPadConfig | null) => {
    const current = pendingConfig;
    if (!current || current.source.type === "builtin") {
      setPendingConfig(next);
      return;
    }
    const currentUri = current.source.uri;
    const sourceUri = (pad: DrumPadConfig | null) => {
      if (!pad || pad.source.type === "builtin") return null;
      return pad.source.uri;
    };
    const nextUri = sourceUri(next);
    const inUse = mapping.some(p => sourceUri(p) === currentUri) || savedMapping.some(p => sourceUri(p) === currentUri);
    if (currentUri !== nextUri && !inUse) {
      if (isSetupDraftFileToken(currentUri)) {
        setRetiredTokens(tokens => tokens.includes(currentUri) ? tokens : [...tokens, currentUri]);
      } else {
        await cleanupDraftSource(currentUri).catch(() => {});
      }
    }
    setPendingConfig(next);
  }, [pendingConfig, mapping, savedMapping]);
  const useLibrarySounds = async (samples: ExtractedSample[], firstPad: number) => {
    if (!visible || !kitDraft.ready || !padAssignmentDraft.ready || assignSlot !== null
      || firstPad < 0 || !Number.isInteger(firstPad) || !samples.length || firstPad + samples.length > DRUM_PAD_COUNT) throw new Error("Invalid pads");
    const owned: string[] = [];
    const owner = assignmentGeneration.current;
    let committed = false;
    try {
      for (const sample of samples) owned.push(await storeSetupDraftFile(sample.sampleUri, "audio/wav"));
      if (owner !== assignmentGeneration.current) throw new Error("Cancelled sound assignment");
      const next = [...mapping], retired: string[] = [];
      samples.forEach((sample, index) => {
        const old = next[firstPad + index];
        if (old && old.source.type !== "builtin" && isSetupDraftFileToken(old.source.uri)) retired.push(old.source.uri);
        next[firstPad + index] = { source: { type: "import", uri: owned[index], name: sample.name } };
      });
      kitDraft.resume(); setMapping(next); setRetiredTokens(current => [...new Set([...current, ...retired])]);
      committed = true; setShowSoundLibrary(false);
    } finally { if (!committed) await cleanupSetupDraftFiles(owned); }
  };

  const handleAssignBuiltin = useCallback((setName: BuiltinSoundSet, role: SoundRole) => {
    if (assignSlot === null || !padAssignmentDraft.ready) return;
    void updatePendingConfig({ source: { type: "builtin", setName, role } }).then(() => {
      setAssignmentChosen(true);
      setAssignWizardStep(1);
      setShowBuiltinPicker(false);
    }).catch(error => setCommitError(String(error)));
  }, [assignSlot, padAssignmentDraft.ready, updatePendingConfig]);

  const handleAssignClear = useCallback(() => {
    if (assignSlot === null || !padAssignmentDraft.ready) return;
    void updatePendingConfig(null).then(() => {
      setAssignmentChosen(true);
      setAssignWizardStep(1);
    }).catch(error => setCommitError(String(error)));
  }, [assignSlot, padAssignmentDraft.ready, updatePendingConfig]);

  const handleAssignFile = useCallback(async () => {
    if (assignSlot === null || !padAssignmentDraft.ready) return;
    let pickedUri: string | null = null;
    const owner = assignmentGeneration.current;
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ["audio/*"], copyToCacheDirectory: true });
      if (result.canceled || !result.assets || result.assets.length === 0) return;
      const a = result.assets[0];
      pickedUri = a.uri;
      const token = await storeSetupDraftFile(a.uri, a.mimeType);
      await FileSystem.deleteAsync(a.uri, { idempotent: true }).catch(() => {});
      pickedUri = null;
      if (owner !== assignmentGeneration.current || !visible) {
        await cleanupSetupDraftFiles([token]);
        return;
      }
      await updatePendingConfig({ source: { type: "import", uri: token, name: a.name || "imported" } });
      setAssignmentChosen(true);
      setAssignWizardStep(1);
    } catch (e) {
      if (pickedUri) await FileSystem.deleteAsync(pickedUri, { idempotent: true }).catch(() => {});
      setCommitError((t("drumKit", "pickerError")) + ` ${String(e)}`);
      Alert.alert(t("drumKit", "pickerError"));
    }
  }, [assignSlot, padAssignmentDraft.ready, t, updatePendingConfig, visible]);

  const handleAssignRecord = useCallback(async () => {
    if (assignSlot === null || !padAssignmentDraft.ready) return;
    const slot = assignSlot;
    const owner = assignmentGeneration.current;
    const granted = await ensurePermission("mic", t);
    if (!granted) {
      Alert.alert(t("drumKit", "micPermissionDenied"));
      return;
    }
    let acquired = false;
    try {
      await acquireAudioSession("drumKitRec", "recording");
      acquired = true;
      await recorderRef.current.prepareToRecordAsync();
      recorderRef.current.record();
      setIsRecordingMic(true);
      recordingTimerRef.current = setTimeout(async () => {
        try { await recorderRef.current.stop(); } catch {}
        try { await releaseAudioSession("drumKitRec"); } catch {}
        const uri = recorderRef.current.uri;
        try {
          if (uri) {
            const token = await storeSetupDraftFile(uri, "audio/m4a");
            await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
            if (owner !== assignmentGeneration.current || !visible) {
              await cleanupSetupDraftFiles([token]);
              return;
            }
            await updatePendingConfig({ source: { type: "recording", uri: token, name: `pad-${slot + 1}` } });
            setAssignmentChosen(true);
            setAssignWizardStep(1);
          }
        } catch (e) {
          if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
          setCommitError(String(e));
        } finally {
          setIsRecordingMic(false);
          recordingTimerRef.current = null;
        }
      }, 2000);
    } catch {
      setIsRecordingMic(false);
      setAssignSlot(null);
      if (acquired) {
        try { await releaseAudioSession("drumKitRec"); } catch {}
      }
    }
  }, [assignSlot, padAssignmentDraft.ready, t, updatePendingConfig, visible]);

  const applyPendingAssignment = useCallback(() => {
    if (assignSlot === null || !padAssignmentDraft.ready) return;
    const next = [...mapping];
    const previous = next[assignSlot];
    next[assignSlot] = pendingConfig;
    if (previous && previous.source.type !== "builtin" && isSetupDraftFileToken(previous.source.uri)) {
      const previousUri = previous.source.uri;
      const stillReferenced = next.some(p => p && p.source.type !== "builtin" && p.source.uri === previousUri) ||
        savedMapping.some(p => p && p.source.type !== "builtin" && p.source.uri === previousUri);
      if (!stillReferenced) setRetiredTokens(items => items.includes(previousUri) ? items : [...items, previousUri]);
    }
    void persistMapping(next);
    setAssignSlot(null);
    setPendingConfig(null);
    setAssignWizardStep(0);
    setAssignmentChosen(false);
  }, [assignSlot, mapping, pendingConfig, persistMapping, padAssignmentDraft, savedMapping]);
  const cancelAssignment = useCallback(async () => {
    cleanupCapture();
    assignmentGeneration.current++;
    try {
      await padAssignmentDraft.clear({ resume: true });
      const pendingUri = pendingConfig && pendingConfig.source.type !== "builtin" ? pendingConfig.source.uri : null;
      if (pendingUri) {
        const sourceUri = (pad: DrumPadConfig | null) => {
          if (!pad || pad.source.type === "builtin") return null;
          return pad.source.uri;
        };
        const active = savedMapping.some(p => sourceUri(p) === pendingUri);
        const staged = mapping.some(p => sourceUri(p) === pendingUri);
        if (!active && !staged) await cleanupDraftSource(pendingUri).catch(() => {});
        if (!active && !staged && isSetupDraftFileToken(pendingUri)) {
          setRetiredTokens(tokens => tokens.filter(token => token !== pendingUri));
        }
      }
      setAssignSlot(null);
      setPendingConfig(null);
      setAssignWizardStep(0);
      setAssignmentChosen(false);
    } catch (e) { setCommitError(String(e)); }
  }, [padAssignmentDraft, pendingConfig, savedMapping, mapping, cleanupCapture]);

  const padSize = useMemo(() => {
    const v = drumPadSize(S, {
      columns: DRUM_KIT_COLS,
      rows: Math.ceil(DRUM_PAD_COUNT / DRUM_KIT_COLS),
      gap: Spacing.sm,
      // Title, sound library button, hint and the two buttons at the bottom.
      reservedHeight: 230 + (insets.top || webTopInset) + (insets.bottom || webBottomInset),
    });
    padSizeRef.current = v;
    return v;
  }, [S, insets.top, insets.bottom, webTopInset, webBottomInset]);
  const stagedPadCount = mapping.reduce((count, pad, index) =>
    count + (JSON.stringify(pad) !== JSON.stringify(savedMapping[index]) ? 1 : 0), 0);

  return (
      <AnimatedModal visible={visible} transparent onRequestClose={() => void closeModal()}>
      <Pressable style={styles.overlay} onPress={() => void closeModal()}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: C.surface,
              borderColor: C.border,
              paddingTop: (insets.top || webTopInset) + Spacing.md,
              paddingBottom: Spacing.lg + (insets.bottom || webBottomInset),
            },
          ]}
          onPress={() => {}}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: C.text }]}>{t("drumKit", "title")}</Text>
            <Pressable
              onPress={() => void closeModal()}
              hitSlop={8}
              testID="drum-kit-close"
              accessibilityRole="button"
              accessibilityLabel={t("drumKit", "close")}
              accessibilityHint={t("drumKit", "closeHint")}
            >
              <Ionicons name="close" size={S.ms(22, 0.4)} color={C.textSecondary} />
            </Pressable>
          </View>

          <View style={{ flex: 1, minHeight: 0 }}>
            <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ paddingBottom: Spacing.md }} showsVerticalScrollIndicator={false}>
              <Pressable testID="drum-sound-library" accessibilityRole="button"
                disabled={!kitDraft.ready || !!kitDraft.error || assignSlot !== null || !padAssignmentDraft.ready}
                onPress={() => setShowSoundLibrary(true)}
                style={{ padding: 12, minHeight: 44, marginBottom: 12, borderWidth: 1, borderColor: C.accent, borderRadius: 10 }}>
                <Text style={{ color: C.accent }}>{t("sampleExtraction", "libraryEntry")}</Text>
              </Pressable>
              <Text style={[styles.hint, { color: C.textSecondary }]}>
                {t("drumKit", "tapToPlay")}
              </Text>
              {stagedPadCount > 0 && <Text accessibilityLiveRegion="polite" style={{ color: C.accent, marginBottom: Spacing.sm }}>
                {`${stagedPadCount} · ${t("drumKit", "assignTitle")}`}
              </Text>}

              <View
                // Touches are matched to exactly DRUM_KIT_COLS columns, so the grid must not wrap at more.
                style={[styles.padGrid, { gap: Spacing.sm, alignSelf: "center", width: padSize * DRUM_KIT_COLS + Spacing.sm * (DRUM_KIT_COLS - 1) }]}
                {...gridHandlers}
              >
                {Array.from({ length: DRUM_PAD_COUNT }).map((_, i) => (
                  <DrumPad
                    ref={padRefs.current[i]}
                    key={`pad-${i}`}
                    index={i}
                    config={savedMapping[i]}
                    bgColor={C.background}
                    borderColor={C.border}
                    textColor={C.text}
                    textTertiary={C.textTertiary}
                    accent={C.accent}
                    flashing={flashingPads.has(i)}
                    pressed={pressedPads.has(i)}
                    size={padSize}
                  />
                ))}
              </View>
            </ScrollView>
            {!!commitError && <Text accessibilityRole="alert" style={{ color: C.danger, paddingTop: Spacing.xs }}>{commitError}</Text>}
            {(!kitDraft.ready || kitDraft.error) && <Text accessibilityRole="alert" style={{ color: C.danger, paddingTop: Spacing.xs }}>
              {kitDraft.error ? t("drumKit", "pickerError") : `${t("drumKit", "title")}…`}
            </Text>}
            <View style={{ flexDirection: "row", gap: Spacing.sm, paddingTop: Spacing.sm, borderTopWidth: 1, borderTopColor: C.border }}>
              <Pressable testID="drum-kit-discard" accessibilityRole="button" disabled={(!kitDraft.ready && kitDraft.error !== "draft-load") || assignSlot !== null}
                onPress={() => void discardKitDraft()} style={[styles.assignItem, { flex: 1, justifyContent: "center", opacity: !kitDraft.ready || assignSlot !== null ? 0.45 : 1 }]}>
                <Text style={[styles.assignItemText, { color: C.textSecondary }]}>
                  {language === "ko" ? "임시본 버리기" : "Discard draft"}
                </Text>
              </Pressable>
              <Pressable testID="drum-kit-save" accessibilityRole="button"
                disabled={!kitDraft.ready || !!kitDraft.error || !padAssignmentDraft.ready || assignSlot !== null}
                onPress={() => void saveKitDraft()}
                style={[styles.assignItem, { flex: 1, justifyContent: "center", borderColor: C.accent, backgroundColor: C.accentDim,
                  opacity: !kitDraft.ready || !!kitDraft.error || !padAssignmentDraft.ready || assignSlot !== null ? 0.45 : 1 }]}>
                <Text style={[styles.assignItemText, { color: C.accent }]}>
                  {language === "ko" ? "저장" : "Save kit"}
                </Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>

      {visible && showSoundLibrary && <SampleExtractionModal onClose={() => setShowSoundLibrary(false)}
        onUse={useLibrarySounds} onCustomSoundSetsChange={onCustomSoundSetsChange} />}
      <AnimatedModal
        visible={assignSlot !== null && !showBuiltinPicker}
        transparent
          onRequestClose={() => void cancelAssignment()}
      >
        <Pressable style={styles.assignBackdrop} onPress={() => !isRecordingMic && void cancelAssignment()}>
          <Pressable style={[styles.assignSheet, { backgroundColor: C.surface, borderColor: C.border }]} onPress={() => {}}>
            <SetupWizard
              draftLoadFailed={padAssignmentDraft.error === "draft-load"}
              testID="drum-pad-assignment-wizard"
              step={assignWizardStep}
              steps={[
                { id: "source", title: t("drumKit", "assignTitle"), summary: assignSlot === null ? "" : `${t("drumKit", "assignTitle")} · ${assignSlot + 1}`, valid: assignmentChosen, content: null },
                { id: "preview", title: t("drumKit", "tapToPlay"), summary: !pendingConfig ? t("drumKit", "clear") : pendingConfig.source.type === "builtin" ? builtinPadLabel(t, pendingConfig.source) : pendingConfig.source.name || pendingConfig.source.type, valid: assignmentChosen, content: null },
              ]}
              onStepChange={next => {
                if (next > 0 && !assignmentChosen) return;
                setAssignWizardStep(next);
              }}
              onComplete={applyPendingAssignment}
              onDiscard={() => void cancelAssignment()}
              busy={!padAssignmentDraft.ready || !!padAssignmentDraft.error || isRecordingMic}
              error={commitError || (padAssignmentDraft.error ? t("drumKit", "pickerError") : undefined)}
              completeLabel={language === "ko" ? "적용" : "Apply"}
              review={<View style={{ gap: Spacing.sm }}>
                <Text style={{ color: C.textSecondary }}>
                  {assignSlot === null ? "" : `${t("drumKit", "assignTitle")} · ${assignSlot + 1}`}
                </Text>
                <Text style={{ color: C.text, fontWeight: "600" }}>
                  {!pendingConfig ? t("drumKit", "clear")
                    : pendingConfig.source.type === "builtin"
                      ? builtinPadLabel(t, pendingConfig.source)
                      : pendingConfig.source.name || pendingConfig.source.type}
                </Text>
                <Text style={{ color: C.textSecondary }}>{t("drumKit", "tapToPlay")}</Text>
              </View>}
            >
              {assignWizardStep === 0 ? (
                isRecordingMic ? (
                  <View style={[styles.statusBox, { borderColor: C.danger, backgroundColor: C.danger + "22", alignSelf: "stretch" }]}>
                    <Text style={[styles.statusText, { color: C.danger }]}>{t("drumKit", "recording")}…</Text>
                  </View>
                ) : (
                  <View style={{ gap: Spacing.sm }}>
                    <Pressable disabled={!kitDraft.ready || !padAssignmentDraft.ready}
                      onPress={() => setShowBuiltinPicker(true)} style={[styles.assignItem, { borderColor: C.border }]} testID="assign-builtin">
                      <MaterialCommunityIcons name="music-circle-outline" size={S.ms(20, 0.4)} color={C.accent} />
                      <Text style={[styles.assignItemText, { color: C.text }]}>{t("drumKit", "sourceBuiltin")}</Text>
                    </Pressable>
                    <Pressable disabled={!kitDraft.ready || !padAssignmentDraft.ready}
                      onPress={handleAssignFile} style={[styles.assignItem, { borderColor: C.border }]} testID="assign-file">
                      <Ionicons name="document-text-outline" size={S.ms(20, 0.4)} color={C.accent} />
                      <Text style={[styles.assignItemText, { color: C.text }]}>{t("drumKit", "sourceFile")}</Text>
                    </Pressable>
                    {Platform.OS !== "web" && <Pressable disabled={!kitDraft.ready || !padAssignmentDraft.ready}
                      onPress={handleAssignRecord} style={[styles.assignItem, { borderColor: C.border }]} testID="assign-record">
                      <Ionicons name="mic-outline" size={S.ms(20, 0.4)} color={C.accent} />
                      <Text style={[styles.assignItemText, { color: C.text }]}>{t("drumKit", "sourceRecord")}</Text>
                    </Pressable>}
                    {assignSlot !== null && mapping[assignSlot] && <Pressable onPress={handleAssignClear}
                      style={[styles.assignItem, { borderColor: C.danger }]}>
                      <Ionicons name="trash-outline" size={S.ms(20, 0.4)} color={C.danger} />
                      <Text style={[styles.assignItemText, { color: C.danger }]}>{t("drumKit", "clear")}</Text>
                    </Pressable>}
                  </View>
                )
              ) : (
                <View style={{ gap: Spacing.sm }}>
                  <Text style={{ color: C.textSecondary }}>
                    {assignSlot === null ? "" : `${t("drumKit", "assignTitle")} · ${assignSlot + 1}`}
                  </Text>
                  <Text style={{ color: C.text, fontWeight: "600" }}>
                    {!pendingConfig ? t("drumKit", "clear")
                      : pendingConfig.source.type === "builtin"
                        ? builtinPadLabel(t, pendingConfig.source)
                        : pendingConfig.source.name || pendingConfig.source.type}
                  </Text>
                  {pendingConfig && <DraftPreview active={visible && !showBuiltinPicker && assignWizardStep === 1}
                    config={pendingConfig} accent={C.accent} label={t("drumKit", "tapToPlay")} onFailure={onPreviewFailure} />}
                </View>
              )}
            </SetupWizard>
          </Pressable>
        </Pressable>
      </AnimatedModal>

      <AnimatedModal
        visible={showBuiltinPicker}
        transparent
        onRequestClose={() => setShowBuiltinPicker(false)}
      >
        <Pressable style={styles.assignBackdrop} onPress={() => setShowBuiltinPicker(false)}>
          <Pressable style={[styles.assignSheet, { backgroundColor: C.surface, borderColor: C.border, maxHeight: "80%" }]} onPress={() => {}}>
            <Text style={[styles.title, { color: C.text }]}>{t("drumKit", "builtinPick")}</Text>
            <FlatList
              data={listBuiltinPadOptions()}
              keyExtractor={(item, i) => `b-${item.setName}-${item.role}-${i}`}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => handleAssignBuiltin(item.setName, item.role)}
                  style={[styles.assignItem, { borderColor: C.border }]}
                >
                  <MaterialCommunityIcons name="music-note" size={S.ms(18, 0.4)} color={C.accent} />
                  <Text style={[styles.assignItemText, { color: C.text }]}>
                    {builtinPadLabel(t, item)}
                  </Text>
                </Pressable>
              )}
            />
          </Pressable>
        </Pressable>
      </AnimatedModal>
    </AnimatedModal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end" as const,
  },
  sheet: {
    height: "88%",
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: Spacing.lg,
    maxHeight: "92%",
  },
  header: {
    flexDirection: "row" as const,
    justifyContent: "space-between" as const,
    alignItems: "center" as const,
    marginBottom: Spacing.sm,
  },
  title: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.subtitle,
    marginBottom: Spacing.xs,
  },
  hint: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.small,
    marginBottom: Spacing.md,
  },
  padGrid: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    maxWidth: "100%",
  },
  pad: {
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    padding: Spacing.xs,
  },
  padLabel: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.caption,
    textAlign: "center" as const,
  },
  statusBox: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    marginBottom: Spacing.md,
    alignItems: "center" as const,
  },
  statusText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.body,
  },
  assignBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center" as const,
    alignItems: "center" as const,
    padding: Spacing.lg,
  },
  assignSheet: {
    width: "100%",
    maxWidth: 420,
    height: "82%",
    maxHeight: "90%",
    minHeight: 0,
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  assignItem: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    borderWidth: 1,
    borderRadius: Radius.md,
  },
  assignItemText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.body,
  },
});
