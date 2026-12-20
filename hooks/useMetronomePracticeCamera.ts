import { useCallback, useEffect, useRef, useState } from "react";
import { usesNotebookAudio } from "@/lib/note-queue-notebook";
import { readNoteVideo } from "@/lib/note-video";
import { usePracticeCamera } from "@/hooks/usePracticeCamera";
import { sanitizePracticeCameraSettings } from "@/lib/practice-camera-state";
import { schedulePracticeCameraCountInClick } from "@/lib/practice-camera-web";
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
  noteStartPlayingEntry: (index: number, shouldPlay?: boolean, startAtPerformanceTime?: number) => Promise<void> | void;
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

  // Notebook and video entries run their own transport: they start when the count-in ends.
  const pendingQueueStartRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearPendingQueueStart = () => {
    if (pendingQueueStartRef.current) clearTimeout(pendingQueueStartRef.current);
    pendingQueueStartRef.current = null;
  };
  useEffect(() => clearPendingQueueStart, []);

  const [practiceCameraSettings, setPracticeCameraSettings] = useState<PracticeCameraSettings>(
    () => ({ ...DEFAULT_PRACTICE_CAMERA_SETTINGS }),
  );
  const practiceCameraSettingsRef = useRef(practiceCameraSettings);
  practiceCameraSettingsRef.current = practiceCameraSettings;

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
    startNoteQueue: (startAtPerformanceTime) => {
      clearPendingQueueStart();
      const q = noteQueueRef.current;
      if (q.length === 0) return;
      const idx = Math.max(0, Math.min(q.length - 1, noteCurrentIndexRef.current || 0));
      const entry = q[idx];
      const ownTransport = !!entry && (usesNotebookAudio(entry) || !!readNoteVideo(entry.noteVideo));
      if (startAtPerformanceTime === undefined || !ownTransport) {
        // Beat/bar entries prepare now and place beat one on the audio clock.
        void noteStartPlayingEntry(idx, true, startAtPerformanceTime);
        return;
      }
      pendingQueueStartRef.current = setTimeout(() => {
        pendingQueueStartRef.current = null;
        void noteStartPlayingEntry(idx);
      }, Math.max(0, startAtPerformanceTime - performance.now()));
    },
    pauseNoteQueueForCamera: () => {
      clearPendingQueueStart();
      if (noteIsPlayingRef.current) finishNoteQueuePlayback("manual");
    },
    scheduleCountInClick: (_beatIndex, isAccent, atPerformanceTime) => {
      if (!practiceCameraSettingsRef.current.noteRecordMetronomeEnabled) {
        return () => {};
      }
      return schedulePracticeCameraCountInClick(isAccent, volume, atPerformanceTime);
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
