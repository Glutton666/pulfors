import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { createAudioPlayer, RecordingPresets, useAudioRecorder } from "expo-audio";
import { loadAssetPCM } from "@/lib/audio-renderer";
import { acquireAudioSession, releaseAudioSession } from "@/lib/audio-session";
import { ensurePermission } from "@/lib/permissions";
import { useLanguage } from "@/contexts/LanguageContext";
import { validateExtractionInput } from "@/lib/sample-extraction-input";
import { EXTRACTION_RATE, MAX_EXTRACTION_SECONDS } from "@/lib/sample-extraction-pure";

// Allow a small, bounded codec/timer tail for recordings, never for imports.
const RECORDING_STOP_GRACE_SECONDS = 10;
async function cleanupInput(uri: string) {
  if (Platform.OS === "web" && uri.startsWith("blob:")) URL.revokeObjectURL(uri);
  else if (FileSystem.cacheDirectory && uri.startsWith(FileSystem.cacheDirectory)) {
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}
export function useExtractionInput(onPCM: (pcm: Float32Array) => void) {
  const { t } = useLanguage();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;
  const latest = useRef(onPCM); latest.current = onPCM;
  const operation = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const alive = useRef(true);
  const recording = useRef(false);
  const recordingBegan = useRef(0);
  const session = useRef(false);
  const [busy, setBusy] = useState(false);
  const [recordingNow, setRecordingNow] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const release = useCallback(async () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (session.current) {
      session.current = false;
      await releaseAudioSession("sample-extraction");
    }
  }, []);
  const cancel = useCallback(() => {
    generation.current++;
    operation.current?.abort();
    operation.current = null;
    if (alive.current) { setBusy(false); setError(""); }
  }, []);
  const decode = useCallback(async (uri: string, cleanup = false, ticket = ++generation.current, recorded = false) => {
    operation.current?.abort();
    const controller = new AbortController(); operation.current = controller;
    setBusy(true); setError("");
    try {
      const inputLimit = MAX_EXTRACTION_SECONDS + (recorded ? RECORDING_STOP_GRACE_SECONDS : 0);
      // Read metadata before allocating decoded PCM: a small compressed file
      // can otherwise expand into hours of audio before the post-decode limit.
      const metadata = createAudioPlayer({ uri });
      try {
        const deadline = Date.now() + 8000;
        while (!metadata.isLoaded || !Number.isFinite(metadata.duration) || metadata.duration <= 0) {
          if (controller.signal.aborted || !alive.current || ticket !== generation.current) return;
          if (Date.now() > deadline) throw new Error("decodeError");
          await new Promise(resolve => setTimeout(resolve, 40));
        }
        if (metadata.duration > inputLimit) throw new Error("inputLimit");
      } finally { metadata.remove(); }
      if (controller.signal.aborted || !alive.current || ticket !== generation.current) return;
      const pcm = await loadAssetPCM(uri, controller.signal);
      if (controller.signal.aborted || !alive.current || ticket !== generation.current) return;
      if (!pcm.length || pcm.length > EXTRACTION_RATE * inputLimit) throw new Error("inputLimit");
      const outputLimit = EXTRACTION_RATE * MAX_EXTRACTION_SECONDS;
      latest.current(recorded && pcm.length > outputLimit ? pcm.slice(0, outputLimit) : pcm);
    } catch (cause) {
      if (!controller.signal.aborted && alive.current && ticket === generation.current) {
        setError((cause as Error).message === "inputLimit" ? "inputLimit" : "decodeError");
      }
    } finally {
      if (cleanup) await cleanupInput(uri);
      if (alive.current && ticket === generation.current) setBusy(false);
    }
  }, []);
  const pick = useCallback(async (video = false) => {
    cancel();
    const ticket = generation.current;
    if (video && Platform.OS !== "web") { setError("nativeVideo"); return; }
    setBusy(true);
    let stagedUri: string | undefined;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: video ? "video/*" : "audio/*", copyToCacheDirectory: true, multiple: false,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      stagedUri = asset.uri;
      if (!alive.current || ticket !== generation.current) return;
      validateExtractionInput(asset, Platform.OS);
      await decode(asset.uri, true, ticket);
      stagedUri = undefined;
    } catch (cause) {
      if (alive.current && ticket === generation.current) {
        setError(["nativeVideo", "inputLimit"].includes((cause as Error).message) ? (cause as Error).message : "decodeError");
      }
    } finally {
      if (stagedUri) await cleanupInput(stagedUri);
      if (alive.current && ticket === generation.current) setBusy(false);
    }
  }, [cancel, decode]);
  const stop = useCallback(async () => {
    if (!recording.current) return;
    recording.current = false;
    const ticket = generation.current;
    setRecordingNow(false); setBusy(true);
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    try {
      // Native forDuration may already have finalized the file before JS wakes.
      const nativeFinished = Platform.OS !== "web" && recorderRef.current.isRecording === false
        && Date.now() - recordingBegan.current >= MAX_EXTRACTION_SECONDS * 1000;
      if (!nativeFinished) await recorderRef.current.stop();
      const uri = recorderRef.current.uri;
      await release();
      if (uri && alive.current && ticket === generation.current) await decode(uri, true, ticket, true);
      else if (uri) await cleanupInput(uri);
      else if (!uri && alive.current) setError("recordError");
    } catch {
      if (alive.current && ticket === generation.current) setError("recordError");
    } finally {
      await release().catch(() => {});
      if (alive.current && ticket === generation.current) setBusy(false);
    }
  }, [decode, release]);
  const stopRef = useRef(stop); stopRef.current = stop;
  const record = useCallback(async () => {
    cancel();
    const ticket = generation.current;
    setBusy(true); setSeconds(0);
    try {
      if (!await ensurePermission("mic", t)) { setError("micDenied"); return; }
      if (!alive.current || ticket !== generation.current) return;
      session.current = true;
      await acquireAudioSession("sample-extraction", "recording");
      await recorderRef.current.prepareToRecordAsync();
      if (!alive.current || ticket !== generation.current) { await release(); return; }
      recordingBegan.current = Date.now();
      // Web's implementation uses another JS timer (and can double-stop an
      // already stopped MediaRecorder); use our owned timer there instead.
      recorderRef.current.record(Platform.OS === "web" ? undefined : { forDuration: MAX_EXTRACTION_SECONDS });
      recording.current = true; setRecordingNow(true);
      timer.current = setInterval(() => {
        const elapsed = (Date.now() - recordingBegan.current) / 1000;
        if (alive.current) setSeconds(Math.min(elapsed, MAX_EXTRACTION_SECONDS));
        if (elapsed >= MAX_EXTRACTION_SECONDS) void stopRef.current();
      }, 200);
    } catch { if (alive.current) setError("recordError"); await release().catch(() => {}); }
    finally { if (alive.current && ticket === generation.current) setBusy(false); }
  }, [cancel, release, t]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false; generation.current++; operation.current?.abort();
      const finish = async () => {
        if (recording.current) {
          recording.current = false; await recorderRef.current.stop().catch(() => {});
          if (recorderRef.current.uri) await cleanupInput(recorderRef.current.uri);
        }
        await release().catch(() => {});
      };
      void finish();
    };
  }, [release]);
  return { pick, record, stop, cancel, busy, recording: recordingNow, seconds, error };
}
