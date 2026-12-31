import React, { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ScaleZoomContext } from "@/lib/scale-zoom";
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
import * as Haptics from "expo-haptics";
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
import { registerCountInMedia } from "@/lib/media-count-in";
import { NoteVideoPlayer } from "./NoteVideoPlayer";

export interface LandscapeMediaViewProps {
  media: LandscapeMedia | null;
  active: boolean;
  metronomePlaying?: boolean;
  /** Where the running metronome is in its cycle; null when it is stopped. */
  getCyclePosition?: () => { elapsedMs: number; remainingMs: number } | null;
  driverRef: React.MutableRefObject<VideoDriver | null>;
  /** The metronome is playing: the media cannot be changed. */
  editLocked?: boolean;
  onEdit: () => void;
  error?: string;
}

const copy = (t: ReturnType<typeof useLanguage>["t"], key: string) =>
  (t as (section: string, key: string) => string)("landscapeMedia", key);

// The end is noticed from polled positions, so a first beat that just passed still counts.
const CYCLE_LATE_MS = 150;
const CYCLE_EARLY_MS = 20;
// Players start a little after play(); a longer gap was buffering, not start-up.
const MAX_START_LAG_SECONDS = 1.5;
// A stopped position further away than this was moved by the user.
const MOVED_SECONDS = 1.5;
const SEEK_TOLERANCE_SECONDS = 0.15;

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
  editLocked = false,
  driverRef,
  onEdit,
  error,
}: LandscapeMediaViewProps) {
  const zoom = useContext(ScaleZoomContext);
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
  const lastSeconds = useRef(0);
  /** Where in the media the metronome's current cycle began, for resuming in time with it. */
  const sync = useRef<{ ideal: number | null; lag: number | null; cycleStart: number | null }>(
    { ideal: null, lag: null, cycleStart: null });
  /** Started with the metronome before: the next start is a restart. */
  const started = useRef(false);
  const resume = useRef<{ seconds: number; stoppedAt: number } | null>(null);
  /** Position already sought during the count-in. */
  const parked = useRef<number | null>(null);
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

  /** Plays from `seconds` and notes how that position lines up with the metronome. */
  const playFrom = useCallback((target: VideoDriver, seconds: number) => {
    const { attachment: settings, getCyclePosition: position } = loop.current;
    const elapsed = (position?.()?.elapsedMs ?? 0) / 1000 * noteMediaRate(settings?.mediaRate);
    sync.current = { ideal: seconds - elapsed, lag: null, cycleStart: null };
    target.play();
  }, []);

  const trackCycleStart = useCallback((seconds: number) => {
    const cycle = loop.current.getCyclePosition?.();
    const state = sync.current;
    if (!cycle || state.ideal === null) return;
    const measured = seconds - cycle.elapsedMs / 1000 * noteMediaRate(loop.current.attachment?.mediaRate);
    if (state.lag === null) {
      const lag = state.ideal - measured;
      state.lag = lag >= 0 && lag < MAX_START_LAG_SECONDS ? lag : 0;
    }
    state.cycleStart = measured + state.lag;
  }, []);

  /** From the start position again, right away or on the metronome's next first beat. */
  const restartMedia = useCallback((settings: NoteVideoAttachment) => {
    const target = driver.current;
    if (!target) return;
    const { seekSeconds, mediaDelayMs } = computeBeatMediaSyncStart(settings);
    const cycle = settings.loopAlignment !== "immediate" ? loop.current.getCyclePosition?.() : null;
    const onBoundary = !cycle || cycle.elapsedMs < CYCLE_LATE_MS || cycle.remainingMs < CYCLE_EARLY_MS;
    const waitMs = (onBoundary ? 0 : cycle.remainingMs) + mediaDelayMs;
    clearDelayTimer();
    if (waitMs > 0) pauseDriver(target);
    target.seek(seekSeconds);
    if (waitMs <= 0) { playFrom(target, seekSeconds); return; }
    delayTimerRef.current = setTimeout(() => {
      delayTimerRef.current = null;
      if (activeRef.current && foreground.current && driver.current === target) playFrom(target, seekSeconds);
    }, waitMs);
  }, [clearDelayTimer, playFrom]);

  const onReading = useCallback((next: VideoReading) => {
    if ((!activeRef.current || !foreground.current) && next.phase === "playing") {
      pauseDriver(driver.current);
      setReading({ ...next, phase: "paused" });
      return;
    }
    const before = lastPhase.current;
    lastPhase.current = next.phase;
    lastSeconds.current = next.seconds;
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
    if (withMetronome && next.phase === "playing" && !atEnd) trackCycleStart(next.seconds);
    if (!atEnd && !finished) return;
    if (withMetronome) {
      restarting.current = true;
      restartMedia(settings);
    } else if (atEnd) pauseDriver(driver.current);
  }, [restartMedia, trackCycleStart]);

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
  }, [clearDelayTimer]);

  useLayoutEffect(() => {
    clearDelayTimer();
    setReading(null);
    lastPhase.current = null;
    restarting.current = false;
  }, [identity, clearDelayTimer]);

  // Another file or another start point: the next start is a first start again.
  const settingsKey = JSON.stringify(attachment);
  useLayoutEffect(() => {
    started.current = false;
    resume.current = null;
    parked.current = null;
    sync.current = { ideal: null, lag: null, cycleStart: null };
  }, [settingsKey]);

  /** Position to continue from, or null to begin at the set start again. */
  const getResumeSeconds = useCallback((settings: NoteVideoAttachment) => {
    const stopped = resume.current;
    if (!stopped || lastPhase.current === "ended") return null;
    const moved = Math.abs(lastSeconds.current - stopped.stoppedAt) > MOVED_SECONDS;
    const seconds = moved ? lastSeconds.current : stopped.seconds;
    if (settings.endSeconds !== undefined && seconds >= settings.endSeconds) return null;
    return seconds >= computeBeatMediaSyncStart(settings).seekSeconds ? seconds : null;
  }, []);

  useEffect(() => registerCountInMedia(() => {
    const { attachment: settings, metronomePlaying: running } = loop.current;
    const target = driver.current;
    const phase = lastPhase.current;
    if (!target || !settings || running || !started.current || !activeRef.current || !foreground.current ||
      !phase || phase === "loading" || phase === "error" || phase === "blocked") return false;
    if (phase !== "ended") {
      const seconds = getResumeSeconds(settings) ?? computeBeatMediaSyncStart(settings).seekSeconds;
      pauseDriver(target);
      target.seek(seconds);
      resume.current = { seconds, stoppedAt: seconds };
      lastSeconds.current = seconds;
      parked.current = seconds;
    }
    return true;
  }), [getResumeSeconds]);

  // A metronome start also starts attached media using startSeconds / firstBeatSeconds /
  // offsetMs / mediaRate. Consume this request once on false -> true so manually pausing
  // or seeking media afterward is never overridden on rerenders.
  useEffect(() => {
    const request = metronomeStart.current;
    const changedSource = request.identity !== identity;
    const starting = metronomePlaying && !request.playing;
    const stopping = !metronomePlaying && request.playing && !changedSource;
    request.playing = metronomePlaying;
    request.identity = identity;
    if (stopping && started.current) {
      // A restart waiting for its beat has no position of its own to go back to.
      const waiting = delayTimerRef.current !== null || restarting.current;
      resume.current = waiting ? null
        : { seconds: sync.current.cycleStart ?? lastSeconds.current, stoppedAt: lastSeconds.current };
      restarting.current = false;
      parked.current = null;
      pauseDriver(driver.current);
    }
    if (changedSource || !active || !foreground.current || !metronomePlaying) {
      clearDelayTimer();
      request.pending = false;
      return;
    }
    if (starting && attachment) request.pending = true;
    if (!request.pending || !driver.current || !reading || !attachment) return;
    if (reading.phase === "loading" || reading.phase === "buffering" || reading.phase === "seeking") return;
    request.pending = false;
    if (reading.phase === "ready" || reading.phase === "paused" || reading.phase === "ended") {
      const { seekSeconds, mediaDelayMs } = computeBeatMediaSyncStart(attachment);
      const target = driver.current;
      const resumeSeconds = started.current ? getResumeSeconds(attachment) : null;
      const from = parked.current ?? reading.seconds;
      parked.current = null;
      if (resumeSeconds !== null && resumeSeconds > seekSeconds) {
        // The metronome can start inside its cycle (a chosen bar) or a moment before the media is ready.
        const seconds = resumeSeconds +
          (getCyclePosition?.()?.elapsedMs ?? 0) / 1000 * noteMediaRate(attachment.mediaRate);
        if (Math.abs(from - seconds) > SEEK_TOLERANCE_SECONDS) target.seek(seconds);
        playFrom(target, seconds);
        return;
      }
      if (seekSeconds > 0 || reading.phase === "ended" || started.current) {
        if (from !== seekSeconds || reading.phase === "ended") target.seek(seekSeconds);
      }
      started.current = true;
      if (mediaDelayMs > 0) {
        clearDelayTimer();
        delayTimerRef.current = setTimeout(() => {
          delayTimerRef.current = null;
          if (activeRef.current && foreground.current && driver.current === target) {
            playFrom(target, seekSeconds);
          }
        }, mediaDelayMs);
      } else {
        playFrom(target, seekSeconds);
      }
    }
  }, [metronomePlaying, active, identity, attachment, reading, getCyclePosition, clearDelayTimer, getResumeSeconds, playFrom]);

  /** Back to the set start, stopped. The next metronome start begins there. */
  const rewind = () => {
    const target = driver.current;
    if (!target || !attachment || !activeRef.current || !foreground.current) return;
    const { seekSeconds } = computeBeatMediaSyncStart(attachment);
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    clearDelayTimer();
    target.seek(seekSeconds);
    // Seeking an ended player can start it again.
    pauseDriver(target);
    resume.current = null;
    parked.current = null;
    lastSeconds.current = seekSeconds;
  };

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
            disabled={editLocked}
            accessibilityState={{ disabled: editLocked }}
            accessibilityRole="button"
            accessibilityLabel={label("edit")}
            testID="landscape-media-edit"
            style={[styles.photoEdit, editLocked && styles.locked, { backgroundColor: C.surface }]}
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
              onPress={() => {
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
              }}
              accessibilityRole="button"
              accessibilityLabel={label(isPlaying ? "pause" : "play")}
              // While the metronome runs or counts in, a long press stays an ordinary press.
              onLongPress={metronomePlaying || editLocked ? undefined : rewind}
              delayLongPress={450}
              accessibilityHint={label("rewindHint")}
              testID="landscape-media-play"
              style={[styles.controlButton, { backgroundColor: C.accent }]}
            >
              <Ionicons name={isPlaying ? "pause" : "play"} size={17} color={C.background} />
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
              disabled={editLocked}
              accessibilityState={{ disabled: editLocked }}
              accessibilityRole="button"
              accessibilityLabel={label("edit")}
              testID="landscape-media-edit"
              style={[styles.controlButton, styles.editButton, editLocked && styles.locked, { borderColor: C.border }]}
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
            disabled={editLocked}
            accessibilityState={{ disabled: editLocked }}
            accessibilityRole="button"
            accessibilityLabel={label("empty")}
            style={styles.emptyPrompt}
          >
            <Ionicons name="image-outline" size={20 * zoom} color={C.textTertiary} />
            <Text numberOfLines={1} style={[styles.emptyText, { color: C.textTertiary, fontSize: 12 * zoom }]}>
              {label("empty")}
            </Text>
          </Pressable>
          <Pressable
            onPress={onEdit}
            disabled={editLocked}
            accessibilityState={{ disabled: editLocked }}
            accessibilityRole="button"
            accessibilityLabel={label("edit")}
            testID="landscape-media-edit"
            style={[styles.emptyEdit, editLocked && styles.locked, { backgroundColor: C.background, width: 36 * zoom, height: 36 * zoom, borderRadius: 18 * zoom }]}
          >
            <Ionicons name="pencil" size={15 * zoom} color={C.textSecondary} />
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
  locked: { opacity: 0.4 },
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
