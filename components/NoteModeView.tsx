import { noteLessonContent, tutorialActions, tutorialTarget, tutorialUi } from "@/lib/tutorial/bridge";
import { NoteStaffProgress } from "@/components/NoteStaffProgress";
import type { NoteNextButtonProps } from "@/hooks/useNoteNextPress";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ActivityIndicator,
  View,
  Text,
  StyleSheet,
  Pressable,
  FlatList,
  Image,
  Modal,
  useWindowDimensions,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { confirmDestructive } from "@/lib/confirm";
import { Alert } from "@/lib/alert";
import { analyzeNoteQueuePremiumAccess, type FeatureAccess } from "@/lib/premium-entitlement";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import Colors from "@/constants/colors";
import { Spacing, Radius, FontSize } from "@/constants/tokens";
import { useTheme } from "@/contexts/ThemeContext";
import { usePlaybackVisual } from "@/contexts/PlaybackVisualContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { PracticeEntry , NoteImageCrop } from "@/lib/storage";
import type { BeatType } from "@/lib/metronome-engine";
import { useScale } from "@/lib/scale";
import type { ScaleValues } from "@/lib/scale";
import { HintBanner } from "@/components/HintTooltip";
import { loadScore } from "@/lib/score-storage";
import type { ScoreDocument } from "@/lib/score-types";
import { ScoreRenderer } from "@/components/ScoreRenderer";
import { ImageFramingModal, PracticeSourcePickerModal } from "@/components/NoteModeModals";
import { reconcileNoteSources } from "@/lib/note-mode-sources";
import { noteQueueEntryRepeats } from "@/lib/note-queue-helpers";
import { clampNoteImageCropToFrame, fitNoteImageFrame, normalizeNoteImageCrop } from "@/lib/note-image-crop";
import { BarPlayButton } from "@/components/BarPlayButton";
import { NoteVideoStage, useVideoText } from "@/components/NoteVideoControls";
import { NoteVideoPreloadPool } from "@/components/NoteVideoPreloadPool";
import { NoteMediaSetup as NoteVideoEditor } from "@/components/NoteMediaSetup";
import { noteVideoSlotKey, selectNoteQueueVideosToPreload } from "@/lib/note-queue-video-preload";
import { noteMediaBpm } from "@/lib/note-media-speed";
import { isNoteAudioSource, readNoteVideo, type NoteVideoAttachment, type VideoDriver, type VideoReading } from "@/lib/note-video";
import type { NoteVideoPlayback } from "@/hooks/useNoteVideoPlayback";
import { NoteQueueNotebookPaper, NoteQueueNotebookPicker } from "./NoteQueueNotebook";
import { AttachedNotebookPaper, type NotebookAudioClock } from "./AttachedNotebookPaper";
import { createQueueNotebook, usesNotebookAudio, type NoteQueueNotebook } from "@/lib/note-queue-notebook";
import { NoteAttachmentChooser } from "./NoteAttachmentChooser";
import type { PracticeCameraStatus } from "@/lib/practice-camera-types";

interface NoteModeViewProps {
  queue: PracticeEntry[];
  barEntries: PracticeEntry[];
  playMode: "once" | "loop" | "random";
  currentIndex: number;
  isPlaying: boolean;
  loading?: boolean;
  currentBeat: number;
  activeSubNote: number;
  /** 현재 재생 중인 엔트리의 완료된 마디 수 (0-based) */
  playingBarIdx?: number;
  onAddToQueue: (entry: PracticeEntry) => void;
  onRemoveFromQueue: (index: number) => void;
  onReorderQueue: (fromIndex: number, toIndex: number) => void;
  onInsertNext: (entry: PracticeEntry) => void;
  onPlayModeChange: (mode: "once" | "loop" | "random") => void;
  onTogglePlay: () => void;
  nextButtonProps?: NoteNextButtonProps & { accessibilityHint: string };
  onSave: () => Promise<boolean>;
  onReset: () => void;
  onExitNoteMode: () => void;
  onQueueItemImageChange?: (index: number, imageUri: string | undefined, crop?: NoteImageCrop) => void;
  onQueueItemVideoChange?: (index: number, video?: NoteVideoAttachment) => void;
  onQueueNotebookLayout?: (index: number, item?: NoteQueueNotebook) => void;
  notebookPlayback?: { row: number; measure: number; preparing: boolean };
  readNotebookClock?: () => NotebookAudioClock | null;
  videoSession?: NoteVideoPlayback | null;
  upcomingRandomIndices?: number[];
  onVideoDriver?: (key: number, driver: VideoDriver | null) => void;
  onVideoReading?: (key: number, reading: VideoReading) => void;
  onVideoSeek?: (seconds: number) => void;
  onVideoClose?: () => void;
  onLoadPracticeSources?: () => Promise<PracticeEntry[]>;
  onSourceSelectionChange?: (entries: PracticeEntry[]) => void;
  onOpenSettings?: () => void;
  previewSoundSet?: string;
  previewMasterVolume?: number;
  previewDenominator?: 2 | 4 | 8;
  noteCameraStatus?: PracticeCameraStatus;
  noteCameraElapsedSec?: number;
  noteCountInBeat?: number | null;
  onOpenNoteCamera?: () => void;
  onResumeNoteCameraWithCountIn?: () => void;
  onStopNoteCamera?: () => void;
  noteRecordMediaEnabled?: boolean;
  noteRecordMetronomeEnabled?: boolean;
  onChangeNoteRecordAudio?: (patch: {
    noteRecordMediaEnabled?: boolean;
    noteRecordMetronomeEnabled?: boolean;
  }) => void;
  onOpenScheduledStart?: () => void;
  noteCameraAccess?: FeatureAccess;
  onOpenCameraLocked?: () => void;
  staffNotebookAccess?: FeatureAccess;
  onOpenNotebookLocked?: () => void;
  onPlayFreeQueueOnly?: () => void;
}

export const NOTE_SOURCE_HEADER_LAYOUT = {
  gap: 6,
  bottomGap: 6,
} as const;

const BEAT_COLORS: Record<BeatType, string> = {
  accent: "#D4A846",
  normal: "#8B949E",
  mute: "#30363D",
  strong: "#F0883E",
};

function BeatDots({ beatTypes, size = 6 }: { beatTypes: BeatType[]; size?: number }) {
  const { colors: C } = useTheme();
  const S = useScale();
  const styles = useMemo(() => make_styles(C, S), [C, S]);
  return (
    <View style={{ flexDirection: "row", gap: S.ms(2, 0.3) }}>
      {beatTypes.slice(0, 12).map((bt, i) => (
        <View
          key={i}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: BEAT_COLORS[bt] || C.textSecondary,
          }}
        />
      ))}
      {beatTypes.length > 12 && (
        <Text style={{ fontSize: S.ms(8, 0.3), color: C.textTertiary }}>+{beatTypes.length - 12}</Text>
      )}
    </View>
  );
}

function MiniScorePreview({
  scoreId,
  currentMeasureIdx,
  previewUnit = "measure",
  phraseSize = 4,
  width = 52,
  height = 40,
}: {
  scoreId: string;
  currentMeasureIdx?: number;
  previewUnit?: "measure" | "phrase";
  phraseSize?: number;
  width?: number;
  height?: number;
}) {
  const { colors: C } = useTheme();
  const [scoreDoc, setScoreDoc] = useState<ScoreDocument | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadScore(scoreId).then((doc) => {
      if (!cancelled) {
        setScoreDoc(doc);
        setLoading(false);
      }
    }).catch(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [scoreId]);

  if (loading) {
    return (
      <View style={{ width, height, justifyContent: "center", alignItems: "center" }}>
        <View style={{ width: 8, height: 8, borderRadius: Radius.xs, backgroundColor: C.textTertiary }} />
      </View>
    );
  }

  if (!scoreDoc) {
    return (
      <View style={{ width, height, justifyContent: "center", alignItems: "center" }}>
        <Ionicons name="document-outline" size={14} color={C.textTertiary} />
      </View>
    );
  }

  // 악구 단위: 현재 마디가 속한 악구의 첫 마디를 강조
  const effectiveMeasureIdx =
    currentMeasureIdx === undefined
      ? undefined
      : previewUnit === "phrase"
        ? Math.floor(currentMeasureIdx / Math.max(1, phraseSize)) * Math.max(1, phraseSize)
        : currentMeasureIdx;

  const renderWidth = width * 3;
  const scale = width / renderWidth;
  const shiftX = -(renderWidth * (1 - scale)) / 2;
  const shiftY = -(height * 3 * (1 - scale)) / 2;
  return (
    <View style={{ width, height, overflow: "hidden", borderRadius: 2 }}>
      <View
        style={{
          width: renderWidth,
          transform: [
            { translateX: shiftX },
            { translateY: shiftY },
            { scale },
          ],
        }}
      >
        <ScoreRenderer
          doc={scoreDoc}
          containerWidth={renderWidth}
          playheadMeasureIdx={effectiveMeasureIdx}
          showPlayhead={false}
          showPartNames={false}
        />
      </View>
    </View>
  );
}

function FramedPracticeImage({
  uri,
  crop,
  style,
}: {
  uri: string;
  crop?: NoteImageCrop;
  style: StyleProp<ViewStyle>;
}) {
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [image, setImage] = useState({ width: 0, height: 0 });
  const { colors: C } = useTheme();

  useEffect(() => {
    let active = true;
    if (typeof Image.getSize !== "function") {
      return () => { active = false; };
    }
    Image.getSize(
      uri,
      (width, height) => {
        if (active) setImage({ width, height });
      },
      () => {
        if (active) setImage({ width: 0, height: 0 });
      },
    );
    return () => { active = false; };
  }, [uri]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setFrame((previous) =>
      previous.width === width && previous.height === height
        ? previous
        : { width, height },
    );
  }, []);

  const normalizedCrop = normalizeNoteImageCrop(crop);
  const fittedFrame = normalizedCrop?.aspectRatio
    ? fitNoteImageFrame(frame.width, frame.height, normalizedCrop.aspectRatio)
    : frame;
  const safeCrop = clampNoteImageCropToFrame(
    normalizedCrop ?? { scale: 1, x: 0, y: 0 },
    image.width,
    image.height,
    fittedFrame.width,
    fittedFrame.height,
  );

  return (
    <View
      pointerEvents="none"
      onLayout={handleLayout}
      style={[style, { overflow: "hidden", backgroundColor: C.background }]}
    >
      <View
        style={{
          width: fittedFrame.width || "100%",
          height: fittedFrame.height || "100%",
          alignSelf: "center",
          marginTop: fittedFrame.height ? (frame.height - fittedFrame.height) / 2 : 0,
          overflow: "hidden",
        }}
      >
        <Image
          source={{ uri }}
          resizeMode="cover"
          style={[
            StyleSheet.absoluteFillObject,
            {
              transform: [
                { scale: safeCrop.scale },
                { translateX: safeCrop.x * fittedFrame.width },
                { translateY: safeCrop.y * fittedFrame.height },
              ],
            },
          ]}
        />
      </View>
    </View>
  );
}

