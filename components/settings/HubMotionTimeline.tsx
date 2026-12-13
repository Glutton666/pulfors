import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Image,
  PanResponder,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { FontSize, Radius, Spacing } from "@/constants/tokens";
import { onAccentColor } from "@/lib/color-contrast";
import {
  computeTimelineTimeFromX,
  formatMsShort,
  hitTestTimelineSlots,
  sampleFilmstripFrames,
  type HubMotionFrame,
  type ResolvedBeatSegment,
  type TimelineDragTarget,
} from "@/lib/hub-motion";

export interface TimelineOverlaySlot {
  readonly id: string;
  readonly label: string;
  readonly segment: ResolvedBeatSegment;
  readonly isActive: boolean;
}

export interface HubMotionTimelineProps {
  readonly frames: readonly HubMotionFrame[];
  readonly durationMs: number;
  readonly currentTimeMs: number;
  readonly activeSlotId: string;
  readonly activeSegment: ResolvedBeatSegment | null;
  readonly activeSlotLabel: string;
  readonly overlays: readonly TimelineOverlaySlot[];
  readonly onSelectSlot: (slotId: string) => void;
  readonly onScrubTime: (timeMs: number) => void;
  readonly onDragStartHandle: (timeMs: number) => void;
  readonly onDragEndHandle: (timeMs: number) => void;
}

const MIN_SEGMENT_SPAN_MS = 50;

const BEAT_SLICE_FILLS = [
  "rgba(56, 189, 248, 0.28)",
  "rgba(167, 139, 250, 0.28)",
  "rgba(52, 211, 153, 0.28)",
  "rgba(251, 191, 36, 0.28)",
  "rgba(244, 114, 182, 0.28)",
  "rgba(251, 146, 60, 0.28)",
] as const;

const BEAT_SLICE_BORDERS = [
  "rgba(56, 189, 248, 0.85)",
  "rgba(167, 139, 250, 0.85)",
  "rgba(52, 211, 153, 0.85)",
  "rgba(251, 191, 36, 0.85)",
  "rgba(244, 114, 182, 0.85)",
  "rgba(251, 146, 60, 0.85)",
] as const;

function sliceColors(slotId: string): { fill: string; border: string } {
  if (slotId === "idle") {
    return {
      fill: "rgba(148, 163, 184, 0.16)",
      border: "rgba(148, 163, 184, 0.5)",
    };
  }
  const num = Number(slotId.replace("beat-", ""));
  const idx = Number.isFinite(num) && num >= 0 ? num % BEAT_SLICE_FILLS.length : 0;
  return { fill: BEAT_SLICE_FILLS[idx], border: BEAT_SLICE_BORDERS[idx] };
}

