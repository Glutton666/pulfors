import { Platform } from "react-native";
import { getWebAudioContext, scheduleWebClickAt } from "./audio-renderer";
import { isNativeCameraAvailable } from "./practice-camera-native";
import {
  TIMELAPSE_OUTPUT_FPS,
  type PracticeCameraFacing,
  type PracticeCameraPlatformSupport,
  type PracticeClickEvent,
} from "./practice-camera-types";

export function detectPracticeCameraSupport(): PracticeCameraPlatformSupport {
  if (Platform.OS !== "web") {
    if (isNativeCameraAvailable()) {
      return { supported: true, engine: "native_expo_camera" };
    }
    return { supported: false, reason: "native_dev_build_required" };
  }
  const hasMediaDevices =
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === "function";
  const hasRecorder = typeof MediaRecorder !== "undefined";
  if (!hasMediaDevices || !hasRecorder) {
    return { supported: false, reason: "browser_unsupported" };
  }
  return { supported: true, engine: "web_mediarecorder" };
}

export function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "video/webm";
  }
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "video/webm";
}

export async function requestWebCameraStream(params: {
  facing: PracticeCameraFacing;
  micEnabled: boolean;
  /** Longest frame side to ask the camera for (16:9). */
  maxWidth?: number;
}): Promise<MediaStream> {
  if (
    Platform.OS !== "web" ||
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    throw new Error("Camera is not supported in this environment.");
  }
  return navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: params.facing === "front" ? "user" : "environment",
      width: { ideal: params.maxWidth ?? 1280 },
      height: { ideal: Math.round(((params.maxWidth ?? 1280) * 9) / 16) },
      frameRate: { ideal: 30 },
    },
    audio: params.micEnabled
      ? {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        }
      : false,
  });
}

export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      /* ignore already-stopped tracks */
    }
  }
}

/**
 * Captures a single JPEG dataURL frame from a live HTMLVideoElement for timelapse.
 * Called only at the user's configured 1–10s interval (never every frame).
 */
export function captureTimelapseFrameFromVideo(
  video: HTMLVideoElement | null,
  maxWidth = 1280,
): string | null {
  if (typeof document === "undefined" || !video || video.readyState < 2) return null;
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 360;
  const scale = vw > maxWidth ? maxWidth / vw : 1;
  const width = Math.max(16, Math.round(vw * scale));
  const height = Math.max(16, Math.round(vh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

function drawOverlayTextOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  text: string,
): void {
  const fontSize = Math.max(14, Math.round(height * 0.036));
  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const padX = Math.round(fontSize * 0.8);
  const padY = Math.round(fontSize * 0.45);
  const metrics = ctx.measureText(text);
  const boxW = Math.min(width - 24, metrics.width + padX * 2);
  const boxH = fontSize + padY * 2;
  const x = 16;
  const y = height - boxH - 16;
  ctx.fillStyle = "rgba(10, 12, 16, 0.72)";
  ctx.fillRect(x, y, boxW, boxH);
  ctx.fillStyle = "#F5F7FA";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + boxH / 2, boxW - padX * 2);
  ctx.restore();
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to decode timelapse frame."));
    img.src = src;
  });
}

/**
 * Encodes captured timelapse frames into a silent 30FPS WebM video.
 * Optionally burns in the user's practice stats overlay text directly onto every frame.
 */
export async function encodeTimelapseToWebM(params: {
  frames: string[];
  overlayText?: string;
  includeOverlay: boolean;
  width?: number;
  height?: number;
}): Promise<Blob> {
  if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
    throw new Error("WebM encoding is unavailable.");
  }
  if (params.frames.length === 0) {
    throw new Error("No timelapse frames were captured.");
  }
  const firstImg = await loadImageElement(params.frames[0]);
  const width = params.width ?? (firstImg.naturalWidth || 1280);
  const height = params.height ?? (firstImg.naturalHeight || 720);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const stream = canvas.captureStream(TIMELAPSE_OUTPUT_FPS);
  const mimeType = pickSupportedVideoMimeType();
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 3_500_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error("Timelapse encoding failed."));
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });

  recorder.start();
  const frameIntervalMs = 1000 / TIMELAPSE_OUTPUT_FPS;
  for (let i = 0; i < params.frames.length; i += 1) {
    const img = i === 0 ? firstImg : await loadImageElement(params.frames[i]);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    if (params.includeOverlay && params.overlayText) {
      drawOverlayTextOnCanvas(ctx, width, height, params.overlayText);
    }
    await new Promise((r) => setTimeout(r, frameIntervalMs));
  }
  recorder.stop();
  const blob = await stopped;
  stopMediaStream(stream);
  return blob;
}

/**
 * Schedules historical click sounds onto a Web Audio destination for replay
 * preview or export when earphone click overlay is enabled.
 */
