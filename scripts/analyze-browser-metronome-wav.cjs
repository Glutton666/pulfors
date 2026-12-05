#!/usr/bin/env node
/* Dependency-free, streaming PCM WAV envelope and transient analysis.
 * The source is read-only. This intentionally does not claim absolute browser
 * output latency: it measures acoustic-onset timing in the supplied recording.
 */
const fs = require("node:fs");
const path = require("node:path");

const INPUT = process.argv[2] || "attached_assets/WAAV0002_1796498852567.WAV";
const OUT = process.argv[3] || "generated-artifacts/browser-metronome-analysis";
const FRAME_SAMPLES = 240; // 5 ms at 48 kHz
const EXPECTED_RATE = 48_000;
const EXPECTED_CHANNELS = 2;
const header = Buffer.alloc(12);
const fd = fs.openSync(INPUT, "r");
const sourceSize = fs.fstatSync(fd).size;
fs.readSync(fd, header, 0, 12, 0);
if (header.toString("ascii", 0, 4) !== "RIFF" || header.toString("ascii", 8, 12) !== "WAVE") throw new Error("Expected RIFF/WAVE");
let offset = 12, fmt, dataOffset, dataBytes;
while (offset + 8 <= sourceSize) {
  const chunk = Buffer.alloc(8);
  fs.readSync(fd, chunk, 0, 8, offset);
  const id = chunk.toString("ascii", 0, 4), size = chunk.readUInt32LE(4);
  if (id === "fmt ") {
    const f = Buffer.alloc(Math.min(size, 64)); fs.readSync(fd, f, 0, f.length, offset + 8);
    fmt = { format: f.readUInt16LE(0), channels: f.readUInt16LE(2), sampleRate: f.readUInt32LE(4),
      byteRate: f.readUInt32LE(8), blockAlign: f.readUInt16LE(12), bits: f.readUInt16LE(14) };
  }
  if (id === "data") { dataOffset = offset + 8; dataBytes = size; break; }
  offset += 8 + size + (size & 1);
}
if (!fmt || dataOffset === undefined || fmt.format !== 1 || fmt.bits !== 16 ||
    fmt.channels !== EXPECTED_CHANNELS || fmt.sampleRate !== EXPECTED_RATE) throw new Error(`Unexpected PCM format: ${JSON.stringify(fmt)}`);
if (dataBytes % fmt.blockAlign || dataOffset + dataBytes > sourceSize) throw new Error("Truncated or misaligned PCM data");
const frames = Math.floor(dataBytes / fmt.blockAlign);
const duration = frames / fmt.sampleRate;
const rmsL = new Float32Array(Math.ceil(frames / FRAME_SAMPLES));
const rmsR = new Float32Array(rmsL.length), diffL = new Float32Array(rmsL.length);
const diffR = new Float32Array(rmsL.length), peakL = new Float32Array(rmsL.length), peakR = new Float32Array(rmsL.length);
let globalSquaresL = 0, globalSquaresR = 0, globalPeakL = 0, globalPeakR = 0;
let clippedL = 0, clippedR = 0, previousL = 0, previousR = 0;
let at = 0;
let activeFrame = -1, count = 0, sqL = 0, sqR = 0, dsqL = 0, dsqR = 0, maxL = 0, maxR = 0;
const requestedReadBytes = Number(process.env.ANALYSIS_READ_BYTES || 4 * 1024 * 1024);
if (!Number.isInteger(requestedReadBytes) || requestedReadBytes < 4 || requestedReadBytes % 4) throw new Error("ANALYSIS_READ_BYTES must be a positive multiple of 4");
const readBytes = Math.min(requestedReadBytes, Math.max(4, Math.floor(dataBytes / 4) * 4));
const buffer = Buffer.alloc(readBytes);
while (at < dataBytes) {
  const n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, dataBytes - at), dataOffset + at);
  if (!n) break;
  const usable = n - (n % fmt.blockAlign);
  for (let p = 0; p < usable; p += 4) {
    const l = buffer.readInt16LE(p) / 32768, r = buffer.readInt16LE(p + 2) / 32768;
    const dL = l - previousL, dR = r - previousR;
    previousL = l; previousR = r;
    const fi = Math.floor((at + p) / (fmt.blockAlign * FRAME_SAMPLES));
    // Partial sums are kept in temporary per-frame accumulators below.
    if (fi !== activeFrame) {
      if (activeFrame >= 0) finishFrame(activeFrame, count, sqL, sqR, dsqL, dsqR, maxL, maxR);
      activeFrame = fi; count = 0; sqL = sqR = dsqL = dsqR = maxL = maxR = 0;
    }
    count++; sqL += l * l; sqR += r * r; dsqL += dL * dL; dsqR += dR * dR;
    maxL = Math.max(maxL, Math.abs(l)); maxR = Math.max(maxR, Math.abs(r));
    globalSquaresL += l * l; globalSquaresR += r * r;
    globalPeakL = Math.max(globalPeakL, Math.abs(l)); globalPeakR = Math.max(globalPeakR, Math.abs(r));
    if (Math.abs(l) >= 0.99997) clippedL++;
    if (Math.abs(r) >= 0.99997) clippedR++;
  }
  at += usable;
}
if (activeFrame >= 0 && count) finishFrame(activeFrame, count, sqL, sqR, dsqL, dsqR, maxL, maxR);
if (at !== dataBytes) throw new Error("Could not read the entire data chunk");
fs.closeSync(fd);

