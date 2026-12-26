import React, { useCallback, useEffect, useMemo, useRef } from "react";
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
import { getEffectiveReplayClickOffsetMs } from "@/lib/practice-camera-state";
import { scheduleHistoricalClickPreview } from "@/lib/practice-camera-web";
import type { PracticeClickEvent, PracticeReplaySelection } from "@/lib/practice-camera-types";
import { PracticeReplayVideo } from "./PracticeReplayVideo";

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

/** Kept between replays: every replay opens a new view. */
let clickContext: AudioContext | null = null;

interface BeatReplayVideoProps {
  replaySelection: PracticeReplaySelection;
  replayClipUrl: string | null;
  replayTrimRange: { trimStartSec: number; trimEndSec: number } | null;
  /** The app could not prepare the recent recording. */
  replayUnavailable: boolean;
  getReplayClickEvents: () => Array<PracticeClickEvent & { relativeMs: number }>;
  /** Asks whether to save, then leaves the replay. */
  onPress: () => void;
}

/** The recent recording, filling the beat indicator area. */
export function BeatReplayVideo({
  replaySelection,
  replayClipUrl,
  replayTrimRange,
  replayUnavailable,
  getReplayClickEvents,
  onPress,
}: BeatReplayVideoProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const label = (k: string) => camText(t, k);

  // Replay video element + optional historical click preview on each loop
  const replayVideoRef = useRef<HTMLVideoElement | null>(null);
  const cancelClicksRef = useRef<(() => void) | null>(null);

  const scheduleClicksForReplay = useCallback(() => {
    cancelClicksRef.current?.();
    cancelClicksRef.current = null;
    if (!replaySelection.clickOverlayEnabled || !replayClipUrl) return;
    const events = getReplayClickEvents();
    if (events.length === 0) return;
    const AudioCtx = Platform.OS !== "web"
      ? loadNativeAudioContext()
      : typeof window !== "undefined"
        ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!AudioCtx) return;
    if (!clickContext || clickContext.state === "closed") clickContext = new AudioCtx();
    const ctx = clickContext;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    cancelClicksRef.current = scheduleHistoricalClickPreview({
      audioContext: ctx,
      destination: ctx.destination,
      events,
      startTimeSec: ctx.currentTime,
    });
  }, [replaySelection, replayClipUrl, getReplayClickEvents]);

  useEffect(() => {
    scheduleClicksForReplay();
    return () => {
      cancelClicksRef.current?.();
      cancelClicksRef.current = null;
    };
  }, [replaySelection.replayOffsetMs, scheduleClicksForReplay]);

  return (
    <Pressable
      testID="replay-tap-beat-to-save"
      accessibilityRole="button"
      accessibilityLabel={label("replayTapBeatToExit")}
      onPress={onPress}
      style={[styles.shell, { borderColor: C.accent }]}
    >
      <View testID="beat-replay-view" pointerEvents="none" style={StyleSheet.absoluteFill}>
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
              objectFit: "contain",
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
      </View>
      <View pointerEvents="none" style={styles.topBadge}>
        <Text style={styles.badgeText}>
          {label("replayTitle")} · -{replaySelection.startOffsetSec}s ~ 0s
        </Text>
      </View>
      <View pointerEvents="none" style={styles.bottomHint}>
        <Text style={styles.bottomHintText}>{label("replayTapBeatToExit")}</Text>
      </View>
    </Pressable>
  );
}

interface BeatReplayControlsProps {
  replaySelection: PracticeReplaySelection;
  onAdjustReplayRange: (deltaSec: number) => void;
  onToggleReplayClickOverlay: () => void;
  onAdjustReplayClickOffset: (deltaMs: number) => void;
  onResetReplayClickOffset: () => void;
}

/** Range and click controls shown next to the replay. */
export function BeatReplayControls({
  replaySelection,
  onAdjustReplayRange,
  onToggleReplayClickOverlay,
  onAdjustReplayClickOffset,
  onResetReplayClickOffset,
}: BeatReplayControlsProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const label = (k: string) => camText(t, k);
  const effectiveOffset = getEffectiveReplayClickOffsetMs(replaySelection);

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

  return (
    <View testID="beat-replay-controls" style={[styles.controls, { borderColor: C.accent }]}>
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

const styles = StyleSheet.create({
  shell: {
    flex: 1,
    minHeight: 0,
    borderRadius: 10,
    borderWidth: 1.5,
    overflow: "hidden",
    backgroundColor: "#0A0C10",
  },
  controls: { width: "100%", borderRadius: 10, borderWidth: 1.5, overflow: "hidden" },
  topBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    backgroundColor: "rgba(10,12,16,0.75)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  bottomHint: {
    position: "absolute",
    alignSelf: "center",
    bottom: 8,
    backgroundColor: "rgba(10,12,16,0.68)",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { color: "#F5F7FA", fontSize: 11, fontWeight: "700" },
  bottomHintText: { color: "#E6EDF3", fontSize: 12, fontWeight: "600", textAlign: "center" },
  emptyCenter: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 11, fontWeight: "600", textAlign: "center", paddingHorizontal: 12, marginTop: 6 },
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
