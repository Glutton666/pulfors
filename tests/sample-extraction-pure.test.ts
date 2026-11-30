import {
  retainExtractionSource, extractRange, processExtraction, extractionCandidates,
  DEFAULT_EXTRACTION_EFFECTS as defaults,
} from "../lib/sample-extraction-pure";
import { calculateWaveformPeaks } from "../lib/audio-analysis-pure";

describe("sample extraction", () => {
  test("frequency selection emphasizes low/high components without changing the raw source", () => {
    const raw = Float32Array.from({ length: 44100 }, (_, i) =>
      0.2 * Math.sin(2 * Math.PI * 80 * i / 44100) + 0.2 * Math.sin(2 * Math.PI * 7000 * i / 44100));
    const original = raw.slice();
    const effects = { trimSilence: false, fade: false, normalize: false };
    const low = processExtraction(raw, { ...effects, band: "low" });
    const high = processExtraction(raw, { ...effects, band: "high" });
    const component = (pcm: Float32Array, hz: number) => {
      let sin = 0, cos = 0;
      for (let i = 4410; i < pcm.length; i++) { sin += pcm[i] * Math.sin(2 * Math.PI * hz * i / 44100); cos += pcm[i] * Math.cos(2 * Math.PI * hz * i / 44100); }
      return Math.hypot(sin, cos);
    };
    expect(component(low, 80)).toBeGreaterThan(component(low, 7000) * 10);
    expect(component(high, 7000)).toBeGreaterThan(component(high, 80) * 10);
    expect(raw).toEqual(original);
    expect(processExtraction(raw, { ...effects, band: "off" })).toEqual(raw);
    expect(() => processExtraction(raw, { ...effects, band: "invalid" as "off" })).toThrow("INVALID_EXTRACTION_BAND");
  });
  test("recorder and extraction share envelope buckets including the final sample", () => {
    expect(calculateWaveformPeaks(new Float32Array([0, 0.2, 0, 0, 0.8]), 2))
      .toEqual([expect.closeTo(0.2), expect.closeTo(0.8)]);
    expect(calculateWaveformPeaks(new Float32Array([NaN, 1]), 2)).toEqual([0, 1]);
  });
  const rate = 8000;
  test("retains at most three seconds on each side with local coordinates", () => {
    const pcm = new Float32Array(rate * 20);
    const result = retainExtractionSource(pcm, rate, 8, 9);
    expect(result.pcm.length).toBe(rate * 7);
    expect([result.start, result.end]).toEqual([3, 4]);
    expect(result.pcm).not.toBe(pcm);
  });
  test("clamps margins to real file boundaries and reediting never extends retained source", () => {
    const result = retainExtractionSource(new Float32Array(rate * 4), rate, 0.1, 3.9);
    expect(result.pcm.length).toBe(rate * 4);
    const again = retainExtractionSource(result.pcm, rate, 0, 4);
    expect(again.pcm.length).toBe(result.pcm.length);
  });
  test.each([[NaN, 1], [0, Infinity], [-1, 1], [1, 0], [0, 100]])("rejects invalid bounds %s %s", (a, b) => {
    expect(() => extractRange(new Float32Array(rate), rate, a, b)).toThrow("INVALID");
  });
  test("effects are independent and never mutate the original", () => {
    const pcm = new Float32Array([0, 0, 0.2, -0.4, 0.1]);
    expect([...processExtraction(pcm, { trimSilence: true, fade: false, normalize: false })])
      .toEqual([...pcm.slice(2)]);
    expect([...processExtraction(pcm, { trimSilence: false, fade: false, normalize: false })]).toEqual([...pcm]);
    const processed = processExtraction(pcm, { trimSilence: false, fade: false, normalize: true });
    expect(Math.abs(processed[3])).toBeCloseTo(0.95);
    expect([...pcm]).toEqual([...new Float32Array([0, 0, 0.2, -0.4, 0.1])]);
    expect(processExtraction(pcm, defaults).at(-1)).toBe(0);
  });
  test("silence and invalid samples never produce NaN or clipping", () => {
    for (const pcm of [new Float32Array(500), new Float32Array([NaN, Infinity, 20, -30])]) {
      expect([...processExtraction(pcm, defaults)].every(v => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
    }
  });
  test("leading-silence removal preserves a quiet attack instead of discarding it", () => {
    const quiet = new Float32Array([0, 0, 0.0001, -0.0002, 0.0001]);
    expect(processExtraction(quiet, { trimSilence: true, fade: false, normalize: false }))
      .toEqual(quiet.slice(2));
  });
  test("only detects attacks in the user-selected region", () => {
    const pcm = new Float32Array(44100 * 3);
    for (const time of [0.25, 1.3, 2.5]) pcm.fill(0.8, Math.floor(time * 44100), Math.floor(time * 44100) + 700);
    const candidates = extractionCandidates(pcm, 44100, 1, 2);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.every(time => time >= 1 && time < 2)).toBe(true);
    expect(extractionCandidates(new Float32Array(44100), 44100, 0, 1)).toEqual([]);
  });
});
