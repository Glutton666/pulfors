import { createTone, createToneDetector, toneKindAt } from "@/lib/sync/tone";
import { resolveMatch, soundShiftMs, type TimedArrival } from "@/lib/sync/match";
import { createClockMap } from "@/lib/sync/clock-map";

const RATE = 44100;

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** A room recording: tones once a second, first at `firstMs`, plus noise and a louder echo. */
function record(seconds: number, firstMs: number, firstIndex: number, options: { noise: number; level: number; echo?: { ms: number; gain: number } }) {
  const out = new Float32Array(Math.round(seconds * RATE));
  const random = seeded(7);
  for (let i = 0; i < out.length; i++) out[i] = (random() + random() + random() - 1.5) * options.noise;
  const add = (kind: "up" | "down", atMs: number, gain: number) => {
    const tone = createTone(kind, RATE);
    // Linear interpolation is enough to place a tone between two samples.
    const start = (atMs / 1000) * RATE;
    const whole = Math.floor(start);
    const part = start - whole;
    for (let i = 0; i <= tone.length; i++) {
      const value = (tone[i] ?? 0) * (1 - part) + (tone[i - 1] ?? 0) * part;
      if (whole + i < out.length) out[whole + i] += value * gain;
    }
  };
  for (let n = 0; firstMs + n * 1000 < seconds * 1000 - 100; n++) {
    add(toneKindAt(firstIndex + n), firstMs + n * 1000, options.level);
    if (options.echo) add(toneKindAt(firstIndex + n), firstMs + n * 1000 + options.echo.ms, options.level * options.echo.gain);
  }
  return out;
}

function hear(recording: Float32Array): TimedArrival[] {
  const detector = createToneDetector(RATE);
  const found: TimedArrival[] = [];
  for (let i = 0; i < recording.length; i += 2048) {
    for (const item of detector.push(recording.subarray(i, i + 2048))) {
      found.push({ kind: item.kind, atMs: (item.frame / RATE) * 1000 });
    }
  }
  return found;
}

describe("matching tone detection", () => {
  it("locates every quiet tone within a tenth of a millisecond", () => {
    const heard = hear(record(10, 412.37, 0, { noise: 0.02, level: 0.05 }));
    expect(heard.length).toBeGreaterThanOrEqual(8);
    heard.forEach((item, n) => {
      expect(item.kind).toBe(toneKindAt(n));
      expect(Math.abs(item.atMs - (412.37 + n * 1000))).toBeLessThan(0.1);
    });
  });

  it("uses the direct sound when an echo is louder", () => {
    const heard = hear(record(8, 300, 2, { noise: 0.01, level: 0.1, echo: { ms: 6, gain: 1.5 } }));
    expect(heard.length).toBeGreaterThanOrEqual(6);
    heard.forEach((item, n) => expect(Math.abs(item.atMs - (300 + n * 1000))).toBeLessThan(0.3));
  });

  it("reports nothing for plain noise", () => {
    expect(hear(record(8, 1e9, 0, { noise: 0.2, level: 0 }))).toEqual([]);
  });

  it("finds tones wherever they fall between analysis windows", () => {
    for (const first of [5, 180, 350, 520, 690, 860]) {
      const heard = hear(record(9, first, 0, { noise: 0.01, level: 0.1 }));
      // The very first tone may start before the first usable sample.
      const times = heard.map((item) => Math.round(item.atMs - first));
      for (const expected of [1000, 2000, 3000, 4000, 5000, 6000]) expect(times).toContain(expected);
      expect(new Set(times).size).toBe(times.length);
    }
  });
});

describe("match result", () => {
  const arrivals = (late: number, count: number, from = 0): TimedArrival[] =>
    Array.from({ length: count }, (_, n) => ({ kind: toneKindAt(from + n), atMs: (from + n) * 1000 + late }));

  it("recovers clock differences beyond one second, early or late", () => {
    for (const late of [37.4, -640, 1480, -1810]) {
      expect(resolveMatch(arrivals(late, 7, 3))!.lateMs).toBeCloseTo(late, 6);
    }
  });

  it("waits until a rising tone names the second", () => {
    expect(resolveMatch(arrivals(20, 3, 1))).toBeNull();
    expect(resolveMatch(arrivals(20, 4, 1))!.lateMs).toBeCloseTo(20, 6);
  });

  it("ignores stray readings", () => {
    const list = arrivals(50, 7);
    list[3] = { ...list[3], atMs: list[3].atMs + 9 };
    const result = resolveMatch(list)!;
    expect(result.lateMs).toBeCloseTo(50, 6);
    expect(result.used).toBe(6);
  });

  it("cancels the microphone delay, leaving clocks and output delays", () => {
    const reference = { output: 40 };
    const member = { output: 95, microphone: 21, clockAhead: 130 };
    const late = member.clockAhead + reference.output + member.microphone;
    const roundTrip = member.output + member.microphone;
    const shift = soundShiftMs(late, roundTrip);
    // Member starts at its own clock T + shift; reference at its own clock T.
    const memberHeardAt = -member.clockAhead + shift + member.output;
    expect(memberHeardAt).toBeCloseTo(reference.output, 9);
  });
});

it("trusts the least delayed clock reading and forgets old ones", () => {
  const map = createClockMap(1000);
  expect(map.delta()).toBeNull();
  map.add(100, 60);
  map.add(200, 165);
  map.add(300, 258);
  expect(map.delta()).toBe(35);
  map.add(1500, 1455);
  expect(map.delta()).toBe(45);
});
