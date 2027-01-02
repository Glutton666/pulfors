import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef, ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useSharedValue, useAnimatedStyle, withTiming, Easing, runOnJS } from "react-native-reanimated";
import AsyncStorage from "@/lib/profile-storage";
import Colors, { getColors, type ThemeColor, type ThemeMode } from "@/constants/colors";
import {
  CUSTOM_HEX_KEY, DEFAULT_STARTUP_THEME, ICON_FOLLOWS_THEME_KEY, SETTINGS_KEY, THEME_KEY, THEME_MODE_KEY, resolveSavedThemeColor, type StartupTheme,
} from "@/lib/startup-theme";
import { Duration } from "@/constants/tokens";
import { isNoteVideoAssetId, parseYouTubeVideo, type NoteVideoSource } from "@/lib/note-video";
import {
  clampHubSizeRatio,
  HUB_SIZE_RATIO_DEFAULT,
  type HubDisplaySource,
  type HubMotionSet,
  type HubMotionSetMap,
} from "@/lib/hub-motion";
import {
  loadLocalHubMotionState,
  saveLocalHubDisplaySource,
  saveLocalHubMotionSets,
} from "@/lib/hub-motion-storage";

const HUB_IMAGES_KEY = "metronome_hub_images";
const HUB_MEDIA_KEY = "metronome_hub_media";

export type BeatTypeKey = "normal" | "accent" | "strong";

export interface HubImage {
  id: string;
  uri: string;
  beatTypes: BeatTypeKey[];
}

export interface HubMedia {
  source: NoteVideoSource;
  volume: number;
  syncWithMetronome: boolean;
}

interface ThemeContextValue {
  themeColor: ThemeColor;
  customHex: string;
  themeMode: ThemeMode;
  /** False until the saved theme has been read. */
  themeLoaded: boolean;
  iconFollowsTheme: boolean;
  setIconFollowsTheme: (value: boolean) => void;
  setThemeColor: (color: ThemeColor) => void;
  setCustomHex: (hex: string) => void;
  setThemeMode: (mode: ThemeMode) => void;
  colors: typeof Colors;
  hubImages: HubImage[];
  addHubImage: (uri: string) => void;
  removeHubImage: (id: string) => void;
  updateHubImageBeatTypes: (id: string, beatTypes: BeatTypeKey[]) => void;
  getImageForBeatType: (beatType: string) => string | null;
  hubMedia: HubMedia | null;
  setHubMedia: (media: HubMedia | null) => void;
  hubMotionSets: HubMotionSetMap;
  hubDisplaySource: HubDisplaySource;
  setHubDisplaySource: (source: HubDisplaySource) => void;
  hubSizeRatio: number;
  setHubSizeRatio: (ratio: number) => void;
  saveHubMotionSet: (set: HubMotionSet) => void;
  removeHubMotionSet: (beatCount: number) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

let nextId = 1;
function genId() {
  return `hub_${Date.now()}_${nextId++}`;
}

function readHubMedia(raw: string | null): HubMedia | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<HubMedia> | null;
    if (!value || typeof value !== "object" || !value.source || typeof value.source !== "object") return null;
    let source: NoteVideoSource | null = null;
    if (value.source.kind === "youtube" && typeof value.source.videoId === "string") {
      const videoId = parseYouTubeVideo(`https://youtu.be/${value.source.videoId}`);
      if (videoId) source = { kind: "youtube", videoId };
    } else if (value.source.kind === "file" && isNoteVideoAssetId(value.source.assetId) &&
      typeof value.source.name === "string") {
      source = { kind: "file", assetId: value.source.assetId, name: value.source.name.slice(0, 200) };
    }
    if (!source) return null;
    return {
      source,
      volume: typeof value.volume === "number" && Number.isFinite(value.volume)
        ? Math.max(0, Math.min(1, value.volume)) : 1,
      syncWithMetronome: value.syncWithMetronome === true,
    };
  } catch {
    return null;
  }
}