export function HubMotionTimeline({
  frames,
  durationMs,
  currentTimeMs,
  activeSlotId,
  activeSegment,
  activeSlotLabel,
  overlays,
  onSelectSlot,
  onScrubTime,
  onDragStartHandle,
  onDragEndHandle,
}: HubMotionTimelineProps) {
  const { colors: C } = useTheme();
  const [trackWidth, setTrackWidth] = useState(0);
  const trackWidthRef = useRef(0);
  const trackPageXRef = useRef(0);
  const trackViewRef = useRef<View | null>(null);
  const dragTargetRef = useRef<TimelineDragTarget>("scrub");
  const startLocalXRef = useRef(0);

  const latestRef = useRef({
    durationMs,
    activeSlotId,
    activeSegment,
    overlays,
    onSelectSlot,
    onScrubTime,
    onDragStartHandle,
    onDragEndHandle,
  });
  latestRef.current = {
    durationMs,
    activeSlotId,
    activeSegment,
    overlays,
    onSelectSlot,
    onScrubTime,
    onDragStartHandle,
    onDragEndHandle,
  };

  const filmstrip = useMemo(() => sampleFilmstripFrames(frames, 8), [frames]);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    trackWidthRef.current = w;
    setTrackWidth(w);
    trackViewRef.current?.measureInWindow?.((x) => {
      if (Number.isFinite(x)) trackPageXRef.current = x;
    });
  }, []);

  const applyDragAtLocalX = useCallback((localX: number, target: TimelineDragTarget) => {
    const {
      durationMs: dur,
      activeSegment: seg,
      onScrubTime: scrub,
      onDragStartHandle: dragStart,
      onDragEndHandle: dragEnd,
    } = latestRef.current;
    const w = trackWidthRef.current;
    if (w <= 0 || dur <= 0) return;

    const rawMs = computeTimelineTimeFromX(localX, w, dur);
    if (target === "start" && seg) {
      const maxStart = Math.max(0, seg.endMs - MIN_SEGMENT_SPAN_MS);
      const nextStart = Math.min(rawMs, maxStart);
      dragStart(nextStart);
      scrub(nextStart);
      return;
    }
    if (target === "end" && seg) {
      const minEnd = Math.min(dur, seg.startMs + MIN_SEGMENT_SPAN_MS);
      const nextEnd = Math.max(rawMs, minEnd);
      dragEnd(nextEnd);
      scrub(nextEnd);
      return;
    }
    scrub(rawMs);
  }, []);

  const resolveLocalX = useCallback((evt: GestureResponderEvent, dx = 0, startLocalX?: number) => {
    if (startLocalX !== undefined) return startLocalX + dx;
    const { locationX, pageX } = evt.nativeEvent;
    if (typeof locationX === "number" && Number.isFinite(locationX)) {
      return locationX;
    }
    if (typeof pageX === "number" && Number.isFinite(pageX)) {
      return pageX - trackPageXRef.current;
    }
    return 0;
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          trackViewRef.current?.measureInWindow?.((x) => {
            if (Number.isFinite(x)) trackPageXRef.current = x;
          });
          const localX = resolveLocalX(evt);
          startLocalXRef.current = localX;
          const {
            durationMs: dur,
            activeSlotId: curId,
            activeSegment: seg,
            overlays: slots,
            onSelectSlot: selectSlot,
          } = latestRef.current;
          const hit = hitTestTimelineSlots(
            localX,
            trackWidthRef.current,
            dur,
            seg,
            curId,
            slots,
            20,
          );
          if (hit.kind === "select" && hit.slotId) {
            selectSlot(hit.slotId);
            dragTargetRef.current = "scrub";
            applyDragAtLocalX(localX, "scrub");
            return;
          }
          const target: TimelineDragTarget =
            hit.kind === "start" || hit.kind === "end" ? hit.kind : "scrub";
          dragTargetRef.current = target;
          applyDragAtLocalX(localX, target);
        },
        onPanResponderMove: (evt, gestureState) => {
          const localX = resolveLocalX(evt, gestureState.dx, startLocalXRef.current);
          applyDragAtLocalX(localX, dragTargetRef.current);
        },
      }),
    [applyDragAtLocalX, resolveLocalX],
  );

  const safeDur = Math.max(1, durationMs);
  const toLeftPct = (ms: number) => `${(Math.max(0, Math.min(safeDur, ms)) / safeDur) * 100}%` as const;
  const toWidthPct = (startMs: number, endMs: number) => {
    const s = Math.max(0, Math.min(safeDur, startMs));
    const e = Math.max(s, Math.min(safeDur, endMs));
    return `${Math.max(2, ((e - s) / safeDur) * 100)}%` as const;
  };

  return (
    <View style={styles.root} testID="hub-motion-timeline">
      <View
        ref={trackViewRef}
        onLayout={handleLayout}
        {...panResponder.panHandlers}
        style={[
          styles.track,
          { borderColor: C.border, backgroundColor: C.background },
        ]}
      >
        {/* Filmstrip thumbnails across the full video/GIF */}
        <View style={styles.filmstripRow} pointerEvents="none">
          {filmstrip.map((frame, i) => (
            <Image
              key={`${frame.timeMs}-${i}`}
              source={{ uri: frame.uri }}
              style={styles.filmstripThumb}
              resizeMode="cover"
            />
          ))}
        </View>
        <View style={styles.scrim} pointerEvents="none" />

        {/* Inactive beat slices — tap any slice directly on the timeline to select it */}
        {overlays
          .filter((o) => !o.isActive && o.id !== "idle")
          .map((o) => {
            const palette = sliceColors(o.id);
            return (
              <View
                key={o.id}
                pointerEvents="none"
                style={[
                  styles.inactiveSegment,
                  {
                    left: toLeftPct(o.segment.startMs),
                    width: toWidthPct(o.segment.startMs, o.segment.endMs),
                    borderColor: palette.border,
                    backgroundColor: palette.fill,
                  },
                ]}
              >
                <Text numberOfLines={1} style={[styles.inactiveLabel, { color: C.text }]}>
                  {o.label}
                </Text>
              </View>
            );
          })}

        {/* Active slot segment + draggable Start (\) and End (/) handles */}
        {activeSegment && trackWidth > 0 && (
          <View
            pointerEvents="none"
            testID="hub-motion-timeline-active-segment"
            style={[
              styles.activeSegment,
              {
                left: toLeftPct(activeSegment.startMs),
                width: toWidthPct(activeSegment.startMs, activeSegment.endMs),
                borderColor: C.accent,
                backgroundColor: "rgba(255,255,255,0.20)",
              },
            ]}
          >
            <View style={[styles.handle, styles.handleLeft, { backgroundColor: C.accent }]}>
              <View style={styles.handleGrip} />
            </View>
            <View style={[styles.activeBadge, { backgroundColor: C.accent }]}>
              <Text numberOfLines={1} style={[styles.activeBadgeText, { color: onAccentColor(C.accent) }]}>
                {activeSlotLabel}
              </Text>
            </View>
            <View style={[styles.handle, styles.handleRight, { backgroundColor: C.accent }]}>
              <View style={styles.handleGrip} />
            </View>
          </View>
        )}

        {/* Playhead needle */}
        <View
          pointerEvents="none"
          style={[styles.playhead, { left: toLeftPct(currentTimeMs) }]}
        >
          <View style={[styles.playheadCap, { backgroundColor: C.text }]} />
          <View style={[styles.playheadLine, { backgroundColor: C.text }]} />
        </View>
      </View>

      <View style={styles.axisRow}>
        <Text style={[styles.axisText, { color: C.textTertiary }]}>0.00s</Text>
        <Text style={[styles.axisCurrent, { color: C.text }]}>
          {formatMsShort(currentTimeMs)}
        </Text>
        <Text style={[styles.axisText, { color: C.textTertiary }]}>
          {formatMsShort(durationMs)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.xxs,
  },
  track: {
    position: "relative",
    height: 62,
    borderRadius: Radius.sm,
    borderWidth: 1,
    overflow: "hidden",
    justifyContent: "center",
  },
  filmstripRow: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: "row",
  },
  filmstripThumb: {
    flex: 1,
    height: "100%",
  },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.32)",
  },
  inactiveSegment: {
    position: "absolute",
    top: Spacing.xs,
    bottom: Spacing.xs,
    borderRadius: Radius.xs,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.xxs,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  inactiveLabel: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: FontSize.micro,
  },
  activeSegment: {
    position: "absolute",
    top: Spacing.xxs,
    bottom: Spacing.xxs,
    borderRadius: Radius.xs,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  handle: {
    position: "absolute",
    top: -2,
    bottom: -2,
    width: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  handleLeft: {
    left: -2,
    borderTopLeftRadius: Radius.xs,
    borderBottomLeftRadius: Radius.xs,
  },
  handleRight: {
    right: -2,
    borderTopRightRadius: Radius.xs,
    borderBottomRightRadius: Radius.xs,
  },
  handleGrip: {
    width: 2,
    height: 18,
    borderRadius: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  activeBadge: {
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xxs,
    borderRadius: Radius.xs,
  },
  activeBadgeText: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: FontSize.micro,
  },
  playhead: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 2,
    marginLeft: -1,
    alignItems: "center",
  },
  playheadCap: {
    width: 8,
    height: 6,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  playheadLine: {
    flex: 1,
    width: 2,
  },
  axisRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  axisText: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.micro,
    fontVariant: ["tabular-nums"],
  },
  axisCurrent: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: FontSize.micro,
    fontVariant: ["tabular-nums"],
  },
});
