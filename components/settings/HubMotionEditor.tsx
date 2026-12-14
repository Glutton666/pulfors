import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { useTheme, type BeatTypeKey } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useScale } from "@/lib/scale";
import { Spacing, Radius, FontSize } from "@/constants/tokens";
import { onAccentColor } from "@/lib/color-contrast";
import {
  buildEvenBeatMarkers,
  computeHubMotionImageLayout,
  computeNewBeatPlacement,
  findFrameAtTime,
  formatMsShort,
  resolveBeatSegment,
  type HubDisplaySource,
  type HubMotionBeatMarker,
  type HubMotionIdleMode,
  type HubMotionSet,
  type HubMotionTimingMode,
  type ResolvedBeatSegment,
} from "@/lib/hub-motion";
import { extractHubMotionFrames } from "@/lib/hub-motion-frames";
import { MAX_BEATS, MIN_BEATS } from "@/lib/beat-staff-logic";
import { HubMotionTimeline, type TimelineOverlaySlot } from "@/components/settings/HubMotionTimeline";

const BEAT_COUNT_CHOICES = Array.from(
  { length: MAX_BEATS - MIN_BEATS + 1 },
  (_, idx) => MIN_BEATS + idx,
);

export interface HubMotionEditorProps {
  readonly onPickHubImage?: () => void;
}

