import { playbackFailureText } from "../lib/playback-failure-text";

const t = (_ns: "main", key: Parameters<Parameters<typeof playbackFailureText>[0]>[1]) => `<${key}>`;

describe("playbackFailureText", () => {
  test("no reason shows the plain retry hint", () => {
    expect(playbackFailureText(t)).toBe("<audioRecoveryFailed>");
  });

  test.each([
    "Sparse playback period exceeds Android's one-hour limit.",
    "Sparse playback exceeds Android's 4096-event limit.",
    "Prepared sparse WAVs exceed Android's 256 MiB retained-file limit.",
    "Sparse audio event exceeds Android's 30-minute duration limit.",
  ])("pattern size limits become a plain message: %s", (reason) => {
    expect(playbackFailureText(t, reason)).toBe("<audioPatternTooLarge>");
  });

  test("unknown reasons keep a short diagnostic tag", () => {
    const text = playbackFailureText(t, "Audio tone snapshot is invalid" + "x".repeat(200));
    expect(text.startsWith("<audioRecoveryFailed>\n[Audio tone snapshot is invalid")).toBe(true);
    expect(text.length).toBeLessThan("<audioRecoveryFailed>\n[]".length + 91);
  });
});
