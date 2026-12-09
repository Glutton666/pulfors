import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as ImagePicker from "expo-image-picker";
import AsyncStorage, { activeStorageProfile } from "@/lib/profile-storage";
import { LANDSCAPE_MEDIA_KEY, getLandscapeMediaAttachment, readLandscapeMedia, type LandscapeMedia } from "@/lib/landscape-media";
import { discardUncommittedNoteVideo, pickNoteMedia } from "@/lib/note-video-files";
import { discardLandscapePhoto, retainLandscapePhoto } from "@/lib/landscape-media-files";
import { parseYouTubeVideo, type NoteVideoAttachment, type VideoDriver } from "@/lib/note-video";
import { captureBreadcrumb } from "@/lib/error-tracking";
import { ensurePermission } from "@/lib/permissions";
import { computeLandscapeStats } from "@/lib/index.helpers";
import { loadActivityLogs } from "@/lib/activity-log";
import type { ActivityLog } from "@/lib/activity-log";
import type { TranslationFn } from "@/lib/i18n";

interface UseLandscapePanelParams {
  isLandscape: boolean;
  isPlaying: boolean;
  eligible?: boolean;
  t: TranslationFn;
}

export interface UseLandscapePanelResult {
  landscapeImageUri: string | null;
  landscapeMedia: LandscapeMedia | null;
  landscapeMediaBusy: boolean;
  landscapeMediaError: string;
  landscapeMediaReady: boolean;
  landscapeDriverRef: React.MutableRefObject<VideoDriver | null>;
  cancelLandscapeMedia: () => void;
  pickLandscapeVideo: () => Promise<void>;
  saveLandscapeLink: (link: string, audioOnly?: boolean) => Promise<void>;
  saveLandscapeMediaAttachment: (attachment?: NoteVideoAttachment) => Promise<void>;
  landscapeImageModalVisible: boolean;
  setLandscapeImageModalVisible: React.Dispatch<React.SetStateAction<boolean>>;
  showLandscapeImage: boolean;
  setShowLandscapeImage: React.Dispatch<React.SetStateAction<boolean>>;
  landscapeContentType: "photo" | "stats";
  setLandscapeContentType: React.Dispatch<React.SetStateAction<"photo" | "stats">>;
  landscapeStatsLogs: ActivityLog[];
  landscapeStats: ReturnType<typeof computeLandscapeStats>;
  formatStatMinutes: (seconds: number) => string;
  pickLandscapeImage: () => Promise<void>;
  removeLandscapeImage: () => void;
}

/**
 * Manages the landscape-mode right-panel: photo picker, stats log loading,
 * and stat formatting. Extracted from useMetronomeScreen to keep it focused.
 */