export function HubMotionEditor({ onPickHubImage }: HubMotionEditorProps = {}) {
  const {
    colors: C,
    hubImages = [],
    removeHubImage,
    updateHubImageBeatTypes,
    hubMotionSets = {},
    hubDisplaySource,
    setHubDisplaySource,
    hubSizeRatio = 0.5,
    setHubSizeRatio,
    saveHubMotionSet,
    removeHubMotionSet,
  } = useTheme();
  const { language, t } = useLanguage();
  const S = useScale();
  const ko = language === "ko";

  const [selectedBeatCount, setSelectedBeatCount] = useState<number>(4);
  const [selectedSlot, setSelectedSlot] = useState<"idle" | number>(0);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorText, setErrorText] = useState("");
  const [previewIdx, setPreviewIdx] = useState(0);

  const savedSet: HubMotionSet | undefined = hubMotionSets[String(selectedBeatCount)];
  const reusableSourceSet: HubMotionSet | undefined = useMemo(() => {
    const candidates = Object.values(hubMotionSets).filter(
      (s) => s.beatCount !== selectedBeatCount && s.frames.length > 0,
    );
    if (candidates.length === 0) return undefined;
    return candidates.sort((a, b) => b.updatedAt - a.updatedAt)[0];
  }, [hubMotionSets, selectedBeatCount]);

  // Keep the loaded clip visible on the timeline even when switching to another beat count
  const activeSet: HubMotionSet | undefined = useMemo(() => {
    if (savedSet) return savedSet;
    if (!reusableSourceSet) return undefined;
    return {
      beatCount: selectedBeatCount,
      sourceKind: reusableSourceSet.sourceKind,
      sourceLabel: reusableSourceSet.sourceLabel,
      durationMs: reusableSourceSet.durationMs,
      fps: reusableSourceSet.fps,
      frameWidth: reusableSourceSet.frameWidth,
      frameHeight: reusableSourceSet.frameHeight,
      cropOffsetX: reusableSourceSet.cropOffsetX ?? 0,
      cropOffsetY: reusableSourceSet.cropOffsetY ?? 0,
      cropZoom: reusableSourceSet.cropZoom ?? 1,
      frames: reusableSourceSet.frames,
      markers: {},
      timingMode: reusableSourceSet.timingMode,
      idleMode: reusableSourceSet.idleMode,
      updatedAt: reusableSourceSet.updatedAt,
    };
  }, [reusableSourceSet, savedSet, selectedBeatCount]);

  const safeSelectedSlot: "idle" | number =
    selectedSlot === "idle"
      ? "idle"
      : Math.max(0, Math.min(selectedBeatCount - 1, selectedSlot));
  const activeSlotId = safeSelectedSlot === "idle" ? "idle" : `beat-${safeSelectedSlot}`;
  const safePreviewIdx = activeSet
    ? Math.max(0, Math.min(activeSet.frames.length - 1, previewIdx))
    : 0;
  const previewFrame = activeSet?.frames[safePreviewIdx] ?? null;

  const setPreviewToTimeMs = useCallback(
    (timeMs: number) => {
      if (!activeSet || activeSet.frames.length === 0) return;
      const frame = findFrameAtTime(activeSet.frames, timeMs);
      if (!frame) return;
      const idx = activeSet.frames.indexOf(frame);
      if (idx >= 0) setPreviewIdx(idx);
    },
    [activeSet],
  );

  const activeSlotSegment: ResolvedBeatSegment | null = useMemo(() => {
    if (!activeSet) return null;
    if (safeSelectedSlot === "idle") {
      if (activeSet.idleMode === "empty") return null;
      return {
        startMs: activeSet.idleStartMs ?? 0,
        endMs: activeSet.idleEndMs ?? activeSet.durationMs,
      };
    }
    return resolveBeatSegment(activeSet.markers, safeSelectedSlot, activeSet.durationMs);
  }, [activeSet, safeSelectedSlot]);

  const activeSlotLabel = useMemo(() => {
    if (safeSelectedSlot === "idle") return ko ? "정지" : "Idle";
    return ko ? `${safeSelectedSlot + 1}박` : `B${safeSelectedSlot + 1}`;
  }, [ko, safeSelectedSlot]);

  const timelineOverlays: TimelineOverlaySlot[] = useMemo(() => {
    if (!activeSet) return [];
    const list: TimelineOverlaySlot[] = [];
    if (activeSet.idleMode === "loop") {
      list.push({
        id: "idle",
        label: ko ? "정지" : "Idle",
        segment: {
          startMs: activeSet.idleStartMs ?? 0,
          endMs: activeSet.idleEndMs ?? activeSet.durationMs,
        },
        isActive: safeSelectedSlot === "idle",
      });
    }
    for (let i = 0; i < selectedBeatCount; i++) {
      const seg = resolveBeatSegment(activeSet.markers, i, activeSet.durationMs);
      if (seg) {
        list.push({
          id: `beat-${i}`,
          label: `${i + 1}`,
          segment: seg,
          isActive: safeSelectedSlot === i,
        });
      }
    }
    return list;
  }, [activeSet, ko, safeSelectedSlot, selectedBeatCount]);

  // Preview playback loop (loops the active slot's segment, or full clip if unassigned)
  useEffect(() => {
    if (!isPreviewPlaying || !activeSet || activeSet.frames.length === 0) return;
    const segStart = activeSlotSegment?.startMs ?? 0;
    const segEnd = activeSlotSegment?.endMs ?? activeSet.durationMs;
    const span = Math.max(1, segEnd - segStart);
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const targetMs = segStart + (elapsed % span);
      setPreviewToTimeMs(targetMs);
    }, Math.max(33, Math.round(1000 / Math.max(1, activeSet.fps))));
    return () => clearInterval(timer);
  }, [activeSet, activeSlotSegment, isPreviewPlaying, setPreviewToTimeMs]);

  const updateSet = useCallback(
    (patch: Partial<HubMotionSet>) => {
      if (!activeSet) return;
      saveHubMotionSet({
        ...activeSet,
        ...patch,
        updatedAt: Date.now(),
      });
    },
    [activeSet, saveHubMotionSet],
  );

  const handleExtract = useCallback(
    async (uri: string, sourceKind: "gif" | "video" | "url", sourceLabel: string) => {
      setBusy(true);
      setProgress(0);
      setErrorText("");
      try {
        const extracted = await extractHubMotionFrames({
          uri,
          sourceKind,
          onProgress: setProgress,
        });
        const newSet: HubMotionSet = {
          beatCount: selectedBeatCount,
          sourceKind: extracted.sourceKind,
          sourceLabel,
          durationMs: extracted.durationMs,
          fps: extracted.fps,
          frameWidth: extracted.frameWidth,
          frameHeight: extracted.frameHeight,
          cropOffsetX: 0,
          cropOffsetY: 0,
          cropZoom: 1,
          frames: extracted.frames,
          markers: {
            "0": computeNewBeatPlacement({}, 0, selectedBeatCount, extracted.durationMs, 0),
          },
          timingMode: activeSet?.timingMode ?? "stretch",
          idleMode: activeSet?.idleMode ?? "loop",
          updatedAt: Date.now(),
        };
        saveHubMotionSet(newSet);
        setSelectedSlot(0);
        setPreviewIdx(0);
        if (hubDisplaySource !== "motion") {
          setHubDisplaySource("motion");
        }
      } catch (err) {
        setErrorText(
          err instanceof Error
            ? err.message
            : ko
              ? "프레임을 추출하지 못했습니다."
              : "Could not extract frames.",
        );
      } finally {
        setBusy(false);
        setProgress(0);
      }
    },
    [activeSet, hubDisplaySource, ko, saveHubMotionSet, selectedBeatCount, setHubDisplaySource],
  );

  const pickLocalMedia = useCallback(async () => {
    setErrorText("");
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      quality: 0.7,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const isVideo = asset.type === "video";
    const isGif =
      !isVideo &&
      ((asset.mimeType ?? "").toLowerCase().includes("gif") ||
        (asset.fileName ?? asset.uri).toLowerCase().includes(".gif"));
    if (!isVideo && !isGif) {
      setErrorText(
        ko
          ? "GIF 또는 동영상 파일을 선택해 주세요."
          : "Please select a GIF or video file.",
      );
      return;
    }
    const label = asset.fileName || (isGif ? "GIF" : ko ? "로컬 동영상" : "Local video");
    await handleExtract(asset.uri, isGif ? "gif" : "video", label);
  }, [handleExtract, ko]);

  const handleLoadUrl = useCallback(async () => {
    const trimmed = urlDraft.trim();
    if (!trimmed) return;
    const isGif = trimmed.toLowerCase().includes(".gif");
    await handleExtract(trimmed, isGif ? "gif" : "url", trimmed.slice(0, 48));
  }, [handleExtract, urlDraft]);

  const setBeatMarkerStart = useCallback(
    (beatIdx: number) => {
      if (!activeSet || !previewFrame) return;
      const key = String(beatIdx);
      const prev = activeSet.markers[key];
      const nextMarker: HubMotionBeatMarker =
        prev?.endMs !== undefined && prev.endMs > previewFrame.timeMs
          ? { startMs: previewFrame.timeMs, endMs: prev.endMs }
          : { startMs: previewFrame.timeMs };
      updateSet({ markers: { ...activeSet.markers, [key]: nextMarker } });
    },
    [activeSet, previewFrame, updateSet],
  );

  const setBeatMarkerEnd = useCallback(
    (beatIdx: number) => {
      if (!activeSet || !previewFrame) return;
      const key = String(beatIdx);
      const prev = activeSet.markers[key];
      const startMs = prev ? prev.startMs : 0;
      if (previewFrame.timeMs <= startMs) {
        setErrorText(
          ko
            ? "끝 지점은 시작 지점보다 뒤에 있어야 합니다."
            : "End time must be after start time.",
        );
        return;
      }
      setErrorText("");
      updateSet({
        markers: {
          ...activeSet.markers,
          [key]: { startMs, endMs: previewFrame.timeMs },
        },
      });
    },
    [activeSet, ko, previewFrame, updateSet],
  );

  const clearBeatMarker = useCallback(
    (beatIdx: number) => {
      if (!activeSet) return;
      const next = { ...activeSet.markers };
      delete next[String(beatIdx)];
      updateSet({ markers: next });
    },
    [activeSet, updateSet],
  );

  const setIdleStart = useCallback(() => {
    if (!activeSet || !previewFrame) return;
    const prevEnd = activeSet.idleEndMs;
    setErrorText("");
    updateSet({
      idleMode: "loop",
      idleStartMs: previewFrame.timeMs,
      idleEndMs: prevEnd !== undefined && prevEnd > previewFrame.timeMs ? prevEnd : undefined,
    });
  }, [activeSet, previewFrame, updateSet]);

  const setIdleEnd = useCallback(() => {
    if (!activeSet || !previewFrame) return;
    const startMs = activeSet.idleStartMs ?? 0;
    if (previewFrame.timeMs <= startMs) {
      setErrorText(
        ko
          ? "정지 끝 지점은 시작 지점보다 뒤에 있어야 합니다."
          : "Idle end time must be after start time.",
      );
      return;
    }
    setErrorText("");
    updateSet({
      idleMode: "loop",
      idleStartMs: startMs,
      idleEndMs: previewFrame.timeMs,
    });
  }, [activeSet, ko, previewFrame, updateSet]);

  const clearIdleRange = useCallback(() => {
    if (!activeSet) return;
    updateSet({ idleStartMs: undefined, idleEndMs: undefined });
  }, [activeSet, updateSet]);

  const handleEvenSplit = useCallback(() => {
    if (!activeSet) return;
    setIsPreviewPlaying(false);
    setErrorText("");
    updateSet({ markers: buildEvenBeatMarkers(selectedBeatCount, activeSet.durationMs) });
  }, [activeSet, selectedBeatCount, updateSet]);

  const handleSelectSlotFromTimeline = useCallback(
    (slotId: string) => {
      setIsPreviewPlaying(false);
      if (slotId === "idle") {
        setSelectedSlot("idle");
        return;
      }
      const idx = Number(slotId.replace("beat-", ""));
      if (Number.isInteger(idx) && idx >= 0 && idx < selectedBeatCount) {
        setSelectedSlot(idx);
      }
    },
    [selectedBeatCount],
  );

  const handleTimelineScrub = useCallback(
    (timeMs: number) => {
      setIsPreviewPlaying(false);
      setPreviewToTimeMs(timeMs);
    },
    [setPreviewToTimeMs],
  );

  const handleTimelineDragStart = useCallback(
    (timeMs: number) => {
      if (!activeSet) return;
      setIsPreviewPlaying(false);
      setErrorText("");
      if (safeSelectedSlot === "idle") {
        const curEnd = activeSet.idleEndMs ?? activeSet.durationMs;
        updateSet({
          idleMode: "loop",
          idleStartMs: timeMs,
          idleEndMs: curEnd > timeMs ? curEnd : activeSet.durationMs,
        });
        return;
      }
      const key = String(safeSelectedSlot);
      const resolved = resolveBeatSegment(activeSet.markers, safeSelectedSlot, activeSet.durationMs);
      const existing = activeSet.markers[key];
      const nextEnd =
        existing?.endMs !== undefined
          ? Math.max(timeMs + 50, existing.endMs)
          : resolved
            ? Math.max(timeMs + 50, resolved.endMs)
            : undefined;
      updateSet({
        markers: {
          ...activeSet.markers,
          [key]:
            existing?.endMs !== undefined && nextEnd !== undefined
              ? { startMs: timeMs, endMs: Math.min(activeSet.durationMs, nextEnd) }
              : { startMs: timeMs },
        },
      });
    },
    [activeSet, safeSelectedSlot, updateSet],
  );

  const handleTimelineDragEnd = useCallback(
    (timeMs: number) => {
      if (!activeSet) return;
      setIsPreviewPlaying(false);
      setErrorText("");
      if (safeSelectedSlot === "idle") {
        const curStart = activeSet.idleStartMs ?? 0;
        updateSet({
          idleMode: "loop",
          idleStartMs: curStart,
          idleEndMs: Math.max(curStart + 50, timeMs),
        });
        return;
      }
      const key = String(safeSelectedSlot);
      const curStart = activeSet.markers[key]?.startMs ?? 0;
      updateSet({
        markers: {
          ...activeSet.markers,
          [key]: { startMs: curStart, endMs: Math.max(curStart + 50, timeMs) },
        },
      });
    },
    [activeSet, safeSelectedSlot, updateSet],
  );

  const stepPreview = useCallback(
    (deltaFrames: number) => {
      if (!activeSet) return;
      setPreviewIdx((prev) =>
        Math.max(0, Math.min(activeSet.frames.length - 1, prev + deltaFrames)),
      );
    },
    [activeSet],
  );

  const PREVIEW_CIRCLE_SIZE = 96;
  const previewCropLayout = useMemo(
    () =>
      computeHubMotionImageLayout(
        PREVIEW_CIRCLE_SIZE,
        activeSet?.frameWidth,
        activeSet?.frameHeight,
        activeSet?.cropZoom,
        activeSet?.cropOffsetX,
        activeSet?.cropOffsetY,
      ),
    [
      activeSet?.cropOffsetX,
      activeSet?.cropOffsetY,
      activeSet?.cropZoom,
      activeSet?.frameHeight,
      activeSet?.frameWidth,
    ],
  );

  const cropDragStartRef = useRef({ ox: 0, oy: 0 });
  const cropLatestRef = useRef({ activeSet, previewCropLayout, updateSet });
  cropLatestRef.current = { activeSet, previewCropLayout, updateSet };

  const previewPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          const cur = cropLatestRef.current.activeSet;
          cropDragStartRef.current = {
            ox: cur?.cropOffsetX ?? 0,
            oy: cur?.cropOffsetY ?? 0,
          };
        },
        onPanResponderMove: (_, gs) => {
          const { activeSet: cur, previewCropLayout: layout, updateSet: patch } = cropLatestRef.current;
          if (!cur) return;
          const nextOx =
            layout.maxPanX > 0.5
              ? Math.max(-1, Math.min(1, cropDragStartRef.current.ox + gs.dx / layout.maxPanX))
              : 0;
          const nextOy =
            layout.maxPanY > 0.5
              ? Math.max(-1, Math.min(1, cropDragStartRef.current.oy + gs.dy / layout.maxPanY))
              : 0;
          patch({ cropOffsetX: nextOx, cropOffsetY: nextOy });
        },
      }),
    [],
  );

  const adjustCropZoom = useCallback(
    (delta: number) => {
      if (!activeSet) return;
      const nextZoom = Math.max(1, Math.min(3, Math.round(((activeSet.cropZoom ?? 1) + delta) * 10) / 10));
      updateSet({ cropZoom: nextZoom });
    },
    [activeSet, updateSet],
  );

  const resetCropFraming = useCallback(() => {
    if (!activeSet) return;
    updateSet({ cropOffsetX: 0, cropOffsetY: 0, cropZoom: 1 });
  }, [activeSet, updateSet]);

  const sourceOptions: { value: HubDisplaySource; label: string }[] = useMemo(
    () => [
      { value: "photos", label: ko ? "정지 사진" : "Photos" },
      { value: "motion", label: ko ? "영상·GIF 모션" : "Video/GIF" },
      { value: "off", label: ko ? "끄기" : "Off" },
    ],
    [ko],
  );

  return (
    <View style={styles.root} testID="hub-motion-editor">
      <View style={styles.headerRow}>
        <Ionicons name="film-outline" size={S.ms(18, 0.4)} color={C.accent} />
        <Text style={[styles.sectionTitle, { color: C.text }]}>
          {ko ? "중앙 허브 표시 방식" : "Center Hub Display"}
        </Text>
      </View>

      <View style={styles.segmentRow}>
        {sourceOptions.map((opt) => {
          const active = hubDisplaySource === opt.value;
          return (
            <Pressable
              key={opt.value}
              testID={`hub-source-${opt.value}`}
              onPress={() => setHubDisplaySource(opt.value)}
              style={[
                styles.segmentBtn,
                {
                  borderColor: active ? C.accent : C.border,
                  backgroundColor: active ? C.accentDim : C.surface,
                },
              ]}
            >
              <Text
                style={[
                  styles.segmentBtnText,
                  { color: active ? C.accent : C.textSecondary },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {hubDisplaySource !== "off" && (
        <View
          testID="hub-size-ratio-control"
          style={[styles.sizeRatioCard, { borderColor: C.border, backgroundColor: C.surface }]}
        >
          <View style={styles.sizeRatioHeader}>
            <Text style={[styles.optionLabel, { color: C.textSecondary }]}>
              {ko ? "허브 크기 (비트 점 안쪽 비율)" : "Hub Size (Inside Beat Dots)"}
            </Text>
            <Text style={[styles.sizeRatioValue, { color: C.accent }]}>
              {Math.round(hubSizeRatio * 100)}%
            </Text>
          </View>
          <View style={styles.sizeRatioRow}>
            <Pressable
              testID="hub-size-ratio-minus"
              onPress={() => setHubSizeRatio(hubSizeRatio - 0.05)}
              style={[styles.miniBtn, { borderColor: C.border, backgroundColor: C.background }]}
            >
              <Text style={[styles.miniBtnText, { color: C.text }]}>−5%</Text>
            </Pressable>
            {([0.5, 0.75, 1.0] as const).map((preset) => {
              const active = Math.abs(hubSizeRatio - preset) < 0.01;
              return (
                <Pressable
                  key={preset}
                  onPress={() => setHubSizeRatio(preset)}
                  style={[
                    styles.miniBtn,
                    {
                      borderColor: active ? C.accent : C.border,
                      backgroundColor: active ? C.accentDim : C.background,
                    },
                  ]}
                >
                  <Text style={[styles.miniBtnText, { color: active ? C.accent : C.textSecondary }]}>
                    {Math.round(preset * 100)}%
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              testID="hub-size-ratio-plus"
              onPress={() => setHubSizeRatio(hubSizeRatio + 0.05)}
              style={[styles.miniBtn, { borderColor: C.border, backgroundColor: C.background }]}
            >
              <Text style={[styles.miniBtnText, { color: C.text }]}>+5%</Text>
            </Pressable>
          </View>
        </View>
      )}

      {hubDisplaySource === "photos" && (
        <View style={[styles.card, { borderColor: C.border, backgroundColor: C.surface }]}>
          <Text style={[styles.hintText, { color: C.textTertiary }]}>
            {t("settings", "hubImagesHint")}
          </Text>
          {hubImages.map((img) => {
            const beatTypeOptions: { key: BeatTypeKey; label: string; icon: "ellipse-outline" | "chevron-up-outline" | "chevron-up" }[] = [
              { key: "normal", label: t("beatTypes", "normal"), icon: "ellipse-outline" },
              { key: "accent", label: t("beatTypes", "accent"), icon: "chevron-up-outline" },
              { key: "strong", label: t("beatTypes", "strong"), icon: "chevron-up" },
            ];
            return (
              <View
                key={img.id}
                style={[styles.photoRow, { borderColor: C.border, backgroundColor: C.background }]}
              >
                <Image source={{ uri: img.uri }} style={styles.photoThumb} />
                <View style={styles.photoChips}>
                  {beatTypeOptions.map((bt) => {
                    const active = img.beatTypes.includes(bt.key);
                    return (
                      <Pressable
                        key={bt.key}
                        onPress={() => {
                          const next = active
                            ? img.beatTypes.filter((t2) => t2 !== bt.key)
                            : [...img.beatTypes, bt.key];
                          if (next.length > 0) updateHubImageBeatTypes(img.id, next);
                        }}
                        style={[
                          styles.photoChip,
                          active
                            ? { backgroundColor: C.accentDim, borderColor: C.accent }
                            : { backgroundColor: C.surface, borderColor: C.border },
                        ]}
                      >
                        <Ionicons
                          name={bt.icon}
                          size={S.ms(12, 0.4)}
                          color={active ? C.accent : C.textTertiary}
                        />
                        <Text
                          style={[
                            styles.photoChipText,
                            { color: active ? C.accent : C.textTertiary },
                          ]}
                        >
                          {bt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Pressable onPress={() => removeHubImage(img.id)} hitSlop={6}>
                  <Ionicons name="close-circle" size={S.ms(20, 0.4)} color={C.danger} />
                </Pressable>
              </View>
            );
          })}
          {hubImages.length < 3 && onPickHubImage && (
            <Pressable
              onPress={onPickHubImage}
              testID="hub-photo-add-btn"
              style={[styles.primaryOutlineBtn, { borderColor: C.accent }]}
            >
              <Ionicons name="add-circle-outline" size={16} color={C.accent} />
              <Text style={[styles.primaryOutlineBtnText, { color: C.accent }]}>
                {t("settings", "addImage")} ({hubImages.length}/3)
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {hubDisplaySource === "motion" && (
        <View style={[styles.card, { borderColor: C.border, backgroundColor: C.surface }]}>
          <Text style={[styles.hintText, { color: C.textTertiary }]}>
            {ko
              ? "비트 수당 1개 세트가 기기 로컬에 저장됩니다. 현재 비트 수에 세트가 없으면 허브가 자동으로 비워집니다. (항상 음소거)"
              : "1 set per beat count is stored locally. If the active beat count has no saved set, the hub stays empty (always muted)."}
          </Text>

          {/* Beat count selector */}
          <Text style={[styles.subSectionLabel, { color: C.textSecondary }]}>
            {ko ? "편집할 박자 수" : "Beat Count Set"}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.beatChips}>
            {BEAT_COUNT_CHOICES.map((bc) => {
              const selected = selectedBeatCount === bc;
              const hasSaved = Boolean(hubMotionSets[String(bc)]);
              return (
                <Pressable
                  key={bc}
                  testID={`hub-motion-beat-count-${bc}`}
                  onPress={() => {
                    setSelectedBeatCount(bc);
                    setSelectedSlot(0);
                    setIsPreviewPlaying(false);
                    setPreviewIdx(0);
                    setErrorText("");
                  }}
                  style={[
                    styles.beatChip,
                    {
                      borderColor: selected ? C.accent : C.border,
                      backgroundColor: selected ? C.accentDim : C.background,
                    },
                  ]}
                >
                  <Text style={[styles.beatChipText, { color: selected ? C.accent : C.text }]}>
                    {ko ? `${bc}비트` : `${bc}B`}
                  </Text>
                  {hasSaved && <View style={[styles.savedDot, { backgroundColor: C.accent }]} />}
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Media picker + URL input */}
          <Pressable
            onPress={() => void pickLocalMedia()}
            disabled={busy}
            testID="hub-motion-pick-file"
            style={[styles.primaryOutlineBtn, { borderColor: C.accent }]}
          >
            <Ionicons name="cloud-upload-outline" size={16} color={C.accent} />
            <Text style={[styles.primaryOutlineBtnText, { color: C.accent }]}>
              {ko ? "GIF / 동영상 파일 불러오기" : "Pick GIF or Video File"}
            </Text>
          </Pressable>

          <View style={styles.urlRow}>
            <TextInput
              testID="hub-motion-url-input"
              value={urlDraft}
              onChangeText={setUrlDraft}
              placeholder={ko ? "직접 영상/GIF URL (.mp4, .gif)" : "Direct .mp4 / .gif URL"}
              placeholderTextColor={C.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.urlInput,
                { borderColor: C.border, backgroundColor: C.background, color: C.text },
              ]}
            />
            <Pressable
              onPress={() => void handleLoadUrl()}
              disabled={busy || !urlDraft.trim()}
              testID="hub-motion-url-submit"
              style={[
                styles.urlBtn,
                { backgroundColor: C.accent, opacity: busy || !urlDraft.trim() ? 0.45 : 1 },
              ]}
            >
              <Text style={[styles.urlBtnText, { color: onAccentColor(C.accent) }]}>
                {ko ? "변환" : "Load"}
              </Text>
            </Pressable>
          </View>

          {busy && (
            <View style={styles.busyRow}>
              <ActivityIndicator size="small" color={C.accent} />
              <Text style={[styles.hintText, { color: C.textSecondary }]}>
                {ko
                  ? `프레임 변환 중… ${Math.round(progress * 100)}%`
                  : `Extracting frames… ${Math.round(progress * 100)}%`}
              </Text>
            </View>
          )}

          {!!errorText && <Text style={[styles.errorText, { color: C.danger }]}>{errorText}</Text>}

          {activeSet && previewFrame && (
            <View style={styles.editorBody}>
              {/* Draggable circular hub preview (pan/zoom framing) + play toggle + fine frame controls */}
              <View style={styles.previewRow}>
                <View style={styles.previewFrameCol}>
                  <View
                    testID="hub-motion-crop-preview"
                    {...previewPanResponder.panHandlers}
                    style={[styles.circlePreview, { borderColor: C.accent }]}
                  >
                    <Image
                      source={{ uri: previewFrame.uri }}
                      style={{
                        width: previewCropLayout.width,
                        height: previewCropLayout.height,
                        transform: [
                          { translateX: previewCropLayout.translateX },
                          { translateY: previewCropLayout.translateY },
                        ],
                      }}
                    />
                  </View>
                  <View style={styles.cropZoomRow}>
                    <Pressable
                      testID="hub-motion-zoom-out"
                      onPress={() => adjustCropZoom(-0.2)}
                      style={[styles.cropMiniBtn, { borderColor: C.border, backgroundColor: C.background }]}
                    >
                      <Text style={[styles.miniBtnText, { color: C.text }]}>−</Text>
                    </Pressable>
                    <Pressable
                      testID="hub-motion-zoom-reset"
                      onPress={resetCropFraming}
                      style={[styles.cropMiniBtn, { borderColor: C.border, backgroundColor: C.background }]}
                    >
                      <Text style={[styles.miniBtnText, { color: C.textSecondary }]}>
                        {(activeSet.cropZoom ?? 1).toFixed(1)}×
                      </Text>
                    </Pressable>
                    <Pressable
                      testID="hub-motion-zoom-in"
                      onPress={() => adjustCropZoom(0.2)}
                      style={[styles.cropMiniBtn, { borderColor: C.border, backgroundColor: C.background }]}
                    >
                      <Text style={[styles.miniBtnText, { color: C.text }]}>+</Text>
                    </Pressable>
                  </View>
                </View>
                <View style={styles.scrubCol}>
                  <View style={styles.previewHeaderRow}>
                    <Text style={[styles.previewTime, { color: C.text }]}>
                      {formatMsShort(previewFrame.timeMs)} / {formatMsShort(activeSet.durationMs)}
                    </Text>
                    <Pressable
                      testID="hub-motion-preview-play"
                      onPress={() => setIsPreviewPlaying((prev) => !prev)}
                      style={[
                        styles.playMiniBtn,
                        {
                          borderColor: isPreviewPlaying ? C.accent : C.border,
                          backgroundColor: isPreviewPlaying ? C.accentDim : C.background,
                        },
                      ]}
                    >
                      <Ionicons
                        name={isPreviewPlaying ? "pause" : "play"}
                        size={14}
                        color={isPreviewPlaying ? C.accent : C.text}
                      />
                    </Pressable>
                  </View>
                  <Text numberOfLines={1} style={[styles.hintText, { color: C.textTertiary }]}>
                    {ko
                      ? "원형 화면 드래그로 위치 조정 · 확대 가능"
                      : "Drag circle to pan · zoom with −/+"}
                  </Text>
                  <View style={styles.scrubBtns}>
                    <Pressable onPress={() => { setIsPreviewPlaying(false); stepPreview(-6); }} style={[styles.miniBtn, { borderColor: C.border, backgroundColor: C.background }]}>
                      <Text style={[styles.miniBtnText, { color: C.text }]}>«</Text>
                    </Pressable>
                    <Pressable onPress={() => { setIsPreviewPlaying(false); stepPreview(-1); }} style={[styles.miniBtn, { borderColor: C.border, backgroundColor: C.background }]}>
                      <Text style={[styles.miniBtnText, { color: C.text }]}>−1f</Text>
                    </Pressable>
                    <Pressable onPress={() => { setIsPreviewPlaying(false); stepPreview(1); }} style={[styles.miniBtn, { borderColor: C.border, backgroundColor: C.background }]}>
                      <Text style={[styles.miniBtnText, { color: C.text }]}>+1f</Text>
                    </Pressable>
                    <Pressable onPress={() => { setIsPreviewPlaying(false); stepPreview(6); }} style={[styles.miniBtn, { borderColor: C.border, backgroundColor: C.background }]}>
                      <Text style={[styles.miniBtnText, { color: C.text }]}>»</Text>
                    </Pressable>
                  </View>
                </View>
              </View>

              {/* Tap-to-add beat slot selector directly ABOVE the timeline */}
              <Text style={[styles.subSectionLabel, { color: C.textSecondary }]}>
                {ko
                  ? "박자 버튼을 누르면 타임라인에 추가됩니다"
                  : "Tap a beat below to add or select it on the timeline"}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.slotChips}
              >
                <Pressable
                  testID="hub-motion-idle-row"
                  onPress={() => {
                    setSelectedSlot("idle");
                    setIsPreviewPlaying(false);
                    if (activeSet.idleMode === "empty") {
                      updateSet({ idleMode: "loop" });
                      setPreviewToTimeMs(activeSet.idleStartMs ?? 0);
                    } else {
                      setPreviewToTimeMs(activeSet.idleStartMs ?? 0);
                    }
                  }}
                  style={[
                    styles.slotChip,
                    {
                      borderColor: safeSelectedSlot === "idle" ? C.accent : C.border,
                      backgroundColor: safeSelectedSlot === "idle" ? C.accentDim : C.background,
                    },
                  ]}
                >
                  <Text style={[styles.slotChipText, { color: safeSelectedSlot === "idle" ? C.accent : C.text }]}>
                    {ko ? "정지" : "Idle"}
                  </Text>
                  {activeSet.idleMode === "loop" && (
                    <View style={[styles.savedDot, { backgroundColor: C.accent }]} />
                  )}
                </Pressable>
                {Array.from({ length: selectedBeatCount }, (_, beatIdx) => {
                  const isSlotSelected = safeSelectedSlot === beatIdx;
                  const hasMarker = Boolean(activeSet.markers[String(beatIdx)]);
                  return (
                    <Pressable
                      key={beatIdx}
                      testID={`hub-motion-slot-${beatIdx}`}
                      onPress={() => {
                        setSelectedSlot(beatIdx);
                        setIsPreviewPlaying(false);
                        if (!hasMarker) {
                          const placement = computeNewBeatPlacement(
                            activeSet.markers,
                            beatIdx,
                            selectedBeatCount,
                            activeSet.durationMs,
                            previewFrame.timeMs,
                          );
                          updateSet({
                            markers: {
                              ...activeSet.markers,
                              [String(beatIdx)]: placement,
                            },
                          });
                          setPreviewToTimeMs(placement.startMs);
                          return;
                        }
                        const seg = resolveBeatSegment(
                          activeSet.markers,
                          beatIdx,
                          activeSet.durationMs,
                        );
                        if (seg) setPreviewToTimeMs(seg.startMs);
                      }}
                      style={[
                        styles.slotChip,
                        {
                          borderColor: isSlotSelected ? C.accent : C.border,
                          backgroundColor: isSlotSelected ? C.accentDim : C.background,
                        },
                      ]}
                    >
                      <Text style={[styles.slotChipText, { color: isSlotSelected ? C.accent : C.text }]}>
                        {hasMarker
                          ? ko
                            ? `${beatIdx + 1}박`
                            : `B${beatIdx + 1}`
                          : ko
                            ? `+ ${beatIdx + 1}박`
                            : `+ B${beatIdx + 1}`}
                      </Text>
                      {hasMarker && <View style={[styles.savedDot, { backgroundColor: C.accent }]} />}
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Full-clip visual filmstrip timeline with draggable Start/End handles */}
              <HubMotionTimeline
                frames={activeSet.frames}
                durationMs={activeSet.durationMs}
                currentTimeMs={previewFrame.timeMs}
                activeSlotId={activeSlotId}
                activeSegment={activeSlotSegment}
                activeSlotLabel={activeSlotLabel}
                overlays={timelineOverlays}
                onSelectSlot={handleSelectSlotFromTimeline}
                onScrubTime={handleTimelineScrub}
                onDragStartHandle={handleTimelineDragStart}
                onDragEndHandle={handleTimelineDragEnd}
              />

              {/* Active slot quick bar: shows current Start → End + Start/End/Clear + Even Split */}
              <View style={[styles.activeSlotBar, { borderColor: C.border, backgroundColor: C.background }]}>
                <View style={styles.markerInfo}>
                  <Text style={[styles.markerBeat, { color: C.accent }]}>{activeSlotLabel}</Text>
                  <Text style={[styles.markerRange, { color: activeSlotSegment ? C.text : C.textTertiary }]}>
                    {activeSlotSegment
                      ? `${formatMsShort(activeSlotSegment.startMs)} → ${formatMsShort(activeSlotSegment.endMs)}`
                      : ko
                        ? "미지정 (비움)"
                        : "Unassigned"}
                  </Text>
                </View>
                <View style={styles.markerActions}>
                  <Pressable
                    onPress={() => {
                      if (safeSelectedSlot === "idle") setIdleStart();
                      else setBeatMarkerStart(safeSelectedSlot);
                    }}
                    style={[styles.tagBtn, { borderColor: C.accent }]}
                  >
                    <Text style={[styles.tagBtnText, { color: C.accent }]}>
                      {ko ? "시작" : "Start"}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      if (safeSelectedSlot === "idle") setIdleEnd();
                      else setBeatMarkerEnd(safeSelectedSlot);
                    }}
                    style={[styles.tagBtn, { borderColor: C.border }]}
                  >
                    <Text style={[styles.tagBtnText, { color: C.textSecondary }]}>
                      {ko ? "끝" : "End"}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      if (safeSelectedSlot === "idle") clearIdleRange();
                      else clearBeatMarker(safeSelectedSlot);
                    }}
                    hitSlop={6}
                  >
                    <Ionicons name="close-circle" size={18} color={C.danger} />
                  </Pressable>
                </View>
              </View>

              <Pressable
                onPress={handleEvenSplit}
                testID="hub-motion-even-split"
                style={[styles.evenSplitBtn, { borderColor: C.border, backgroundColor: C.background }]}
              >
                <Ionicons name="git-commit-outline" size={14} color={C.textSecondary} />
                <Text style={[styles.evenSplitText, { color: C.textSecondary }]}>
                  {ko
                    ? `전체 타임라인 ${selectedBeatCount}박 균등 분할`
                    : `Auto-split timeline into ${selectedBeatCount} even beats`}
                </Text>
              </Pressable>

              {/* Timing mode */}
              <View style={styles.optionRow}>
                <Text style={[styles.optionLabel, { color: C.textSecondary }]}>
                  {ko ? "재생 방식" : "Timing"}
                </Text>
                <View style={styles.optionBtns}>
                  {([
                    { value: "stretch" as HubMotionTimingMode, label: ko ? "박자 맞춤 배속" : "Stretch" },
                    { value: "jump" as HubMotionTimingMode, label: ko ? "원속도 후 점프" : "Normal + Jump" },
                  ]).map((opt) => {
                    const active = activeSet.timingMode === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => updateSet({ timingMode: opt.value })}
                        style={[
                          styles.optionBtn,
                          {
                            borderColor: active ? C.accent : C.border,
                            backgroundColor: active ? C.accentDim : C.background,
                          },
                        ]}
                      >
                        <Text style={[styles.optionBtnText, { color: active ? C.accent : C.textSecondary }]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Idle mode */}
              <View style={styles.optionRow}>
                <Text style={[styles.optionLabel, { color: C.textSecondary }]}>
                  {ko ? "정지 상태" : "When Idle"}
                </Text>
                <View style={styles.optionBtns}>
                  {([
                    { value: "loop" as HubMotionIdleMode, label: ko ? "반복 재생" : "Loop" },
                    { value: "empty" as HubMotionIdleMode, label: ko ? "비우기" : "Empty" },
                  ]).map((opt) => {
                    const active = activeSet.idleMode === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => updateSet({ idleMode: opt.value })}
                        style={[
                          styles.optionBtn,
                          {
                            borderColor: active ? C.accent : C.border,
                            backgroundColor: active ? C.accentDim : C.background,
                          },
                        ]}
                      >
                        <Text style={[styles.optionBtnText, { color: active ? C.accent : C.textSecondary }]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {savedSet && (
                <Pressable
                  onPress={() => removeHubMotionSet(selectedBeatCount)}
                  style={[styles.deleteSetBtn, { borderColor: C.danger }]}
                >
                  <Text style={[styles.deleteSetBtnText, { color: C.danger }]}>
                    {ko ? `${selectedBeatCount}비트 세트 삭제` : `Delete ${selectedBeatCount}-Beat Set`}
                  </Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.sm },
  headerRow: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  sectionTitle: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.body },
  segmentRow: { flexDirection: "row", gap: Spacing.xs },
  segmentBtn: {
    flex: 1,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.small },
  sizeRatioCard: {
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.xs,
  },
  sizeRatioHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sizeRatioValue: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: FontSize.small,
    fontVariant: ["tabular-nums"],
  },
  sizeRatioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  card: {
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  hintText: { fontFamily: "SpaceGrotesk_400Regular", fontSize: FontSize.caption, lineHeight: 16 },
  subSectionLabel: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.caption },
  beatChips: { gap: Spacing.xs, paddingVertical: Spacing.xxs },
  beatChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  beatChipText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.small },
  savedDot: { width: 6, height: 6, borderRadius: 3 },
  primaryOutlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  primaryOutlineBtnText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.small },
  urlRow: { flexDirection: "row", gap: Spacing.xs, alignItems: "center" },
  urlInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 36,
    borderRadius: Radius.sm,
    borderWidth: 1,
    paddingHorizontal: Spacing.sm,
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.small,
  },
  urlBtn: {
    minHeight: 36,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  urlBtnText: { fontFamily: "SpaceGrotesk_700Bold", fontSize: FontSize.small },
  busyRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  errorText: { fontFamily: "SpaceGrotesk_500Medium", fontSize: FontSize.caption },
  editorBody: { gap: Spacing.sm, paddingTop: Spacing.xs },
  previewRow: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  previewFrameCol: { alignItems: "center", gap: Spacing.xs },
  circlePreview: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 2,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  cropZoomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xxs,
  },
  cropMiniBtn: {
    minWidth: 28,
    minHeight: 22,
    paddingHorizontal: Spacing.xs,
    borderRadius: Radius.xs,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scrubCol: { flex: 1, gap: Spacing.xs },
  previewHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.xs,
  },
  playMiniBtn: {
    width: 28,
    height: 28,
    borderRadius: Radius.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  previewTime: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: FontSize.body,
    fontVariant: ["tabular-nums"],
  },
  scrubBtns: { flexDirection: "row", gap: Spacing.xs },
  miniBtn: {
    flex: 1,
    minHeight: 28,
    borderRadius: Radius.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  miniBtnText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.caption },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  optionLabel: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.caption },
  optionBtns: { flex: 1, flexDirection: "row", gap: Spacing.xs },
  optionBtn: {
    flex: 1,
    minHeight: 30,
    borderRadius: Radius.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.xs,
  },
  optionBtnText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.caption },
  slotChips: { gap: Spacing.xs, paddingVertical: Spacing.xxs },
  slotChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  slotChipText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.caption },
  activeSlotBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.sm,
    borderWidth: 1,
    gap: Spacing.xs,
  },
  evenSplitBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    minHeight: 30,
    borderRadius: Radius.sm,
    borderWidth: 1,
    paddingHorizontal: Spacing.sm,
  },
  evenSplitText: { fontFamily: "SpaceGrotesk_500Medium", fontSize: FontSize.caption },
  markerInfo: { flex: 1, gap: Spacing.xxs },
  markerBeat: { fontFamily: "SpaceGrotesk_700Bold", fontSize: FontSize.small },
  markerRange: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.caption,
    fontVariant: ["tabular-nums"],
  },
  markerActions: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  tagBtn: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.xs,
    borderWidth: 1,
  },
  tagBtnText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.micro },
  deleteSetBtn: {
    minHeight: 34,
    borderRadius: Radius.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: Spacing.xs,
  },
  deleteSetBtnText: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.small },
  photoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  photoThumb: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  photoChips: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.xs,
  },
  photoChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xxs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.xs,
    borderWidth: 1,
  },
  photoChipText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.micro,
  },
});
