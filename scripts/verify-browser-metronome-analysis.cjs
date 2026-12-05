#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { dataOffset, refine, readCsv } = require("./summarize-browser-metronome-analysis.cjs");
const root = process.argv[2] || "generated-artifacts/browser-metronome-analysis";
const original = process.argv[3] || "attached_assets/WAAV0002_1796498852567.WAV";
const validation = path.join(root, "validation");
fs.mkdirSync(validation, { recursive: true });
const rate = 48000;
function writeWave(name, values) {
  const b = Buffer.alloc(44 + values.length * 4);
  b.write("RIFF", 0); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28);
  b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(values.length * 4, 40);
  values.forEach((x, i) => { const v = Math.round(Math.max(-1, Math.min(1, x)) * 32767); b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4); });
  fs.writeFileSync(name, b);
}
function command(cmd, args, env) {
  const result = spawnSync(cmd, args, { encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 1024 * 1024 });
  if (result.status !== 0) throw new Error(`${cmd}: ${result.stderr || result.error}`);
  return result;
}
const synth = new Float64Array(rate * 2);
const known = [0.1, 1.10025];
for (const t of known) for (let i = 0; i < 864; i++)
  synth[Math.round(t * rate) + i] = 0.5 * Math.cos(2 * Math.PI * 2500 * i / rate) * Math.exp(-i / 700);
// An earlier, smaller impulse must not be mistaken for the strong click onset.
synth[Math.round(0.075 * rate)] = 0.04;
const syntheticFile = path.join(validation, "synthetic.wav");
writeWave(syntheticFile, synth);
const sf = fs.openSync(syntheticFile, "r");
const refined = known.map(t => refine(sf, 44, t + 0.005).onset);
fs.closeSync(sf);
assert.ok(refined.every((t, i) => Math.abs(t - known[i]) <= 0.0005), `Known onsets: ${refined}`);
assert.ok(Math.abs((refined[1] - refined[0]) - (known[1] - known[0])) < 0.000126);
for (const [label, chunk] of [["small-chunks", "65536"], ["large-chunks", "4194304"]])
  command(process.execPath, ["scripts/analyze-browser-metronome-wav.cjs", syntheticFile, path.join(validation, label)], { ANALYSIS_READ_BYTES: chunk });
assert.equal(fs.readFileSync(path.join(validation, "small-chunks/envelope-5ms.csv"), "utf8"),
  fs.readFileSync(path.join(validation, "large-chunks/envelope-5ms.csv"), "utf8"), "Chunk boundaries must not alter envelopes");

const impulse = new Float64Array(4800); impulse[1000] = 0.5;
const impulseIn = path.join(validation, "impulse.wav"), impulseOut = path.join(validation, "impulse-filtered.wav");
writeWave(impulseIn, impulse);
command("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", impulseIn,
  "-af", "highpass=f=300:poles=2,lowpass=f=8000:poles=2", "-c:a", "pcm_s16le", impulseOut]);
const ib = fs.readFileSync(impulseOut), io = dataOffset(impulseOut);
const response = Array.from({ length: (ib.length - io) / 4 }, (_, i) => ib.readInt16LE(io + i * 4) / 32768);
let maxIndex = 0, total = 0, tail = 0;
response.forEach((v, i) => { if (Math.abs(v) > Math.abs(response[maxIndex])) maxIndex = i; total += v * v; if (i > 1960) tail += v * v; });
assert.ok(response.slice(0, 1000).every(x => x === 0), "Causal filter must not add pre-echo");
assert.ok(maxIndex >= 1000 && maxIndex < 1008);
for (const index of [2047, 2048]) {
  const shifted = new Float64Array(4800); shifted[index] = 0.5;
  const input = path.join(validation, `impulse-${index}.wav`), output = path.join(validation, `impulse-${index}-filtered.wav`);
  writeWave(input, shifted);
  command("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", input,
    "-af", "highpass=f=300:poles=2,lowpass=f=8000:poles=2", "-c:a", "pcm_s16le", output]);
  const data = fs.readFileSync(output), offset = dataOffset(output);
  for (let i = 0; i < 1000; i++)
    assert.equal(data.readInt16LE(offset + (index + i) * 4), Math.round(response[1000 + i] * 32768),
      "Moving an impulse across common packet boundaries must preserve its complete filtered response");
}

