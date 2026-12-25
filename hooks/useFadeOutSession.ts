import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AudioOutputOwner } from "@/lib/audio-output-owner";
import type { TranslationFn } from "@/lib/i18n";
import type { MetronomeEngine } from "@/lib/metronome-engine";
import type { FadeOutSettings } from "@/lib/storage";

type FadeOutPhase = "audible1" | "muted" | "audible2" | null;

export interface FadeOutAudio {
  engine: MetronomeEngine;
  outputOwner: AudioOutputOwner;
  volumeRef: { current: number };
}

/** JS timers run late, and the last click has decayed by then: switch early. */
const SWITCH_EARLY_MS = 40;

/**
 * "구간 음소거" 세션: N마디 재생, M마디 음소거, K마디 재생 후 정지.
 * 렌더된 루프는 끊지 않고 볼륨만 바꾸므로 음소거 뒤에도 박이 그대로 이어진다.
 * 재생이 멈추면 자동으로 세션을 정리한다.
 */
export function useFadeOutSession(isPlaying: boolean, t: TranslationFn) {
  const fadeOutSessionRef = useRef<{ N: number; M: number; K: number } | null>(null);
  const fadeOutMutedRef = useRef(false);
  const [fadeOutPhase, setFadeOutPhase] = useState<FadeOutPhase>(null);
  const [fadeOutMeasureInPhase, setFadeOutMeasureInPhase] = useState(0);
  const fadeOutMeasureCountRef = useRef(0);

  const switchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearFadeOutSession = useCallback(() => {
    if (switchTimerRef.current) clearTimeout(switchTimerRef.current);
    switchTimerRef.current = null;
    fadeOutSessionRef.current = null;
    fadeOutMutedRef.current = false;
    fadeOutMeasureCountRef.current = 0;
    setFadeOutPhase(null);
    setFadeOutMeasureInPhase(0);
  }, []);

  useEffect(() => {
    if (!isPlaying && fadeOutSessionRef.current) {
      clearFadeOutSession();
    }
  }, [isPlaying, clearFadeOutSession]);

  /** Prepares what happens at the end of the measure that is playing now. */
  const armNextBoundary = useCallback(({ engine, outputOwner, volumeRef }: FadeOutAudio) => {
    const sess = fadeOutSessionRef.current;
    if (!sess || !engine.getIsRunning()) return;
    const next = fadeOutMeasureCountRef.current + 1;
    if (next === sess.N + sess.M + sess.K) {
      engine.requestStopAfterMeasure();
      return;
    }
    if (next !== sess.N && next !== sess.N + sess.M) return;
    const muted = next === sess.N;
    const remainingMs = engine.getMeasureStartTime() + engine.getScheduleInfo().durationMs - performance.now();
    switchTimerRef.current = setTimeout(() => {
      switchTimerRef.current = null;
      if (fadeOutSessionRef.current !== sess) return;
      fadeOutMutedRef.current = muted;
      outputOwner.active()?.setVolume?.(muted ? 0 : Math.max(0, Math.min(1, volumeRef.current)));
    }, Math.max(0, remainingMs - SWITCH_EARLY_MS));
  }, []);

  /** Call right after playback started. */
  const beginFadeOut = useCallback((settings: FadeOutSettings, audio: FadeOutAudio) => {
    clearFadeOutSession();
    fadeOutSessionRef.current = { N: settings.audibleN, M: settings.mutedM, K: settings.audibleK };
    setFadeOutPhase("audible1");
    armNextBoundary(audio);
  }, [armNextBoundary, clearFadeOutSession]);

  /** Call whenever the engine completes a measure. */
  const advanceFadeOut = useCallback((audio: FadeOutAudio) => {
    const sess = fadeOutSessionRef.current;
    if (!sess) return;
    const elapsed = ++fadeOutMeasureCountRef.current;
    if (elapsed === sess.N || elapsed === sess.N + sess.M) {
      setFadeOutPhase(elapsed === sess.N ? "muted" : "audible2");
      setFadeOutMeasureInPhase(0);
    } else {
      setFadeOutMeasureInPhase((measure) => measure + 1);
    }
    // The engine moves its measure anchor only after this callback returns.
    setTimeout(() => armNextBoundary(audio), 0);
  }, [armNextBoundary]);

  const fadeOutStatusText = useMemo(() => {
    const sess = fadeOutSessionRef.current;
    if (!sess || !fadeOutPhase) return null;
    const cur = fadeOutMeasureInPhase + 1;
    if (fadeOutPhase === "audible1") {
      return t("fadeOut", "statusAudible1").replace("%cur", String(cur)).replace("%n", String(sess.N));
    }
    if (fadeOutPhase === "muted") {
      return t("fadeOut", "statusMuted").replace("%cur", String(cur)).replace("%m", String(sess.M));
    }
    return t("fadeOut", "statusAudible2").replace("%cur", String(cur)).replace("%k", String(sess.K));
  }, [fadeOutPhase, fadeOutMeasureInPhase, t]);

  return {
    fadeOutSessionRef,
    fadeOutMutedRef,
    fadeOutPhase,
    beginFadeOut,
    advanceFadeOut,
    fadeOutStatusText,
  };
}

export type FadeOutSession = ReturnType<typeof useFadeOutSession>;
