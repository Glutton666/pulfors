import fs from "node:fs";
import path from "node:path";

const generatedSets = [
  "clearClick",
  "brightTick",
  "sparkTap",
  "crispSnap",
  "roundTap",
  "resonantTap",
  "deepKnock",
  "drySnap",
] as const;

const roles = ["strong", "accent", "normal"] as const;

function wavPCM(wav: Buffer): number[] {
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const chunkName = wav.toString("ascii", offset, offset + 4);
    const chunkSize = wav.readUInt32LE(offset + 4);
    if (chunkName === "data") {
      return Array.from({ length: chunkSize / 2 }, (_, index) =>
        wav.readInt16LE(offset + 8 + index * 2));
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  throw new Error("WAV data chunk is missing");
}

test.each(generatedSets)("%s includes distinct Strong, Accent, and Normal samples", (set) => {
  const engine = fs.readFileSync(path.join(process.cwd(), "lib", "metronome-engine.ts"), "utf8");
  const registration = engine.slice(engine.indexOf(`  ${set}: {`)).split("},")[0];
  expect(registration).toContain(`high: require("@/assets/sounds/recorded-roles/${set}-accent.wav")`);
  expect(registration).toContain(`low: require("@/assets/sounds/recorded-roles/${set}-normal.wav")`);
  expect(registration).toContain(`strong: require("@/assets/sounds/recorded-roles/${set}-strong.wav")`);
  const samples = roles.map((role) => {
    const file = path.join(process.cwd(), "assets", "sounds", "recorded-roles", `${set}-${role}.wav`);
    const wav = fs.readFileSync(file);

    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(44100);
    expect(wav.readUInt16LE(34)).toBe(16);
    const pcm = wavPCM(wav);
    const duration = pcm.length / 44100;
    expect(duration).toBeCloseTo(0.18, 3);

    expect(Math.max(...pcm.map(Math.abs))).toBeGreaterThan(1000);
    expect(Math.max(...pcm.map(Math.abs))).toBeLessThan(32700);
    return pcm;
  });

  // File inequality alone passed when the samples differed only in volume.
  // Remove the best-fitting gain before measuring the residual waveform.
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
    const x = samples[a];
    const y = samples[b];
    const energyX = x.reduce((sum, value) => sum + value * value, 0);
    const energyY = y.reduce((sum, value) => sum + value * value, 0);
    const dot = x.reduce((sum, value, index) => sum + value * y[index], 0);
    const fittedGain = dot / energyX;
    const residual = x.reduce((sum, value, index) =>
      sum + (y[index] - fittedGain * value) ** 2, 0) / energyY;
    expect(residual).toBeGreaterThan(0.15);
  }
});
