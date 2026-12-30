import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { Platform } from "react-native";
import { applyEntryToEngine, createShuffledIndices } from "@/lib/index.helpers";
import type { AudioOutputOwner, AudioOutputResource } from "@/lib/audio-output-owner";
import type { NativeAudioOutput } from "@/lib/native-audio-output";
import { releaseRenderedWav, renderMeasureAbortable, saveRenderedWav, type SamplePCMEntry, type TickInfo } from "@/lib/audio-renderer";
import type { AudioToneSnapshot } from "@/lib/audio-tone-snapshot";
import { captureBreadcrumb } from "@/lib/error-tracking";
import { MetronomeEngine } from "@/lib/metronome-engine";
import { noteQueueEntryRepeats } from "@/lib/note-queue-helpers";
import { usesNotebookAudio } from "@/lib/note-queue-notebook";
import { readNoteVideo } from "@/lib/note-video";
import { outputDelay } from "@/lib/output-delay";
import { selectNextAllowedNoteIndex } from "@/lib/premium-entitlement";
import { prepareVoiceCount } from "@/lib/voice-count-assets";
import type { CustomSoundSetConfig, PracticeEntry, SoundSet } from "@/lib/storage";
import type { UsePlaybackControlParams } from "@/hooks/usePlaybackControl";

type Ref<T> = MutableRefObject<T>;
type Schedule = { ticks: readonly unknown[]; durationMs: number };

/** The next queue item, rendered and loaded while the current one still plays. */
export interface NoteHandoff {
  entry: PracticeEntry;
  tone: AudioToneSnapshot;
  /** Starts the sound once, `leadMs` before its first beat, and returns the time of that beat. */
  play: (leadMs?: number) => number;
  accepted: () => Promise<boolean>;
  /** False when the live engine plays something else than what was rendered. */
  matches: (schedule: Schedule) => boolean;
  isOwned: () => boolean;
}

export interface NoteQueueHandoffParams extends Pick<UsePlaybackControlParams,
  "engineRef" | "getClickPCMs" | "getLayerClickPCMsForSchedule" | "captureAudioToneSnapshot"> {
  outputOwner: AudioOutputOwner;
  queue: PracticeEntry[];
  playMode: "once" | "loop" | "random";
  isPlaying: boolean;
  queueRef: Ref<PracticeEntry[]>;
  modeRef: Ref<"once" | "loop" | "random">;
  indexRef: Ref<number>;
  isPlayingRef: Ref<boolean>;
  shuffledRef: Ref<number[]>;
  shuffledPosRef: Ref<number>;
  skipLockedOnlyRef: Ref<boolean>;
  canUseStaffNotebookRef: Ref<boolean>;
  denominatorRef: Ref<2 | 4 | 8>;
  soundSetRef: Ref<SoundSet>;
  sampleVolumeRef: Ref<number>;
  customSoundSetsRef: Ref<Record<string, CustomSoundSetConfig>>;
  layerSoundSetsRef: Ref<Record<number, SoundSet>>;
  barModeRef: Ref<boolean>;
  barMetronomeChannelRef: UsePlaybackControlParams["barMetronomeChannelRef"];
  getSamplePCMs: (samples: Record<string, string>, signal?: AbortSignal) => Promise<Map<string, SamplePCMEntry>>;
  allowsMetronome: () => boolean;
}

/** Random bars are shuffled anew at every start, so they cannot be rendered beforehand. */
export function canHandOver(entry: PracticeEntry | undefined): entry is PracticeEntry {
  return !!entry && !usesNotebookAudio(entry) && !readNoteVideo(entry.noteVideo) && entry.blockPlayMode !== "random";
}

const LOAD_LIMIT_MS = 3000;
let fileSeq = 0;

/**
 * Items used to be rendered only after the one before had ended, which delayed
 * their first beat by some 150 ms. The next one is made ready during playback
 * and takes over on the beat. Whenever that is not possible (`take` returns
 * null) the queue goes on the ordinary way.
 */
