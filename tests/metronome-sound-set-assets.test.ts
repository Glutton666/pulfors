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

function wavDataSize(wav: Buffer): number {
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const chunkName = wav.toString("ascii", offset, offset + 4);
    const chunkSize = wav.readUInt32LE(offset + 4);
    if (chunkName === "data") return chunkSize;
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  throw new Error("WAV data chunk is missing");
}

test.each(generatedSets)("%s includes distinct Strong, Accent, and Normal samples", (set) => {
  const samples = roles.map((role) => {
    const file = path.join(process.cwd(), "assets", "sounds", `${set}-${role}.wav`);
    const wav = fs.readFileSync(file);

    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(44100);
    expect(wav.readUInt16LE(34)).toBe(16);
    const duration = wavDataSize(wav) / (44100 * 2);
    expect(duration).toBeCloseTo(0.18, 3);

    return wav;
  });

  expect(samples[0].equals(samples[1])).toBe(false);
  expect(samples[1].equals(samples[2])).toBe(false);
});
