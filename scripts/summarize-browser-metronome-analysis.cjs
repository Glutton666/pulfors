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
function windowRms(buffer, localSample, count, channel = "stereo") {
  let sum = 0;
  for (let s = 0; s < count; s++) {
    const p = (localSample + s) * channelBytes;
    const l = buffer.readInt16LE(p) / 32768, r = buffer.readInt16LE(p + 2) / 32768;
    sum += channel === "left" ? l * l : channel === "right" ? r * r : (l * l + r * r) / 2;
  }
  return Math.sqrt(sum / count);
}
function refine(fd, offset, candidateSeconds, fraction = 0.05, channel = "stereo") {
  const samplesPerWindow = 24, stride = 6; // 0.5 ms windows, 0.125 ms time steps.
  const candidateSample = Math.round(candidateSeconds * sampleRate);
  const from = Math.max(0, candidateSample - Math.round(0.15 * sampleRate));
  const to = candidateSample + Math.round(0.035 * sampleRate);
  const buf = Buffer.alloc((to - from) * channelBytes);
  fs.readSync(fd, buf, 0, buf.length, offset + from * channelBytes);
  const values = [];
  for (let s = 0; s + samplesPerWindow <= to - from; s += stride) {
    values.push({ sample: from + s, rms: windowRms(buf, s, samplesPerWindow, channel) });
  }
  const baseline = values.filter(v => v.sample / sampleRate >= candidateSeconds - 0.14 &&
    v.sample / sampleRate < candidateSeconds - 0.045).map(v => v.rms).sort((a, b) => a - b);
  const base = baseline[Math.floor(baseline.length / 2)] || 0;
  let anchor = -1;
  values.forEach((v, i) => {
    if (v.sample / sampleRate >= candidateSeconds - 0.01 && v.sample / sampleRate <= candidateSeconds + 0.008 &&
      (anchor < 0 || v.rms > values[anchor].rms)) anchor = i;
  });
  if (anchor < 0) throw new Error("Cannot anchor click peak");
  const peak = values[anchor].rms;
  const highThreshold = Math.max(base * 6, peak * 0.20);
  let highStart = anchor;
  // Follow the connected strong attack backwards. Isolated earlier noises are
  // not the onset of the main click just because they cross a low threshold.
  while (highStart > 0 && values[highStart - 1].rms >= highThreshold) highStart--;
  const threshold = Math.max(base * 6, peak * fraction);
  const earliest = Math.max(0, highStart - Math.round(0.001 * sampleRate / stride));
  let start = highStart;
  for (let i = earliest; i <= highStart; i++) if (values[i].rms >= threshold) { start = i; break; }
  return { onset: (values[start].sample + samplesPerWindow / 2) / sampleRate,
    peakWindowRms: peak, noiseWindowRms: base, crossingThreshold: threshold,
    snrDb: 20 * Math.log10(peak / Math.max(base, 1 / 32768)) };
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

module.exports = { dataOffset, refine, stats, linearFit, eventsFor, readCsv };
if (require.main === module) {
const raw = readCsv(path.join(out, "envelope-5ms.csv"));
const filtered = readCsv(path.join(out, "filtered", "envelope-5ms.csv"));
const thresholds = [0.003, 0.005, 0.01, 0.02, 0.03];
const sensitivity = thresholds.map(threshold => ({ threshold, candidateCount: eventsFor(filtered, threshold).length }));
const candidates = eventsFor(filtered, 0.005);
const closeCandidates = eventsFor(filtered, 0.005, 0.04);
const rawFd = fs.openSync(rawWav, "r"), filteredFd = fs.openSync(filteredWav, "r");
const rawOffset = dataOffset(rawWav), filteredOffset = dataOffset(filteredWav);
const detections = candidates.map((candidate, id) => {
  const t = candidate.frame * dt;
  const r = refine(rawFd, rawOffset, t), f = refine(filteredFd, filteredOffset, t);
  const f03 = refine(filteredFd, filteredOffset, t, 0.03), f10 = refine(filteredFd, filteredOffset, t, 0.10);
  const left = refine(rawFd, rawOffset, t, 0.05, "left"), right = refine(rawFd, rawOffset, t, 0.05, "right");
  return { id: id + 1, filteredFramePeakSeconds: t, onsetSeconds: f.onset, rawOnsetSeconds: r.onset,
    filteredOnsetSeconds: f.onset, filtered03OnsetSeconds: f03.onset, filtered10OnsetSeconds: f10.onset,
    leftOnsetSeconds: left.onset, rightOnsetSeconds: right.onset,
    filterMinusRawMs: (f.onset - r.onset) * 1000, filteredDiffPeak: candidate.peak,
    filteredPeakWindowRms: f.peakWindowRms, filteredNoiseWindowRms: f.noiseWindowRms,
    onsetCrossingThreshold: f.crossingThreshold, rawSnrDb: r.snrDb, filteredSnrDb: f.snrDb };
});
const extraTransients = closeCandidates
  .filter(x => candidates.every(y => Math.abs(x.frame - y.frame) * dt > 0.04))
  .map(x => {
    const rawOnset = refine(rawFd, rawOffset, x.frame * dt);
    const filteredOnset = refine(filteredFd, filteredOffset, x.frame * dt);
    const before = detections.filter(d => d.onsetSeconds < filteredOnset.onset).at(-1);
    const after = detections.find(d => d.onsetSeconds > filteredOnset.onset);
    return { framePeakSeconds: x.frame * dt, rawOnsetSeconds: rawOnset.onset, onsetSeconds: filteredOnset.onset,
      sourceTimestamp: stamp(rawOnset.onset), filteredDiffPeak: x.peak,
      gapAfterPreviousClickMs: before ? (rawOnset.onset - before.rawOnsetSeconds) * 1000 : null,
      gapUntilNextClickMs: after ? (after.rawOnsetSeconds - rawOnset.onset) * 1000 : null,
      previousRawClick: before ? stamp(before.rawOnsetSeconds) : null,
      nextRawClick: after ? stamp(after.rawOnsetSeconds) : null,
      interpretation: "unresolved extra transient: check original waveform and channel/spectral signature; do not classify as a duplicated metronome click on timing alone" };
  });
fs.closeSync(rawFd); fs.closeSync(filteredFd);
const main = detections;
const times = main.map(d => d.onsetSeconds), intervals = times.slice(1).map((t, i) => t - times[i]);
const fit = linearFit(times);
const residual = fit.residuals.slice(1).map((v, i) => v - fit.residuals[i]);
const fixed60 = times.map((t, i) => t - (times[0] + i));
const filterOffsets = main.map(x => x.filterMinusRawMs);
const rawStrong = eventsFor(raw, 0.005);
const rawSensitivity = thresholds.map(threshold => ({ threshold, candidateCount: eventsFor(raw, threshold).length }));
const stableTimes = times.slice(1);
const stableIntervals = stableTimes.slice(1).map((t, i) => t - stableTimes[i]);
const stableFit = linearFit(stableTimes);
const variants = Object.fromEntries(["rawOnsetSeconds", "filtered03OnsetSeconds", "filtered10OnsetSeconds", "leftOnsetSeconds", "rightOnsetSeconds"].map(key => {
  const iv = main.slice(2).map((d, i) => d[key] - main[i + 1][key]);
  const differences = iv.map((d, i) => d - stableIntervals[i]);
  return [key, { intervals: stats(iv), absoluteIntervalDifferenceP99Ms: quantile(differences.map(Math.abs), 0.99) * 1000,
    maximumAbsoluteIntervalDifferenceMs: Math.max(...differences.map(Math.abs)) * 1000 }];
}));
const report = {
  detector: { filteredThreshold: 0.005, framePeakResolutionMs: 5, minimumPeakSeparationMs: 400,
    onset: "Filtered stereo RMS, verified against raw stereo and raw individual channels: backtrack from strong peak's connected 20%-or-6x-noise attack, then find max(6x preceding local median,5% of local peak) crossing within preceding 1 ms; windows 0.5 ms, stride 0.125 ms, timestamp at window center",
    noGridSnapping: true, noNoiseGate: true, sourceTimestamp: "same sample positions as original WAV; no trim/resample; fractional-threshold onset convention, not an absolute physical emission timestamp",
    separateCloseTransientCheckMs: 40 },
  thresholdSensitivity: sensitivity,
  rawThresholdSensitivity: rawSensitivity,
  rawStrongCandidateCount: rawStrong.length,
  closeTransientCheckCount: eventsFor(filtered, 0.005, 0.04).length,
  closeTransientCheckInsideTrainCount: eventsFor(filtered, 0.005, 0.04)
    .filter(x => x.frame * dt >= times[0] - 0.05 && x.frame * dt <= times.at(-1) + 0.05).length,
  variantSensitivity: variants,
  extraTransients,
  detectedTransientCountAllRecording: detections.length,
  startupAndShutdownCandidateTimes: eventsFor(filtered, 0.0005, 0.4)
    .filter(x => x.frame * dt < times[0] - 0.1 || x.frame * dt > times.at(-1) + 0.1)
    .map(x => ({ t: x.frame * dt, stamp: stamp(x.frame * dt), peak: x.peak, interpretation: "out-of-train transient; playback command times unknown, not a missing beat" })),
  mainTrain: { count: main.length, firstSeconds: times[0], first: stamp(times[0]),
    lastSeconds: times.at(-1), last: stamp(times.at(-1)), intervals: stats(intervals),
    effectiveBpmFromLinearFit: 60 / fit.slope, linearFitIntervalMs: fit.slope * 1000,
    maximumFixed60CumulativeOffsetMs: Math.max(...fixed60.map(Math.abs)) * 1000,
    lastFixed60CumulativeOffsetMs: fixed60.at(-1) * 1000,
    longIntervalCandidates: intervals.filter(x => x > 1.5).length,
    shortIntervalCandidates: intervals.filter(x => x < 0.5).length,
    detrendedResidualIntervalRmsMs: Math.sqrt(residual.reduce((s, x) => s + x * x, 0) / residual.length) * 1000,
    detrendedResidualIntervalAbsP95Ms: quantile(residual.map(Math.abs), 0.95) * 1000,
    detrendedResidualIntervalAbsP99Ms: quantile(residual.map(Math.abs), 0.99) * 1000,
    detrendedResidualIntervalMaxAbsMs: Math.max(...residual.map(Math.abs)) * 1000,
    stationaryTrainAfterFirstInterval: { count: stableTimes.length, first: stamp(stableTimes[0]), last: stamp(stableTimes.at(-1)),
      intervals: stats(stableIntervals), effectiveBpm: 60 / stableFit.slope, fitIntervalMs: stableFit.slope * 1000,
      durationSeconds: stableTimes.at(-1) - stableTimes[0],
      cumulativeOffsetVersus60Ms: (stableTimes.at(-1) - stableTimes[0] - (stableTimes.length - 1)) * 1000,
      detrendedPhaseResidualMinMs: Math.min(...stableFit.residuals) * 1000,
      detrendedPhaseResidualMaxMs: Math.max(...stableFit.residuals) * 1000,
      detrendedPhaseResidualRmsMs: Math.sqrt(stableFit.residuals.reduce((s, r) => s + r * r, 0) / stableFit.residuals.length) * 1000,
      detrendedIntervalResidualRmsMs: Math.sqrt(stableIntervals.reduce((s, iv) => s + (iv - stableFit.slope) ** 2, 0) / stableIntervals.length) * 1000,
      detrendedIntervalResidualAbsP99Ms: quantile(stableIntervals.map(iv => Math.abs(iv - stableFit.slope)), 0.99) * 1000 },
    filterVersusRawOnsetOffsetMs: { median: quantile(filterOffsets, 0.5), p05: quantile(filterOffsets, 0.05), p95: quantile(filterOffsets, 0.95) } },
};
const clicks = ["id,filtered_frame_peak_s,primary_filtered_onset_s,crosscheck_raw_onset_s,filter_minus_raw_ms,filtered_diff_peak,filtered_peak_window_rms,preceding_noise_rms,threshold,raw_left_onset_s,raw_right_onset_s,raw_snr_db,filtered_snr_db"]
  .concat(detections.map(d => [d.id,d.filteredFramePeakSeconds.toFixed(5),d.onsetSeconds.toFixed(6),d.rawOnsetSeconds.toFixed(6),
    d.filterMinusRawMs.toFixed(3),d.filteredDiffPeak.toPrecision(8),d.filteredPeakWindowRms.toPrecision(8),
    d.filteredNoiseWindowRms.toPrecision(8),d.onsetCrossingThreshold.toPrecision(8),d.leftOnsetSeconds.toFixed(6),
    d.rightOnsetSeconds.toFixed(6),d.rawSnrDb.toFixed(3),d.filteredSnrDb.toFixed(3)].join(",")));
const intervalCsv = ["interval_index,start_click,end_click,start_time,end_time,interval_ms,interval_minus_1000ms,grid_offset_ms,linear_detrended_interval_ms,steady_fixed60_cumulative_ms,steady_detrended_phase_residual_ms,steady_detrended_interval_ms,classification"];
intervals.forEach((iv, i) => intervalCsv.push([
  i + 1, main[i].id, main[i + 1].id, stamp(times[i]), stamp(times[i + 1]), (iv * 1000).toFixed(3),
  ((iv - 1) * 1000).toFixed(3), (fixed60[i + 1] * 1000).toFixed(3), ((residual[i] ?? 0) * 1000).toFixed(6),
  ((times[i + 1] - stableTimes[0] - i) * 1000).toFixed(6), (stableFit.residuals[i] * 1000).toFixed(6),
  i > 0 ? ((iv - stableFit.slope) * 1000).toFixed(6) : "", i === 0 ? "startup" : "continuous",
].join(",")));
fs.writeFileSync(path.join(out, "click-detections.csv"), clicks.join("\n") + "\n");
fs.writeFileSync(path.join(out, "intervals.csv"), intervalCsv.join("\n") + "\n");
const minuteRows = ["source_minute,click_count,interval_count,mean_interval_ms,median_interval_ms,stddev_ms,min_ms,max_ms,abs_deviation_from_1000ms_p99,last_offset_from_steady_60_grid_ms"];
for (let minute = 0; minute <= Math.floor(times.at(-1) / 60); minute++) {
  const inMinute = main.filter(x => Math.floor(x.onsetSeconds / 60) === minute);
  const values = intervals.filter((v, i) => Math.floor(times[i + 1] / 60) === minute);
  if (!inMinute.length || !values.length) continue;
  const s = stats(values), last = inMinute.at(-1);
  const index = main.indexOf(last) - 1;
  minuteRows.push([minute,inMinute.length,values.length,s.meanMs.toFixed(6),s.medianMs.toFixed(6),
    s.standardDeviationMs.toFixed(6),s.minimumMs.toFixed(6),s.maximumMs.toFixed(6),
    s.absDeviationFrom1000MsP99Ms.toFixed(6),((last.onsetSeconds - stableTimes[0] - index) * 1000).toFixed(3)].join(","));
}
fs.writeFileSync(path.join(out, "minute-summary.csv"), minuteRows.join("\n") + "\n");
const crossCheckTimes = [6.635, 7.625, 12.625, 14.625, 15.625, 16.625, 1051.63, 1752.635];
const crossCheckRows = ["primary_click_time,raw_click_time,previous_interval_ms,next_interval_ms,raw_minus_filtered_ms,raw_snr_db,filtered_snr_db"];
for (const t of crossCheckTimes) {
  const index = main.reduce((best, x, i) => Math.abs(x.filteredFramePeakSeconds - t) < Math.abs(main[best].filteredFramePeakSeconds - t) ? i : best, 0);
  const d = main[index];
  crossCheckRows.push([stamp(d.onsetSeconds),stamp(d.rawOnsetSeconds),
    index > 0 ? ((d.onsetSeconds - main[index - 1].onsetSeconds) * 1000).toFixed(3) : "",
    index + 1 < main.length ? ((main[index + 1].onsetSeconds - d.onsetSeconds) * 1000).toFixed(3) : "",
    (-d.filterMinusRawMs).toFixed(3),d.rawSnrDb.toFixed(3),d.filteredSnrDb.toFixed(3)].join(","));
}
fs.writeFileSync(path.join(out, "crosscheck-regions.csv"), crossCheckRows.join("\n") + "\n");
fs.writeFileSync(path.join(out, "timing-summary.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
}