export function scheduleHistoricalClickPreview(params: {
  audioContext: AudioContext;
  destination: AudioNode;
  events: Array<PracticeClickEvent & { relativeMs: number }>;
  startTimeSec: number;
}): () => void {
  const nodes: OscillatorNode[] = [];
  for (const ev of params.events) {
    const when = params.startTimeSec + ev.relativeMs / 1000;
    if (when < params.audioContext.currentTime - 0.02) continue;
    const osc = params.audioContext.createOscillator();
    const gain = params.audioContext.createGain();
    osc.type = "triangle";
    osc.frequency.value =
      ev.beatType === "strong"
        ? 1320
        : ev.beatType === "accent"
          ? 1040
          : ev.beatType === "mute"
            ? 0
            : 780;
    if (ev.beatType === "mute") continue;
    gain.gain.setValueAtTime(0.0001, Math.max(params.audioContext.currentTime, when));
    gain.gain.linearRampToValueAtTime(0.32, Math.max(params.audioContext.currentTime, when) + 0.004);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      Math.max(params.audioContext.currentTime, when) + 0.045,
    );
    osc.connect(gain);
    gain.connect(params.destination);
    osc.start(Math.max(params.audioContext.currentTime, when));
    osc.stop(Math.max(params.audioContext.currentTime, when) + 0.05);
    nodes.push(osc);
  }
  return () => {
    for (const osc of nodes) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        /* ignore already stopped */
      }
    }
  };
}

/**
 * Schedules one Note-mode count-in click on the metronome's own Web Audio
 * context, at a performance.now() time, so count-in clicks and the queue's
 * first beat share one clock and one output path. Uses the metronome's loaded
 * click sounds when available, otherwise a short synthesized click.
 * Returns a cancel function, or null when nothing could be scheduled.
 */
export function schedulePracticeCameraCountInClick(
  isAccent: boolean,
  volume: number,
  atPerformanceTime: number,
): (() => void) | null {
  if (Platform.OS !== "web" || typeof performance === "undefined") return null;
  const ctx = getWebAudioContext();
  if (!ctx) return null;
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  const when = ctx.currentTime + Math.max(0, atPerformanceTime - performance.now()) / 1000;
  const clampedVol = Math.max(0.05, Math.min(1, Number.isFinite(volume) ? volume : 1));
  const sample = scheduleWebClickAt(isAccent ? "strong" : "low", "both", clampedVol, when);
  if (sample) return sample.cancel;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isAccent ? 1280 : 880, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime((isAccent ? 0.36 : 0.24) * clampedVol, when + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(when);
    osc.stop(when + 0.045);
    return () => {
      try { osc.stop(); } catch { /* already stopped */ }
      try { osc.disconnect(); gain.disconnect(); } catch { /* already disconnected */ }
    };
  } catch {
    return null;
  }
}

/**
 * Re-encodes a decodable video Blob strictly over `[trimStartSec, trimEndSec]`
 * into a standalone 0-based clip on Web so saved replay files contain ONLY the
 * selected interval with monotonic timestamps. Falls back to `blob` if headless
 * or if the range is already aligned to 0.
 */
export async function trimVideoBlobToRange(params: {
  blob: Blob;
  trimStartSec: number;
  trimEndSec: number;
  mimeType?: string;
}): Promise<Blob> {
  const { blob, trimStartSec, trimEndSec } = params;
  if (
    Platform.OS !== "web" ||
    typeof document === "undefined" ||
    typeof MediaRecorder === "undefined" ||
    typeof URL === "undefined" ||
    trimStartSec <= 0.05 ||
    trimEndSec <= trimStartSec
  ) {
    return blob;
  }
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Failed to load replay video for trimming"));
    });
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 360;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return blob;
    const mimeType = params.mimeType || pickSupportedVideoMimeType();
    const outStream = canvas.captureStream(30);
    const recorder = new MediaRecorder(outStream, {
      mimeType,
      videoBitsPerSecond: 4_000_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    const done = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });
    video.currentTime = trimStartSec;
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
    });
    recorder.start(250);
    await video.play();
    await new Promise<void>((resolve) => {
      let rafId = 0;
      const step = () => {
        ctx.drawImage(video, 0, 0, width, height);
        if (video.paused || video.ended || video.currentTime >= trimEndSec) {
          cancelAnimationFrame(rafId);
          resolve();
          return;
        }
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    });
    video.pause();
    if (recorder.state !== "inactive") recorder.stop();
    const trimmed = await done;
    return trimmed.size > 0 ? trimmed : blob;
  } catch {
    return blob;
  } finally {
    try {
      video.pause();
      video.src = "";
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }
}

/**
 * Saves a recorded Blob to the user's device on Web via download link.
 * Preserves the Blob in memory if the operation throws so the user can retry.
 */
export async function saveVideoBlobToDevice(
  blob: Blob,
  filename: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (Platform.OS !== "web" || typeof document === "undefined" || typeof URL === "undefined") {
    return {
      ok: false,
      error: "Gallery export on iOS/Android requires a native development build.",
    };
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }, 5000);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}