export function useLandscapePanel({
  isLandscape,
  isPlaying,
  eligible = true,
  t,
}: UseLandscapePanelParams): UseLandscapePanelResult {
  const [landscapeMedia, setLandscapeMedia] = useState<LandscapeMedia | null>(null);
  const landscapeImageUri = landscapeMedia?.kind === "photo" ? landscapeMedia.imageUri : null;
  const [landscapeMediaReady, setMediaReady] = useState(false);
  const [landscapeMediaBusy, setMediaBusy] = useState(false);
  const [landscapeMediaError, setMediaError] = useState("");
  const landscapeDriverRef = useRef<VideoDriver | null>(null);
  const profile = useRef(activeStorageProfile());
  const mounted = useRef(true), generation = useRef(0), busy = useRef(false);
  const savedRaw = useRef<string | null>(null);
  const translation = useRef(t); translation.current = t;
  const [landscapeImageModalVisible, setModalVisible] = useState(false);
  const modalVisible = useRef(landscapeImageModalVisible); modalVisible.current = landscapeImageModalVisible;
  const [showLandscapeImage, setShowLandscapeImage] = useState(true);
  const [landscapeContentType, setLandscapeContentType] = useState<"photo" | "stats">("photo");
  const [landscapeStatsLogs, setLandscapeStatsLogs] = useState<ActivityLog[]>([]);
  const eligibleRef = useRef(false);
  eligibleRef.current = isLandscape && eligible && showLandscapeImage;

  // Stable ref so the permission-recovery pending-action closure always calls
  // the latest version of pickLandscapeImage without re-registering.
  const pickLandscapeImageRef = useRef<() => Promise<void>>(async () => {});
  const cancelLandscapeMedia = useCallback(() => {
    generation.current++;
    landscapeDriverRef.current?.pause();
    setModalVisible(false);
  }, []);
  const setLandscapeImageModalVisible = useCallback<React.Dispatch<React.SetStateAction<boolean>>>((value) => {
    const next = typeof value === "function" ? value(modalVisible.current) : value;
    if (!next) generation.current++;
    modalVisible.current = next; setModalVisible(next);
    landscapeDriverRef.current?.pause();
    setMediaError("");
  }, []);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    void Promise.all([AsyncStorage.getItem(LANDSCAPE_MEDIA_KEY), AsyncStorage.getItem("metronome_landscape_image")])
      .then(([raw, legacy]) => {
        if (!active) return;
        const value = raw === null ? legacy ? readLandscapeMedia({ kind: "photo", imageUri: legacy }) : null : readLandscapeMedia(JSON.parse(raw));
        if (value === undefined) throw new Error("Invalid landscape media");
        savedRaw.current = raw; setLandscapeMedia(value); setMediaReady(true);
      }).catch(() => { if (active) setMediaError(translation.current("landscapeMedia", "loadError")); });
    const lifetime = { mounted, generation, landscapeDriverRef };
    return () => { active = false; lifetime.mounted.current = false; lifetime.generation.current++; lifetime.landscapeDriverRef.current?.pause(); };
  }, []);
  useLayoutEffect(() => {
    if (!isLandscape || !eligible || !showLandscapeImage) cancelLandscapeMedia();
  }, [isLandscape, eligible, showLandscapeImage, cancelLandscapeMedia]);
  const live = useCallback((token: number) => mounted.current && eligibleRef.current && token === generation.current && activeStorageProfile() === profile.current, []);
  const runSelection = useCallback(async (get: () => Promise<LandscapeMedia | null | undefined>) => {
    if (busy.current || !landscapeMediaReady || !eligibleRef.current) return;
    busy.current = true; setMediaBusy(true); setMediaError("");
    landscapeDriverRef.current?.pause();
    const token = ++generation.current;
    let next: LandscapeMedia | null | undefined, committed = false, published = false;
    try {
      next = await get();
      if (next === undefined || !live(token)) return;
      const raw = JSON.stringify(next);
      await AsyncStorage.setItem(LANDSCAPE_MEDIA_KEY, raw);
      published = true;
      if (!live(token)) {
        if (savedRaw.current === null) await AsyncStorage.removeItem(LANDSCAPE_MEDIA_KEY);
        else await AsyncStorage.setItem(LANDSCAPE_MEDIA_KEY, savedRaw.current);
        published = false;
        return;
      }
      savedRaw.current = raw; committed = true;
      setLandscapeMedia(next); setModalVisible(false);
    } catch (error) {
      captureBreadcrumb({ category: "landscapeMedia", message: "Media selection failed", level: "warning", data: { error: String(error) } });
      if (mounted.current) setMediaError(t("landscapeMedia", published ? "restoreError" : "importError"));
    } finally {
      const nextAttachment = getLandscapeMediaAttachment(next);
      if (!committed && !published && nextAttachment?.source.kind === "file")
        await discardUncommittedNoteVideo(nextAttachment.source.assetId, profile.current).catch(() => {});
      if (!committed && !published && next?.kind === "photo")
        await discardLandscapePhoto(next.imageUri, profile.current).catch(() => {});
      busy.current = false;
      if (mounted.current) setMediaBusy(false);
    }
  }, [landscapeMediaReady, live, t]);

  const pickLandscapeImage = useCallback(async () => {
    await runSelection(async () => {
      const token = generation.current;
      const ok = await ensurePermission("photo", t, {
        pendingAction: () => { void pickLandscapeImageRef.current(); },
      });
      if (!ok || !live(token)) return;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        return { kind: "photo", imageUri: await retainLandscapePhoto(result.assets[0].uri, profile.current) };
      }
    });
  // runSelection reads the latest snapshot and never writes into another profile.
  }, [t, runSelection, live]);

  useEffect(() => { pickLandscapeImageRef.current = pickLandscapeImage; }, [pickLandscapeImage]);

  const removeLandscapeImage = () => { void runSelection(async () => null); };
  const pickLandscapeVideo = async () => {
    await runSelection(async () => {
      const source = await pickNoteMedia("video");
      return source
        ? {
            kind: "media",
            attachment: {
              source,
              startSeconds: 0,
              firstBeatSeconds: 0,
              countInMeasures: 0,
              offsetMs: 0,
            },
          }
        : undefined;
    });
  };
  const saveLandscapeLink = async (link: string, audioOnly = false) => {
    const videoId = parseYouTubeVideo(link);
    if (!videoId) { setMediaError(t("landscapeMedia", "linkError")); return; }
    await runSelection(async () => ({
      kind: "media",
      attachment: {
        source: { kind: "youtube", videoId, ...(audioOnly ? { audioOnly: true } : {}) },
        startSeconds: 0,
        firstBeatSeconds: 0,
        countInMeasures: 0,
        offsetMs: 0,
      },
    }));
  };
  const saveLandscapeMediaAttachment = useCallback(async (attachment?: NoteVideoAttachment) => {
    await runSelection(async () =>
      attachment
        ? { kind: "media", attachment: { ...attachment, countInMeasures: 0 } }
        : null,
    );
  }, [runSelection]);

  // Refresh stats logs while the stats panel is visible; poll every 30 s.
  useEffect(() => {
    if (!isLandscape || !showLandscapeImage || landscapeContentType !== "stats") return;
    let cancelled = false;
    const refresh = () => {
      loadActivityLogs().then((logs) => { if (!cancelled) setLandscapeStatsLogs(logs); });
    };
    refresh();
    const id = setInterval(refresh, 30000);
    return () => { cancelled = true; clearInterval(id); };
  }, [isLandscape, showLandscapeImage, landscapeContentType, isPlaying]);

  const landscapeStats = useMemo(
    () => computeLandscapeStats(landscapeStatsLogs),
    [landscapeStatsLogs],
  );

  const formatStatMinutes = useCallback((seconds: number): string => {
    const mins = Math.round(seconds / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  }, []);

  return {
    landscapeImageUri,
    landscapeMedia, landscapeMediaReady, landscapeMediaBusy, landscapeMediaError, landscapeDriverRef, cancelLandscapeMedia,
    pickLandscapeVideo, saveLandscapeLink, saveLandscapeMediaAttachment,
    landscapeImageModalVisible,
    setLandscapeImageModalVisible,
    showLandscapeImage,
    setShowLandscapeImage,
    landscapeContentType,
    setLandscapeContentType,
    landscapeStatsLogs,
    landscapeStats,
    formatStatMinutes,
    pickLandscapeImage,
    removeLandscapeImage,
  };
}
