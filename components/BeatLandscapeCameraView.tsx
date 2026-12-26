import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  evaluateEndHoldProgress,
  getEffectiveReplayClickOffsetMs,
} from "@/lib/practice-camera-state";
import { scheduleHistoricalClickPreview } from "@/lib/practice-camera-web";
import type {
  PracticeCameraFacing,
  PracticeCameraResolution,
  PracticeCameraStatus,
  PracticeClickEvent,
  PracticeReplaySelection,
} from "@/lib/practice-camera-types";
import { WebStreamVideo } from "./PracticeCameraModals";
import { PracticeReplayVideo } from "./PracticeReplayVideo";
import { NativeCameraPreviewView } from "@/lib/practice-camera-native";

const camText = (t: ReturnType<typeof useLanguage>["t"], key: string) =>
  (t as (section: string, key: string) => string)("practiceCamera", key);

/** Loaded on demand: the native audio engine must not start with the app. */
function loadNativeAudioContext(): typeof AudioContext | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-audio-api").AudioContext;
  } catch {
    return undefined;
  }
}

export interface BeatLandscapeCameraViewProps {
  status: PracticeCameraStatus;
  facing: PracticeCameraFacing;
  micEnabled?: boolean;
  resolution?: PracticeCameraResolution;
  stream: MediaStream | null;
  videoElementRef: React.MutableRefObject<HTMLVideoElement | null>;
  nativeCameraRef?: React.MutableRefObject<any>;
  onNativeCameraReady?: () => void;
  elapsedSec: number;
  frameCount: number;
  /** Stored timelapse frames are large: suggest ending and saving soon. */
  memoryWarning?: boolean;
  replaySelection: PracticeReplaySelection | null;
  replayClipUrl: string | null;
  replayTrimRange?: { trimStartSec: number; trimEndSec: number } | null;
  /** The app could not prepare the recent recording. */
  replayUnavailable?: boolean;
  getReplayClickEvents: () => Array<PracticeClickEvent & { relativeMs: number }>;
  onTapPauseResume: () => void;
  onEnterReplay: () => void;
  onFinishTimelapse: () => void;
  onAdjustReplayRange: (deltaSec: number) => void;
  onToggleReplayClickOverlay: () => void;
  onAdjustReplayClickOffset: (deltaMs: number) => void;
  onResetReplayClickOffset: () => void;
}

