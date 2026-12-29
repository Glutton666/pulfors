import React, { useCallback, useEffect, useRef } from "react";
import type { VideoPlayerCallbacks } from "./NoteVideoPlayer";
import type { VideoPhase } from "@/lib/note-video";

const fit = { width: "100%", height: "100%", display: "block", border: 0 } as const;

export function NoteVideoLocal({ uri, volume, playbackRate = 1, audioOnly, onDriver, onReading }: VideoPlayerCallbacks & {
  uri: string; volume: number; playbackRate?: number; audioOnly: boolean;
}) {
  const ref = useRef<HTMLMediaElement | null>(null);
  const setMediaRef = useCallback((element: HTMLMediaElement | null) => { ref.current = element; }, []);
  const reading = useRef(onReading);
  reading.current = onReading;
  const held = useRef(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.volume = volume;
    element.muted = volume === 0 || held.current;
  }, [uri, volume]);
  useEffect(() => {
    if (ref.current) {
      ref.current.preservesPitch = true;
      ref.current.playbackRate = playbackRate;
    }
  }, [uri, playbackRate]);
  useEffect(() => {
    const element = ref.current!;
    let phase: VideoPhase = "loading";
    const sample = () => {
      const seconds = element.currentTime || 0;
      let bufferedAheadSeconds = 0;
      for (let i = 0; i < element.buffered.length; i++) {
        if (element.buffered.start(i) <= seconds + 0.05 && element.buffered.end(i) >= seconds) {
          bufferedAheadSeconds = Math.max(0, element.buffered.end(i) - seconds);
          break;
        }
      }
      reading.current({
        phase, seconds,
        duration: Number.isFinite(element.duration) ? element.duration : 0,
        rate: element.playbackRate,
        bufferedAheadSeconds,
      });
    };
    const events = {
      loadedmetadata: "ready", playing: "playing", pause: "paused", waiting: "buffering",
      seeking: "seeking", seeked: null, canplay: null, ended: "ended", error: "error",
    } as const;
    const listeners = Object.entries(events).map(([event, value]) => {
      const handle = () => {
        phase = value ?? (element.seeking ? "seeking" : element.paused ? "paused" : "playing");
        sample();
      };
      element.addEventListener(event, handle);
      return () => element.removeEventListener(event, handle);
    });
    const timer = setInterval(sample, 30);
    let attempt = 0;
    onDriver({
      play: () => {
        const token = ++attempt;
        void element.play().catch((error: DOMException) => {
          if (attempt === token) {
            phase = error.name === "NotAllowedError" ? "blocked" : "error";
            sample();
          }
        });
      },
      pause: () => { ++attempt; element.pause(); },
      seek: (seconds) => { element.currentTime = seconds; },
      mute: (on) => { held.current = on; element.muted = on || element.volume === 0; },
    });
    if (element.readyState >= 1) { phase = "ready"; sample(); }
    return () => {
      ++attempt;
      clearInterval(timer);
      listeners.forEach((remove) => remove());
      element.pause();
      onDriver(null);
    };
  }, [onDriver, uri]);
  return audioOnly
    ? <audio ref={setMediaRef} src={uri} preload="auto" />
    : <video ref={setMediaRef} src={uri} playsInline preload="auto" style={{ ...fit, objectFit: "contain" }} />;
}

export function NoteVideoFrame({ html, origin, volume, onDriver, onMessage }: {
  html: string; origin: string; volume: number; onDriver: VideoPlayerCallbacks["onDriver"]; onMessage: (value: unknown) => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const receive = useRef(onMessage);
  receive.current = onMessage;
  const desiredVolume = useRef(volume);
  desiredVolume.current = volume;
  useEffect(() => {
    ref.current?.contentWindow?.postMessage({ cmd: "volume", seconds: Math.round(volume * 100) }, origin);
  }, [origin, volume]);
  useEffect(() => {
    const send = (cmd: string, seconds?: number) => ref.current?.contentWindow?.postMessage({ cmd, seconds }, origin);
    const listener = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || e.origin !== origin) return;
      if (e.data?.phase === "ready") send("volume", Math.round(desiredVolume.current * 100));
      receive.current(e.data);
    };
    window.addEventListener("message", listener);
    onDriver({ play: () => send("play"), pause: () => send("pause"), seek: (seconds) => send("seek", seconds), mute: (on) => send("mute", on ? 1 : 0) });
    return () => { window.removeEventListener("message", listener); onDriver(null); };
  }, [onDriver, origin]);
  return <iframe title="YouTube" ref={ref} srcDoc={html} allow="autoplay; encrypted-media; fullscreen" style={{ ...fit, position: "absolute", inset: 0 }} />;
}
