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
import {
  computeBeatMediaSyncStart,
  getLandscapeMediaAttachment,
  type LandscapeMedia,
} from "@/lib/landscape-media";
import {
  getNoteMediaVolume,
  isNoteAudioSource,
  type NoteVideoAttachment,
  type VideoDriver,
  type VideoReading,
} from "@/lib/note-video";
import { formatNoteMediaPercent, noteMediaRate } from "@/lib/note-media-speed";
import { NoteVideoPlayer } from "./NoteVideoPlayer";

export interface LandscapeMediaViewProps {
  media: LandscapeMedia | null;
  active: boolean;
  metronomePlaying?: boolean;
  /** Where the running metronome is in its cycle; null when it is stopped. */
  getCyclePosition?: () => { elapsedMs: number; remainingMs: number } | null;
  driverRef: React.MutableRefObject<VideoDriver | null>;
  /**
   * Given when the media covers the dial and its play button. The panel's button then starts and
   * stops the metronome, and the media follows both.
   */
  onToggleMetronome?: () => void;
  onEdit: () => void;
  error?: string;
}

const copy = (t: ReturnType<typeof useLanguage>["t"], key: string) =>
  (t as (section: string, key: string) => string)("landscapeMedia", key);

// The end is noticed from polled positions, so a first beat that just passed still counts.
const CYCLE_LATE_MS = 150;
const CYCLE_EARLY_MS = 20;

function mediaIdentity(media: LandscapeMedia) {
  if (media.kind === "photo") return `photo:${media.imageUri}`;
  const attachment = getLandscapeMediaAttachment(media);
  if (!attachment) return "empty";
  return attachment.source.kind === "youtube"
    ? `youtube:${attachment.source.videoId}`
    : `file:${attachment.source.assetId}`;
}

function pauseDriver(driver: VideoDriver | null) {
  // expo-video can have disposed the native handle before onDriver(null).
  try {
    driver?.pause();
  } catch {
    /* An already released player cannot keep playing. */
  }
}

