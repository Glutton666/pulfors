import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const sr = 44100;
const folder = "assets/sounds/count";
const legacy = JSON.parse(fs.readFileSync(`${folder}/durations.json`, "utf8"));
const report = JSON.parse(fs.readFileSync(`${folder}/catalog-durations.json`, "utf8"));
const args = process.argv.slice(2);
function option(name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`Missing value for ${name}`);
  return value;
}
const languageOption = option("--language") ?? "all";
if (!["all", "ko", "en"].includes(languageOption)) throw new Error("Invalid --language");
const languages = languageOption === "all" ? ["ko", "en"] : [languageOption];
const koreanWords = ["공", "일", "둘", "삼", "넷", "오", "육", "칠", "팔", "구"];
let koreanSources;
if (languages.includes("ko")) {
  const manifestPath = option("--korean-sources");
  if (!manifestPath) throw new Error("Korean rebuild requires --korean-sources; never reuse the rejected catalog implicitly");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!Array.isArray(manifest.clips) || manifest.clips.length !== 20 || !manifest.provider) {
    throw new Error("Expected provenance and exactly 20 Korean source clips");
  }
  koreanSources = new Map();
  const voices = {};
  for (const clip of manifest.clips) {
    const key = `${clip.speaker}-${clip.number}`;
    if (!["male", "female"].includes(clip.speaker) || !Number.isInteger(clip.number)
      || clip.number < 0 || clip.number > 9 || clip.word !== koreanWords[clip.number]
      || clip.language !== "ko" || !clip.voiceId || !clip.name || !clip.modelId
      || !clip.source || !fs.existsSync(clip.source) || koreanSources.has(key)) {
      throw new Error(`Invalid Korean source ${key}`);
    }
    if (voices[clip.speaker] && voices[clip.speaker] !== clip.voiceId) {
      throw new Error(`Multiple voices for ${clip.speaker}`);
    }
    voices[clip.speaker] = clip.voiceId;
    koreanSources.set(key, { ...clip, provider: manifest.provider });
  }
  if (voices.male === voices.female) throw new Error("Korean speakers must be independent voices");
}
function encode(pcm) {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write("RIFF"); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(pcm.length * 2, 40);
  pcm.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
}
for (const language of languages) {
  const count = language === "ko" ? 10 : 17;
  for (const speaker of ["male", "female"]) {
    for (let n = 0; n < count; n++) {
      const provenance = language === "ko" ? koreanSources.get(`${speaker}-${n}`) : undefined;
      const source = provenance ? provenance.source : language === "en" && speaker === "male" && n === 14
        ? "attached_assets/generated_audio/count_en_male_14_2.mp3"
        : `attached_assets/generated_audio/count_${language}_${speaker}_${n}.mp3`;
      const raw = execFileSync("ffmpeg", ["-v", "error", "-i", source,
        "-ac", "1", "-ar", String(sr), "-f", "f32le", "pipe:1"]);
      const original = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
      // Modest offline WSOLA compression preserves pitch and every syllable.
      // It never changes playback rate, count event onset or metronome BPM.
      // Korean keeps its synthesized tempo; no additional time compression.
      const tempo = language === "ko" ? 1 : 1.15;
      const compressed = language === "ko" ? raw : execFileSync("ffmpeg", ["-v", "error", "-f", "f32le",
        "-ar", String(sr), "-ac", "1", "-i", "pipe:0", "-af", "atempo=1.15",
        "-f", "f32le", "pipe:1"], { input: Buffer.from(original.buffer, original.byteOffset, original.byteLength) });
      const pcm = new Float32Array(compressed.buffer.slice(compressed.byteOffset, compressed.byteOffset + compressed.byteLength));
      const hop = 128, rms = [];
      for (let i = 0; i < pcm.length; i += hop) {
        let e = 0;
        for (let j = i; j < Math.min(i + hop, pcm.length); j++) e += pcm[j] ** 2;
        rms.push(Math.sqrt(e / hop));
      }
      // Conservative low threshold + padding retain quiet consonants/endings.
      const threshold = Math.max(...rms) * (language === "ko" ? 0.001 : 0.006);
      const first = rms.findIndex(v => v > threshold);
      const last = rms.findLastIndex(v => v > threshold);
      if (first < 0) throw new Error(`Silent count ${language}/${speaker}/${n}`);
      const start = Math.max(0, first * hop - Math.round(sr * (language === "ko" ? 0.02 : 0.006)));
      const end = Math.min(pcm.length, (last + 1) * hop + Math.round(sr * (language === "ko" ? 0.08 : 0.02)));
      const clipped = pcm.slice(start, end);
      let peak = 0;
      for (const v of clipped) peak = Math.max(peak, Math.abs(v));
      for (let i = 0; i < clipped.length; i++) {
        clipped[i] *= 0.8 / peak * Math.min(1, i / 32, (clipped.length - 1 - i) / 64);
      }
      fs.writeFileSync(`${folder}/${language}-${speaker}-${n}.wav`, encode(clipped));
      report[`${language}-${speaker}-${n}`] = {
        durationMs: Math.round(clipped.length / sr * 1000),
        previousDurationMs: legacy[`${language}-${n}`].durationMs,
        sourceDurationMs: Math.round(original.length / sr * 1000),
        removedLeadMs: Math.round(start / sr * 1000),
        source,
        pitchPreservingTempo: tempo,
        ...(provenance ? {
          word: provenance.word,
          provider: provenance.provider,
          voiceId: provenance.voiceId,
          voiceName: provenance.name,
          modelId: provenance.modelId,
          synthesisSpeed: provenance.synthesisSpeed,
          sourceSha256: createHash("sha256").update(fs.readFileSync(source)).digest("hex"),
          pronunciationReview: "pending-human-listening",
        } : {}),
      };
    }
  }
}
fs.writeFileSync(`${folder}/catalog-durations.json`, JSON.stringify(report, null, 2) + "\n");
console.table(report);
