import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  evaluateEndHoldProgress,
} from "@/lib/practice-camera-state";
import type {
  PracticeCameraFacing,
  PracticeCameraResolution,
  PracticeCameraStatus,
} from "@/lib/practice-camera-types";
import { WebStreamVideo } from "./PracticeCameraModals";
import { NativeCameraPreviewView } from "@/lib/practice-camera-native";

const camText = (t: ReturnType<typeof useLanguage>["t"], key: string) =>
  (t as (section: string, key: string) => string)("practiceCamera", key);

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
  isMetronomePlaying: boolean;
  onStartFromPreview: () => void;
  onTapPauseResume: () => void;
  onEnterReplay: () => void;
  onFinishTimelapse: () => void;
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
  isMetronomePlaying,
  onStartFromPreview,
  onTapPauseResume,
  onEnterReplay,
  onFinishTimelapse,
}: BeatLandscapeCameraViewProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const label = (k: string) => camText(t, k);

  // The parent passes new callbacks on every render. The gesture reads them here
  // because replacing the responder mid-drag resets its distance, which cancels
  // the hold and turns the release into a tap.
  const liveRef = useRef({ status, onStartFromPreview, onTapPauseResume, onEnterReplay, onFinishTimelapse });
  liveRef.current = { status, onStartFromPreview, onTapPauseResume, onEnterReplay, onFinishTimelapse };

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
        liveRef.current.onFinishTimelapse();
      }
    }, 60);
  }, [cancelEndHold]);

  // Reset triggered guard when a new recording starts
  useEffect(() => {
    if (status === "recording") holdTriggeredRef.current = false;
  }, [status]);

  // Live camera gesture responder: Tap = pause/resume, Left drag = Replay, Right drag hold 4s = End
  const leftEnteredRef = useRef(false);
  const liveResponder = useMemo(
    () => {
      const acceptsTouch = () => ["preview", "recording", "paused_manual"].includes(liveRef.current.status);
      return PanResponder.create({
        onStartShouldSetPanResponder: acceptsTouch,
        onMoveShouldSetPanResponder: acceptsTouch,
        onPanResponderGrant: () => {
          leftEnteredRef.current = false;
        },
        onPanResponderMove: (_evt, gesture) => {
          if (liveRef.current.status === "preview") return;
          if (gesture.dx <= -42 && !leftEnteredRef.current) {
            leftEnteredRef.current = true;
            cancelEndHold();
            liveRef.current.onEnterReplay();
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
            const live = liveRef.current;
            if (live.status === "preview") live.onStartFromPreview();
            else live.onTapPauseResume();
          }
        },
        onPanResponderTerminate: () => {
          cancelEndHold();
        },
      });
    },
    [cancelEndHold, startEndHoldIfNeeded],
  );

  const isPreview = status === "preview";
  const isPaused = status === "paused_manual" || status === "paused_background";
  return (
    <View
      testID="beat-live-camera-view"
      {...liveResponder.panHandlers}
      style={[styles.shell, { borderColor: isPreview ? C.accent : isPaused ? C.border : "#E5484D" }]}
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
          <View style={[styles.recDot, { backgroundColor: isPreview ? "#9BA3AF" : isPaused ? "#F0A020" : "#E5484D" }]} />
          <Text style={styles.badgeText}>
            {isPreview
              ? label("previewBadge")
              : `${isPaused ? label("paused") : label("recording")} · ${formatSec(elapsedSec)} · ${frameCount}f`}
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
            {isPreview
              ? label(isMetronomePlaying ? "previewTapHint" : "previewPlayHint")
              : isPaused ? label("tapToResumeHint") : label("tapToPauseHint")}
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
});