export function ThemeProvider({ children, initialTheme = DEFAULT_STARTUP_THEME }: {
  children: ReactNode;
  /** Shown until the saved theme has been read, so the screen does not change color while loading. */
  initialTheme?: StartupTheme;
}) {
  const [themeColor, setThemeColorState] = useState<ThemeColor>(initialTheme.themeColor);
  const [customHex, setCustomHexState] = useState<string>(initialTheme.customHex);
  const [themeMode, setThemeModeState] = useState<ThemeMode>(initialTheme.themeMode);
  const [themeLoaded, setThemeLoaded] = useState(false);
  const [iconFollowsTheme, setIconFollowsThemeState] = useState(true);
  const [hubImages, setHubImagesState] = useState<HubImage[]>([]);
  const [hubMedia, setHubMediaState] = useState<HubMedia | null>(null);
  const [hubMotionSets, setHubMotionSetsState] = useState<HubMotionSetMap>({});
  const [hubDisplaySource, setHubDisplaySourceState] = useState<HubDisplaySource>("photos");
  const [hubSizeRatio, setHubSizeRatioState] = useState<number>(HUB_SIZE_RATIO_DEFAULT);
  const beatTypeCycleRef = useRef<Record<string, number>>({});
  const pendingHubMediaRef = useRef<HubMedia | null | undefined>(undefined);
  const hubMediaPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [saved, savedHex, savedImages, savedMode, savedMedia, savedHubRatio, savedSettings, savedIconFollows, localMotion] = await Promise.all([
          AsyncStorage.getItem(THEME_KEY),
          AsyncStorage.getItem(CUSTOM_HEX_KEY),
          AsyncStorage.getItem(HUB_IMAGES_KEY),
          AsyncStorage.getItem(THEME_MODE_KEY),
          AsyncStorage.getItem(HUB_MEDIA_KEY),
          AsyncStorage.getItem("metronome_hub_size_ratio_v1"),
          AsyncStorage.getItem(SETTINGS_KEY),
          AsyncStorage.getItem(ICON_FOLLOWS_THEME_KEY),
          loadLocalHubMotionState(),
        ]);
        setHubMotionSetsState(localMotion.sets);
        setHubDisplaySourceState(localMotion.displaySource);
        if (savedHubRatio) {
          const parsedRatio = Number(savedHubRatio);
          if (Number.isFinite(parsedRatio)) setHubSizeRatioState(clampHubSizeRatio(parsedRatio));
        }
        const color = resolveSavedThemeColor(saved, savedSettings);
        setThemeColorState(color);
        // Settings saved from now on carry the new default, so an older install
        // has to record the color it was showing.
        if (!saved && savedSettings) AsyncStorage.setItem(THEME_KEY, color).catch(() => {});
        setIconFollowsThemeState(savedIconFollows !== "false");
        if (savedHex) setCustomHexState(savedHex);
        if (savedMode === "day" || savedMode === "night") setThemeModeState(savedMode);
        setThemeLoaded(true);
        if (savedImages) {
          try {
            const parsed = JSON.parse(savedImages);
            if (Array.isArray(parsed)) setHubImagesState(parsed);
          } catch {}
        }
        setHubMediaState(readHubMedia(savedMedia));
      } catch {}
    })();
  }, []);

  const persistHubImages = useCallback((images: HubImage[]) => {
    AsyncStorage.setItem(HUB_IMAGES_KEY, JSON.stringify(images)).catch(() => {});
  }, []);

  const setThemeColor = useCallback((color: ThemeColor) => {
    setThemeColorState(color);
    AsyncStorage.setItem(THEME_KEY, color).catch(() => {});
  }, []);

  const setCustomHex = useCallback((hex: string) => {
    setCustomHexState(hex);
    AsyncStorage.setItem(CUSTOM_HEX_KEY, hex).catch(() => {});
  }, []);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
    AsyncStorage.setItem(THEME_MODE_KEY, mode).catch(() => {});
  }, []);

  const setIconFollowsTheme = useCallback((value: boolean) => {
    setIconFollowsThemeState(value);
    AsyncStorage.setItem(ICON_FOLLOWS_THEME_KEY, String(value)).catch(() => {});
  }, []);

  const addHubImage = useCallback((uri: string) => {
    setHubImagesState((prev) => {
      if (prev.length >= 3) return prev;
      const next = [...prev, { id: genId(), uri, beatTypes: ["normal" as BeatTypeKey] }];
      persistHubImages(next);
      return next;
    });
  }, [persistHubImages]);

  const removeHubImage = useCallback((id: string) => {
    setHubImagesState((prev) => {
      const next = prev.filter((img) => img.id !== id);
      persistHubImages(next);
      return next;
    });
  }, [persistHubImages]);

  const updateHubImageBeatTypes = useCallback((id: string, beatTypes: BeatTypeKey[]) => {
    setHubImagesState((prev) => {
      const next = prev.map((img) => (img.id === id ? { ...img, beatTypes } : img));
      persistHubImages(next);
      return next;
    });
  }, [persistHubImages]);

  const getImageForBeatType = useCallback((beatType: string) => {
    const key = beatType as BeatTypeKey;
    const matches = hubImages.filter((img) => img.beatTypes.includes(key));
    if (matches.length === 0) return null;
    if (matches.length === 1) return matches[0].uri;
    const cycleKey = key;
    const idx = (beatTypeCycleRef.current[cycleKey] || 0) % matches.length;
    beatTypeCycleRef.current[cycleKey] = idx + 1;
    return matches[idx].uri;
  }, [hubImages]);

  const flushHubMediaPersist = useCallback(() => {
    if (hubMediaPersistTimerRef.current !== null) clearTimeout(hubMediaPersistTimerRef.current);
    hubMediaPersistTimerRef.current = null;
    const pending = pendingHubMediaRef.current;
    pendingHubMediaRef.current = undefined;
    if (pending === undefined) return;
    if (pending) AsyncStorage.setItem(HUB_MEDIA_KEY, JSON.stringify(pending)).catch(() => {});
    else AsyncStorage.removeItem(HUB_MEDIA_KEY).catch(() => {});
  }, []);

  const setHubMedia = useCallback((media: HubMedia | null) => {
    setHubMediaState(media);
    pendingHubMediaRef.current = media;
    if (hubMediaPersistTimerRef.current !== null) clearTimeout(hubMediaPersistTimerRef.current);
    hubMediaPersistTimerRef.current = setTimeout(flushHubMediaPersist, 180);
  }, [flushHubMediaPersist]);

  useEffect(() => () => flushHubMediaPersist(), [flushHubMediaPersist]);

  const colors = useMemo(() => getColors(themeColor, customHex, themeMode), [themeColor, customHex, themeMode]);

  // 테마 전환 페이드 오버레이: themeMode 가 바뀔 때 짧게 화면을 덮어 색상 점프를 부드럽게.
  const transitionOpacity = useSharedValue(0);
  const transitionColor = useRef<string>(colors.background);
  const prevThemeModeRef = useRef<ThemeMode>(themeMode);
  const [transitionTick, setTransitionTick] = useState(0);

  useEffect(() => {
    if (prevThemeModeRef.current === themeMode) return;
    // 새 테마의 배경색을 페이드 오버레이로 사용해 자연스럽게 전환.
    transitionColor.current = colors.background;
    setTransitionTick((n) => n + 1);
    prevThemeModeRef.current = themeMode;
    transitionOpacity.value = 0.85;
    transitionOpacity.value = withTiming(0, {
      duration: Duration.themeTransition,
      easing: Easing.out(Easing.quad),
    });
  }, [themeMode, colors.background, transitionOpacity]);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: transitionOpacity.value }));

  const setHubDisplaySource = useCallback((source: HubDisplaySource) => {
    setHubDisplaySourceState(source);
    void saveLocalHubDisplaySource(source);
  }, []);

  const setHubSizeRatio = useCallback((ratio: number) => {
    const next = clampHubSizeRatio(ratio);
    setHubSizeRatioState(next);
    AsyncStorage.setItem("metronome_hub_size_ratio_v1", String(next)).catch(() => {});
  }, []);

  const saveHubMotionSet = useCallback((nextSet: HubMotionSet) => {
    setHubMotionSetsState((prev) => {
      const updated: HubMotionSetMap = {
        ...prev,
        [String(nextSet.beatCount)]: nextSet,
      };
      void saveLocalHubMotionSets(updated);
      return updated;
    });
  }, []);

  const removeHubMotionSet = useCallback((beatCount: number) => {
    setHubMotionSetsState((prev) => {
      const next: Record<string, HubMotionSet> = { ...prev };
      delete next[String(beatCount)];
      void saveLocalHubMotionSets(next);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      themeColor, customHex, themeMode, themeLoaded, iconFollowsTheme, setIconFollowsTheme, setThemeColor, setCustomHex, setThemeMode, colors,
      hubImages, addHubImage, removeHubImage, updateHubImageBeatTypes, getImageForBeatType,
      hubMedia, setHubMedia,
      hubMotionSets, hubDisplaySource, setHubDisplaySource, hubSizeRatio, setHubSizeRatio, saveHubMotionSet, removeHubMotionSet,
    }),
    [themeColor, customHex, themeMode, themeLoaded, iconFollowsTheme, setIconFollowsTheme, setThemeColor, setCustomHex, setThemeMode, colors,
      hubImages, addHubImage, removeHubImage, updateHubImageBeatTypes, getImageForBeatType,
      hubMedia, setHubMedia,
      hubMotionSets, hubDisplaySource, setHubDisplaySource, hubSizeRatio, setHubSizeRatio, saveHubMotionSet, removeHubMotionSet]
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
      <Animated.View
        key={transitionTick}
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: transitionColor.current, zIndex: 99999 },
          overlayStyle,
        ]}
      />
    </ThemeContext.Provider>
  );
}

/**
 * Provider 외부에서도 안전하게 호출 가능한 테마 훅.
 * Provider가 없거나 에러로 마운트 안 된 경우 null을 반환합니다.
 * (ErrorFallback 같은 fallback UI에서 사용)
 */
export function useThemeSafe(): ThemeContextValue | null {
  return useContext(ThemeContext);
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
