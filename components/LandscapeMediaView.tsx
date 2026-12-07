import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AppState,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { type LandscapeMedia } from "@/lib/landscape-media";
import { type VideoDriver, type VideoReading } from "@/lib/note-video";
import { NoteVideoPlayer } from "./NoteVideoPlayer";

export interface LandscapeMediaViewProps {
  media: LandscapeMedia | null;
  active: boolean;
  metronomePlaying?: boolean;
  driverRef: React.MutableRefObject<VideoDriver | null>;
  onEdit: () => void;
  error?: string;
}

const copy = (t: ReturnType<typeof useLanguage>["t"], key: string) =>
  (t as (section: string, key: string) => string)("landscapeMedia", key);

function mediaIdentity(media: LandscapeMedia) {
  return media.kind === "photo"
    ? `photo:${media.imageUri}`
    : media.source.kind === "youtube"
      ? `youtube:${media.source.videoId}`
      : `file:${media.source.assetId}`;
}

function pauseDriver(driver: VideoDriver | null) {
  // expo-video can have disposed the native handle before onDriver(null).
  try { driver?.pause(); } catch { /* An already released player cannot keep playing. */ }
}

export function LandscapeMediaView({
  media, active, metronomePlaying = false, driverRef, onEdit, error,
}: LandscapeMediaViewProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const [reading, setReading] = useState<VideoReading | null>(null);
  const identity = media ? mediaIdentity(media) : "empty";
  const [retry, setRetry] = useState({ identity, count: 0 });
  const retryKey = retry.identity === identity ? retry.count : 0;
  const activeRef = useRef(active);
  const foreground = useRef(AppState.currentState === "active" || AppState.currentState == null);
  const driver = useRef<VideoDriver | null>(null);
  const externalDriverRef = useRef(driverRef);
  const metronomeStart = useRef({ playing: metronomePlaying, identity, pending: false });
  activeRef.current = active;
  externalDriverRef.current = driverRef;

  const onDriver = useCallback((next: VideoDriver | null) => {
    if (next) {
      if (driver.current && driver.current !== next) pauseDriver(driver.current);
      driver.current = next;
      externalDriverRef.current.current = next;
      if (!activeRef.current || !foreground.current) pauseDriver(next);
      return;
    }
    const old = driver.current;
    pauseDriver(old);
    if (driver.current === old) driver.current = null;
    externalDriverRef.current.current = null;
  }, []);

  const onReading = useCallback((next: VideoReading) => {
    if ((!activeRef.current || !foreground.current) && next.phase === "playing") {
      pauseDriver(driver.current);
      setReading({ ...next, phase: "paused" });
      return;
    }
    setReading(next);
  }, []);

  useLayoutEffect(() => {
    if (!active) pauseDriver(driver.current);
  }, [active]);

  useEffect(() => {
    const pause = () => {
      metronomeStart.current.pending = false;
      pauseDriver(driver.current);
    };
    const subscription = AppState.addEventListener("change", (state) => {
      foreground.current = state === "active";
      if (state !== "active") pause();
    });
    let visibilityHandler: (() => void) | undefined;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      visibilityHandler = () => {
        foreground.current = document.visibilityState === "visible";
        if (document.visibilityState !== "visible") pause();
      };
      document.addEventListener("visibilitychange", visibilityHandler);
    }
    return () => {
      pause();
      subscription.remove();
      if (visibilityHandler && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", visibilityHandler);
      }
      driver.current = null;
      externalDriverRef.current.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    setReading(null);
  }, [identity]);

  // A metronome start also starts media, but media controls never drive the
  // metronome. Consume this request once so manually pausing media stays paused.
  useEffect(() => {
    const request = metronomeStart.current;
    const changedSource = request.identity !== identity;
    const starting = metronomePlaying && !request.playing;
    request.playing = metronomePlaying;
    request.identity = identity;
    if (changedSource || !active || !foreground.current || !metronomePlaying) {
      request.pending = false;
      return;
    }
    if (starting && media?.kind === "video") request.pending = true;
    if (!request.pending || !driver.current || !reading) return;
    if (reading.phase === "loading" || reading.phase === "buffering") return;
    request.pending = false;
    if (reading.phase === "ready" || reading.phase === "paused" || reading.phase === "ended") {
      if (reading.phase === "ended") driver.current.seek(0);
      driver.current.play();
    }
  }, [metronomePlaying, active, identity, media?.kind, reading]);

  const label = (key: string) => copy(t, key);
  const isVideo = media?.kind === "video";
  const isPlaying = reading?.phase === "playing";
  const isLoading = isVideo && (!reading || reading.phase === "loading" || reading.phase === "buffering");
  const readingError = reading?.phase === "error" || reading?.phase === "blocked";
  const showError = !!error || readingError;
  const errorText = error || (reading?.phase === "blocked" ? label("blocked") : label("playbackError"));
  const sourceTitle = media?.kind === "video"
    ? media.source.kind === "file" ? media.source.name : label("videoBadge")
    : "";

  return (
    <View style={[styles.shell, { borderColor: C.border }]} testID="landscape-media-view">
      {media?.kind === "photo" ? (
        <View style={styles.photoWrap}>
          <Image
            source={{ uri: media.imageUri }}
            style={styles.photo}
            resizeMode="cover"
            testID="landscape-media-photo"
            accessibilityLabel={label("photo")}
          />
          <Pressable
            onPress={onEdit}
            accessibilityRole="button"
            accessibilityLabel={label("edit")}
            testID="landscape-media-edit"
            style={[styles.photoEdit, { backgroundColor: C.surface }]}
          >
            <Ionicons name="pencil" size={16} color={C.text} />
          </Pressable>
        </View>
      ) : media?.kind === "video" ? (
        <>
          <View style={styles.playerArea}>
            <NoteVideoPlayer
              key={`${mediaIdentity(media)}:${retryKey}`}
              source={media.source}
              volume={1}
              onDriver={onDriver}
              onReading={onReading}
            />
          </View>
          {isLoading && !showError && (
            <View pointerEvents="none" style={styles.loadingBadge} accessibilityRole="progressbar">
              <Text style={[styles.statusText, { color: "#f1f1f1" }]}>{label("loading")}</Text>
            </View>
          )}
          <View style={[styles.videoControls, { backgroundColor: C.surface }]}>
            <Pressable
              onPress={() => {
                if (activeRef.current && foreground.current) {
                  metronomeStart.current.pending = false;
                  if (isPlaying) driver.current?.pause();
                  else { if (reading?.phase === "ended") driver.current?.seek(0); driver.current?.play(); }
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={label(isPlaying ? "pause" : "play")}
              testID="landscape-media-play"
              style={[styles.controlButton, { backgroundColor: C.accent }]}
            >
              <Ionicons name={isPlaying ? "pause" : "play"} size={17} color={C.background} />
            </Pressable>
            <Text numberOfLines={1} style={[styles.sourceTitle, { color: C.textSecondary }]}>
              {sourceTitle}
            </Text>
            <Pressable
              onPress={onEdit}
              accessibilityRole="button"
              accessibilityLabel={label("edit")}
              testID="landscape-media-edit"
              style={[styles.controlButton, styles.editButton, { borderColor: C.border }]}
            >
              <Ionicons name="pencil" size={15} color={C.textSecondary} />
            </Pressable>
          </View>
          {showError && (
            <View style={[styles.errorRow, { backgroundColor: C.surface }]} accessibilityRole="alert" testID="landscape-media-error">
              <Text numberOfLines={2} style={[styles.errorText, { color: C.textSecondary }]}>{errorText}</Text>
              <Pressable
                onPress={() => {
                  setReading(null);
                  setRetry({ identity, count: retryKey + 1 });
                }}
                accessibilityRole="button"
                accessibilityLabel={label("retry")}
                style={[styles.retryButton, { backgroundColor: C.accent }]}
              >
                <Text style={[styles.retryText, { color: C.background }]}>{label("retry")}</Text>
              </Pressable>
            </View>
          )}
        </>
      ) : (
        <View testID="landscape-media-photo" style={[styles.empty, { backgroundColor: C.surface }]}>
          <Pressable
            onPress={onEdit}
            accessibilityRole="button"
            accessibilityLabel={label("empty")}
            style={styles.emptyPrompt}
          >
            <Ionicons name="image-outline" size={20} color={C.textTertiary} />
            <Text numberOfLines={1} style={[styles.emptyText, { color: C.textTertiary }]}>{label("empty")}</Text>
          </Pressable>
          <Pressable
            onPress={onEdit}
            accessibilityRole="button"
            accessibilityLabel={label("edit")}
            testID="landscape-media-edit"
            style={[styles.emptyEdit, { backgroundColor: C.background }]}
          >
            <Ionicons name="pencil" size={15} color={C.textSecondary} />
          </Pressable>
        </View>
      )}
      {error && media?.kind !== "video" && (
        <View style={[styles.errorRow, { backgroundColor: C.surface }]} accessibilityRole="alert" testID="landscape-media-error">
          <Text numberOfLines={2} style={[styles.errorText, { color: C.textSecondary }]}>{error}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    width: "100%",
    flex: 1,
    minHeight: 0,
    backgroundColor: "#101216",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    overflow: "hidden",
  },
  photoWrap: { flex: 1, minHeight: 0 },
  photo: { width: "100%", height: "100%" },
  photoEdit: {
    position: "absolute", right: 5, bottom: 5, width: 36, height: 36,
    borderRadius: 18, alignItems: "center", justifyContent: "center", opacity: 0.94,
  },
  playerArea: { flex: 1, minHeight: 0 },
  loadingBadge: {
    position: "absolute", top: 5, left: 6, backgroundColor: "rgba(12,14,17,0.78)",
    borderRadius: 5, paddingHorizontal: 7, paddingVertical: 3,
  },
  statusText: { fontSize: 11, fontWeight: "600" },
  videoControls: { height: 40, flexDirection: "row", alignItems: "center", paddingHorizontal: 5, gap: 7 },
  controlButton: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  editButton: { borderWidth: StyleSheet.hairlineWidth, backgroundColor: "transparent" },
  sourceTitle: { flex: 1, fontSize: 11, fontWeight: "600" },
  errorRow: {
    minHeight: 38, flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 8, paddingVertical: 4,
  },
  errorText: { flex: 1, fontSize: 11 },
  retryButton: { minHeight: 36, justifyContent: "center", paddingHorizontal: 11, borderRadius: 7 },
  retryText: { fontSize: 11, fontWeight: "700" },
  empty: { flex: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 12, fontWeight: "600" },
  emptyPrompt: { flex: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  emptyEdit: { position: "absolute", right: 5, bottom: 5, width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
