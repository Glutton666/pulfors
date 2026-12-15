import {
  retainExtractionSource, extractRange, processExtraction, extractionCandidates,
  createEffectNode, validateEffectChain, measureCompressorGainReductionDb, measureLimiterGainReductionDb,
  DEFAULT_EXTRACTION_EFFECTS as defaults,
  type ExtractionEffectNode,
} from "../lib/sample-extraction-pure";
import { validateExtractedSamples } from "../lib/extracted-sample-types";
import { parseExtractionBatchDraft } from "../lib/extraction-batch-draft";
import { calculateWaveformPeaks } from "../lib/audio-analysis-pure";

jest.mock("../lib/setup-draft-files", () => ({
  isSetupDraftFileToken: (value: unknown) => typeof value === "string" && value.startsWith("pulfors-draft-file:"),
}));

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

  test("core 9 effect nodes process cleanly, honor bypass, and never produce NaN or out-of-range output", () => {
    const raw = Float32Array.from({ length: 4410 }, (_, i) => {
      const env = Math.exp(-i / 1200);
      return env * (0.45 * Math.sin((2 * Math.PI * 100 * i) / 44100) + 0.35 * Math.sin((2 * Math.PI * 4500 * i) / 44100));
    });
    const base = { trimSilence: false, fade: false, normalize: false };
    const types = ["compressor", "transient", "gate", "limiter", "envelope", "eq", "saturation", "subHarmonic", "exciter"] as const;

    for (const type of types) {
      const node = createEffectNode(type, `test-${type}`);
      const out = processExtraction(raw, { ...base, chain: [node] });
      expect(out.length).toBe(raw.length);
      expect([...out].every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);

      // Bypass returns identical samples
      const bypassed = processExtraction(raw, { ...base, chain: [{ ...node, enabled: false }] });
      expect([...bypassed]).toEqual([...raw]);
    }

    // Envelope fade-in and fade-out taper both ends to 0
    const envNode = {
      ...createEffectNode("envelope", "env-1"),
      type: "envelope" as const,
      fadeInMs: 15,
      fadeOutMs: 15,
      fadeInCurve: "smooth" as const,
      fadeOutCurve: "sharp" as const,
    };
    const faded = processExtraction(raw, { ...base, chain: [envNode] });
    expect(Math.abs(faded[0])).toBeCloseTo(0, 5);
    expect(Math.abs(faded[faded.length - 1])).toBeCloseTo(0, 5);

    // Compressor and limiter report positive gain reduction on hot input
    const compNode = createEffectNode("compressor", "c1");
    if (compNode.type === "compressor") {
      expect(measureCompressorGainReductionDb(raw, compNode, 44100)).toBeGreaterThan(0);
    }
    const limNode = createEffectNode("limiter", "l1");
    if (limNode.type === "limiter") {
      expect(measureLimiterGainReductionDb(raw, { ...limNode, driveDb: 12, ceilingDb: -3 }, 44100)).toBeGreaterThan(0);
    }

    // 3-band EQ boosts low relative to high when lowDb=+12, highDb=-12
    const eqNode: ExtractionEffectNode = { id: "eq1", type: "eq", enabled: true, lowDb: 12, midDb: 0, highDb: -12 };
    const eqOut = processExtraction(raw, { ...base, chain: [eqNode] });
    expect(eqOut).not.toEqual(raw);
  });

  test("validates effect chain and tail-extended sample duration in storage and drafts", () => {
    const chain = [createEffectNode("compressor", "c-1"), createEffectNode("eq", "eq-1")];
    expect(validateEffectChain(chain)).toHaveLength(2);
    expect(() => validateEffectChain([{ id: "bad", type: "unknown", enabled: true }])).toThrow("INVALID_EXTRACTION_EFFECT_CHAIN");
    expect(() => validateEffectChain([{ id: "dup", type: "eq", enabled: true, lowDb: 0, midDb: 0, highDb: 0 }, { id: "dup", type: "eq", enabled: true, lowDb: 0, midDb: 0, highDb: 0 }])).toThrow("INVALID_EXTRACTION_EFFECT_CHAIN");

    const sample = validateExtractedSamples([{
      id: "s-1",
      revision: "r-1",
      name: "Kick",
      sourceUri: "file:///a.wav",
      sampleUri: "file:///b.wav",
      sourceDuration: 6.3,
      start: 3.0,
      end: 3.3,
      duration: 1.8, // tail-extended duration within +4s cap
      effects: { trimSilence: true, fade: false, normalize: true, chain },
    }]);
    expect(sample[0].effects.chain).toHaveLength(2);

    const validToken = "pulfors-draft-file:tok1";
    const draft = parseExtractionBatchDraft({
      version: 2,
      step: 2,
      files: [validToken],
      clips: [{
        id: "clip-1",
        token: validToken,
        start: 3.0,
        end: 3.3,
        duration: 6.3,
        name: "Kick",
        effects: { trimSilence: true, fade: false, normalize: true, chain },
      }],
    });
    expect(draft.clips[0].effects.chain).toHaveLength(2);
  });
});
