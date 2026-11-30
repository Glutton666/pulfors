import { MAX_EXTRACTION_BYTES } from "./sample-extraction-pure";

/** Native video decoding is deliberately disabled until tested on both devices. */
export function validateExtractionInput(
  asset: { size?: number; mimeType?: string; name?: string },
  platform: string,
) {
  if (!Number.isFinite(asset.size) || asset.size! <= 0 || asset.size! > MAX_EXTRACTION_BYTES) {
    throw new Error("inputLimit");
  }
  const video = asset.mimeType?.startsWith("video/") || /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(asset.name ?? "");
  if (video && platform !== "web") throw new Error("nativeVideo");
}