function QueueItem({
  entry,
  index,
  isCurrent,
  isFirst,
  isLast,
  accentColor,
  onRemove,
  onMoveUp,
  onMoveDown,
  onImageChange,
  onImageFrame,
  onNotebook,
  onVideo,
  imageCrop,
  currentMeasureIdx,
  previewUnit,
  phraseSize,
}: {
  entry: PracticeEntry;
  index: number;
  isCurrent: boolean;
  isFirst: boolean;
  isLast: boolean;
  accentColor: string;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onImageChange?: (imageUri: string | undefined) => void;
  onImageFrame?: (imageUri: string | undefined, crop?: NoteImageCrop) => void;
  onNotebook?: () => void;
  onVideo?: () => void;
  imageCrop?: NoteImageCrop;
  currentMeasureIdx?: number;
  previewUnit?: "measure" | "phrase";
  phraseSize?: number;
}) {
  const { colors: C } = useTheme();
  const S = useScale();
  const styles = useMemo(() => make_styles(C, S), [C, S]);
  const { t } = useLanguage();
  const [frameVisible, setFrameVisible] = useState(false);
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [pendingUri, setPendingUri] = useState<string | null>(entry.imageUri ?? null);
  const repeats = noteQueueEntryRepeats(entry);
  const videoText = useVideoText();

  const handlePickImage = useCallback(async () => {
    if (noteLessonContent.photo) { onImageChange?.(noteLessonContent.photo); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: false,
      quality: 0.7,
    });
    if (!result.canceled && result.assets?.[0]) {
       setPendingUri(result.assets[0].uri);
       setFrameVisible(true);
    }
  }, [onImageChange]);

  return (
    <View
      ref={tutorialTarget(`note-item-${index}`)}
      testID={`note-queue-item-${index}`}
      style={[
        styles.queueItem,
        { borderColor: C.border, backgroundColor: C.surfaceLight },
        repeats && { borderColor: accentColor, borderStyle: "dashed" },
        isCurrent && { borderColor: accentColor, borderWidth: 1.5, backgroundColor: "rgba(212,168,70,0.08)" },
      ]}
    >
      <View style={styles.reorderBtns}>
        <Pressable ref={tutorialTarget(`note-up-${index}`)} onPress={onMoveUp} hitSlop={8} disabled={isFirst} style={{ opacity: isFirst ? 0.25 : 1 }}>
          <Ionicons name="chevron-up" size={S.ms(14, 0.4)} color={C.textTertiary} />
        </Pressable>
        <Pressable onPress={onMoveDown} hitSlop={8} disabled={isLast} style={{ opacity: isLast ? 0.25 : 1 }}>
          <Ionicons name="chevron-down" size={S.ms(14, 0.4)} color={C.textTertiary} />
        </Pressable>
      </View>
      <View style={styles.queueIndex}>
        {isCurrent ? (
          <Ionicons name="play" size={S.ms(12, 0.4)} color={accentColor} />
        ) : (
          <Text style={[styles.queueIndexText, isCurrent && { color: accentColor }]}>{index + 1}</Text>
        )}
      </View>
      <Pressable ref={tutorialTarget(`note-thumb-${index}`)} testID={`note-item-attachment-${index}`} accessibilityRole="button"
        accessibilityLabel={videoText("사진·오선노트 선택", "Choose photo or notebook")}
        onPress={entry.scoreId ? undefined : () => setAttachmentOpen(true)} style={styles.queueThumb}>
        {entry.queueNotebook ? <Ionicons name="create-outline" size={20} color={accentColor} /> : entry.scoreId ? (
          <MiniScorePreview
            scoreId={entry.scoreId}
            currentMeasureIdx={isCurrent ? currentMeasureIdx : undefined}
            previewUnit={previewUnit}
            phraseSize={phraseSize}
            width={48}
            height={38}
          />
        ) : entry.imageUri ? (
          <Image source={{ uri: entry.imageUri }} style={styles.queueThumbImg} />
        ) : (
          <Ionicons name="image-outline" size={S.ms(16, 0.4)} color={C.textTertiary} />
        )}
      </Pressable>
      <View style={styles.queueItemInfo}>
        <Text style={[styles.queueItemLabel, isCurrent && { color: accentColor }]} numberOfLines={1}>
          {entry.label}
        </Text>
        <View style={styles.queueItemMeta}>
          <Text style={styles.queueItemBpm}>{entry.bpm} BPM</Text>
          <BeatDots beatTypes={entry.beatTypes} />
        </View>
        {repeats && (
          <View style={styles.queueItemMeta}>
            <Ionicons name="repeat" size={S.ms(13, 0.3)} color={accentColor} />
            <Text style={[styles.queueItemBpm, { color: accentColor }]}>{t("noteMode", "repeatUntilNext")}</Text>
          </View>
        )}
      </View>
      {entry.imageUri && (
        <Pressable onPress={() => { setPendingUri(entry.imageUri ?? null); setFrameVisible(true); }} hitSlop={8} style={{ padding: Spacing.xxs }}>
          <Ionicons name="image" size={S.ms(14, 0.4)} color={accentColor} />
        </Pressable>
      )}
      {onVideo && <Pressable onPress={onVideo} testID={entry.queueNotebook ? `note-item-notebook-${index}` : `note-item-video-${index}`} accessibilityRole="button"
        accessibilityLabel={entry.queueNotebook ? videoText("오선노트 표시 설정", "Notebook display settings") : entry.noteVideo
          ? isNoteAudioSource(entry.noteVideo.source)
            ? videoText("첨부 음원 설정", "Edit attached audio")
            : videoText("첨부 영상 설정", "Edit attached video")
          : videoText("영상·음원 첨부", "Attach video or audio")}
        style={{ padding: 7, minWidth: 32, alignItems: "center" }}>
        <Ionicons name={entry.queueNotebook ? "options-outline" : entry.noteVideo ? isNoteAudioSource(entry.noteVideo.source) ? "musical-notes" : "videocam" : "attach-outline"}
          size={19} color={entry.noteVideo || entry.queueNotebook ? accentColor : C.textSecondary} />
      </Pressable>}
      <Pressable onPress={onRemove} hitSlop={8} style={styles.removeBtn}>
        <Ionicons name="close-circle" size={S.ms(18, 0.4)} color={C.textTertiary} />
      </Pressable>
      {attachmentOpen && <NoteAttachmentChooser close={() => setAttachmentOpen(false)}
        notebook={() => onNotebook?.()} photo={() => {
          if (entry.imageUri) { setPendingUri(entry.imageUri); setFrameVisible(true); }
          else void handlePickImage();
        }} />}
      {pendingUri && <ImageFramingModal visible={frameVisible} uri={pendingUri} crop={entry.imageCrop} onCancel={() => setFrameVisible(false)} onRemove={() => { setFrameVisible(false); setPendingUri(null); onImageFrame?.(undefined); if (!onImageFrame) onImageChange?.(undefined); }} onConfirm={(crop) => { setFrameVisible(false); if (onImageFrame) onImageFrame(pendingUri, crop); else onImageChange?.(pendingUri); }} />}
    </View>
  );
}

function SourceItem({
  entry,
  index,
  accentColor,
  onAdd,
  onInsertNext,
  isPlaying,
}: {
  entry: PracticeEntry;
  index: number;
  accentColor: string;
  onAdd: () => void;
  onInsertNext: () => void;
  isPlaying: boolean;
}) {
  const { colors: C } = useTheme();
  const S = useScale();
  const styles = useMemo(() => make_styles(C, S), [C, S]);
  const { t } = useLanguage();
  return (
    <View ref={tutorialTarget(`note-source-${index}`)} style={styles.sourceItem}>
      <Pressable
        style={({ pressed }) => [styles.sourceItemContent, pressed && { opacity: 0.6 }]}
        onPress={onAdd}
      >
        <View style={styles.sourceItemInfo}>
          <Text style={styles.sourceItemLabel} numberOfLines={1}>{entry.label}</Text>
          <View style={styles.sourceItemMeta}>
            <Text style={styles.sourceItemBpm}>{entry.bpm} BPM</Text>
            <Text style={styles.sourceItemBeats}>{entry.beatsPerMeasure} {t("practiceBook", "beatsUnit")}</Text>
          </View>
        </View>
        <Ionicons name="add-circle-outline" size={S.ms(22, 0.4)} color={accentColor} />
      </Pressable>
      {isPlaying && (
        <Pressable
          onPress={onInsertNext}
          hitSlop={8}
          style={[styles.insertNextBtn, { borderColor: accentColor }]}
        >
          <Ionicons name="arrow-forward" size={S.ms(12, 0.4)} color={accentColor} />
          <Text style={[styles.insertNextText, { color: accentColor }]}>{t("noteMode", "insertNext")}</Text>
        </Pressable>
      )}
    </View>
  );
}