export function useNoteQueueHandoff(params: NoteQueueHandoffParams) {
  const p = useRef(params);
  p.current = params;
  const held = useRef<(NoteHandoff & { key: string }) | null>(null);
  const work = useRef<{ entry: PracticeEntry; key: string; abort: AbortController } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chosen = useRef<{ inputs: unknown[]; next: ReturnType<typeof selectNextAllowedNoteIndex> } | null>(null);

  /** The same answer until something it depends on changes, so a new random round is drawn only once. */
  const selectNext = useCallback(() => {
    const c = p.current;
    const inputs = [c.queueRef.current, c.indexRef.current, c.modeRef.current, c.skipLockedOnlyRef.current,
      c.canUseStaffNotebookRef.current, c.shuffledRef.current, c.shuffledPosRef.current];
    if (!chosen.current || inputs.some((value, i) => value !== chosen.current!.inputs[i])) {
      chosen.current = { inputs, next: selectNextAllowedNoteIndex({
        queue: c.queueRef.current, currentIndex: c.indexRef.current, playMode: c.modeRef.current,
        skipLockedOnly: c.skipLockedOnlyRef.current, canUseStaffNotebook: c.canUseStaffNotebookRef.current,
        shuffledIndices: c.shuffledRef.current, shuffledPos: c.shuffledPosRef.current, createShuffled: createShuffledIndices,
      }) };
    }
    return chosen.current.next;
  }, []);

  const drop = useCallback(() => {
    work.current?.abort.abort();
    work.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (held.current?.isOwned()) p.current.outputOwner.discardHandoff();
    held.current = null;
  }, []);

  /** Everything the rendered sound depends on besides the item itself. */
  const soundKey = (tone: AudioToneSnapshot) => {
    const c = p.current;
    return JSON.stringify([tone, c.soundSetRef.current, c.sampleVolumeRef.current, c.customSoundSetsRef.current,
      c.layerSoundSetsRef.current, c.barModeRef.current && c.barMetronomeChannelRef.current, c.denominatorRef.current]);
  };

  const endOfItem = () => {
    const engine = p.current.engineRef.current!;
    return engine.getMeasureStartTime() + engine.getMeasureDurationMs();
  };

  /** After a start that was heard exactly on time, the next items have to start early as well. */
  const lead = () => p.current.outputOwner.active()?.outputDelay === "aligned" ? outputDelay.getRemembered() ?? 0 : 0;

  /** The sound starts by the measure clock itself; the engine may notice the end later when it follows the audio. */
  const arm = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const engine = p.current.engineRef.current;
    if (!held.current || !engine?.getIsRunning() || !engine.isStopScheduled()) return;
    const waitMs = endOfItem() - lead() - performance.now();
    timer.current = setTimeout(() => {
      timer.current = null;
      const next = held.current;
      const c = p.current;
      if (!next?.isOwned() || !c.isPlayingRef.current || !c.engineRef.current?.getIsRunning()) return;
      const leftMs = endOfItem() - performance.now();
      if (leftMs - lead() > 5) { arm(); return; }
      if (c.queueRef.current[selectNext().nextIndex] === next.entry && c.allowsMetronome()
        && soundKey(c.captureAudioToneSnapshot()) === next.key) next.play(Math.max(0, leftMs));
    }, Math.max(0, waitMs));
  }, [selectNext]);

  const prepare = useCallback(async () => {
    const c = p.current;
    if (Platform.OS === "web" || !c.isPlayingRef.current || !c.engineRef.current?.getIsRunning()) return;
    const entry = c.queueRef.current[selectNext().nextIndex];
    if (!canHandOver(entry)) { drop(); return; }
    const tone = c.captureAudioToneSnapshot();
    const key = soundKey(tone);
    if (held.current?.isOwned() && held.current.entry === entry && held.current.key === key) { arm(); return; }
    if (work.current?.entry === entry && work.current.key === key) return;
    drop();
    const job = { entry, key, abort: new AbortController() };
    work.current = job;
    const { signal } = job.abort;
    let output: AudioOutputResource | null = null;
    try {
      const engine = new MetronomeEngine();
      applyEntryToEngine(engine, entry, c.denominatorRef.current);
      engine.setHalfTime(c.engineRef.current.getHalfTime());
      engine.setRepeatUntilSkipped(noteQueueEntryRepeats(entry));
      engine.buildScheduleOnly();
      const schedule = engine.getScheduleInfo();
      const ticks = schedule.ticks as TickInfo[];
      const soundSet = c.soundSetRef.current;
      const customSoundSets = c.customSoundSetsRef.current;
      const [clickPCMs, layerClickPCMs, samplePCMs, voiceCount] = await Promise.all([
        c.getClickPCMs(soundSet, signal, tone, customSoundSets[soundSet] ?? null, customSoundSets),
        c.getLayerClickPCMsForSchedule(ticks, signal, {
          defaultSoundSet: soundSet, layerSoundSets: c.layerSoundSetsRef.current, tone, customSoundSets,
        }),
        c.getSamplePCMs(entry.noteSamples ?? {}, signal),
        prepareVoiceCount(ticks, tone.voiceCountLanguage ?? "off", signal, tone.voiceCountSpeaker),
      ]);
      if (signal.aborted) return;
      const pcm = await renderMeasureAbortable({
        schedule: ticks, measureDurationMs: schedule.durationMs, clickPCMs, samplePCMs, layerClickPCMs,
        clickVolume: tone.renderGain, sampleVolume: samplePCMs.size > 0 ? c.sampleVolumeRef.current : 0,
        sampleVolumes: entry.noteSampleVolumes ?? {}, sampleSpeeds: entry.noteSampleSpeeds ?? {},
        sampleChannels: entry.noteSampleChannels ?? {},
        metronomeChannel: c.barModeRef.current ? c.barMetronomeChannelRef.current : "both",
        ...voiceCount, voiceCountOutput: tone.voiceCountOutput,
      }, signal);
      const uri = await saveRenderedWav(pcm, `rendered_measure_next_${++fileSeq}.wav`);
      const loaded = (c.outputOwner.adapter as NativeAudioOutput).rendered(uri, tone.outputGain, releaseRenderedWav);
      output = loaded;
      const deadline = Date.now() + LOAD_LIMIT_MS;
      while (!signal.aborted && !loaded.player.isLoaded) {
        if (Date.now() > deadline) throw new Error("The next item did not load in time");
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
      }
      if (signal.aborted || !c.isPlayingRef.current) { loaded.release(); return; }
      // The owner releases it together with the playing output on every way of stopping.
      if (!c.outputOwner.publishHandoff(loaded)) return;
      const expected = JSON.stringify(schedule);
      let playedAt: number | null = null;
      let accepted: Promise<boolean> = Promise.resolve(false);
      held.current = {
        entry, key, tone,
        play: (leadMs = 0) => {
          if (playedAt === null) {
            playedAt = performance.now() + leadMs;
            if (leadMs > 0) loaded.outputDelay = "aligned";
            accepted = loaded.playAndConfirm("metronome.note.next");
          }
          return playedAt;
        },
        accepted: () => accepted,
        matches: (live) => JSON.stringify({ ticks: live.ticks, durationMs: live.durationMs }) === expected,
        isOwned: () => c.outputOwner.snapshot().handoff === loaded,
      };
      arm();
    } catch (error) {
      output?.release();
      if (!signal.aborted) captureBreadcrumb({
        category: "note-queue", message: "Next item could not be prepared", level: "warning", data: { error: String(error) },
      });
    } finally {
      if (work.current === job) work.current = null;
    }
  }, [arm, drop, selectNext]);

  /** At the end of an item: what takes over now, or null to start the next item the ordinary way. */
  const take = useCallback((): NoteHandoff | null => {
    const next = held.current;
    const c = p.current;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!next?.isOwned() || !c.allowsMetronome()
      || c.queueRef.current[selectNext().nextIndex] !== next.entry
      || soundKey(c.captureAudioToneSnapshot()) !== next.key) {
      drop();
      return null;
    }
    held.current = null;
    next.play();
    return next;
  }, [drop, selectNext]);

  const { queue, playMode, isPlaying } = params;
  useEffect(() => {
    if (isPlaying) void prepare();
    else drop();
  }, [queue, playMode, isPlaying, prepare, drop]);
  useEffect(() => drop, [drop]);

  return useRef({ selectNext, prepare, take }).current;
}
