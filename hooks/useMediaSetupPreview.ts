import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { createAudioPlayer } from "expo-audio";
import { getWebAudioContext, loadAssetPCM } from "@/lib/audio-renderer";
import { MetronomeEngine, soundSets, toEngineBpm } from "@/lib/metronome-engine";
import { applyEntryToEngine } from "@/lib/practice-entry-helpers";
import { loadCustomSoundSets, type PracticeEntry } from "@/lib/storage";
import { getNoteMediaVolume, INITIAL_VIDEO_READING, type NoteVideoAttachment, type VideoDriver, type VideoReading } from "@/lib/note-video";
import { useNoteVideoPlayback } from "./useNoteVideoPlayback";

type Role = "strong" | "high" | "low";
/** A separate, finite preview transport. Never reconfigure the live queue engine. */
export function useMediaSetupPreview(entry: PracticeEntry, soundSet: string, denominator: 2 | 4 | 8,
  masterVolume: number, balance: number) {
  const { begin, stop: stopPlayback, onDriver: registerDriver, onReading: registerReading, session } = useNoteVideoPlayback();
  const [preparing, setPreparing] = useState(false);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const key = useRef<number | null>(null);
  const driver = useRef<VideoDriver | null>(null);
  const reading = useRef<VideoReading>(INITIAL_VIDEO_READING);
  const release = useRef<() => void>(() => {});
  // Click sounds are decoded once and kept until the panel closes, so only the first preview waits for them.
  const sounds = useRef(new Map<string, Promise<Float32Array>>());
  const closing = useRef(new AbortController());
  const gain = useRef(1); gain.current = getNoteMediaVolume(masterVolume) * getNoteMediaVolume(balance);
  const stop = useCallback(() => {
    generation.current++;
    key.current = null;
    stopPlayback();
    release.current(); release.current = () => {};
    setPreparing(false);
  }, [stopPlayback]);
  const onDriver = useCallback((handle: VideoDriver | null) => {
    driver.current = handle;
    if (key.current !== null) registerDriver(key.current, handle);
  }, [registerDriver]);
  const onReading = useCallback((state: VideoReading) => {
    reading.current = state;
    if (key.current !== null) registerReading(key.current, state);
  }, [registerReading]);
  const start = useCallback(async (video: NoteVideoAttachment) => {
    stop(); setFailed(false); setPreparing(true);
    const token = generation.current;
    const loadPCM = (id: string, source: string | number) => {
      const name = `${id}:${source}`;
      const kept = sounds.current.get(name);
      if (kept) return kept;
      const loading = loadAssetPCM(source, closing.current.signal);
      sounds.current.set(name, loading);
      loading.catch(() => { if (sounds.current.get(name) === loading) sounds.current.delete(name); });
      return loading;
    };
    const engine = new MetronomeEngine();
    const sources = new Set<{ stop(): void }>();
    const native: ReturnType<typeof createAudioPlayer>[] = [];
    const silence = () => {
      for (const source of sources) { try { source.stop(); } catch {} }
      sources.clear();
      for (const player of native) { try { player.pause(); } catch {} }
    };
    release.current = () => {
      silence();
      for (const player of native) { try { player.remove(); } catch {} }
      native.length = 0;
    };
    try {
      applyEntryToEngine(engine, entry, denominator);
      const plan = engine.getScheduleInfo();
      const customs = await loadCustomSoundSets();
      if (token !== generation.current) return;
      const names = new Set<string>([soundSet, ...plan.ticks.flatMap(t => t.layerSoundSet ? [t.layerSoundSet] : []),
        ...(entry.loopBlocks ?? []).flatMap(b => b.soundSet ? [b.soundSet] : [])]);
      const buffers = new Map<string, AudioBuffer>();
      const players = new Map<string, ReturnType<typeof createAudioPlayer>[]>();
      const ctx = Platform.OS === "web" ? getWebAudioContext() : null;
      if (Platform.OS === "web") {
        if (!ctx) throw new Error("No audio output");
        await ctx.resume();
      }
      await Promise.all([...names].flatMap(name => (["strong", "high", "low"] as Role[]).map(async role => {
        const builtin = soundSets[name as keyof typeof soundSets];
        const custom = customs[name]?.[role === "high" ? "accent" : role === "low" ? "normal" : "strong"];
        const source = builtin?.[role] ?? (custom?.type === "custom" ? custom.sampleUri
          : custom && soundSets[custom.sourceSet as keyof typeof soundSets]?.[custom.sourceRole ?? role]);
        if (!source) throw new Error("Sound unavailable");
        const id = `${name}:${role}`;
        if (ctx) {
          const pcm = await loadPCM(id, source);
          if (token !== generation.current) return;
          const buffer = ctx.createBuffer(1, pcm.length, 44100);
          buffer.getChannelData(0).set(pcm);
          buffers.set(id, buffer);
        } else {
          if (token !== generation.current) return;
          const pool = [createAudioPlayer(typeof source === "string" ? { uri: source } : source),
            createAudioPlayer(typeof source === "string" ? { uri: source } : source)];
          native.push(...pool); players.set(id, pool);
        }
      })));
      if (token !== generation.current) return;
      if (!ctx) {
        const deadline = Date.now() + 5000;
        while (native.some(p => !p.isLoaded)) {
          if (token !== generation.current) return;
          if (Date.now() > deadline) throw new Error("Audio not ready");
          await new Promise(resolve => setTimeout(resolve, 40));
        }
      }
      let slot = 0;
      const play = (role: Role, name = soundSet) => {
        if (token !== generation.current) return;
        if (ctx) {
          const buffer = buffers.get(`${name}:${role}`);
          if (!buffer) return;
          const source = ctx.createBufferSource(), volume = ctx.createGain();
          source.buffer = buffer; volume.gain.value = gain.current;
          source.connect(volume); volume.connect(ctx.destination);
          sources.add(source);
          source.onended = () => { sources.delete(source); source.disconnect(); volume.disconnect(); };
          source.start();
        } else {
          const pool = players.get(`${name}:${role}`);
          const player = pool?.[slot++ % 2];
          if (player) void Promise.resolve(player.seekTo(0)).then(() => {
            if (token !== generation.current) return;
            player.volume = gain.current; player.play();
          }).catch(() => { if (token === generation.current) { stop(); setFailed(true); } });
        }
      };
      const sessionKey = begin({
        video, ...plan, repeat: true, beats: Math.max(1, entry.beatsPerMeasure),
        beatMs: 60000 / toEngineBpm(entry.bpm, denominator),
        fire: tick => {
          if (tick.type !== "mute") play(tick.type === "strong" ? "strong" : tick.type === "accent" ? "high" : "low",
            tick.layerSoundSet ?? (tick.blockIndex !== undefined ? entry.loopBlocks?.[tick.blockIndex]?.soundSet : undefined) ?? soundSet);
        },
        cue: beat => play(beat === 0 ? "strong" : "low"), silence, done: stop,
      });
      key.current = sessionKey;
      registerDriver(sessionKey, driver.current);
      registerReading(sessionKey, reading.current);
    } catch {
      if (token === generation.current) { stop(); setFailed(true); }
    } finally { if (token === generation.current) setPreparing(false); }
  }, [entry, soundSet, denominator, begin, registerDriver, registerReading, stop]);
  useEffect(() => {
    // Effects can run twice for one mount; an aborted controller must not be reused.
    if (closing.current.signal.aborted) closing.current = new AbortController();
    const controller = closing.current, kept = sounds.current;
    return () => { controller.abort(); kept.clear(); };
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener("change", state => { if (state !== "active") stop(); });
    const hidden = () => { if (document.hidden) stop(); };
    if (Platform.OS === "web") document.addEventListener("visibilitychange", hidden);
    return () => {
      sub.remove();
      if (Platform.OS === "web") document.removeEventListener("visibilitychange", hidden);
      stop();
    };
  }, [stop]);
  return { start, stop, preparing, failed, session, onDriver, onReading };
}