function coefficients(f, high) {
  const w = 2 * Math.PI * f / rate, c = Math.cos(w), a = Math.sin(w) / (2 * 0.707), a0 = 1 + a;
  return { b: high ? [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0]
    : [(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0], a: [1, -2 * c / a0, (1 - a) / a0] };
}
function phase(w) {
  return [[300, true], [8000, false]].reduce((s, [f, high]) => {
    const c = coefficients(f, high);
    const angle = arr => Math.atan2(-arr[1] * Math.sin(w) - arr[2] * Math.sin(2 * w),
      arr[0] + arr[1] * Math.cos(w) + arr[2] * Math.cos(2 * w));
    return s + angle(c.b) - angle(c.a);
  }, 0);
}
const groupDelay = [1000, 2000, 3000, 6000].map(f => {
  const w = 2 * Math.PI * f / rate, e = 1e-6;
  const d = Math.atan2(Math.sin(phase(w + e) - phase(w - e)), Math.cos(phase(w + e) - phase(w - e)));
  return { frequencyHz: f, groupDelayMs: -d / (2 * e * rate) * 1000 };
});

function fft(re) {
  const n = re.length, im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= n; len *= 2) {
    const a = -2 * Math.PI / len, cw = Math.cos(a), sw = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let wr = 1, wi = 0;
      for (let j = 0; j < len / 2; j++) {
        const u = i + j, v = u + len / 2, tr = wr * re[v] - wi * im[v], ti = wr * im[v] + wi * re[v];
        re[v] = re[u] - tr; im[v] = im[u] - ti; re[u] += tr; im[u] += ti;
        const next = wr * cw - wi * sw; wi = wr * sw + wi * cw; wr = next;
      }
    }
  }
  return Array.from({ length: n / 2 }, (_, k) => re[k] ** 2 + im[k] ** 2);
}
const fftTest = fft(Float64Array.from({ length: 1024 }, (_, i) => Math.sin(2 * Math.PI * 64 * i / 1024)));
assert.equal(fftTest.indexOf(Math.max(...fftTest)), 64, "FFT must locate known sinusoid");

const originalFd = fs.openSync(original, "r"), originalOffset = dataOffset(original);
function signal(t, n, channel) {
  const start = Math.max(0, Math.round(t * rate)), buffer = Buffer.alloc(n * 4);
  fs.readSync(originalFd, buffer, 0, buffer.length, originalOffset + start * 4);
  return Float64Array.from({ length: n }, (_, i) => buffer.readInt16LE(i * 4 + channel * 2) / 32768);
}
const signatures = [];
for (const [label, time] of [["regular-click", 903.635], ["extra-transient", 904.43], ["background", 903.85],
  ["startup-click", 6.64], ["noisy-early-click", 15.63]]) {
  for (const channel of [0, 1]) {
    const samples = signal(time - 8192 / rate / 2, 8192, channel);
    const powers = fft(Float64Array.from(samples, (x, i) => x * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / 8191))));
    const bands = [[20, 100], [100, 300], [300, 1000], [1000, 3000], [3000, 6000], [6000, 12000], [12000, 20000]].map(([lo, hi]) => {
      let energy = 0;
      for (let k = Math.ceil(lo * 8192 / rate); k < Math.ceil(hi * 8192 / rate); k++) energy += powers[k];
      return { lowHz: lo, highHz: hi, energy };
    });
    const sum = bands.reduce((s, b) => s + b.energy, 0);
    signatures.push({ label, centerSeconds: time, channel: channel === 0 ? "left" : "right",
      bands: bands.map(b => ({ ...b, fraction: b.energy / sum })) });
  }
}
function match(template, values) {
  const tm = template.reduce((a, b) => a + b, 0) / template.length;
  const vm = values.reduce((a, b) => a + b, 0) / values.length;
  let dot = 0, a = 0, b = 0;
  template.forEach((v, i) => { const x = v - tm, y = values[i] - vm; dot += x * y; a += x * x; b += y * y; });
  return dot / Math.sqrt(a * b);
}
const detections = fs.readFileSync(path.join(root, "click-detections.csv"), "utf8").trim().split("\n").slice(1).map(l => l.split(",").map(Number));
const near = t => detections.reduce((a, b) => Math.abs(a[2] - t) < Math.abs(b[2] - t) ? a : b)[2];
const correlations = [];
for (const channel of [0, 1]) {
  const template = signal(near(903.63), 864, channel);
  for (const [label, t] of [["next-regular-click", near(904.63)], ["extra-transient", 904.426]]) {
    let best = -1;
    for (let lag = -48; lag <= 48; lag++) best = Math.max(best, match(template, signal(t + lag / rate, 864, channel)));
    correlations.push({ label, channel: channel === 0 ? "left" : "right", normalizedCorrelationWithin1Ms: best });
  }
}
fs.closeSync(originalFd);
const summary = {
  checksPassed: ["Known synthetic onsets and off-grid interval recovered within 0.125 ms interval tolerance",
    "Earlier weak impulse not selected as the main attack", "64 KiB and 4 MiB streaming chunks produced identical envelopes",
    "Causal filtering produced no pre-echo", "Impulse response peak within 8 samples of input",
    "Filtered impulse response identical across 2048-sample packet boundary", "FFT recovered known 64-bin sinusoid"],
  knownSyntheticOnsetsSeconds: known, detectedSyntheticOnsetsSeconds: refined,
  filter: { ffmpeg: "highpass=f=300:poles=2,lowpass=f=8000:poles=2; Q=0.707; continuous causal IIR; no gate/trim/resampling",
    impulsePeakDelaySamples: maxIndex - 1000, impulsePeakDelayMs: (maxIndex - 1000) / rate * 1000,
    responseEnergyFractionAfter20Ms: tail / total, groupDelay },
  spectra: signatures, correlations,
};
fs.writeFileSync(path.join(root, "method-validation.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify({ checks: summary.checksPassed, filter: summary.filter, correlations }, null, 2));
