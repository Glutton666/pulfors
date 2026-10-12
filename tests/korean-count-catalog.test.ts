import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { KOREAN_COUNT_WORDS } from "@/lib/voice-count";

const folder = path.join(process.cwd(), "assets/sounds/count");
const catalog = JSON.parse(fs.readFileSync(path.join(folder, "catalog-durations.json"), "utf8"));

// Acoustic file checks are NOT a pronunciation/naturalness verdict.
describe("replacement Korean offline catalog integrity", () => {
  test.each(["male", "female"])("%s has all ten correctly identified, complete PCM clips", speaker => {
    const voices = new Set<string>();
    for (let n = 0; n < 10; n++) {
      const key = `ko-${speaker}-${n}`;
      const entry = catalog[key];
      const wav = fs.readFileSync(path.join(folder, `${key}.wav`));
      expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
      expect(wav.readUInt32LE(4)).toBe(wav.length - 8);
      expect(wav.toString("ascii", 8, 16)).toBe("WAVEfmt ");
      expect(wav.readUInt16LE(20)).toBe(1);
      expect(wav.readUInt16LE(22)).toBe(1);
      expect(wav.readUInt32LE(24)).toBe(44100);
      expect(wav.readUInt16LE(34)).toBe(16);
      expect(wav.toString("ascii", 36, 40)).toBe("data");
      expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
      expect(entry.durationMs).toBe(Math.round((wav.length - 44) / 2 / 44100 * 1000));
      expect(entry.word).toBe(KOREAN_COUNT_WORDS[n]);
      expect(entry.pitchPreservingTempo).toBe(1);
      expect(entry.provider).toBe("ElevenLabs catalog via Replit");
      expect(entry.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(entry.durationMs).toBeGreaterThan(100);
      expect(entry.durationMs).toBeLessThanOrEqual(entry.sourceDurationMs);
      let peak = 0;
      for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
      expect(peak).toBeGreaterThan(20000);
      expect(peak).toBeLessThanOrEqual(26214);
      expect(wav.readInt16LE(44)).toBe(0);
      expect(wav.readInt16LE(wav.length - 2)).toBe(0);
      voices.add(entry.voiceId);
    }
    expect(voices.size).toBe(1);
  });

  test("speakers are distinct recordings, not one pitch-shifted catalog", () => {
    expect(catalog["ko-male-0"].voiceId).not.toBe(catalog["ko-female-0"].voiceId);
    for (let n = 0; n < 10; n++) {
      const hash = (speaker: string) => createHash("sha256")
        .update(fs.readFileSync(path.join(folder, `ko-${speaker}-${n}.wav`))).digest("hex");
      expect(hash("male")).not.toBe(hash("female"));
    }
  });

  test("Korean rebuild cannot silently reuse rejected sources", () => {
    const before = fs.readFileSync(path.join(folder, "ko-male-4.wav"));
    const run = spawnSync(process.execPath, [
      "scripts/build-voice-count-catalog.mjs", "--language", "ko",
    ], { encoding: "utf8" });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("requires --korean-sources");
    expect(fs.readFileSync(path.join(folder, "ko-male-4.wav"))).toEqual(before);
  });
});