export function NoteModeView({
  queue,
  barEntries,
  playMode,
  currentIndex,
  isPlaying,
  loading = false,
  currentBeat,
  activeSubNote,
  playingBarIdx,
  onAddToQueue,
  onRemoveFromQueue,
  onReorderQueue,
  onInsertNext,
  onPlayModeChange,
  onTogglePlay,
  nextButtonProps,
  onSave,
  onReset,
  onExitNoteMode,
  onQueueItemImageChange,
  onQueueItemVideoChange,
  onQueueNotebookLayout, notebookPlayback, readNotebookClock,
  videoSession, upcomingRandomIndices, onVideoDriver, onVideoReading, onVideoSeek, onVideoClose,
  onLoadPracticeSources,
  onSourceSelectionChange,
  onOpenSettings,
  previewSoundSet = "classic", previewMasterVolume = 1, previewDenominator = 4,
  noteCameraStatus = "idle",
  noteCameraElapsedSec = 0,
  noteCountInBeat = null,
  onOpenNoteCamera,
  onResumeNoteCameraWithCountIn,
  onStopNoteCamera,
  noteRecordMediaEnabled = true,
  noteRecordMetronomeEnabled = true,
  onChangeNoteRecordAudio,
  onOpenScheduledStart,
  noteCameraAccess = "allowed",
  onOpenCameraLocked,
  staffNotebookAccess = "allowed",
  onOpenNotebookLocked,
  onPlayFreeQueueOnly,
}: NoteModeViewProps) {
  const videoText = useVideoText();
  const [videoEditor, setVideoEditor] = useState<number | null>(null);
  const [notebookEditor, setNotebookEditor] = useState<number | "add" | null>(null);
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [noteCameraArmed, setNoteCameraArmed] = useState(false);
  const [onAirPopupVisible, setOnAirPopupVisible] = useState(false);
  const playbackVisual = usePlaybackVisual(isPlaying);
  currentBeat = playbackVisual?.beat ?? currentBeat;
  activeSubNote = playbackVisual?.subBeat ?? activeSubNote;
  const { colors: C } = useTheme();
  const S = useScale();
  const styles = useMemo(() => make_styles(C, S), [C, S]);
  const { t } = useLanguage();
  const { width: winW, height: winH } = useWindowDimensions();
  const isLandscape = winW > winH;
  const [saved, setSaved] = useState(false);

  const handleSaveWithFeedback = useCallback(async () => {
    const ok = await onSave();
    if (ok) {
      tutorialUi.noteSaves += 1;
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    }
  }, [onSave]);
  const [sourceCollapsed, setSourceCollapsed] = useState(false);
  const [previewUnit, setPreviewUnit] = useState<"measure" | "phrase">("measure");
  const [phraseSize, setPhraseSize] = useState(4);
  const [sourcePickerVisible, setSourcePickerVisible] = useState(false);
  const [practiceSources, setPracticeSources] = useState<PracticeEntry[]>(barEntries);
  const [selectedSources, setSelectedSources] = useState<PracticeEntry[]>(barEntries);
  const hasScoreItems = queue.some((e) => !!e.scoreId);
  useEffect(() => setPracticeSources(barEntries), [barEntries]);
  const openSourcePicker = useCallback(async () => {
    const loaded = noteLessonContent.active ? noteLessonContent.sources
      : onLoadPracticeSources ? await onLoadPracticeSources() : barEntries;
    setPracticeSources(loaded);
    setSelectedSources(reconcileNoteSources(barEntries, loaded));
    setSourcePickerVisible(true);
  }, [barEntries, onLoadPracticeSources]);
  const openSourcePickerRef = useRef(openSourcePicker);
  openSourcePickerRef.current = openSourcePicker;
  useEffect(() => {
    tutorialActions.openNotePicker = () => void openSourcePickerRef.current();
    tutorialActions.closeNotePicker = () => setSourcePickerVisible(false);
    return () => { delete tutorialActions.openNotePicker; delete tutorialActions.closeNotePicker; };
  }, []);

  useEffect(() => {
    if (isPlaying) setSourceCollapsed(true);
    else setSourceCollapsed(false);
  }, [isPlaying]);

  const playModeLabels = {
    once: t("noteMode", "playModeOnce"),
    loop: t("noteMode", "playModeLoop"),
    random: t("noteMode", "playModeRandom"),
  };
  const handleReset = useCallback(() => {
    confirmDestructive(t("noteMode", "resetConfirm"), {
      title: t("noteMode", "reset"),
      confirmText: t("noteMode", "reset"),
      cancelText: t("main", "cancel"),
      onConfirm: onReset,
    });
  }, [onReset, t]);

  const openNotebookEditor = useCallback((target: number | "add") => {
    if (staffNotebookAccess === "allowed") {
      setNotebookEditor(target);
      return;
    }
    if (staffNotebookAccess === "locked") {
      onOpenNotebookLocked?.();
      return;
    }
    Alert.alert(t("premium", "appOnlyNoticeTitle"), t("premium", "appOnlyNoticeBody"));
  }, [staffNotebookAccess, onOpenNotebookLocked, t]);

  const handlePlayButtonPress = useCallback(() => {
    if (!isPlaying) {
      const analysis = analyzeNoteQueuePremiumAccess(queue, staffNotebookAccess === "allowed");
      if (analysis.hasLocked) {
        const buttons: Array<{ text: string; style?: "cancel" | "default" | "destructive"; onPress?: () => void }> = [];
        if (staffNotebookAccess === "locked" && onOpenNotebookLocked) {
          buttons.push({
            text: t("premium", "mixedQueueOpenPremium"),
            onPress: onOpenNotebookLocked,
          });
        }
        if (!analysis.allLocked && onPlayFreeQueueOnly) {
          buttons.push({
            text: t("premium", "mixedQueuePlayFree"),
            onPress: onPlayFreeQueueOnly,
          });
        }
        buttons.push({ text: t("main", "cancel"), style: "cancel" });
        const body =
          staffNotebookAccess === "unavailable"
            ? t("premium", "mixedQueueWebOnlyBody")
            : analysis.allLocked
              ? t("premium", "mixedQueueAllLockedBody")
              : t("premium", "mixedQueueBody").replace("{count}", String(analysis.lockedIndices.length));
        Alert.alert(t("premium", "mixedQueueTitle"), body, buttons);
        return;
      }
    }
    if (
      !isPlaying &&
      noteCameraArmed &&
      noteCameraAccess === "allowed" &&
      onOpenNoteCamera &&
      (noteCameraStatus === "idle" || noteCameraStatus === "error")
    ) {
      onOpenNoteCamera();
      return;
    }
    onTogglePlay();
  }, [
    isPlaying,
    queue,
    staffNotebookAccess,
    onOpenNotebookLocked,
    onPlayFreeQueueOnly,
    noteCameraArmed,
    noteCameraAccess,
    noteCameraStatus,
    onOpenNoteCamera,
    onTogglePlay,
    t,
  ]);

  const handleRandomPlayRequest = useCallback(() => {
    onPlayModeChange("random");
    handlePlayButtonPress();
  }, [onPlayModeChange, handlePlayButtonPress]);

  const currentEntry = queue[currentIndex];
  const currentEntryRepeats = currentEntry ? noteQueueEntryRepeats(currentEntry) : false;
  const prevEntry = currentIndex > 0 ? queue[currentIndex - 1] : (playMode === "loop" && queue.length > 0 ? queue[queue.length - 1] : null);
  const nextEntry = currentIndex < queue.length - 1 ? queue[currentIndex + 1] : (playMode === "loop" && queue.length > 0 ? queue[0] : null);
  const totalBeats = Math.max(1, currentEntry?.beatsPerMeasure ?? 1);
  const visibleBeat = currentBeat >= 0 && currentBeat < totalBeats ? currentBeat : -1;
  const activePattern = visibleBeat >= 0
    ? currentEntry?.beatSubdivisions?.[String(visibleBeat)]?.length
      ? currentEntry.beatSubdivisions[String(visibleBeat)]
      : [currentEntry?.beatTypes?.[visibleBeat] ?? "normal"]
    : [];

  const renderBeatProgress = (compact = false, onPhoto = false) => currentEntry?.staffNotation ? (
    <NoteStaffProgress entry={currentEntry} currentBeat={visibleBeat} activeSubNote={activeSubNote} compact={compact || isLandscape}
      label={`${t("noteMode", "beatUnit")} ${visibleBeat >= 0 ? visibleBeat + 1 : "-"} / ${totalBeats}`} />
  ) : (
    <View
      testID="note-beat-progress"
      style={[
        styles.beatProgress,
        compact && styles.beatProgressCompact,
        onPhoto && styles.beatProgressOnPhoto,
      ]}
      accessibilityRole="text"
      accessibilityLabel={`${t("noteMode", "beatUnit")} ${visibleBeat >= 0 ? visibleBeat + 1 : "-"} / ${totalBeats}`}
    >
      <View style={[styles.beatNumberRow, compact && styles.beatNumberRowCompact]}>
        <Text testID="note-current-beat" style={[styles.beatNumber, compact && styles.beatNumberCompact, onPhoto && { color: "#fff" }]}>
          {visibleBeat >= 0 ? visibleBeat + 1 : "—"}
        </Text>
        <Text style={[styles.beatTotal, onPhoto && { color: "rgba(255,255,255,0.76)" }]}>/ {totalBeats}</Text>
      </View>
      <View testID="note-subdivision-progress" style={styles.beatSubdivisionRow}>
        {activePattern.map((type, index) => (
          <View
            key={`${visibleBeat}-${index}`}
            testID={`note-subdivision-${index}`}
            style={[
              styles.beatSubdivisionDot,
              { backgroundColor: BEAT_COLORS[type] || C.textSecondary },
              index === activeSubNote && styles.beatSubdivisionDotActive,
              onPhoto && index !== activeSubNote && { opacity: 0.72 },
            ]}
          />
        ))}
      </View>
    </View>
  );

  const renderPlayingStrip = () => (
    <View style={[styles.playingStrip, isLandscape && { flexDirection: "column" as const }]}>
      <View style={[styles.stripItem, styles.stripItemDim]}>
        {prevEntry ? (
          <>
            {prevEntry.imageUri ? (
              <Image source={{ uri: prevEntry.imageUri }} style={styles.stripThumb} />
            ) : (
              <View style={[styles.stripThumb, styles.stripThumbEmpty]}>
                <Ionicons name="musical-note" size={S.ms(10, 0.4)} color={C.textTertiary} />
              </View>
            )}
            <Text style={styles.stripLabel} numberOfLines={1}>{prevEntry.label}</Text>
          </>
        ) : <View style={{ flex: 1 }} />}
      </View>
      <View
        testID="note-current-entry"
        style={[styles.stripItem, styles.stripItemActive, { borderColor: C.accent }, currentEntryRepeats && { borderStyle: "dashed" }]}
      >
        {currentEntry?.imageUri ? (
          <Image source={{ uri: currentEntry.imageUri }} style={styles.stripThumb} />
        ) : (
          <View style={[styles.stripThumb, styles.stripThumbEmpty, { borderColor: C.accent }]}>
            <Ionicons name={currentEntryRepeats ? "repeat" : "play"} size={S.ms(12, 0.4)} color={C.accent} />
          </View>
        )}
        <Text style={[styles.stripLabel, { color: C.accent, fontFamily: "SpaceGrotesk_600SemiBold" }]} numberOfLines={1}>{currentEntry?.label}</Text>
      </View>
      <View style={[styles.stripItem, styles.stripItemDim]}>
        {nextEntry ? (
          <>
            {nextEntry.imageUri ? (
              <Image source={{ uri: nextEntry.imageUri }} style={styles.stripThumb} />
            ) : (
              <View style={[styles.stripThumb, styles.stripThumbEmpty]}>
                <Ionicons name="musical-note" size={S.ms(10, 0.4)} color={C.textTertiary} />
              </View>
            )}
            <Text style={styles.stripLabel} numberOfLines={1}>{nextEntry.label}</Text>
          </>
        ) : <View style={{ flex: 1 }} />}
      </View>
    </View>
  );

  const videoActive = !!(videoSession && currentEntry && onVideoDriver && onVideoReading && onVideoSeek);
  const editingVideoEntryId = videoEditor !== null ? queue[videoEditor]?.id ?? null : null;
  const preloadSlots = useMemo(() => {
    const selected = selectNoteQueueVideosToPreload({
      queue,
      currentIndex,
      playMode,
      isPlaying: isPlaying || !!videoSession,
      upcomingRandomIndices,
      excludeEntryId: editingVideoEntryId,
    });
    if (videoSession && currentEntry && !selected.some((slot) => slot.entryId === currentEntry.id)) {
      return [
        { key: noteVideoSlotKey(currentEntry.id, videoSession.video), entryId: currentEntry.id, video: videoSession.video },
        ...selected.slice(0, 2),
      ];
    }
    return selected;
  }, [queue, currentIndex, playMode, isPlaying, videoSession, upcomingRandomIndices, editingVideoEntryId, currentEntry]);

  const wrapWithPreloadPool = (content: React.ReactNode) => (
    <View style={styles.container}>
      <View
        pointerEvents={videoActive ? "auto" : "none"}
        style={videoActive
          ? { flex: 1, minHeight: 0, flexDirection: isLandscape ? "row" : "column", gap: Spacing.sm, paddingHorizontal: 10, paddingTop: 10 }
          : styles.hiddenVideoPool}
      >
        {onVideoDriver && onVideoReading && preloadSlots.length > 0 && (
          <NoteVideoPreloadPool
            slots={preloadSlots}
            activeEntryId={videoActive && currentEntry ? currentEntry.id : null}
            activeSession={videoActive ? videoSession : null}
            onActiveDriver={onVideoDriver}
            onActiveReading={onVideoReading}
          />
        )}
        {videoActive && currentEntry?.queueNotebook && (
          <AttachedNotebookPaper
            item={currentEntry.queueNotebook}
            bpm={currentEntry.bpm}
            mediaTimeMs={videoSession.musicalTimeMs ?? 0}
          />
        )}
      </View>
      {content}
    </View>
  );

  if (isPlaying && currentEntry?.queueNotebook && !videoSession && notebookPlayback) {
    return wrapWithPreloadPool(<View testID="note-notebook-playback" style={[styles.container, { gap: Spacing.sm }]}>
      <View style={{ flex: 1, minHeight: 0, flexDirection: isLandscape ? "row" : "column", gap: Spacing.sm }}>
      {currentEntry.imageUri && <FramedPracticeImage uri={currentEntry.imageUri} crop={currentEntry.imageCrop} style={{ flex: 1, minHeight: 0 }} />}
      {usesNotebookAudio(currentEntry)
        ? <NoteQueueNotebookPaper item={currentEntry.queueNotebook} row={notebookPlayback.preparing ? 0 : notebookPlayback.row}
          measure={notebookPlayback.preparing ? 0 : notebookPlayback.measure} />
        : <AttachedNotebookPaper key={`${currentIndex}:${currentEntry.id}`} item={currentEntry.queueNotebook}
          bpm={currentEntry.bpm} readClock={readNotebookClock} />}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontWeight: "700" }} numberOfLines={1}>{currentEntry.label}</Text>
          <Text style={{ color: C.textSecondary }}>{notebookPlayback.preparing
            ? videoText("준비 중…", "Preparing…") : `${currentEntry.bpm} BPM · ${currentIndex + 1}/${queue.length}`}</Text>
        </View>
        <Pressable testID="note-play-button" accessibilityRole="button" accessibilityLabel={t("barModeView", "stopLabel")}
          onPress={onTogglePlay} style={{ padding: 10 }}><Ionicons name="stop" size={23} color={C.accent} /></Pressable>
        {queue.length > 1 && <Pressable testID="note-next-entry" {...nextButtonProps} accessibilityRole="button" accessibilityLabel={t("noteMode", "nextBeat")} style={{ padding: 10 }}><Ionicons name="play-skip-forward" size={23} color={C.accent} /></Pressable>}
      </View>
    </View>);
  }

  if (videoActive) {
    const preparing = videoSession.preparingBuffer;
    const paused = videoSession.paused || (videoSession.reading.phase === "paused" && videoSession.countBeat === null);
    const audioOnly = isNoteAudioSource(videoSession.video.source);
    const label = preparing
      ? videoText("미디어 준비 취소", "Cancel media preparation")
      : audioOnly
        ? (paused ? videoText("음원과 메트로놈 재개", "Resume audio and metronome") : videoText("음원과 메트로놈 일시정지", "Pause audio and metronome"))
        : (paused ? videoText("영상과 메트로놈 재개", "Resume video and metronome") : videoText("영상과 메트로놈 일시정지", "Pause video and metronome"));
    return wrapWithPreloadPool(
      <NoteVideoStage omitPlayer session={videoSession} driver={onVideoDriver} reading={onVideoReading} seek={onVideoSeek} compact={isLandscape}>
        <View style={{ flexDirection: isLandscape ? "row" : "column", alignItems: isLandscape ? "center" : "stretch", gap: Spacing.sm }}>
          <View style={{ flex: isLandscape ? 1 : undefined, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: C.text, fontWeight: "700", fontSize: 16 }} numberOfLines={1}>{currentEntry.label}</Text>
              <Text style={{ color: C.textSecondary }}>{noteMediaBpm(currentEntry.bpm, videoSession.video, videoSession.reading.rate).toFixed(1)} BPM · {currentIndex + 1}/{queue.length}</Text>
            </View>
            <Pressable testID="note-play-button" accessibilityRole="button" accessibilityLabel={label}
              disabled={videoSession.reading.phase === "error"} onPress={onTogglePlay}
              style={{ padding: 10, borderRadius: 9, backgroundColor: C.accent, opacity: videoSession.reading.phase === "error" ? 0.5 : 1 }}>
              {preparing ? <ActivityIndicator size="small" color={C.background} />
                : <Ionicons name={paused ? "play" : "pause"} size={23} color={C.background} />}
            </Pressable>
            {queue.length > 1 && <Pressable testID="note-next-entry" {...nextButtonProps} accessibilityRole="button"
              accessibilityLabel={t("noteMode", "nextBeat")} style={{ padding: 9 }}>
              <Ionicons name="play-skip-forward" size={22} color={C.accent} />
            </Pressable>}
            <Pressable testID="note-video-close" accessibilityRole="button" accessibilityLabel={audioOnly
              ? videoText("음원 재생 종료", "Exit audio playback") : videoText("영상 재생 종료", "Exit video playback")}
              onPress={onVideoClose} style={{ padding: 9 }}>
              <Ionicons name="close" size={24} color={C.textSecondary} />
            </Pressable>
          </View>
          {renderBeatProgress(true)}
        </View>
      </NoteVideoStage>
    );
  }

  if (isPlaying && queue.length > 0) {
    if (isLandscape) {
      const hasImgL = !!currentEntry?.imageUri;
      return wrapWithPreloadPool(
        <View style={[styles.container, { flexDirection: "row" as const }]}>
          {/* 가로모드: 사진이 있으면 전체 배경으로 */}
          {hasImgL && (
            <FramedPracticeImage
              uri={currentEntry!.imageUri!}
              crop={currentEntry?.imageCrop}
              style={StyleSheet.absoluteFillObject}
            />
          )}
          <View style={styles.landscapePlayingLeft}>
            {!hasImgL && (
              <View style={[styles.playingImageArea, { flex: 0, height: S.ms(140, 0.35) }]}>
                <View style={styles.playingImagePlaceholder}>
                  <Ionicons name="musical-notes" size={S.ms(36, 0.4)} color={C.textTertiary} />
                  <Text testID="note-playing-title" style={[styles.playingImagePlaceholderText, { fontSize: S.ms(14, 0.3) }]}>{currentEntry?.label}</Text>
                </View>
              </View>
            )}
          </View>
          <View style={[
            styles.landscapePlayingRight,
            hasImgL && { backgroundColor: "rgba(0,0,0,0.55)" },
          ]}>
            {renderBeatProgress(true, hasImgL)}
            <View style={{ flexDirection: "row" as const, alignItems: "center" as const, gap: S.ms(8, 0.3), marginBottom: S.ms(6, 0.3) }}>
              <View style={[styles.progressBadge, { backgroundColor: hasImgL ? "rgba(0,0,0,0.45)" : C.accent + "22" }]}>
                <Text style={[styles.progressText, { color: hasImgL ? "#fff" : C.accent }]}>{currentIndex + 1}/{queue.length}</Text>
              </View>
              <Pressable
                style={[styles.playButton, { backgroundColor: C.danger, width: S.ms(36, 0.4), height: S.ms(36, 0.4), borderRadius: S.ms(18, 0.4) }]}
                onPress={onTogglePlay}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                accessibilityRole="button"
                accessibilityLabel={t("barModeView", "stopLabel")}
                testID="note-play-button"
              >
                <Ionicons name="stop" size={S.ms(20, 0.4)} color="#fff" />
              </Pressable>
              {queue.length > 1 && (
                <Pressable
                  ref={tutorialTarget("note-next")}
                  testID="note-next-entry" {...nextButtonProps}
                  style={[styles.nextButton, { width: S.ms(44, 0.4), height: S.ms(36, 0.4), borderRadius: S.ms(8, 0.3) }]}
                  hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                  accessibilityRole="button"
                  accessibilityLabel={t("noteMode", "nextBeat")}
                >
                  <Ionicons name="play-skip-forward" size={S.ms(14, 0.3)} color={C.accent} />
                  <Text style={[styles.nextButtonText, { color: C.accent, fontSize: S.ms(9, 0.3) }]}>
                    {t("noteMode", "nextBeat")}
                  </Text>
                </Pressable>
              )}
            </View>
            {renderPlayingStrip()}
          </View>
        </View>
      );
    }

    const hasImg = !!currentEntry?.imageUri;

    return wrapWithPreloadPool(
      <View style={styles.container}>
        {/* 사진 전체 화면 배경 */}
        {hasImg && (
          <FramedPracticeImage
            uri={currentEntry!.imageUri!}
            crop={currentEntry?.imageCrop}
            style={StyleSheet.absoluteFillObject}
          />
        )}

        {/* 가장자리만 부드럽게 어둡혀 사진을 가리지 않고 정보를 읽을 수 있게 한다. */}
        {hasImg && (
          <LinearGradient
            colors={["rgba(4,7,11,0.58)", "rgba(4,7,11,0)"]}
            style={styles.imgScrimTop}
            pointerEvents="none"
          />
        )}

        <View style={styles.header}>
          <View style={[styles.progressBadge, { backgroundColor: hasImg ? "rgba(0,0,0,0.45)" : C.accent + "22" }]}>
            <Text style={[styles.progressText, { color: hasImg ? "#fff" : C.accent }]}>
              {currentIndex + 1}/{queue.length}
            </Text>
          </View>
        </View>

        {hasImg && renderBeatProgress(true, true)}

        {/* 이미지 없을 때만 플레이스홀더 표시 */}
        {!hasImg && (
          <View style={styles.noPhotoStage}>
            <View style={styles.noPhotoCard}>
              <View style={[styles.noPhotoIcon, { backgroundColor: C.accent + "18" }]}>
                <Ionicons name="musical-notes" size={S.ms(24, 0.4)} color={C.accent} />
              </View>
              <Text testID="note-playing-title" style={styles.playingImagePlaceholderText} numberOfLines={2}>{currentEntry?.label}</Text>
              <Text style={styles.nowPlayingBpm}>{currentEntry?.bpm} BPM</Text>
              {renderBeatProgress()}
            </View>
          </View>
        )}

        <View style={{ flex: 1 }} />

        {hasImg && (
          <LinearGradient
            colors={["rgba(4,7,11,0)", "rgba(4,7,11,0.64)"]}
            style={styles.imgScrimBottom}
            pointerEvents="none"
          />
        )}

        <View style={styles.playingStripContainer}>
          {renderPlayingStrip()}
          <View style={{ flexDirection: "row" as const, alignItems: "center" as const, gap: S.ms(8, 0.3) }}>
            <Pressable
              style={[styles.playButton, { backgroundColor: C.danger }]}
              onPress={onTogglePlay}
              accessibilityRole="button"
              accessibilityLabel={t("barModeView", "stopLabel")}
              testID="note-play-button"
            >
              <Ionicons name="stop" size={S.ms(28, 0.4)} color="#fff" />
            </Pressable>
            {queue.length > 1 && (
              <Pressable
                ref={tutorialTarget("note-next")}
                testID="note-next-entry" {...nextButtonProps}
                style={styles.nextButton}
                accessibilityRole="button"
                accessibilityLabel={t("noteMode", "nextBeat")}
              >
                <Ionicons name="play-skip-forward" size={S.ms(18, 0.4)} color={C.accent} />
                <Text style={[styles.nextButtonText, { color: C.accent }]}>
                  {t("noteMode", "nextBeat")}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    );
  }

  const renderQueueSection = () => (
    <>
      <View style={[styles.sectionHeader, isLandscape && { marginBottom: S.ms(2, 0.3) }]}>
        <Text style={[styles.sectionTitle, { color: C.text }, isLandscape && { fontSize: S.ms(11, 0.3) }]}>{t("noteMode", "queue")}</Text>
        <Text style={[styles.sectionCount, { color: C.textTertiary }, isLandscape && { fontSize: S.ms(10, 0.3) }]}>{queue.length} {t("noteMode", "items")}</Text>
      </View>
      {hasScoreItems && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6, paddingHorizontal: Spacing.xxs }}>
          <Text style={{ fontSize: S.ms(11, 0.3), color: C.textTertiary }}>{t("noteMode", "previewUnit")}:</Text>
          <Pressable
            onPress={() => setPreviewUnit("measure")}
            style={[{
              paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xxs, borderRadius: 10,
              backgroundColor: previewUnit === "measure" ? C.accent + "30" : "transparent",
              borderWidth: 1, borderColor: previewUnit === "measure" ? C.accent : C.border,
            }]}
          >
            <Text style={{ fontSize: S.ms(11, 0.3), color: previewUnit === "measure" ? C.accent : C.textTertiary }}>
              {t("noteMode", "previewMeasure")}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setPreviewUnit("phrase")}
            style={[{
              paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xxs, borderRadius: 10,
              backgroundColor: previewUnit === "phrase" ? C.accent + "30" : "transparent",
              borderWidth: 1, borderColor: previewUnit === "phrase" ? C.accent : C.border,
            }]}
          >
            <Text style={{ fontSize: S.ms(11, 0.3), color: previewUnit === "phrase" ? C.accent : C.textTertiary }}>
              {t("noteMode", "previewPhrase")}
            </Text>
          </Pressable>
          {previewUnit === "phrase" && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: Spacing.xs, marginLeft: Spacing.xs }}>
              <Pressable
                onPress={() => setPhraseSize((p) => Math.max(1, p - 1))}
                hitSlop={8}
                style={{ opacity: phraseSize <= 1 ? 0.4 : 1 }}
              >
                <Ionicons name="remove-circle-outline" size={S.ms(16, 0.4)} color={C.textSecondary} />
              </Pressable>
              <Text style={{ fontSize: S.ms(12, 0.3), color: C.text, minWidth: 14, textAlign: "center" as const }}>
                {phraseSize}
              </Text>
              <Pressable
                onPress={() => setPhraseSize((p) => Math.min(16, p + 1))}
                hitSlop={8}
                style={{ opacity: phraseSize >= 16 ? 0.4 : 1 }}
              >
                <Ionicons name="add-circle-outline" size={S.ms(16, 0.4)} color={C.textSecondary} />
              </Pressable>
              <Text style={{ fontSize: S.ms(11, 0.3), color: C.textTertiary }}>{t("noteMode", "phraseMeasures")}</Text>
            </View>
          )}
        </View>
      )}
      <View style={[styles.queueContainer, isLandscape && { marginBottom: 0 }]}>
        {queue.length === 0 ? (
          <View style={styles.emptyQueue}>
            <Pressable testID="note-add-attachment" accessibilityRole="button"
              accessibilityLabel={videoText("사진·오선노트 추가", "Add photo or notebook")}
              onPress={() => setAttachmentOpen(true)} style={{ padding: 14 }}>
              <Ionicons name="image-outline" size={30} color={C.accent} />
              <Text style={{ color: C.accent }}>{videoText("사진 · 오선노트", "Photo · Staff notebook")}</Text>
            </Pressable>
            <Ionicons name="musical-notes-outline" size={S.ms(18, 0.4)} color={C.accent} />
            <Text style={[styles.emptyQueueText, { color: C.textTertiary }]}>{t("noteMode", "emptyQueue")}</Text>
          </View>
        ) : (
          <FlatList
            data={queue}
            keyExtractor={(_, i) => `queue-${i}`}
            renderItem={({ item, index }) => (
              <QueueItem
                entry={item}
                index={index}
                isCurrent={isPlaying && index === currentIndex}
                isFirst={index === 0}
                isLast={index === queue.length - 1}
                accentColor={C.accent}
                onRemove={() => onRemoveFromQueue(index)}
                onMoveUp={() => onReorderQueue(index, index - 1)}
                onMoveDown={() => onReorderQueue(index, index + 1)}
                onImageChange={(uri) => onQueueItemImageChange?.(index, uri)}
                onImageFrame={(uri, crop) => onQueueItemImageChange?.(index, uri, crop)}
                onNotebook={() => openNotebookEditor(index)}
                onVideo={item.queueNotebook ? () => openNotebookEditor(index) : !onQueueItemVideoChange ? undefined : () => setVideoEditor(index)}
                imageCrop={item.imageCrop}
                currentMeasureIdx={isPlaying && index === currentIndex ? playingBarIdx : undefined}
                previewUnit={previewUnit}
                phraseSize={phraseSize}
              />
            )}
            showsVerticalScrollIndicator={false}
            scrollEnabled={queue.length > 0}
          />
        )}
      </View>
    </>
  );

  const renderSourceSection = () => {
    const sourceHeightLimit = Math.max(
      S.ms(72, 0.3),
      Math.min(S.ms(240, 0.3), Math.round(winH * 0.3)),
    );
    const sourceListHeight = Math.min(
      sourceHeightLimit,
      Math.max(S.ms(68, 0.3), barEntries.length * S.ms(64, 0.3)),
    );

    return (
      <>
      <View testID="note-source-section-header" style={styles.sourceSectionTop}>
        <Pressable
          testID="toggle-note-source-section"
          style={styles.sectionHeader}
          onPress={() => setSourceCollapsed(prev => !prev)}
        >
          <View style={styles.sectionHeaderLeft}>
            <Ionicons
              name={sourceCollapsed ? "chevron-forward" : "chevron-down"}
              size={S.ms(14, 0.4)}
              color={C.textSecondary}
            />
            <Text style={[styles.sectionTitle, { color: C.text }]}>{t("noteMode", "source")}</Text>
            {barEntries.length > 0 && (
              <Text style={[styles.sectionCount, { color: C.textTertiary }]}>{barEntries.length}</Text>
            )}
          </View>
        </Pressable>
      </View>
      {!sourceCollapsed && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.xs }}>
          <Pressable
            ref={tutorialTarget("note-load")}
            testID="load-note-practice-sources"
            onPress={openSourcePicker}
            style={[styles.loadSourcesButton, { borderColor: C.accent, flex: 1, justifyContent: "center" }]}
            accessibilityRole="button"
          >
            <Ionicons name="library-outline" size={S.ms(15, 0.4)} color={C.accent} />
            <Text style={styles.loadSourcesButtonText}>{t("noteMode", "loadSources")}</Text>
          </Pressable>
          {onOpenSettings && (
            <Pressable
              onPress={onOpenSettings}
              testID="open-note-settings"
              accessibilityRole="button"
              accessibilityLabel={t("settings", "title")}
              style={({ pressed }) => [
                styles.noteSettingsButton,
                pressed && { opacity: 0.72 },
              ]}
            >
              <Ionicons name="settings-outline" size={18} color={C.textSecondary} />
            </Pressable>
          )}
        </View>
      )}
      {!sourceCollapsed && barEntries.length > 0 && (
        <View ref={tutorialTarget("note-sources")} style={[styles.sourceListFrame, { height: sourceListHeight }]}>
          <View style={styles.sourceContainer} testID="note-queue-source">
            <FlatList
              data={barEntries}
              keyExtractor={(item) => `source-${item.id}`}
              renderItem={({ item, index }) => (
                <SourceItem
                  entry={item}
                  index={index}
                  accentColor={C.accent}
                  onAdd={() => onAddToQueue(item)}
                  onInsertNext={() => onInsertNext(item)}
                  isPlaying={isPlaying}
                />
              )}
              showsVerticalScrollIndicator={false}
            />
          </View>
        </View>
      )}
      <PracticeSourcePickerModal
        visible={sourcePickerVisible}
        entries={practiceSources}
        selected={selectedSources}
        onCancel={() => setSourcePickerVisible(false)}
        onConfirm={(entries) => {
          setSelectedSources(entries);
          setSourcePickerVisible(false);
          onSourceSelectionChange?.(entries);
        }}
      />
      </>
    );
  };

  const renderPlayControls = () => (
    <View
      ref={tutorialTarget("note-toolbar")}
      testID="note-playback-toolbar"
      style={[styles.playControls, isLandscape && { marginBottom: S.ms(4, 0.3) }]}
    >
      <View style={styles.playModeRow}>
        {onOpenNoteCamera && (
          <Pressable
            testID="note-on-air-button"
            disabled={
              noteCameraAccess === "unavailable" ||
              (noteCameraAccess === "allowed" && noteCameraStatus !== "idle" && noteCameraStatus !== "error")
            }
            onPress={() => {
              if (noteCameraAccess === "unavailable") return;
              if (noteCameraAccess === "locked") {
                onOpenCameraLocked?.();
                return;
              }
              setNoteCameraArmed((prev) => !prev);
            }}
            onLongPress={() => {
              if (noteCameraAccess === "unavailable") return;
              if (noteCameraAccess === "locked") {
                onOpenCameraLocked?.();
                return;
              }
              setOnAirPopupVisible(true);
            }}
            delayLongPress={350}
            accessibilityRole={noteCameraAccess === "allowed" ? "switch" : "button"}
            accessibilityState={{
              checked: noteCameraAccess === "allowed" && (noteCameraArmed || noteCameraStatus === "recording"),
              disabled:
                noteCameraAccess === "unavailable" ||
                (noteCameraAccess === "allowed" && noteCameraStatus !== "idle" && noteCameraStatus !== "error"),
            }}
            accessibilityLabel={t("practiceCamera", "onAir")}
            style={({ pressed }) => [
              styles.noteSettingsButton,
              {
                gap: Spacing.xxs,
                borderColor:
                  noteCameraAccess === "unavailable"
                    ? C.border
                    : noteCameraAccess === "allowed" && (noteCameraArmed || noteCameraStatus === "recording")
                      ? "#E5484D"
                      : noteCameraAccess === "locked"
                        ? C.accent
                        : C.border,
                backgroundColor:
                  noteCameraAccess === "allowed" && (noteCameraArmed || noteCameraStatus === "recording")
                    ? "rgba(229,72,77,0.16)"
                    : C.surface,
                opacity:
                  noteCameraAccess === "unavailable"
                    ? 0.45
                    : noteCameraAccess === "allowed" && noteCameraStatus !== "idle" && noteCameraStatus !== "error"
                      ? 0.65
                      : pressed
                        ? 0.72
                        : 1,
              },
            ]}
          >
            <Ionicons
              name={
                noteCameraAccess === "locked" || noteCameraAccess === "unavailable"
                  ? "lock-closed"
                  : "radio-button-on"
              }
              size={noteCameraAccess === "locked" || noteCameraAccess === "unavailable" ? 12 : 14}
              color={
                noteCameraAccess === "unavailable"
                  ? C.textTertiary
                  : noteCameraAccess === "allowed" && (noteCameraArmed || noteCameraStatus === "recording")
                    ? "#E5484D"
                    : noteCameraAccess === "locked"
                      ? C.accent
                      : C.textSecondary
              }
            />
            <Text
              style={{
                fontFamily: "SpaceGrotesk_700Bold",
                fontSize: S.ms(8, 0.25),
                letterSpacing: 0.2,
                color:
                  noteCameraAccess === "unavailable"
                    ? C.textTertiary
                    : noteCameraAccess === "allowed" && (noteCameraArmed || noteCameraStatus === "recording")
                      ? "#E5484D"
                      : noteCameraAccess === "locked"
                        ? C.accent
                        : C.textSecondary,
              }}
              numberOfLines={1}
            >
              {t("practiceCamera", "onAir")}
            </Text>
          </Pressable>
        )}
        {onOpenNoteCamera && <View style={styles.noteSettingsDivider} />}
        <View style={styles.noteDocumentActions}>
          <Pressable
            onPress={handleSaveWithFeedback}
            ref={tutorialTarget("note-save")}
            testID="save-note-mode"
            accessibilityRole="button"
            accessibilityLabel={t("noteMode", "save")}
            style={({ pressed }) => [
              styles.playActionBtn,
              { borderColor: saved ? "#4CAF50" : C.accent, backgroundColor: saved ? "#4CAF5020" : C.surface },
              pressed && { opacity: 0.72 },
            ]}
          >
            <Ionicons name={saved ? "checkmark" : "save-outline"} size={18} color={saved ? "#4CAF50" : C.accent} />
            {!isLandscape && <Text style={[styles.playActionText, { color: saved ? "#4CAF50" : C.accent }]} numberOfLines={1}>
              {saved ? t("noteMode", "saved") : t("noteMode", "save")}
            </Text>}
          </Pressable>
          <Pressable
            onPress={handleReset}
            testID="reset-note-mode"
            accessibilityRole="button"
            accessibilityLabel={t("noteMode", "reset")}
            style={({ pressed }) => [
              styles.playActionBtn,
              { borderColor: C.danger },
              pressed && { opacity: 0.72 },
            ]}
          >
            <Ionicons name="refresh" size={18} color={C.danger} />
            {!isLandscape && <Text style={[styles.playActionText, { color: C.danger }]} numberOfLines={1}>
              {t("noteMode", "reset")}
            </Text>}
          </Pressable>
          {onOpenScheduledStart && (
            <Pressable
              onPress={onOpenScheduledStart}
              disabled={queue.length === 0}
              testID="note-scheduled-start-button"
              accessibilityRole="button"
              accessibilityLabel={t("scheduledStart", "title")}
              style={({ pressed }) => [
                styles.playActionBtn,
                { borderColor: C.accent, opacity: queue.length === 0 ? 0.45 : pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="time-outline" size={18} color={C.accent} />
            </Pressable>
          )}
        </View>
      </View>
      <View style={{ flexDirection: "row" as const, alignItems: "center" as const, gap: S.ms(6, 0.3) }}>
        <BarPlayButton
          isPlaying={isPlaying}
          isPreparing={false}
          loading={loading}
          barLoopMode={playMode === "loop" ? "loop" : "once"}
          onTogglePlay={handlePlayButtonPress}
          onBarLoopModeChange={onPlayModeChange}
          blockPlayMode={playMode === "random" ? "random" : undefined}
          onRandomPlayRequest={handleRandomPlayRequest}
          baseStyle={[
            styles.playButton,
            { backgroundColor: isPlaying ? C.danger : C.accent },
          ]}
          sizeOverride={isLandscape ? { width: S.ms(60, 0.4), height: S.ms(30, 0.4), borderRadius: S.ms(8, 0.3) } : undefined}
          accentColor={C.accent}
          dangerColor="#fff"
          backgroundColor={C.background}
          idleIconColor="#fff"
          playingIconColor="#fff"
          iconSize={isLandscape ? 24 : 28}
          badgeIconSize={isLandscape ? 10 : 12}
          labels={{
            once: playModeLabels.once,
            loop: playModeLabels.loop,
            random: playModeLabels.random,
            play: t("a11y", "playButton"),
            stop: t("barModeView", "stopLabel"),
            switchToOnce: playModeLabels.once,
            switchToLoop: playModeLabels.loop,
          }}
          disabled={queue.length === 0}
          testID="note-play-button"
          t={t}
        />
        {isPlaying && queue.length > 1 && (
          <Pressable
            ref={tutorialTarget("note-next")}
            testID="note-next-entry" {...nextButtonProps}
            style={[
              styles.nextButton,
              isLandscape && { width: S.ms(52, 0.4), height: S.ms(30, 0.4), borderRadius: S.ms(8, 0.3) },
            ]}
            hitSlop={isLandscape ? { top: 8, bottom: 8, left: 4, right: 4 } : undefined}
            accessibilityRole="button"
            accessibilityLabel={t("noteMode", "nextBeat")}
          >
            <Ionicons name="play-skip-forward" size={isLandscape ? 16 : 18} color={C.accent} />
            <Text style={[styles.nextButtonText, { color: C.accent }, isLandscape && { fontSize: S.ms(9, 0.3) }]}>
              {t("noteMode", "nextBeat")}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  const editorEntry = videoEditor === null ? undefined : queue[videoEditor];
  const notebookModal = <>{attachmentOpen && <NoteAttachmentChooser close={() => setAttachmentOpen(false)}
    notebook={() => openNotebookEditor("add")} />}
    {notebookEditor !== null && <NoteQueueNotebookPicker key={String(notebookEditor)}
    current={typeof notebookEditor === "number" ? queue[notebookEditor]?.queueNotebook : undefined}
    attaching={typeof notebookEditor === "number"}
    hasMedia={typeof notebookEditor === "number" && !!(queue[notebookEditor]?.imageUri || queue[notebookEditor]?.noteVideo)}
    hasPlayableMedia={typeof notebookEditor === "number" && !!readNoteVideo(queue[notebookEditor]?.noteVideo)}
    editMedia={typeof notebookEditor === "number" && queue[notebookEditor]?.queueNotebook && onQueueItemVideoChange
      ? () => { setVideoEditor(notebookEditor); setNotebookEditor(null); } : undefined}
    detach={typeof notebookEditor === "number" && queue[notebookEditor]?.mode !== "notebook" && queue[notebookEditor]?.queueNotebook
      ? () => { onQueueNotebookLayout?.(notebookEditor, undefined); setNotebookEditor(null); } : undefined}
    close={() => setNotebookEditor(null)} save={(item) => {
      if (typeof notebookEditor === "number") { onQueueNotebookLayout?.(notebookEditor, item); return true; }
      try { onAddToQueue(createQueueNotebook(item)); return true; }
      catch { return false; }
    }} />}</>;
  const videoEditorModal = editorEntry && videoEditor !== null && <NoteVideoEditor
    key={`${videoEditor}:${editorEntry.id}`}
    draftId={`${videoEditor}:${editorEntry.id}`} entry={editorEntry}
    soundSet={previewSoundSet} masterVolume={previewMasterVolume} denominator={previewDenominator}
    label={editorEntry.label} video={readNoteVideo(editorEntry.noteVideo)}
    onClose={() => setVideoEditor(null)} onSave={(video) => {
      onQueueItemVideoChange?.(videoEditor, video);
      setVideoEditor(null);
      if (video && editorEntry.queueNotebook) setNotebookEditor(videoEditor);
    }} />;

  const renderNoteCameraBar = () => {
    if (
      noteCameraStatus !== "recording" &&
      noteCameraStatus !== "paused_background" &&
      noteCameraStatus !== "count_in"
    ) {
      return null;
    }
    const mins = Math.floor(noteCameraElapsedSec / 60);
    const secs = noteCameraElapsedSec % 60;
    const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    return (
      <View
        testID="note-camera-status-bar"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: Spacing.sm,
          paddingHorizontal: 10,
          paddingVertical: 7,
          marginBottom: Spacing.xs,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: noteCameraStatus === "recording" ? "#E5484D" : C.accent,
          backgroundColor: C.surface,
        }}
      >
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: Radius.xs,
            backgroundColor: noteCameraStatus === "recording" ? "#E5484D" : C.accent,
          }}
        />
        <Text style={{ flex: 1, fontSize: FontSize.small, fontWeight: "700", color: C.text }} numberOfLines={1}>
          {noteCameraStatus === "count_in"
            ? `${t("practiceCamera", "noteCountInStatus")} ${noteCountInBeat ?? ""}`
            : noteCameraStatus === "paused_background"
              ? t("practiceCamera", "noteResumePrompt")
              : `${t("practiceCamera", "onAir")} · ${formatted}`}
        </Text>
        {noteCameraStatus === "paused_background" && onResumeNoteCameraWithCountIn && (
          <Pressable
            testID="note-camera-resume-btn"
            onPress={onResumeNoteCameraWithCountIn}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 7,
              backgroundColor: C.accent,
            }}
          >
            <Text style={{ fontSize: FontSize.caption, fontWeight: "700", color: C.background }}>
              {t("practiceCamera", "noteResumeButton")}
            </Text>
          </Pressable>
        )}
        {onStopNoteCamera && (
          <Pressable
            testID="note-camera-stop-btn"
            onPress={onStopNoteCamera}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 7,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: "#E5484D",
            }}
          >
            <Text style={{ fontSize: FontSize.caption, fontWeight: "700", color: "#E5484D" }}>
              {t("practiceCamera", "noteStopAndSave")}
            </Text>
          </Pressable>
        )}
      </View>
    );
  };

  const onAirAudioPopup = (
    <Modal
      visible={onAirPopupVisible}
      transparent
      animationType="fade"
      onRequestClose={() => setOnAirPopupVisible(false)}
    >
      <Pressable
        testID="note-on-air-audio-backdrop"
        onPress={() => setOnAirPopupVisible(false)}
        style={{
          flex: 1,
          backgroundColor: "rgba(5,7,10,0.68)",
          justifyContent: "center",
          alignItems: "center",
          padding: 20,
        }}
      >
        <Pressable
          testID="note-on-air-audio-popup"
          onPress={(e) => e.stopPropagation?.()}
          style={{
            width: "100%",
            maxWidth: 320,
            borderRadius: 16,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: C.border,
            backgroundColor: C.surface,
            padding: 16,
            gap: 12,
          }}
        >
          <View style={{ gap: Spacing.xs }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: C.text }}>
              {t("practiceCamera", "noteOnAirPopupTitle")}
            </Text>
            <Text style={{ fontSize: FontSize.small, lineHeight: 18, color: C.textSecondary }}>
              {t("practiceCamera", "noteOnAirPopupDesc")}
            </Text>
          </View>

          <View style={{ flexDirection: "row", gap: 10 }}>
            <Pressable
              testID="note-on-air-media-toggle"
              accessibilityRole="switch"
              accessibilityState={{ checked: noteRecordMediaEnabled }}
              onPress={() =>
                onChangeNoteRecordAudio?.({ noteRecordMediaEnabled: !noteRecordMediaEnabled })
              }
              style={({ pressed }) => ({
                flex: 1,
                borderRadius: 12,
                borderWidth: 1.5,
                borderColor: noteRecordMediaEnabled ? C.accent : C.border,
                backgroundColor: noteRecordMediaEnabled ? C.accentDim : C.background,
                paddingVertical: 14,
                paddingHorizontal: 10,
                alignItems: "center",
                gap: 6,
                opacity: pressed ? 0.78 : 1,
              })}
            >
              <Ionicons
                name={noteRecordMediaEnabled ? "musical-notes" : "volume-mute-outline"}
                size={20}
                color={noteRecordMediaEnabled ? C.accent : C.textSecondary}
              />
              <Text
                style={{
                  fontSize: 13.5,
                  fontWeight: "700",
                  color: noteRecordMediaEnabled ? C.text : C.textSecondary,
                }}
              >
                {t("practiceCamera", "noteOnAirMediaLabel")}
              </Text>
              <Text
                style={{
                  fontSize: FontSize.caption,
                  fontWeight: "700",
                  color: noteRecordMediaEnabled ? C.accent : C.textTertiary,
                }}
              >
                {noteRecordMediaEnabled ? "ON" : "OFF"}
              </Text>
            </Pressable>

            <Pressable
              testID="note-on-air-metronome-toggle"
              accessibilityRole="switch"
              accessibilityState={{ checked: noteRecordMetronomeEnabled }}
              onPress={() =>
                onChangeNoteRecordAudio?.({
                  noteRecordMetronomeEnabled: !noteRecordMetronomeEnabled,
                })
              }
              style={({ pressed }) => ({
                flex: 1,
                borderRadius: 12,
                borderWidth: 1.5,
                borderColor: noteRecordMetronomeEnabled ? C.accent : C.border,
                backgroundColor: noteRecordMetronomeEnabled ? C.accentDim : C.background,
                paddingVertical: 14,
                paddingHorizontal: 10,
                alignItems: "center",
                gap: 6,
                opacity: pressed ? 0.78 : 1,
              })}
            >
              <Ionicons
                name={noteRecordMetronomeEnabled ? "pulse" : "volume-mute-outline"}
                size={20}
                color={noteRecordMetronomeEnabled ? C.accent : C.textSecondary}
              />
              <Text
                style={{
                  fontSize: 13.5,
                  fontWeight: "700",
                  color: noteRecordMetronomeEnabled ? C.text : C.textSecondary,
                }}
              >
                {t("practiceCamera", "noteOnAirMetronomeLabel")}
              </Text>
              <Text
                style={{
                  fontSize: FontSize.caption,
                  fontWeight: "700",
                  color: noteRecordMetronomeEnabled ? C.accent : C.textTertiary,
                }}
              >
                {noteRecordMetronomeEnabled ? "ON" : "OFF"}
              </Text>
            </Pressable>
          </View>

          <Pressable
            testID="note-on-air-popup-close"
            accessibilityRole="button"
            onPress={() => setOnAirPopupVisible(false)}
            style={({ pressed }) => ({
              minHeight: 40,
              borderRadius: 10,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: C.border,
              alignItems: "center",
              justifyContent: "center",
              opacity: pressed ? 0.72 : 1,
            })}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: C.textSecondary }}>
              {t("practiceCamera", "noteOnAirClose")}
            </Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );

  if (isLandscape) {
    return wrapWithPreloadPool(
      <View style={[styles.container, { flexDirection: "row" as const, gap: S.ms(8, 0.3) }, S.isTablet && { maxWidth: 900, alignSelf: "center" as const, width: "100%" as const }]}>
        {videoEditorModal}
        {notebookModal}
        {onAirAudioPopup}
        <View
          ref={tutorialTarget("note-queue")} testID="note-queue-workspace"
          style={[styles.noteQueueWorkspace, { flex: 2, marginTop: 0 }]}
        >
          {renderNoteCameraBar()}
          {renderQueueSection()}
        </View>
        <View style={[styles.landscapeRightPanel, { justifyContent: "space-between" as const }]}>
          {renderSourceSection()}
          {renderPlayControls()}
        </View>
      </View>
    );
  }

  return wrapWithPreloadPool(
    <View style={[styles.container, S.isTablet && { maxWidth: 720, alignSelf: "center" as const, width: "100%" as const }]}>
      {videoEditorModal}
      {notebookModal}
      {onAirAudioPopup}
      {renderNoteCameraBar()}
      {renderSourceSection()}
      <View ref={tutorialTarget("note-queue")} testID="note-queue-workspace" style={styles.noteQueueWorkspace}>
        <HintBanner
          hintKey="note_mode_intro"
          message={t("noteMode", "hintAddToQueue")}
          icon="list-outline"
        />
        {renderQueueSection()}
      </View>
      {renderPlayControls()}
    </View>
  );
}

