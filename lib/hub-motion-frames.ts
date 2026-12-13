import { Platform } from "react-native";
import {
  HUB_MOTION_DEFAULT_FPS,
  HUB_MOTION_FRAME_SIZE,
  HUB_MOTION_MAX_DURATION_MS,
  isUnsupportedStreamingVideoUrl,
  type HubMotionFrame,
} from "@/lib/hub-motion";

export interface ExtractedHubMotionMedia {
  readonly frames: HubMotionFrame[];
  readonly durationMs: number;
  readonly fps: number;
  readonly sourceKind: "gif" | "video" | "url";
}

export interface ExtractHubMotionOptions {
  readonly uri: string;
  readonly sourceKind: "gif" | "video" | "url";
  readonly fps?: number;
  readonly maxDurationMs?: number;
  readonly size?: number;
  readonly onProgress?: (fraction: number) => void;
}

function drawCoverToCanvas(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  size: number,
): void {
  ctx.clearRect(0, 0, size, size);
  const scale = Math.max(size / Math.max(1, srcW), size / Math.max(1, srcH));
  const dw = srcW * scale;
  const dh = srcH * scale;
  const dx = (size - dw) / 2;
  const dy = (size - dh) / 2;
  ctx.drawImage(source, dx, dy, dw, dh);
}

async function extractGifFramesWeb(
  uri: string,
  maxDurationMs: number,
  size: number,
  onProgress?: (fraction: number) => void,
): Promise<ExtractedHubMotionMedia> {
  const ImageDecoderCtor = (globalThis as any).ImageDecoder;
  if (typeof ImageDecoderCtor !== "function") {
    // Fallback: treat as single-frame image if browser lacks ImageDecoder
    return {
      frames: [{ timeMs: 0, uri }],
      durationMs: 1000,
      fps: 1,
      sourceKind: "gif",
    };
  }

  const res = await fetch(uri);
  if (!res.ok) throw new Error("Failed to load GIF file.");
  const buf = await res.arrayBuffer();
  const decoder = new ImageDecoderCtor({ data: buf, type: "image/gif" });
  await decoder.tracks.ready;
  const track = decoder.tracks.selectedTrack;
  const totalFrames = Math.max(1, track?.frameCount ?? 1);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const frames: HubMotionFrame[] = [];
  let cursorMs = 0;
  const maxFrames = 360;
  const step = Math.max(1, Math.ceil(totalFrames / maxFrames));

  for (let i = 0; i < totalFrames && cursorMs <= maxDurationMs; i += step) {
    const decoded = await decoder.decode({ frameIndex: i });
    const vf = decoded.image;
    const w = vf.displayWidth || vf.codedWidth || size;
    const h = vf.displayHeight || vf.codedHeight || size;
    drawCoverToCanvas(ctx, vf, w, h, size);
    const frameDurMs = Math.max(20, Math.round((vf.duration ?? 80_000) / 1000)) * step;
    vf.close();
    frames.push({ timeMs: cursorMs, uri: canvas.toDataURL("image/jpeg", 0.72) });
    cursorMs += frameDurMs;
    onProgress?.(Math.min(1, (i + 1) / totalFrames));
  }
  decoder.close();

  const durationMs = Math.max(100, Math.min(maxDurationMs, cursorMs));
  const fps = Math.max(1, Math.round((frames.length / durationMs) * 1000));
  return { frames, durationMs, fps, sourceKind: "gif" };
}

