import React, { useEffect, useRef, useState } from "react";
import { Image, View, type ImageStyle, type StyleProp, type ViewStyle } from "react-native";
import { sampleHubMotionFrame, type HubMotionSet } from "@/lib/hub-motion";

export interface HubMotionRendererProps {
  readonly set: HubMotionSet;
  readonly isPlaying: boolean;
  readonly currentBeat: number;
  readonly bpm: number;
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
  const lastPlayingRef = useRef<boolean>(isPlaying);

  useEffect(() => {
    if (isPlaying && (!lastPlayingRef.current || currentBeat !== lastBeatRef.current)) {
      beatStartRef.current = nowMs();
    }
    if (!isPlaying && lastPlayingRef.current) {
      idleStartRef.current = nowMs();
    }
    lastBeatRef.current = currentBeat;
    lastPlayingRef.current = isPlaying;
  }, [isPlaying, currentBeat]);

  useEffect(() => {
    let rafId: number | null = null;
    let active = true;

    const beatDurationMs = 60_000 / Math.max(1, bpm);

    const tick = () => {
      if (!active) return;
      const t = nowMs();
      const beatProgress = isPlaying
        ? Math.max(0, Math.min(1, (t - beatStartRef.current) / beatDurationMs))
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
