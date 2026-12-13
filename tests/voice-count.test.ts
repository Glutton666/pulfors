import {
  composeVoiceCountOutput,
  emphasizeCountPCM,
  parseVoiceCountOutput,
  sanitizeVoiceCountOutput,
  shouldPlayCountClicks,
  voiceCountEvent,
  KOREAN_COUNT_WORDS,
  ENGLISH_COUNT_WORDS,
} from "@/lib/voice-count";
import {
  EN_COUNT_PITCH_LEVEL_RATIO,
  levelVoiceCountPCM,
  normalizeVoiceCountLoudness,
} from "@/lib/voice-count-pitch";
import { renderMeasure, renderMeasureAbortable, type ClickPCMs, type TickInfo } from "@/lib/audio-renderer";
import { AUDIO_OUTPUT_CEILING } from "@/lib/audio-tone-snapshot";

const slot = (beat: number, subBeat = 0, type: TickInfo["type"] = "normal", layerIndex = 0): TickInfo =>
  ({ beat, subBeat, type, time: (beat * 4 + subBeat) * 125, layerIndex, repeatIteration: 0, barRepeatIteration: 0 });
const silent: ClickPCMs = { strong: new Float32Array(1), high: new Float32Array(1), low: new Float32Array(1) };
const roles = (n: number): ClickPCMs => ({
  strong: new Float32Array([n * 0.003]),
  high: new Float32Array([n * 0.002]),
  low: new Float32Array([n * 0.001]),
});
describe("offline count identity and emphasis", () => {
  it("uses the exact Korean ones-digit words, including 10/12/14/16", () => {
    expect(KOREAN_COUNT_WORDS).toEqual(["공", "일", "둘", "삼", "넷", "오", "육", "칠", "팔", "구"]);
    for (const [beat, expected] of [[0, "일"], [9, "공"], [11, "둘"], [13, "넷"], [15, "육"]] as const) {
      expect(KOREAN_COUNT_WORDS[voiceCountEvent(slot(beat), "ko")!.clip]).toBe(expected);
      expect(voiceCountEvent(slot(beat), "en")!.clip).toBe((beat + 1) % 10);
    }
  });
  it("reads English 10–16 as zero–six while retaining the actual position and onset", () => {
    expect(Array.from({ length: 7 }, (_, i) =>
      ENGLISH_COUNT_WORDS[voiceCountEvent(slot(i + 9), "en")!.clip]))
      .toEqual(["zero", "one", "two", "three", "four", "five", "six"]);
    expect(Array.from({ length: 7 }, (_, i) =>
      ENGLISH_COUNT_WORDS[voiceCountEvent(slot(0, i + 9), "en")!.clip]))
      .toEqual(["zero", "one", "two", "three", "four", "five", "six"]);
    const input = slot(15, 0, "strong");
    expect(voiceCountEvent(input, "en")).toEqual({
      time: input.time, number: 16, clip: 6, role: "strong",
    });
    expect(voiceCountEvent(slot(9, 0, "mute"), "en")).toBeNull();
    expect(voiceCountEvent(slot(10), "en")!.clip).toBe(1);
  });
  it("counts the first subdivision by basic beat, later slots by ordinal", () => {
    expect([0, 1, 2].map(beat => Array.from({ length: 4 }, (_, sub) => voiceCountEvent(slot(beat, sub), "ko")!.number)))
      .toEqual([[1, 2, 3, 4], [2, 2, 3, 4], [3, 2, 3, 4]]);
    expect(Array.from({ length: 9 }, (_, sub) => voiceCountEvent(slot(15, sub), "ko")!.clip))
      .toEqual([6, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it("does not shift after mute or speak an additional rhythm layer", () => {
    expect(voiceCountEvent(slot(0, 0, "mute"), "ko")).toBeNull();
    expect(voiceCountEvent(slot(1), "ko")!.number).toBe(2);
    expect(voiceCountEvent(slot(0, 2, "mute"), "ko")).toBeNull();
    expect(voiceCountEvent(slot(0, 3), "ko")!.number).toBe(4);
    expect(voiceCountEvent(slot(0, 0, "strong", 1), "ko")).toBeNull();
    expect(voiceCountEvent(slot(0), "off")).toBeNull();
  });
  it("emphasizes the actual role, not the first position", () => {
    expect(voiceCountEvent(slot(0), "ko")!.role).toBe("low");
    expect(voiceCountEvent(slot(2, 3, "strong"), "ko")!.role).toBe("strong");
    expect(voiceCountEvent(slot(2, 3, "accent"), "ko")!.role).toBe("high");
    const src = new Float32Array([0.2, 0.5, -0.3, 0]);
    const original = Array.from(src);
    const power = (pcm: Float32Array) => pcm.reduce((sum, v) => sum + v * v, 0);
    expect(power(emphasizeCountPCM(src, "strong"))).toBeGreaterThan(power(emphasizeCountPCM(src, "high")));
    expect(power(emphasizeCountPCM(src, "high"))).toBeGreaterThan(power(emphasizeCountPCM(src, "low")));
    expect(Array.from(src)).toEqual(original);
  });
  it("supports beat-only vs subdivision voice scope and beat-only vs full click output", () => {
    expect(parseVoiceCountOutput("mixed")).toEqual({ clickMode: "all", voiceScope: "all" });
    expect(parseVoiceCountOutput("mixed-beats")).toEqual({ clickMode: "all", voiceScope: "beats" });
    expect(parseVoiceCountOutput("beat-mixed")).toEqual({ clickMode: "beats", voiceScope: "all" });
    expect(parseVoiceCountOutput("beat-mixed-beats")).toEqual({ clickMode: "beats", voiceScope: "beats" });
    expect(parseVoiceCountOutput("voice-only")).toEqual({ clickMode: "none", voiceScope: "all" });
    expect(parseVoiceCountOutput("voice-only-beats")).toEqual({ clickMode: "none", voiceScope: "beats" });
    expect(composeVoiceCountOutput("beats", "beats")).toBe("beat-mixed-beats");
    expect(composeVoiceCountOutput("all", "all")).toBe("mixed");
    expect(sanitizeVoiceCountOutput("beat-mixed-beats")).toBe("beat-mixed-beats");

    // Click gating by subBeat
    expect(shouldPlayCountClicks("off", "voice-only-beats", 1)).toBe(true);
    expect(shouldPlayCountClicks("ko", "voice-only", 0)).toBe(false);
    expect(shouldPlayCountClicks("ko", "beat-mixed", 0)).toBe(true);
    expect(shouldPlayCountClicks("ko", "beat-mixed", 1)).toBe(false);
    expect(shouldPlayCountClicks("ko", "mixed", 1)).toBe(true);

    // Voice scope gating by subBeat
    expect(voiceCountEvent(slot(1, 0), "ko", "beat-mixed-beats")!.number).toBe(2);
    expect(voiceCountEvent(slot(1, 1), "ko", "beat-mixed-beats")).toBeNull();
    expect(voiceCountEvent(slot(1, 1), "ko", "beat-mixed")!.number).toBe(2);
    expect(voiceCountEvent(slot(1, 1), "en", "voice-only-beats")).toBeNull();
  });
  it("levels high-pitched English digits and normalizes active RMS loudness without clipping", () => {
    expect(EN_COUNT_PITCH_LEVEL_RATIO.female[3]).toBeLessThan(0.9);
    expect(EN_COUNT_PITCH_LEVEL_RATIO.female[4]).toBeLessThan(0.95);
    expect(EN_COUNT_PITCH_LEVEL_RATIO.male[5]).toBeLessThan(0.9);

    const quiet = new Float32Array(2048).fill(0.11);
    const loud = new Float32Array(2048).fill(0.26);
    const normQuiet = normalizeVoiceCountLoudness(quiet);
    const normLoud = normalizeVoiceCountLoudness(loud);
    const rms = (arr: Float32Array) => Math.sqrt(arr.reduce((s, v) => s + v * v, 0) / arr.length);
    expect(Math.abs(rms(normQuiet) - rms(normLoud))).toBeLessThan(0.01);

    const tone = new Float32Array(4096);
    for (let i = 0; i < tone.length; i++) tone[i] = 0.2 * Math.sin((2 * Math.PI * 272 * i) / 44100);
    const leveled = levelVoiceCountPCM(tone, "en", "female", 3);
    expect(leveled.length).toBe(tone.length);
  });
});
describe("count speech shares rendered onset, stereo routing, limiter and cancellation", () => {
  const base = { clickPCMs: silent, samplePCMs: new Map(), clickVolume: 1, sampleVolume: 0 };
  it.each(["ko", "en"] as const)("voice-only %s removes primary/layer clicks without removing samples", async language => {
    const clicks = { strong: new Float32Array([0.1]), high: new Float32Array([0.1]), low: new Float32Array([0.1]) };
    const params = { ...base, clickPCMs: clicks,
      layerClickPCMs: new Map([["#1", clicks]]),
      schedule: [{ ...slot(0), time: 0 }, { ...slot(0, 1, "normal", 1), time: 100 }],
      measureDurationMs: 500, voiceCountLanguage: language, voiceCountOutput: "voice-only" as const,
      voiceCountPCMs: new Map([[1, roles(1)]]),
      sampleVolume: 1, samplePCMs: new Map([["0-0", { pcm: new Float32Array([0.02]), trimStartMs: 0, trimDurationMs: 0 }]]) };
    const pcm = renderMeasure(params) as Float32Array;
    expect(pcm[0]).toBeCloseTo(0.021);
    expect(pcm[4410]).toBe(0);
    expect(await renderMeasureAbortable(params)).toEqual(pcm);
    const mixed = renderMeasure({ ...params, voiceCountOutput: "mixed" }) as Float32Array;
    expect(mixed[0]).toBeCloseTo(0.121);
    expect(mixed[4410]).toBeCloseTo(0.1);
    const off = renderMeasure({ ...params, voiceCountLanguage: "off" }) as Float32Array;
    expect(off[0]).toBeCloseTo(0.12);
    expect(off[4410]).toBeCloseTo(0.1);
    const beatMixedBeats = renderMeasure({
      ...params,
      schedule: [{ ...slot(0, 0), time: 0 }, { ...slot(0, 1), time: 100 }],
      voiceCountOutput: "beat-mixed-beats",
      voiceCountPCMs: new Map([[1, roles(1)], [2, roles(2)]]),
    }) as Float32Array;
    // Main beat (t=0): sample(0.02) + click(0.1) + voice(0.001) = 0.121
    expect(beatMixedBeats[0]).toBeCloseTo(0.121);
    // Subdivision (t=100ms): neither click nor voice
    expect(beatMixedBeats[4410]).toBe(0);
  });
  it("voice-only respects metro-off while independent samples retain their channel", async () => {
    const params = { ...base, schedule: [{ ...slot(0), time: 0 }], measureDurationMs: 500,
      voiceCountLanguage: "ko" as const, voiceCountOutput: "voice-only" as const,
      voiceCountPCMs: new Map([[1, roles(1)]]),
      metroChannelsByBeat: { "0": "off" as const }, sampleVolume: 1,
      sampleChannels: { "0-0": "right" as const },
      samplePCMs: new Map([["0-0", { pcm: new Float32Array([0.02]), trimStartMs: 0, trimDurationMs: 0 }]]) };
    const pcm = renderMeasure(params) as { left: Float32Array; right: Float32Array };
    expect(pcm.left.every(v => v === 0)).toBe(true);
    expect(pcm.right[0]).toBeCloseTo(0.02);
    expect(await renderMeasureAbortable(params)).toEqual(pcm);
  });
  it("speaks once per primary slot and preserves a muted first beat", async () => {
    const schedule = [slot(0, 0, "mute"), slot(0, 1, "strong"), slot(1), slot(1, 0, "strong", 1)];
    const params = { ...base, schedule, measureDurationMs: 2000, voiceCountLanguage: "ko" as const,
      voiceCountPCMs: new Map([[2, roles(2)]]) };
    const sync = renderMeasure(params) as Float32Array;
    const asyncPCM = await renderMeasureAbortable(params) as Float32Array;
    expect(asyncPCM).toEqual(sync);
    expect(sync[0]).toBe(0);
    expect(sync[Math.round(125 / 1000 * 44100)]).toBeCloseTo(0.006);
    // Layer 1 adds zero speech; the basic slot is normal, hence low emphasis.
    expect(sync[Math.round(500 / 1000 * 44100)]).toBeCloseTo(0.002);
  });
  it("keeps all dense 240 BPM × nine-slot onsets without changing tempo", async () => {
    const schedule = Array.from({ length: 9 }, (_, sub) => ({ ...slot(0, sub), time: sub * 250 / 9 }));
    const pcm = await renderMeasureAbortable({ ...base, schedule, measureDurationMs: 250,
      voiceCountLanguage: "en", voiceCountPCMs: new Map(Array.from({ length: 9 }, (_, n) => [n + 1, roles(n + 1)])) }) as Float32Array;
    expect(pcm.length).toBe(Math.ceil(250 / 1000 * 44100) * 2);
    schedule.forEach((tick, n) => expect(pcm[Math.round(tick.time / 1000 * 44100)]).toBeCloseTo((n + 1) * 0.001));
  });
  it("preserves long speech tails over very short looping units, both channels", async () => {
    const tail = new Float32Array(20000).fill(0.001);
    const params = { ...base, schedule: [{ ...slot(0), time: 0 }], measureDurationMs: 100,
      metronomeChannel: "right" as const, voiceCountLanguage: "ko" as const,
      voiceCountPCMs: new Map([[1, { strong: tail, high: tail, low: tail }]]) };
    const sync = renderMeasure(params) as { left: Float32Array; right: Float32Array };
    const asyncPCM = await renderMeasureAbortable(params) as typeof sync;
    expect(asyncPCM).toEqual(sync);
    expect(sync.left.every(v => v === 0)).toBe(true);
    expect(sync.right.every(v => v > 0)).toBe(true);
    expect(Math.max(...sync.right)).toBeLessThanOrEqual(AUDIO_OUTPUT_CEILING);
  });
  it("fails explicitly on missing speech and rejects a cancelled render", async () => {
    const params = { ...base, schedule: [slot(0)], measureDurationMs: 500, voiceCountLanguage: "en" as const };
    expect(() => renderMeasure(params)).toThrow(/Voice count PCM unavailable/);
    const controller = new AbortController(); controller.abort();
    await expect(renderMeasureAbortable(params, controller.signal)).rejects.toThrow();
  });
});
