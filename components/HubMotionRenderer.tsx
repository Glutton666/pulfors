import React, { useEffect, useRef, useState } from "react";
import { Image, View, type ImageStyle, type StyleProp, type ViewStyle } from "react-native";
import { sampleHubMotionFrame, type HubMotionSet } from "@/lib/hub-motion";

export interface HubMotionRendererProps {
  readonly set: HubMotionSet;
  readonly isPlaying: boolean;
  readonly currentBeat: number;
  readonly bpm: number;
  /** Changes on every beat tick (including repeated beat 0 in 1-beat mode). */
  readonly beatPulseKey?: unknown;
  readonly containerStyle: StyleProp<ViewStyle>;
  readonly imageStyle: StyleProp<ImageStyle>;
}

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

export function HubMotionRenderer({
  set,
  isPlaying,
  currentBeat,
  bpm,
  beatPulseKey,
  containerStyle,
  imageStyle,
}: HubMotionRendererProps) {
  const [activeUri, setActiveUri] = useState<string | null>(() => {
    const initial = sampleHubMotionFrame(set, {
      isPlaying,
      beatIndex: Math.max(0, currentBeat),
      beatProgress: 0,
      beatDurationMs: 60_000 / Math.max(1, bpm),
      idleElapsedMs: 0,
    });
    return initial?.uri ?? null;
  });

  const beatStartRef = useRef<number>(nowMs());
  const idleStartRef = useRef<number>(nowMs());
  const lastBeatRef = useRef<number>(currentBeat);
  const lastPulseRef = useRef<unknown>(beatPulseKey);
  const lastPlayingRef = useRef<boolean>(isPlaying);

  useEffect(() => {
    const beatChanged = currentBeat !== lastBeatRef.current;
    const pulseChanged = beatPulseKey !== undefined && beatPulseKey !== lastPulseRef.current;
    if (isPlaying && (!lastPlayingRef.current || beatChanged || pulseChanged)) {
      beatStartRef.current = nowMs();
    }
    if (!isPlaying && lastPlayingRef.current) {
      idleStartRef.current = nowMs();
    }
    lastBeatRef.current = currentBeat;
    lastPulseRef.current = beatPulseKey;
    lastPlayingRef.current = isPlaying;
  }, [isPlaying, currentBeat, beatPulseKey]);

  useEffect(() => {
    let rafId: number | null = null;
    let active = true;

    const beatDurationMs = 60_000 / Math.max(1, bpm);

    const tick = () => {
      if (!active) return;
      const t = nowMs();
      const elapsedInBeat = Math.max(0, t - beatStartRef.current);
      const beatProgress = isPlaying
        ? set.beatCount === 1
          ? (elapsedInBeat % beatDurationMs) / beatDurationMs
          : Math.max(0, Math.min(1, elapsedInBeat / beatDurationMs))
        : 0;
      const frame = sampleHubMotionFrame(set, {
        isPlaying,
        beatIndex: Math.max(0, currentBeat),
        beatProgress,
        beatDurationMs,
        idleElapsedMs: isPlaying ? 0 : t - idleStartRef.current,
      });
      const nextUri = frame?.uri ?? null;
      setActiveUri((prev) => (prev === nextUri ? prev : nextUri));

      // Keep RAF loop running during playback or looping idle mode
      if (isPlaying || set.idleMode === "loop") {
        rafId = requestAnimationFrame(tick);
      }
    };

    tick();
    return () => {
      active = false;
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [set, isPlaying, currentBeat, bpm]);

  if (!activeUri) return null;

  return (
    <View style={containerStyle} pointerEvents="none" testID="beat-hub-motion-container">
      <Image
        source={{ uri: activeUri }}
        style={imageStyle}
        fadeDuration={0}
        testID="beat-hub-motion-frame"
      />
    </View>
  );
}
