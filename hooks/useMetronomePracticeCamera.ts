import { useCallback, useEffect, useState } from "react";
import { usePracticeCamera } from "@/hooks/usePracticeCamera";
import { sanitizePracticeCameraSettings } from "@/lib/practice-camera-state";
import { playPracticeCameraCountInClick } from "@/lib/practice-camera-web";
import {
  DEFAULT_PRACTICE_CAMERA_SETTINGS,
  type PracticeCameraSettings,
} from "@/lib/practice-camera-types";
import { loadSettings, type MetronomeSettings } from "@/lib/storage";
import type { LanguageCode } from "@/lib/i18n";
import type { PracticeEntry } from "@/lib/storage";

interface UseMetronomePracticeCameraArgs {
  isPlaying: boolean;
  isPlayingRef: React.MutableRefObject<boolean>;
  bpm: number;
  volume?: number;
  audioOffsetMs: number;
  language: LanguageCode;
  landscapeReversed: boolean;
  setLandscapeReversed: (val: boolean) => void;
  persistSettings: (patch: Partial<MetronomeSettings>) => void;
  startMetronome: () => void;
  stopMetronome: (reason?: "manual" | "measure_complete") => void;
  noteIsPlaying: boolean;
  noteIsPlayingRef: React.MutableRefObject<boolean>;
  noteQueueRef: React.MutableRefObject<PracticeEntry[]>;
  noteCurrentIndexRef: React.MutableRefObject<number>;
  beatDenominatorRef: React.MutableRefObject<2 | 4 | 8>;
  noteStartPlayingEntry: (index: number) => Promise<void> | void;
  finishNoteQueuePlayback: (reason?: "manual" | "measure_complete") => void;
}

export function useMetronomePracticeCamera(args: UseMetronomePracticeCameraArgs) {
  const {
    isPlaying,
    isPlayingRef,
    bpm,
    volume = 1,
    audioOffsetMs,
    language,
    landscapeReversed,
    setLandscapeReversed,
    persistSettings,
    startMetronome,
    stopMetronome,
    noteIsPlaying,
    noteIsPlayingRef,
    noteQueueRef,
    noteCurrentIndexRef,
    beatDenominatorRef,
    noteStartPlayingEntry,
    finishNoteQueuePlayback,
  } = args;

  const [practiceCameraSettings, setPracticeCameraSettings] = useState<PracticeCameraSettings>(
    () => ({ ...DEFAULT_PRACTICE_CAMERA_SETTINGS }),
  );

  useEffect(() => {
    let active = true;
    void loadSettings()
      .then((s) => {
        if (active && s.practiceCamera) {
          setPracticeCameraSettings(sanitizePracticeCameraSettings(s.practiceCamera));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const updatePracticeCameraSettings = useCallback(
    (patch: Partial<PracticeCameraSettings>) => {
      setPracticeCameraSettings((prev) => {
        const next = sanitizePracticeCameraSettings({ ...prev, ...patch });
        persistSettings({ practiceCamera: next });
        return next;
      });
    },
    [persistSettings],
  );

  const practiceCamera = usePracticeCamera({
    settings: practiceCameraSettings,
    isMetronomePlaying: isPlaying,
    bpm,
    audioOffsetMs,
    language,
    landscapeReversed,
    setLandscapeReversed: (val) => {
      setLandscapeReversed(val);
      persistSettings({ landscapeReversed: val });
    },
    startMetronome: () => {
      if (!isPlayingRef.current) startMetronome();
    },
    pauseMetronome: () => {
      if (isPlayingRef.current) stopMetronome("manual");
    },
    resumeMetronomeFromBeatOne: () => {
      if (!isPlayingRef.current) startMetronome();
    },
    isNoteQueuePlaying: noteIsPlaying,
    startNoteQueue: () => {
      const q = noteQueueRef.current;
      if (q.length === 0) return;
      const idx = Math.max(0, Math.min(q.length - 1, noteCurrentIndexRef.current || 0));
      void noteStartPlayingEntry(idx);
    },
    pauseNoteQueueForCamera: () => {
      if (noteIsPlayingRef.current) finishNoteQueuePlayback("manual");
    },
    playCountInClick: (_beatIndex, isAccent) => {
      playPracticeCameraCountInClick(isAccent, volume);
    },
    getCurrentNoteCountInSpec: () => {
      const q = noteQueueRef.current;
      if (q.length === 0) return null;
      const idx = Math.max(0, Math.min(q.length - 1, noteCurrentIndexRef.current || 0));
      const entry = q[idx];
      if (!entry) return null;
      return {
        beatsPerMeasure: Math.max(1, entry.beatsPerMeasure || 4),
        denominator: beatDenominatorRef.current,
        effectiveBpm: entry.bpm || bpm,
        queueIndex: idx,
      };
    },
  });

  return {
    practiceCamera,
    practiceCameraSettings,
    updatePracticeCameraSettings,
  };
}
