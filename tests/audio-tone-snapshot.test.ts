import {
  AUDIO_OUTPUT_CEILING,
  applyAudioToneSnapshot,
  createAudioToneSnapshot,
  readAudioToneSnapshot,
} from "@/lib/audio-tone-snapshot";
import { limitLinkedPCM } from "@/lib/metronome-tone-dsp";

describe("audio tone snapshots", () => {
  it("captures sanitized immutable settings without retaining input objects", () => {
    const defaultPosition = { x: 0.6, y: -0.2 };
    const positions = { wood: { x: -2, y: Number.NaN } };
    const snapshot = createAudioToneSnapshot({
      volume: 1,
      defaultSoundSet: "classic",
      defaultPosition,
      positions,
    });
    defaultPosition.x = 0;
    positions.wood.x = 0;

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.defaultTone.position)).toBe(true);
    expect(snapshot.defaultTone.position).toEqual({ x: 0.6, y: -0.2 });
    expect(snapshot.tones.wood.position).toEqual({ x: -1, y: 0 });
    expect(snapshot.boosted).toBe(false);
    expect(snapshot.outputGain).toBe(1);
    expect(snapshot.volume).toBe(1);
    expect(snapshot.renderGain).toBeCloseTo(3.6);
    expect(snapshot.realtimeGain).toBeCloseTo(3.6);
  });

  it("keeps volume between mute and 200%, and boosts only above 100%", () => {
    const muted = createAudioToneSnapshot({ volume: 0, defaultSoundSet: "classic" });
    const negative = createAudioToneSnapshot({ volume: -0.5, defaultSoundSet: "classic" });
    const full = createAudioToneSnapshot({ volume: 1, defaultSoundSet: "classic" });
    const boosted = createAudioToneSnapshot({ volume: 1.5, defaultSoundSet: "classic" });
    const beyond = createAudioToneSnapshot({ volume: 9, defaultSoundSet: "classic" });

    expect(muted.volume).toBe(0);
    expect(muted.outputGain).toBe(0);
    expect(muted.renderGain).toBe(0);
    expect(muted.realtimeGain).toBe(0);
    expect(negative.volume).toBe(0);
    expect(full.boosted).toBe(false);
    expect(boosted.boosted).toBe(true);
    expect(boosted.outputGain).toBe(1);
    expect(boosted.renderGain).toBeGreaterThan(full.renderGain);
    expect(beyond.volume).toBe(2);
  });

  it("makes a click clearly stronger above 100% without moving its strike or passing the ceiling", () => {
    const click = Float32Array.from({ length: 800 }, (_, i) => 0.95 * Math.sin(i / 4) * Math.exp(-i / 200));
    const render = (volume: number) => {
      const snapshot = createAudioToneSnapshot({ volume, defaultSoundSet: "classic" });
      const pcm = applyAudioToneSnapshot(click, snapshot) as Float32Array;
      return limitLinkedPCM(pcm.map((sample) => sample * snapshot.renderGain), snapshot.ceiling) as Float32Array;
    };
    const energyDb = (pcm: Float32Array) => 10 * Math.log10(pcm.reduce((sum, v) => sum + v * v, 0));
    const [full, half, top] = [render(1), render(1.5), render(2)];
    expect(energyDb(half)).toBeGreaterThan(energyDb(full) + 1.5);
    expect(energyDb(top)).toBeGreaterThan(energyDb(full) + 3);
    expect(energyDb(top)).toBeGreaterThan(energyDb(half));
    const onset = (pcm: Float32Array) => pcm.findIndex((v) => Math.abs(v) > 0.3);
    expect(Math.abs(onset(top) - onset(full))).toBeLessThanOrEqual(2);
    expect(Math.max(...top.map(Math.abs))).toBeLessThanOrEqual(AUDIO_OUTPUT_CEILING);
  });

  it("uses exact neutral identity for already-safe PCM without mutation", () => {
    const source = new Float32Array([0.2, -0.4, 0.1]);
    const snapshot = createAudioToneSnapshot({
      volume: 1,
      defaultSoundSet: "classic",
    });

    expect(readAudioToneSnapshot(snapshot).active).toBe(false);
    expect(applyAudioToneSnapshot(source, snapshot)).toBe(source);
    expect(source).toEqual(new Float32Array([0.2, -0.4, 0.1]));
  });

  it("produces finite linked stereo output under the ceiling without changing input", () => {
    const left = new Float32Array([2, Number.NaN, 0.4]);
    const right = new Float32Array([1, Number.POSITIVE_INFINITY, 0.2]);
    const originalLeft = new Float32Array(left);
    const originalRight = new Float32Array(right);
    const snapshot = createAudioToneSnapshot({
      volume: 1,
      defaultSoundSet: "classic",
      defaultPosition: { x: 0.8, y: 0.4 },
    });

    const result = applyAudioToneSnapshot({ left, right }, snapshot) as {
      left: Float32Array;
      right: Float32Array;
    };
    const values = [...result.left, ...result.right];
    expect(values.every(Number.isFinite)).toBe(true);
    expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(AUDIO_OUTPUT_CEILING);
    expect(left).toEqual(originalLeft);
    expect(right).toEqual(originalRight);
    expect(result.left[0] / result.right[0]).toBeCloseTo(2, 4);
  });
});