function formatSec(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function BeatLandscapeCameraView({
  status,
  facing,
  micEnabled = false,
  resolution,
  stream,
  videoElementRef,
  nativeCameraRef,
  onNativeCameraReady,
  elapsedSec,
  frameCount,
  memoryWarning = false,
  replaySelection,
  replayClipUrl,
  replayTrimRange = null,
  replayUnavailable = false,
  getReplayClickEvents,
  onTapPauseResume,
  onEnterReplay,
  onFinishTimelapse,
  onAdjustReplayRange,
  onToggleReplayClickOverlay,
  onAdjustReplayClickOffset,
  onResetReplayClickOffset,
}: BeatLandscapeCameraViewProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const label = (k: string) => camText(t, k);

  // Right-drag 4s hold state
  const holdStartRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);
  const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [holdProgress, setHoldProgress] = useState(0);
  const [holdRemainingSec, setHoldRemainingSec] = useState(4);
  const [holdActive, setHoldActive] = useState(false);

  const cancelEndHold = useCallback(() => {
    holdStartRef.current = null;
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
    setHoldActive(false);
    setHoldProgress(0);
    setHoldRemainingSec(4);
  }, []);

  useEffect(() => {
    if (status !== "recording" && status !== "paused_manual") {
      cancelEndHold();
    }
  }, [status, cancelEndHold]);

  useEffect(() => () => cancelEndHold(), [cancelEndHold]);

  const startEndHoldIfNeeded = useCallback(() => {
    if (holdStartRef.current !== null || holdTriggeredRef.current) return;
    holdStartRef.current = Date.now();
    setHoldActive(true);
    holdIntervalRef.current = setInterval(() => {
      const evalRes = evaluateEndHoldProgress(
        holdStartRef.current,
        Date.now(),
        holdTriggeredRef.current,
      );
      setHoldProgress(evalRes.progress);
      setHoldRemainingSec(evalRes.remainingSeconds);
      if (evalRes.completed && !holdTriggeredRef.current) {
        holdTriggeredRef.current = true;
        cancelEndHold();
        onFinishTimelapse();
      }
    }, 60);
  }, [cancelEndHold, onFinishTimelapse]);

  // Reset triggered guard when a new recording starts
  useEffect(() => {
    if (status === "recording") holdTriggeredRef.current = false;
  }, [status]);

  // Live camera gesture responder: Tap = pause/resume, Left drag = Replay, Right drag hold 4s = End
  const leftEnteredRef = useRef(false);
  const liveResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => status === "recording" || status === "paused_manual",
        onMoveShouldSetPanResponder: () => status === "recording" || status === "paused_manual",
        onPanResponderGrant: () => {
          leftEnteredRef.current = false;
        },
        onPanResponderMove: (_evt, gesture) => {
          if (gesture.dx <= -42 && !leftEnteredRef.current) {
            leftEnteredRef.current = true;
            cancelEndHold();
            onEnterReplay();
            return;
          }
          if (gesture.dx >= 42) {
            startEndHoldIfNeeded();
          } else if (holdStartRef.current !== null) {
            // Returning left cancels the 4s end hold
            cancelEndHold();
          }
        },
        onPanResponderRelease: (_evt, gesture) => {
          const wasHolding = holdStartRef.current !== null;
          cancelEndHold();
          if (!wasHolding && !leftEnteredRef.current && Math.abs(gesture.dx) < 12 && Math.abs(gesture.dy) < 12) {
            onTapPauseResume();
          }
        },
        onPanResponderTerminate: () => {
          cancelEndHold();
        },
      }),
    [status, cancelEndHold, onEnterReplay, startEndHoldIfNeeded, onTapPauseResume],
  );

  // Replay +/- knob drag scrubber: Left = earlier (+sec), Right = more recent (-sec)
  const knobAccumRef = useRef(0);
  const replayKnobResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          knobAccumRef.current = 0;
        },
        onPanResponderMove: (_evt, gesture) => {
          const stepPx = 14;
          const steps = Math.trunc((gesture.dx - knobAccumRef.current) / stepPx);
          if (steps !== 0) {
            knobAccumRef.current += steps * stepPx;
            // Drag left (negative dx) => further back (+seconds); drag right => more recent (-seconds)
            onAdjustReplayRange(-steps);
          }
        },
      }),
    [onAdjustReplayRange],
  );

  // Replay video element + optional historical click preview on each loop
  const replayVideoRef = useRef<HTMLVideoElement | null>(null);
  const clickCtxRef = useRef<AudioContext | null>(null);
  const cancelClicksRef = useRef<(() => void) | null>(null);

  const scheduleClicksForReplay = useCallback(() => {
    cancelClicksRef.current?.();
    cancelClicksRef.current = null;
    if (!replaySelection?.clickOverlayEnabled || !replayClipUrl) return;
    const events = getReplayClickEvents();
    if (events.length === 0) return;
    const AudioCtx = Platform.OS !== "web"
      ? loadNativeAudioContext()
      : typeof window !== "undefined"
        ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!AudioCtx) return;
    if (!clickCtxRef.current || clickCtxRef.current.state === "closed") {
      clickCtxRef.current = new AudioCtx();
    }
    const ctx = clickCtxRef.current;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    cancelClicksRef.current = scheduleHistoricalClickPreview({
      audioContext: ctx,
      destination: ctx.destination,
      events,
      startTimeSec: ctx.currentTime,
    });
  }, [replaySelection, replayClipUrl, getReplayClickEvents]);

  useEffect(() => {
    if (status !== "paused_replay") {
      cancelClicksRef.current?.();
      cancelClicksRef.current = null;
      return;
    }
    scheduleClicksForReplay();
    return () => {
      cancelClicksRef.current?.();
      cancelClicksRef.current = null;
    };
  }, [status, replayClipUrl, replaySelection?.clickOverlayEnabled, replaySelection?.replayOffsetMs, scheduleClicksForReplay]);

  if (status === "paused_replay" && replaySelection) {
    const effectiveOffset = getEffectiveReplayClickOffsetMs(replaySelection);
    return (
      <View
        testID="beat-replay-view"
        style={[styles.shell, { borderColor: C.accent }]}
      >
        <View style={styles.videoWrap}>
          {Platform.OS === "web" && replayClipUrl ? (
            React.createElement("video", {
              ref: replayVideoRef,
              src: replayClipUrl,
              autoPlay: true,
              loop: !replayTrimRange,
              playsInline: true,
              onLoadedMetadata: () => {
                const vid = replayVideoRef.current;
                if (vid && replayTrimRange && replayTrimRange.trimStartSec > 0) {
                  try {
                    vid.currentTime = replayTrimRange.trimStartSec;
                  } catch {
                    /* ignore */
                  }
                }
              },
              onTimeUpdate: () => {
                const vid = replayVideoRef.current;
                if (!vid || !replayTrimRange) return;
                if (
                  vid.currentTime >= replayTrimRange.trimEndSec ||
                  vid.currentTime < Math.max(0, replayTrimRange.trimStartSec - 0.15)
                ) {
                  try {
                    vid.currentTime = replayTrimRange.trimStartSec;
                    scheduleClicksForReplay();
                  } catch {
                    /* ignore */
                  }
                }
              },
              onEnded: () => {
                const vid = replayVideoRef.current;
                if (!vid) return;
                try {
                  vid.currentTime = replayTrimRange?.trimStartSec ?? 0;
                  void vid.play().catch(() => {});
                  scheduleClicksForReplay();
                } catch {
                  /* ignore */
                }
              },
              onPlay: scheduleClicksForReplay,
              style: {
                width: "100%",
                height: "100%",
                objectFit: "cover",
                backgroundColor: "#000",
              },
            })
          ) : Platform.OS !== "web" && replayClipUrl && replayTrimRange ? (
            <PracticeReplayVideo
              uri={replayClipUrl}
              trimStartSec={replayTrimRange.trimStartSec}
              trimEndSec={replayTrimRange.trimEndSec}
              onPassStart={scheduleClicksForReplay}
            />
          ) : (
            <View style={styles.emptyCenter}>
              {Platform.OS !== "web" && !replayUnavailable ? (
                <ActivityIndicator testID="replay-preparing" color={C.accent} />
              ) : (
                <>
                  <Ionicons name="videocam-outline" size={24} color={C.textTertiary} />
                  {replayUnavailable && (
                    <Text testID="replay-unavailable" style={[styles.emptyText, { color: C.textSecondary }]}>
                      {label("replayUnavailable")}
                    </Text>
                  )}
                </>
              )}
            </View>
          )}
          <View style={styles.topBadge}>
            <Text style={styles.badgeText}>
              {label("replayTitle")} · -{replaySelection.startOffsetSec}s ~ 0s
            </Text>
          </View>
          <View style={styles.bottomHint}>
            <Text style={styles.bottomHintText}>{label("replayTapBeatToExit")}</Text>
          </View>
        </View>

        {/* +/- knob drag scrubber */}
        <View
          testID="replay-knob-scrubber"
          {...replayKnobResponder.panHandlers}
          style={[styles.knobBar, { backgroundColor: C.surface, borderTopColor: C.border }]}
        >
          <Pressable
            onPress={() => onAdjustReplayRange(1)}
            testID="replay-range-earlier"
            style={[styles.miniBtn, { borderColor: C.border }]}
          >
            <Text style={[styles.miniBtnText, { color: C.text }]}>−1s</Text>
          </Pressable>
          <View style={styles.knobCenter}>
            <Text style={[styles.knobValue, { color: C.accent }]}>
              {replaySelection.startOffsetSec}s / {replaySelection.maxAvailableSec}s
            </Text>
            <Text numberOfLines={1} style={[styles.knobHint, { color: C.textTertiary }]}>
              {label("replayRangeHint")}
            </Text>
          </View>
          <Pressable
            onPress={() => onAdjustReplayRange(-1)}
            testID="replay-range-later"
            style={[styles.miniBtn, { borderColor: C.border }]}
          >
            <Text style={[styles.miniBtnText, { color: C.text }]}>+1s</Text>
          </Pressable>
        </View>

        {/* Optional earphone historical click overlay + offset */}
        <View style={[styles.clickBar, { backgroundColor: C.surface, borderTopColor: C.border }]}>
          <View style={styles.clickToggleRow}>
            <Text numberOfLines={1} style={[styles.clickLabel, { color: C.textSecondary }]}>
              {label("replayClickOverlay")}
            </Text>
            <Switch
              testID="replay-click-overlay-switch"
              value={replaySelection.clickOverlayEnabled}
              onValueChange={onToggleReplayClickOverlay}
              trackColor={{ false: C.border, true: C.accent }}
            />
          </View>
          {replaySelection.clickOverlayEnabled && (
            <View style={styles.offsetRow}>
              <Text style={[styles.offsetText, { color: C.textTertiary }]}>
                {label("replayOffsetLabel")}: {effectiveOffset >= 0 ? `+${effectiveOffset}` : effectiveOffset}ms
              </Text>
              <Pressable
                onPress={() => onAdjustReplayClickOffset(-10)}
                testID="replay-offset-minus"
                style={[styles.miniBtn, { borderColor: C.border }]}
              >
                <Text style={[styles.miniBtnText, { color: C.text }]}>-10</Text>
              </Pressable>
              <Pressable
                onPress={() => onAdjustReplayClickOffset(10)}
                testID="replay-offset-plus"
                style={[styles.miniBtn, { borderColor: C.border }]}
              >
                <Text style={[styles.miniBtnText, { color: C.text }]}>+10</Text>
              </Pressable>
              <Pressable
                onPress={onResetReplayClickOffset}
                testID="replay-offset-reset"
                style={[styles.miniBtn, { borderColor: C.border }]}
              >
                <Text style={[styles.miniBtnText, { color: C.accent }]}>
                  {label("replayOffsetReset")}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    );
  }

  const isPaused = status === "paused_manual" || status === "paused_background";
  return (
    <View
      testID="beat-live-camera-view"
      {...liveResponder.panHandlers}
      style={[styles.shell, { borderColor: isPaused ? C.border : "#E5484D" }]}
    >
      <View style={styles.videoWrap}>
        {Platform.OS === "web" ? (
          <WebStreamVideo
            stream={stream}
            muted
            mirror={facing === "front"}
            videoRef={videoElementRef}
          />
        ) : (
          <NativeCameraPreviewView
            cameraRef={nativeCameraRef}
            facing={facing}
            micEnabled={micEnabled}
            mode="video"
            videoQuality={resolution}
            onCameraReady={onNativeCameraReady}
          />
        )}

        {/* Top status badge */}
        <View style={styles.topBadge}>
          <View style={[styles.recDot, { backgroundColor: isPaused ? "#F0A020" : "#E5484D" }]} />
          <Text style={styles.badgeText}>
            {isPaused ? label("paused") : label("recording")} · {formatSec(elapsedSec)} · {frameCount}f
          </Text>
        </View>
        {memoryWarning ? (
          <View testID="timelapse-memory-warning" style={[styles.topBadge, styles.memoryBadge]}>
            <Text style={styles.badgeText}>{label("memoryWarningBadge")}</Text>
          </View>
        ) : null}

        {/* Right-drag 4s hold progress overlay */}
        {holdActive && (
          <View testID="timelapse-hold-end-overlay" style={styles.holdOverlay}>
            <View
              style={[
                styles.holdFill,
                { width: `${Math.round(holdProgress * 100)}%` as any },
              ]}
            />
            <Text style={styles.holdText}>
              {label("holdToEnd")} · {holdRemainingSec}
              {label("holdSecondsLeft")}
            </Text>
          </View>
        )}

        {/* Bottom gesture hint */}
        <View style={styles.bottomHint}>
          <Text numberOfLines={1} style={styles.bottomHintText}>
            {isPaused ? label("tapToResumeHint") : label("tapToPauseHint")}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    width: "100%",
    flex: 1,
    minHeight: 0,
    borderRadius: 10,
    borderWidth: 1.5,
    overflow: "hidden",
    backgroundColor: "#0A0C10",
  },
  videoWrap: { flex: 1, minHeight: 0, position: "relative" },
  emptyCenter: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 11, fontWeight: "600", textAlign: "center", paddingHorizontal: 12, marginTop: 6 },
  topBadge: {
    position: "absolute",
    top: 6,
    left: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(10,12,16,0.75)",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  recDot: { width: 7, height: 7, borderRadius: 4 },
  memoryBadge: { top: 30, backgroundColor: "rgba(160,70,20,0.85)" },
  badgeText: { color: "#F5F7FA", fontSize: 10, fontWeight: "700" },
  bottomHint: {
    position: "absolute",
    left: 6,
    right: 6,
    bottom: 6,
    backgroundColor: "rgba(10,12,16,0.68)",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  bottomHintText: { color: "#E6EDF3", fontSize: 10, fontWeight: "600", textAlign: "center" },
  holdOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(10,12,16,0.55)",
    justifyContent: "center",
    alignItems: "center",
  },
  holdFill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: "rgba(229,72,77,0.45)",
  },
  holdText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  knobBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  knobCenter: { flex: 1, alignItems: "center" },
  knobValue: { fontSize: 12, fontWeight: "700" },
  knobHint: { fontSize: 9 },
  clickBar: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  clickToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  clickLabel: { flex: 1, fontSize: 11, fontWeight: "600" },
  offsetRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  offsetText: { flex: 1, fontSize: 10, fontWeight: "600" },
  miniBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  miniBtnText: { fontSize: 11, fontWeight: "700" },
});