function finishFrame(i, n, a, b, c, d, e, f) {
  rmsL[i] = Math.sqrt(a / n); rmsR[i] = Math.sqrt(b / n);
  diffL[i] = Math.sqrt(c / n); diffR[i] = Math.sqrt(d / n);
  peakL[i] = e; peakR[i] = f;
}
fs.mkdirSync(OUT, { recursive: true });
const nFrames = rmsL.length;
function quantiles(array, qs) {
  const sorted = Array.from(array).sort((a, b) => a - b);
  return Object.fromEntries(qs.map(q => [String(q), sorted[Math.floor((sorted.length - 1) * q)]]));
}
const combinedDiff = new Float32Array(nFrames);
const combinedRms = new Float32Array(nFrames);
for (let i = 0; i < nFrames; i++) {
  combinedDiff[i] = Math.hypot(diffL[i], diffR[i]) / Math.SQRT2;
  combinedRms[i] = Math.hypot(rmsL[i], rmsR[i]) / Math.SQRT2;
}
const diffQuantiles = quantiles(combinedDiff, [0.5, 0.9, 0.95, 0.99, 0.999, 0.9999]);
const rmsQuantiles = quantiles(combinedRms, [0.5, 0.9, 0.95, 0.99, 0.999, 0.9999]);
const rows = ["time_s,stereo_rms,left_rms,right_rms,stereo_first_difference_rms,left_difference_rms,right_difference_rms,left_peak,right_peak"];
for (let i = 0; i < nFrames; i++) rows.push([
  (i * FRAME_SAMPLES / fmt.sampleRate).toFixed(5), combinedRms[i].toPrecision(8),
  rmsL[i].toPrecision(8), rmsR[i].toPrecision(8), combinedDiff[i].toPrecision(8),
  diffL[i].toPrecision(8), diffR[i].toPrecision(8), peakL[i].toPrecision(8), peakR[i].toPrecision(8),
].join(","));
fs.writeFileSync(path.join(OUT, "envelope-5ms.csv"), rows.join("\n") + "\n");
const summary = {
  input: path.basename(INPUT), sourceBytes: sourceSize, dataOffset, dataBytes, frames, durationSeconds: duration,
  format: fmt, frameResolutionMs: FRAME_SAMPLES / fmt.sampleRate * 1000,
  global: {
    rms: [Math.sqrt(globalSquaresL / frames), Math.sqrt(globalSquaresR / frames)],
    peak: [globalPeakL, globalPeakR], clippedSamples: [clippedL, clippedR],
    rmsQuantiles, firstDifferenceRmsQuantiles: diffQuantiles,
  },
  algorithm: { frameSamples: FRAME_SAMPLES, frameMs: 5, firstDifference: "unfiltered adjacent-sample difference; diagnostic only, not a filtered onset timestamp" },
};
fs.writeFileSync(path.join(OUT, "signal-summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