const make_styles = (C: typeof Colors, S: ScaleValues) => StyleSheet.create({
  container: {
    flex: 1,
  },
  hiddenVideoPool: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0.01,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(12, 0.3),
    marginBottom: S.ms(4, 0.3),
  },
  title: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: S.ms(18, 0.3),
    color: C.text,
    flex: 1,
  },
  closeButtonCenter: {
    alignSelf: "center",
    marginTop: S.ms(2, 0.3),
    marginBottom: S.ms(2, 0.3),
    padding: S.ms(6, 0.3),
  },
  nowPlaying: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(8, 0.3),
    borderWidth: 1,
    borderRadius: S.ms(10, 0.3),
    paddingHorizontal: S.ms(12, 0.3),
    paddingVertical: S.ms(8, 0.3),
    backgroundColor: C.surface,
    marginBottom: S.ms(10, 0.3),
  },
  nowPlayingLabel: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: S.ms(14, 0.3),
    color: C.text,
    flex: 1,
  },
  nowPlayingBpm: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: S.ms(12, 0.3),
    color: C.textSecondary,
  },
  progressBadge: {
    borderRadius: S.ms(6, 0.3),
    paddingHorizontal: S.ms(6, 0.3),
    paddingVertical: S.ms(2, 0.3),
  },
  progressText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: S.ms(11, 0.3),
    color: C.text,
  },
  beatProgress: {
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    gap: S.ms(8, 0.3),
    paddingHorizontal: S.ms(18, 0.3),
    paddingVertical: S.ms(12, 0.3),
    borderRadius: S.ms(16, 0.3),
    backgroundColor: C.surfaceLight,
    borderWidth: 1,
    borderColor: C.accent + "55",
  },
  beatProgressCompact: {
    alignSelf: "flex-start",
    flexDirection: "row",
    gap: S.ms(10, 0.3),
    paddingHorizontal: S.ms(10, 0.3),
    paddingVertical: S.ms(5, 0.3),
    borderRadius: S.ms(10, 0.3),
    marginBottom: S.ms(6, 0.3),
  },
  beatProgressOnPhoto: {
    backgroundColor: "rgba(0,0,0,0.58)",
    borderColor: "rgba(255,255,255,0.25)",
  },
  beatNumberRow: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  beatNumberRowCompact: {
    minWidth: S.ms(48, 0.3),
  },
  beatNumber: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: S.ms(54, 0.4),
    lineHeight: S.ms(58, 0.4),
    color: C.accent,
  },
  beatNumberCompact: {
    fontSize: S.ms(24, 0.4),
    lineHeight: S.ms(28, 0.4),
  },
  beatTotal: {
    marginLeft: S.ms(5, 0.3),
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: S.ms(14, 0.3),
    color: C.textTertiary,
  },
  beatSubdivisionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: S.ms(5, 0.3),
    minHeight: S.ms(12, 0.3),
  },
  beatSubdivisionDot: {
    width: S.ms(8, 0.3),
    height: S.ms(8, 0.3),
    borderRadius: S.ms(4, 0.3),
    opacity: 0.4,
  },
  beatSubdivisionDotActive: {
    width: S.ms(12, 0.3),
    height: S.ms(12, 0.3),
    borderRadius: S.ms(6, 0.3),
    opacity: 1,
  },
  playControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(12, 0.3),
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.border,
    paddingTop: S.ms(8, 0.3),
  },
  noteQueueWorkspace: {
    flex: 1,
    minHeight: 0,
    marginTop: S.ms(4, 0.3),
  },
  playModeRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(6, 0.3),
  },
  noteSettingsButton: {
    width: S.ms(44, 0.3),
    height: S.ms(44, 0.3),
    alignItems: "center",
    justifyContent: "center",
    borderRadius: S.ms(10, 0.3),
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
  },
  noteSettingsDivider: {
    width: StyleSheet.hairlineWidth,
    height: S.ms(28, 0.3),
    backgroundColor: C.border,
  },
  noteDocumentActions: {
    flex: 1,
    flexDirection: "row",
    gap: S.ms(6, 0.3),
  },
  playActionBtn: {
    flex: 1,
    minWidth: 0,
    minHeight: S.ms(44, 0.3),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: S.ms(5, 0.3),
    paddingHorizontal: S.ms(6, 0.3),
    paddingVertical: S.ms(4, 0.3),
    borderRadius: S.ms(8, 0.3),
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
  },
  playActionText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: S.ms(11, 0.3),
    color: C.textTertiary,
  },
  playButton: {
    width: S.ms(48, 0.4),
    height: S.ms(48, 0.4),
    borderRadius: S.ms(24, 0.4),
    alignItems: "center",
    justifyContent: "center",
  },
  nextButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: S.ms(4, 0.3),
    paddingHorizontal: S.ms(12, 0.4),
    height: S.ms(48, 0.4),
    borderRadius: S.ms(10, 0.3),
    borderWidth: 1,
    borderColor: C.accent + "55",
    backgroundColor: C.accent + "15",
  },
  nextButtonText: {
    fontSize: S.ms(12, 0.3),
    fontWeight: "600" as const,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexShrink: 1,
    minWidth: 0,
  },
  sectionHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(4, 0.3),
  },
  sectionTitle: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: S.ms(13, 0.3),
    color: C.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  sectionCount: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: S.ms(12, 0.3),
    color: C.textTertiary,
  },
  queueContainer: {
    flex: 1,
    minHeight: 0,
    marginBottom: S.ms(8, 0.3),
  },
  emptyQueue: {
    minHeight: S.ms(50, 0.3),
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(10, 0.3),
    paddingHorizontal: S.ms(12, 0.3),
    borderRadius: S.ms(9, 0.3),
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
  },
  emptyQueueText: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: S.ms(13, 0.3),
    color: C.textTertiary,
    textAlign: "center",
  },
  queueItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(10, 0.3),
    paddingHorizontal: S.ms(12, 0.3),
    paddingVertical: S.ms(10, 0.3),
    backgroundColor: C.surface,
    borderRadius: S.ms(10, 0.3),
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: S.ms(6, 0.3),
  },
  reorderBtns: {
    alignItems: "center",
    gap: 0,
  },
  queueIndex: {
    width: S.ms(22, 0.3),
    alignItems: "center",
  },
  queueIndexText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: S.ms(13, 0.3),
    color: C.textTertiary,
  },
  queueItemInfo: {
    flex: 1,
    gap: 3,
  },
  queueItemLabel: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: S.ms(13, 0.3),
    color: C.text,
  },
  queueItemMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  queueItemBpm: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: S.ms(11, 0.3),
    color: C.textSecondary,
  },
  queueThumb: {
    width: S.ms(32, 0.4),
    height: S.ms(32, 0.4),
    borderRadius: S.ms(6, 0.3),
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  queueThumbImg: {
    width: S.ms(32, 0.4),
    height: S.ms(32, 0.4),
    borderRadius: S.ms(6, 0.3),
  },
  imgScrimTop: {
    position: "absolute" as const,
    top: 0,
    left: 0,
    right: 0,
    height: 72,
    zIndex: 1,
  },
  imgScrimBottom: {
    position: "absolute" as const,
    bottom: 0,
    left: 0,
    right: 0,
    height: 132,
    zIndex: 1,
  },
  playingImageArea: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: Spacing.sm,
    borderRadius: 12,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    overflow: "hidden",
  },
  playingImage: {
    width: "100%",
    height: "100%",
  },
  playingImagePlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  noPhotoStage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: S.ms(12, 0.3),
  },
  noPhotoCard: {
    width: "100%",
    maxWidth: S.ms(360, 0.25),
    alignItems: "center",
    justifyContent: "center",
    gap: S.ms(8, 0.3),
    paddingHorizontal: S.ms(18, 0.3),
    paddingVertical: S.ms(20, 0.3),
    borderRadius: S.ms(18, 0.3),
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
  },
  noPhotoIcon: {
    width: S.ms(44, 0.4),
    height: S.ms(44, 0.4),
    borderRadius: S.ms(14, 0.3),
    alignItems: "center",
    justifyContent: "center",
  },
  playingImagePlaceholderText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: S.ms(18, 0.3),
    color: C.textTertiary,
    textAlign: "center",
    paddingHorizontal: S.ms(20, 0.3),
  },
  playingStripContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(12, 0.3),
    marginTop: S.ms(8, 0.3),
    marginBottom: S.ms(4, 0.3),
  },
  playingStrip: {
    flex: 1,
    flexDirection: "row",
    gap: S.ms(6, 0.3),
  },
  stripItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(6, 0.3),
    paddingHorizontal: S.ms(8, 0.3),
    paddingVertical: S.ms(6, 0.3),
    borderRadius: S.ms(8, 0.3),
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
  },
  stripItemActive: {
    borderWidth: 1.5,
    backgroundColor: "rgba(212,168,70,0.08)",
  },
  stripItemDim: {
    opacity: 0.5,
  },
  stripThumb: {
    width: S.ms(24, 0.4),
    height: S.ms(24, 0.4),
    borderRadius: S.ms(4, 0.3),
    overflow: "hidden",
  },
  stripThumbEmpty: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },
  stripLabel: {
    flex: 1,
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: S.ms(11, 0.3),
    color: C.textSecondary,
  },
  landscapePlayingLeft: {
    flex: 2,
    marginRight: S.ms(10, 0.3),
  },
  landscapePlayingRight: {
    flex: 1,
    justifyContent: "center",
  },
  landscapeRightPanel: {
    flex: 1,
  },
  removeBtn: {
    padding: Spacing.xxs,
  },
  sourceContainer: {
    flex: 1,
    minHeight: 0,
  },
  sourceListFrame: {
    minHeight: 0,
    flexShrink: 1,
    overflow: "hidden",
  },
  sourceSectionTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    columnGap: S.ms(NOTE_SOURCE_HEADER_LAYOUT.gap, 0.3),
    rowGap: S.ms(NOTE_SOURCE_HEADER_LAYOUT.gap, 0.3),
    marginBottom: S.ms(NOTE_SOURCE_HEADER_LAYOUT.bottomGap, 0.3),
  },
  loadSourcesButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 1,
    maxWidth: "100%",
    minHeight: S.ms(44, 0.3),
    gap: S.ms(5, 0.3),
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: S.ms(9, 0.3),
    paddingVertical: S.ms(6, 0.3),
  },
  loadSourcesButtonText: {
    color: C.accent,
    fontWeight: "700",
    flexShrink: 1,
    textAlign: "center",
  },
  sourceInvite: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(10, 0.3),
    borderWidth: 1,
    borderRadius: 15,
    padding: S.ms(12, 0.3),
  },
  sourceInviteIcon: {
    width: S.ms(38, 0.4),
    height: S.ms(38, 0.4),
    borderRadius: S.ms(12, 0.3),
    alignItems: "center",
    justifyContent: "center",
  },
  emptySource: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: S.ms(16, 0.3),
  },
  emptySourceText: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: S.ms(13, 0.3),
    color: C.textTertiary,
  },
  sourceItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(6, 0.3),
    marginBottom: S.ms(5, 0.3),
  },
  sourceItemContent: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(10, 0.3),
    paddingHorizontal: S.ms(12, 0.3),
    paddingVertical: S.ms(9, 0.3),
    backgroundColor: C.surface,
    borderRadius: S.ms(8, 0.3),
    borderWidth: 1,
    borderColor: C.border,
  },
  sourceItemInfo: {
    flex: 1,
    gap: Spacing.xxs,
  },
  sourceItemLabel: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: S.ms(13, 0.3),
    color: C.text,
  },
  sourceItemMeta: {
    flexDirection: "row",
    gap: S.ms(8, 0.3),
  },
  sourceItemBpm: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: S.ms(11, 0.3),
    color: C.textSecondary,
  },
  sourceItemBeats: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: S.ms(11, 0.3),
    color: C.textTertiary,
  },
  insertNextBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.ms(3, 0.3),
    borderWidth: 1,
    borderRadius: S.ms(6, 0.3),
    paddingHorizontal: S.ms(8, 0.3),
    paddingVertical: S.ms(5, 0.3),
  },
  insertNextText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: S.ms(10, 0.3),
    color: C.text,
  },
});
