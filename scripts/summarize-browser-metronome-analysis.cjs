#!/usr/bin/env node
/* Reproducible event/onset refinement for analyzer-generated 5 ms envelopes. */
const fs = require("node:fs");
const path = require("node:path");
const rawWav = process.argv[2] || "attached_assets/WAAV0002_1796498852567.WAV";
const filteredWav = process.argv[3] || "/tmp/browser-metronome-bandpass.wav";
const out = process.argv[4] || "generated-artifacts/browser-metronome-analysis";
const dt = 0.005, sampleRate = 48000, channelBytes = 4;

function readCsv(name) {
  return fs.readFileSync(name, "utf8").trimEnd().split("\n").slice(1).map(line => {
    const c = line.split(",");
    return { t: +c[0], rms: +c[1], diff: +c[4], peak: Math.max(+c[7], +c[8]) };
  });
}
function eventsFor(points, threshold, refractory = 0.4) {
  const result = [];
  for (let i = 1; i + 1 < points.length; i++) {
    if (points[i].diff < threshold || points[i].diff <= points[i - 1].diff || points[i].diff < points[i + 1].diff) continue;
    const event = { frame: i, peak: points[i].diff };
    if (!result.length || points[i].t - points[result.at(-1).frame].t > refractory) result.push(event);
    else if (event.peak > result.at(-1).peak) result[result.length - 1] = event;
  }
  return result;
}
function dataOffset(file) {
  const fd = fs.openSync(file, "r"), size = fs.fstatSync(fd).size;
  let pos = 12, answer = -1;
  while (pos + 8 <= size) {
    const h = Buffer.alloc(8); fs.readSync(fd, h, 0, 8, pos);
    const n = h.readUInt32LE(4);
    if (h.toString("ascii", 0, 4) === "data") { answer = pos + 8; break; }
    pos += 8 + n + (n & 1);
  }
  fs.closeSync(fd);
  if (answer < 0) throw new Error(`No data chunk in ${file}`);
  return answer;
}
function windowRms(buffer, localSample, count) {
  let sum = 0;
  for (let s = 0; s < count; s++) {
    const p = (localSample + s) * channelBytes;
    const l = buffer.readInt16LE(p) / 32768, r = buffer.readInt16LE(p + 2) / 32768;
    sum += (l * l + r * r) / 2;
  }
  return Math.sqrt(sum / count);
}
function refine(fd, offset, candidateSeconds) {
  const samplesPerWindow = 24, stride = 6; // 0.5 ms windows, 0.125 ms time steps.
  const from = Math.max(0, Math.floor((candidateSeconds - 0.15) * sampleRate));
  const to = Math.ceil((candidateSeconds + 0.035) * sampleRate);
  const buf = Buffer.alloc((to - from) * channelBytes);
  fs.readSync(fd, buf, 0, buf.length, offset + from * channelBytes);
  const values = [];
  for (let s = 0; s + samplesPerWindow <= to - from; s += stride) {
    values.push({ sample: from + s, rms: windowRms(buf, s, samplesPerWindow) });
  }
  const baseline = values.filter(v => v.sample / sampleRate >= candidateSeconds - 0.14 &&
    v.sample / sampleRate < candidateSeconds - 0.045).map(v => v.rms).sort((a, b) => a - b);
  const base = baseline[Math.floor(baseline.length / 2)] || 0;
  const peak = Math.max(...values.filter(v => v.sample / sampleRate >= candidateSeconds - 0.01 &&
    v.sample / sampleRate <= candidateSeconds + 0.008).map(v => v.rms));
  const threshold = Math.max(base * 6, peak * 0.05);
  const start = values.find(v => v.sample / sampleRate >= candidateSeconds - 0.05 &&
    v.sample / sampleRate <= candidateSeconds + 0.008 && v.rms >= threshold);
  return { onset: start ? (start.sample + samplesPerWindow / 2) / sampleRate : candidateSeconds,
    peakWindowRms: peak, noiseWindowRms: base, crossingThreshold: threshold };
}
function quantile(a, q) { const sorted = [...a].sort((x, y) => x - y); return sorted[Math.floor((sorted.length - 1) * q)]; }
function stats(a) {
  const mean = a.reduce((s, n) => s + n, 0) / a.length;
  const median = quantile(a, 0.5);
  const variance = a.reduce((s, n) => s + (n - mean) ** 2, 0) / a.length;
  return { count: a.length, meanMs: mean * 1000, medianMs: quantile(a, 0.5) * 1000,
    standardDeviationMs: Math.sqrt(variance) * 1000, minimumMs: Math.min(...a) * 1000,
    maximumMs: Math.max(...a) * 1000,
    absDeviationFromMedianP95Ms: quantile(a.map(x => Math.abs(x - median)), 0.95) * 1000,
    absDeviationFromMedianP99Ms: quantile(a.map(x => Math.abs(x - median)), 0.99) * 1000,
    absDeviationFrom1000MsP95Ms: quantile(a.map(x => Math.abs(x - 1)), 0.95) * 1000,
    absDeviationFrom1000MsP99Ms: quantile(a.map(x => Math.abs(x - 1)), 0.99) * 1000 };
}
function linearFit(times) {
  const n = times.length, xMean = (n - 1) / 2, yMean = times.reduce((a, b) => a + b, 0) / n;
  let numerator = 0, denominator = 0;
  times.forEach((t, i) => { numerator += (i - xMean) * (t - yMean); denominator += (i - xMean) ** 2; });
  const slope = numerator / denominator, intercept = yMean - slope * xMean;
  return { slope, intercept, residuals: times.map((t, i) => t - (intercept + slope * i)) };
}
function stamp(seconds) {
  const total = Math.round(seconds * 1000);
  const h = Math.floor(total / 3600000), m = Math.floor(total / 60000) % 60, s = Math.floor(total / 1000) % 60, ms = total % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

const raw = readCsv(path.join(out, "envelope-5ms.csv"));
const filtered = readCsv(path.join(out, "filtered", "envelope-5ms.csv"));
const thresholds = [0.003, 0.005, 0.01, 0.02, 0.03];
const sensitivity = thresholds.map(threshold => ({ threshold, candidateCount: eventsFor(filtered, threshold).length }));
const candidates = eventsFor(filtered, 0.005);
const rawFd = fs.openSync(rawWav, "r"), filteredFd = fs.openSync(filteredWav, "r");
const rawOffset = dataOffset(rawWav), filteredOffset = dataOffset(filteredWav);
const detections = candidates.map((candidate, id) => {
  const t = candidate.frame * dt;
  const r = refine(rawFd, rawOffset, t), f = refine(filteredFd, filteredOffset, t);
  return { id: id + 1, filteredFramePeakSeconds: t, onsetSeconds: f.onset, rawOnsetSeconds: r.onset,
    filterMinusRawMs: (f.onset - r.onset) * 1000, filteredDiffPeak: candidate.peak,
    filteredPeakWindowRms: f.peakWindowRms, filteredNoiseWindowRms: f.noiseWindowRms,
    onsetCrossingThreshold: f.crossingThreshold };
});
fs.closeSync(rawFd); fs.closeSync(filteredFd);
const main = detections.filter(d => d.onsetSeconds >= 6 && d.onsetSeconds <= 1753);
const times = main.map(d => d.onsetSeconds), intervals = times.slice(1).map((t, i) => t - times[i]);
const fit = linearFit(times);
const residual = fit.residuals.slice(1).map((v, i) => v - fit.residuals[i]);
const fixed60 = times.map((t, i) => t - (times[0] + i));
const filterOffsets = main.map(x => x.filterMinusRawMs);
const report = {
  detector: { filteredThreshold: 0.005, framePeakResolutionMs: 5, minimumPeakSeparationMs: 400,
    onset: "first 0.5 ms two-channel RMS window crossing max(6x preceding local median, 5% of local peak); window stride 0.125 ms; timestamp at window center" },
  thresholdSensitivity: sensitivity,
  detectedTransientCountAllRecording: detections.length,
  startupAndShutdownCandidateTimes: detections.filter(x => x.onsetSeconds < 6 || x.onsetSeconds > 1753).map(x => ({
    t: x.onsetSeconds, stamp: stamp(x.onsetSeconds), peak: x.filteredDiffPeak })),
  mainTrain: { count: main.length, firstSeconds: times[0], first: stamp(times[0]),
    lastSeconds: times.at(-1), last: stamp(times.at(-1)), intervals: stats(intervals),
    effectiveBpmFromLinearFit: 60 / fit.slope, linearFitIntervalMs: fit.slope * 1000,
    maximumFixed60CumulativeOffsetMs: Math.max(...fixed60.map(Math.abs)) * 1000,
    lastFixed60CumulativeOffsetMs: fixed60.at(-1) * 1000,
    detrendedResidualIntervalRmsMs: Math.sqrt(residual.reduce((s, x) => s + x * x, 0) / residual.length) * 1000,
    detrendedResidualIntervalAbsP95Ms: quantile(residual.map(Math.abs), 0.95) * 1000,
    detrendedResidualIntervalAbsP99Ms: quantile(residual.map(Math.abs), 0.99) * 1000,
    detrendedResidualIntervalMaxAbsMs: Math.max(...residual.map(Math.abs)) * 1000,
    filterVersusRawOnsetOffsetMs: { median: quantile(filterOffsets, 0.5), p05: quantile(filterOffsets, 0.05), p95: quantile(filterOffsets, 0.95) } },
};
const clicks = ["id,filtered_frame_peak_s,filtered_onset_s,raw_onset_s,filter_minus_raw_ms,filtered_diff_peak,filtered_peak_window_rms,preceding_noise_rms,threshold"]
  .concat(detections.map(d => [d.id,d.filteredFramePeakSeconds.toFixed(5),d.onsetSeconds.toFixed(6),d.rawOnsetSeconds.toFixed(6),
    d.filterMinusRawMs.toFixed(3),d.filteredDiffPeak.toPrecision(8),d.filteredPeakWindowRms.toPrecision(8),
    d.filteredNoiseWindowRms.toPrecision(8),d.onsetCrossingThreshold.toPrecision(8)].join(",")));
const intervalCsv = ["interval_index,start_click,end_click,start_time,end_time,interval_ms,interval_minus_1000ms,grid_offset_ms,linear_detrended_interval_ms"];
intervals.forEach((iv, i) => intervalCsv.push([
  i + 1, main[i].id, main[i + 1].id, stamp(times[i]), stamp(times[i + 1]), (iv * 1000).toFixed(3),
  ((iv - 1) * 1000).toFixed(3), (fixed60[i + 1] * 1000).toFixed(3), ((residual[i] ?? 0) * 1000).toFixed(3),
].join(",")));
fs.writeFileSync(path.join(out, "click-detections.csv"), clicks.join("\n") + "\n");
fs.writeFileSync(path.join(out, "intervals.csv"), intervalCsv.join("\n") + "\n");
fs.writeFileSync(path.join(out, "timing-summary.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