export function LandscapeMediaView({
  media,
  active,
  metronomePlaying = false,
  getCyclePosition,
  onToggleMetronome,
  driverRef,
  onEdit,
  error,
}: LandscapeMediaViewProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const [reading, setReading] = useState<VideoReading | null>(null);
  const identity = media ? mediaIdentity(media) : "empty";
  const attachment = getLandscapeMediaAttachment(media);
  const [retry, setRetry] = useState({ identity, count: 0 });
  const retryKey = retry.identity === identity ? retry.count : 0;
  const activeRef = useRef(active);
  const foreground = useRef(AppState.currentState === "active" || AppState.currentState == null);
  const driver = useRef<VideoDriver | null>(null);
  const externalDriverRef = useRef(driverRef);
  const metronomeStart = useRef({ playing: metronomePlaying, identity, pending: false });
  const delayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Latest values for the player's callback, which keeps one identity for the player's lifetime.
  const loop = useRef({ attachment, metronomePlaying, getCyclePosition });
  loop.current = { attachment, metronomePlaying, getCyclePosition };
  const lastPhase = useRef<VideoReading["phase"] | null>(null);
  const restarting = useRef(false);
  const joinPending = useRef(false);
  const [returns, setReturns] = useState(0);
  activeRef.current = active;
  externalDriverRef.current = driverRef;

  const clearDelayTimer = useCallback(() => {
    if (delayTimerRef.current !== null) {
      clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
  }, []);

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

  /** From the start position again, right away or on the metronome's next first beat. */
  const restartMedia = useCallback((settings: NoteVideoAttachment, onFirstBeat = settings.loopAlignment !== "immediate") => {
    const target = driver.current;
    if (!target) return;
    const { seekSeconds, mediaDelayMs } = computeBeatMediaSyncStart(settings);
    const cycle = onFirstBeat ? loop.current.getCyclePosition?.() : null;
    const onBoundary = !cycle || cycle.elapsedMs < CYCLE_LATE_MS || cycle.remainingMs < CYCLE_EARLY_MS;
    const waitMs = (onBoundary ? 0 : cycle.remainingMs) + mediaDelayMs;
    clearDelayTimer();
    if (waitMs > 0) pauseDriver(target);
    target.seek(seekSeconds);
    if (waitMs <= 0) { target.play(); return; }
    delayTimerRef.current = setTimeout(() => {
      delayTimerRef.current = null;
      if (activeRef.current && foreground.current && driver.current === target) target.play();
    }, waitMs);
  }, [clearDelayTimer]);

  const onReading = useCallback((next: VideoReading) => {
    if ((!activeRef.current || !foreground.current) && next.phase === "playing") {
      pauseDriver(driver.current);
      setReading({ ...next, phase: "paused" });
      return;
    }
    const before = lastPhase.current;
    lastPhase.current = next.phase;
    setReading(next);
    const { attachment: settings, metronomePlaying: withMetronome } = loop.current;
    if (!settings) return;
    const atEnd = next.phase === "playing" && settings.endSeconds !== undefined && next.seconds >= settings.endSeconds;
    // Old positions can still arrive just after the seek back to the start.
    if (restarting.current && atEnd) return;
    if (next.phase !== "ended") restarting.current = false;
    // A plain link has no end point or repeat choice and still plays once.
    const finished = next.phase === "ended" && (before === "playing" || before === "buffering") &&
      settings.loopAlignment !== undefined;
    if (!atEnd && !finished) return;
    if (withMetronome) {
      restarting.current = true;
      restartMedia(settings);
    } else if (atEnd) pauseDriver(driver.current);
  }, [restartMedia]);

  useLayoutEffect(() => {
    if (!active) {
      clearDelayTimer();
      pauseDriver(driver.current);
    }
  }, [active, clearDelayTimer]);

  useEffect(() => {
    const pause = () => {
      clearDelayTimer();
      metronomeStart.current.pending = false;
      pauseDriver(driver.current);
    };
    const subscription = AppState.addEventListener("change", (state) => {
      foreground.current = state === "active";
      if (state !== "active") pause();
      else setReturns((count) => count + 1);
    });
    let visibilityHandler: (() => void) | undefined;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      visibilityHandler = () => {
        foreground.current = document.visibilityState === "visible";
        if (document.visibilityState !== "visible") pause();
        else setReturns((count) => count + 1);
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
  }, [clearDelayTimer]);

  useLayoutEffect(() => {
    clearDelayTimer();
    setReading(null);
    lastPhase.current = null;
    restarting.current = false;
  }, [identity, clearDelayTimer]);

  // A metronome start also starts attached media using startSeconds / firstBeatSeconds /
  // offsetMs / mediaRate. Consume this request once on false -> true so manually pausing
  // or seeking media afterward is never overridden on rerenders.
  useEffect(() => {
    const request = metronomeStart.current;
    const changedSource = request.identity !== identity;
    const starting = metronomePlaying && !request.playing;
    request.playing = metronomePlaying;
    request.identity = identity;
    if (changedSource || !active || !foreground.current || !metronomePlaying) {
      clearDelayTimer();
      request.pending = false;
      return;
    }
    if (starting && attachment) request.pending = true;
    if (!request.pending || !driver.current || !reading || !attachment) return;
    if (reading.phase === "loading" || reading.phase === "buffering") return;
    request.pending = false;
    if (reading.phase === "ready" || reading.phase === "paused" || reading.phase === "ended") {
      const { seekSeconds, mediaDelayMs } = computeBeatMediaSyncStart(attachment);
      const target = driver.current;
      if (seekSeconds > 0 || reading.phase === "ended") {
        target.seek(seekSeconds);
      }
      if (mediaDelayMs > 0) {
        clearDelayTimer();
        delayTimerRef.current = setTimeout(() => {
          delayTimerRef.current = null;
          if (activeRef.current && foreground.current && driver.current === target) {
            target.play();
          }
        }, mediaDelayMs);
      } else {
        target.play();
      }
    }
  }, [metronomePlaying, active, identity, attachment, reading, clearDelayTimer]);

  // With one button for both, stopping the metronome has to stop the media as well.
  const followsMetronome = !!onToggleMetronome;
  const wasPlaying = useRef(metronomePlaying);
  useEffect(() => {
    const stopped = wasPlaying.current && !metronomePlaying;
    wasPlaying.current = metronomePlaying;
    if (stopped) joinPending.current = false;
    if (stopped && followsMetronome) pauseDriver(driver.current);
  }, [metronomePlaying, followsMetronome]);

  // The shared button cannot start the media alone, so media that appears (or comes back) while
  // the metronome is running joins it on the next first beat.
  const running = useRef(false);
  running.current = followsMetronome && metronomePlaying;
  useEffect(() => {
    joinPending.current = active && running.current;
  }, [active, identity, retryKey, returns]);
  useEffect(() => {
    if (!joinPending.current || !active || !foreground.current || !running.current) return;
    if (!attachment || !driver.current || !reading || !["ready", "paused", "ended"].includes(reading.phase)) return;
    joinPending.current = false;
    restartMedia(attachment, true);
  }, [active, attachment, metronomePlaying, reading, restartMedia, returns]);

  const label = (key: string) => copy(t, key);
  const isPlayable = !!attachment;
  const isAudio = isPlayable && isNoteAudioSource(attachment.source);
  const mediaRate = attachment ? noteMediaRate(attachment.mediaRate) : 1;
  const mediaVolume = attachment ? getNoteMediaVolume(attachment.volume) : 1;
  const isPlaying = reading?.phase === "playing";
  const isLoading =
    isPlayable && (!reading || reading.phase === "loading" || reading.phase === "buffering");
  const readingError = reading?.phase === "error" || reading?.phase === "blocked";
  const showError = !!error || readingError;
  const errorText =
    error || (reading?.phase === "blocked" ? label("blocked") : label("playbackError"));
  const sourceTitle = attachment
    ? attachment.source.kind === "file"
      ? attachment.source.name
      : isAudio
        ? label("audioBadge")
        : label("videoBadge")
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
      ) : attachment ? (
        <>
          <View style={styles.playerArea}>
            <NoteVideoPlayer
              key={`${mediaIdentity(media!)}:${retryKey}`}
              source={attachment.source}
              volume={mediaVolume}
              playbackRate={mediaRate}
              onDriver={onDriver}
              onReading={onReading}
            />
          </View>
          {isLoading && !showError && attachment.source.kind === "file" && (
            <View pointerEvents="none" style={styles.loadingBadge} accessibilityRole="progressbar">
              <Text style={[styles.statusText, { color: "#f1f1f1" }]}>{label("loading")}</Text>
            </View>
          )}
          <View style={[styles.videoControls, { backgroundColor: C.surface }]}>
            <Pressable
              onPress={onToggleMetronome ?? (() => {
                if (activeRef.current && foreground.current) {
                  clearDelayTimer();
                  metronomeStart.current.pending = false;
                  if (isPlaying) {
                    driver.current?.pause();
                  } else {
                    if (reading?.phase === "ended" ||
                        (reading && attachment.endSeconds !== undefined && reading.seconds >= attachment.endSeconds)) {
                      driver.current?.seek(Math.max(0, attachment.startSeconds || 0));
                    }
                    driver.current?.play();
                  }
                }
              })}
              accessibilityRole="button"
              accessibilityLabel={onToggleMetronome
                ? t("barModeView", metronomePlaying ? "stopLabel" : "playLabel")
                : label(isPlaying ? "pause" : "play")}
              testID="landscape-media-play"
              style={[styles.controlButton, { backgroundColor: C.accent }]}
            >
              <Ionicons name={(onToggleMetronome ? metronomePlaying : isPlaying) ? "pause" : "play"} size={17} color={C.background} />
            </Pressable>
            {isAudio && (
              <Ionicons name="musical-notes" size={14} color={C.accent} />
            )}
            <Text numberOfLines={1} style={[styles.sourceTitle, { color: C.textSecondary }]}>
              {isLoading && !showError && attachment.source.kind === "youtube" ? label("loading") : sourceTitle}
            </Text>
            {mediaRate !== 1 && (
              <Text style={[styles.rateBadge, { color: C.accent }]}>
                {formatNoteMediaPercent(mediaRate)}%
              </Text>
            )}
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
            <View
              style={[styles.errorRow, { backgroundColor: C.surface }]}
              accessibilityRole="alert"
              testID="landscape-media-error"
            >
              <Text numberOfLines={2} style={[styles.errorText, { color: C.textSecondary }]}>
                {errorText}
              </Text>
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
            <Text numberOfLines={1} style={[styles.emptyText, { color: C.textTertiary }]}>
              {label("empty")}
            </Text>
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
      {error && !isPlayable && (
        <View
          style={[styles.errorRow, { backgroundColor: C.surface }]}
          accessibilityRole="alert"
          testID="landscape-media-error"
        >
          <Text numberOfLines={2} style={[styles.errorText, { color: C.textSecondary }]}>
            {error}
          </Text>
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
    position: "absolute",
    right: 5,
    bottom: 5,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    opacity: 0.94,
  },
  playerArea: { flex: 1, minHeight: 0 },
  loadingBadge: {
    position: "absolute",
    top: 5,
    left: 6,
    backgroundColor: "rgba(12,14,17,0.78)",
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  statusText: { fontSize: 11, fontWeight: "600" },
  videoControls: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 5,
    gap: 7,
  },
  controlButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  editButton: { borderWidth: StyleSheet.hairlineWidth, backgroundColor: "transparent" },
  sourceTitle: { flex: 1, fontSize: 11, fontWeight: "600" },
  rateBadge: { fontSize: 11, fontWeight: "700" },
  errorRow: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  errorText: { flex: 1, fontSize: 11 },
  retryButton: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: 11,
    borderRadius: 7,
  },
  retryText: { fontSize: 11, fontWeight: "700" },
  empty: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: { fontSize: 12, fontWeight: "600" },
  emptyPrompt: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyEdit: {
    position: "absolute",
    right: 5,
    bottom: 5,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
});