async function extractVideoFramesWeb(
  uri: string,
  sourceKind: "video" | "url",
  fps: number,
  maxDurationMs: number,
  size: number,
  onProgress?: (fraction: number) => void,
): Promise<ExtractedHubMotionMedia> {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = uri;

  await new Promise<void>((resolve, reject) => {
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(
        new Error(
          sourceKind === "url"
            ? "Could not load video URL (CORS or invalid direct video link)."
            : "Could not decode selected video.",
        ),
      );
    };
    const cleanup = () => {
      video.removeEventListener("loadeddata", onLoaded);
      video.removeEventListener("error", onErr);
    };
    video.addEventListener("loadeddata", onLoaded);
    video.addEventListener("error", onErr);
    video.load();
  });

  const rawDurationMs = Number.isFinite(video.duration) && video.duration > 0
    ? Math.round(video.duration * 1000)
    : 5000;
  const durationMs = Math.min(maxDurationMs, Math.max(200, rawDurationMs));
  const stepMs = Math.max(40, Math.round(1000 / Math.max(1, fps)));
  const totalSteps = Math.max(1, Math.min(360, Math.ceil(durationMs / stepMs)));

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const frames: HubMotionFrame[] = [];
  for (let i = 0; i < totalSteps; i++) {
    const timeMs = Math.min(durationMs - 10, i * stepMs);
    await new Promise<void>((resolve) => {
      const done = () => {
        video.removeEventListener("seeked", done);
        resolve();
      };
      video.addEventListener("seeked", done, { once: true });
      video.currentTime = timeMs / 1000;
    });
    try {
      drawCoverToCanvas(ctx, video, video.videoWidth || size, video.videoHeight || size, size);
      frames.push({ timeMs, uri: canvas.toDataURL("image/jpeg", 0.72) });
    } catch {
      throw new Error("CORS policy blocked frame extraction from this video URL.");
    }
    onProgress?.(Math.min(1, (i + 1) / totalSteps));
  }

  video.src = "";
  return { frames, durationMs, fps, sourceKind };
}

async function extractNativeMediaFrames(
  options: ExtractHubMotionOptions,
): Promise<ExtractedHubMotionMedia> {
  const { uri, sourceKind, fps = 8, maxDurationMs = 15_000, onProgress } = options;
  if (sourceKind === "gif") {
    return {
      frames: [{ timeMs: 0, uri }],
      durationMs: 2000,
      fps: 1,
      sourceKind: "gif",
    };
  }

  // Use expo-video's thumbnail generator on native builds when available
  try {
    const expoVideo = require("expo-video") as typeof import("expo-video");
    const player = expoVideo.createVideoPlayer(uri);
    player.muted = true;
    await new Promise<void>((resolve) => setTimeout(resolve, 350));
    const rawDurationMs = Number.isFinite(player.duration) && player.duration > 0
      ? Math.round(player.duration * 1000)
      : 4000;
    const durationMs = Math.min(maxDurationMs, Math.max(500, rawDurationMs));
    const stepMs = Math.max(80, Math.round(1000 / Math.max(1, fps)));
    const timesSec: number[] = [];
    for (let t = 0; t < durationMs && timesSec.length < 120; t += stepMs) {
      timesSec.push(t / 1000);
    }
    const thumbs = await (player as any).generateThumbnailsAsync?.(timesSec);
    player.release();
    if (Array.isArray(thumbs) && thumbs.length > 0) {
      const frames: HubMotionFrame[] = thumbs
        .map((th: any, idx: number) => ({
          timeMs: Math.round((timesSec[idx] ?? 0) * 1000),
          uri: typeof th?.uri === "string" ? th.uri : "",
        }))
        .filter((f: HubMotionFrame) => f.uri.length > 0);
      onProgress?.(1);
      if (frames.length > 0) {
        return { frames, durationMs, fps, sourceKind };
      }
    }
  } catch {
    // Fall through with clear error
  }
  throw new Error("Could not extract frames from this video on this device.");
}

export async function extractHubMotionFrames(
  options: ExtractHubMotionOptions,
): Promise<ExtractedHubMotionMedia> {
  const uri = options.uri.trim();
  if (!uri) throw new Error("Empty media URI.");
  if (options.sourceKind === "url" && isUnsupportedStreamingVideoUrl(uri)) {
    throw new Error("Streaming platform links (YouTube/Vimeo/TikTok) cannot be converted into beat-synced frames. Use a direct .mp4/.webm URL, local video, or GIF.");
  }

  const fps = options.fps ?? HUB_MOTION_DEFAULT_FPS;
  const maxDurationMs = options.maxDurationMs ?? HUB_MOTION_MAX_DURATION_MS;
  const size = options.size ?? HUB_MOTION_FRAME_SIZE;

  if (Platform.OS === "web") {
    const looksLikeGif =
      options.sourceKind === "gif" ||
      uri.toLowerCase().includes(".gif") ||
      uri.startsWith("data:image/gif");
    if (looksLikeGif) {
      return extractGifFramesWeb(uri, maxDurationMs, size, options.onProgress);
    }
    return extractVideoFramesWeb(
      uri,
      options.sourceKind === "url" ? "url" : "video",
      fps,
      maxDurationMs,
      size,
      options.onProgress,
    );
  }

  return extractNativeMediaFrames(options);
}
