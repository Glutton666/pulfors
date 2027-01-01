import { Platform } from "react-native";
import { outputDelay } from "@/lib/output-delay";
import {
  prependSilenceToWavBytes,
  createScheduledPrerollNativeOutput,
} from "@/lib/native-scheduled-preroll";
import type { NativeOutputResource, NativePlayer } from "@/lib/native-audio-output";

function makeTestWav(sampleRate: number, channels: number, numFrames: number): Uint8Array {
  const bytesPerFrame = channels * 2;
  const dataSize = numFrames * bytesPerFrame;
  const buf = new Uint8Array(44 + dataSize);
  const v = new DataView(buf.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  v.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * bytesPerFrame, true);
  v.setUint16(32, bytesPerFrame, true);
  v.setUint16(34, 16, true);
  writeStr(36, "data");
  v.setUint32(40, dataSize, true);
  // Put a distinct non-zero impulse on frame 0
  for (let ch = 0; ch < channels; ch++) {
    v.setInt16(44 + ch * 2, 16000, true);
  }
  return buf;
}

describe("prependSilenceToWavBytes", () => {
  it("prepends exact silent PCM frames for mono WAV and preserves impulse at sample offset", () => {
    const src = makeTestWav(44100, 1, 100);
    const res = prependSilenceToWavBytes(src, 500);
    expect(res.sampleRate).toBe(44100);
    expect(res.channels).toBe(1);
    expect(res.leadInSeconds).toBeCloseTo(0.5, 5);
    expect(res.loopDurationSeconds).toBeCloseTo(100 / 44100, 5);

    const silenceFrames = Math.round(0.5 * 44100);
    expect(res.wavBytes.byteLength).toBe(44 + (silenceFrames + 100) * 2);

    const view = new DataView(res.wavBytes.buffer);
    expect(view.getUint32(40, true)).toBe((silenceFrames + 100) * 2);
    // All silence frames are strictly 0
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(44 + (silenceFrames - 1) * 2, true)).toBe(0);
    // Original beat-1 impulse lands on the exact target sample
    expect(view.getInt16(44 + silenceFrames * 2, true)).toBe(16000);
  });

  it("preserves stereo channel layout when prepending silence", () => {
    const src = makeTestWav(48000, 2, 240);
    const res = prependSilenceToWavBytes(src, 250);
    const silenceFrames = Math.round(0.25 * 48000);
    expect(res.channels).toBe(2);
    expect(res.wavBytes.byteLength).toBe(44 + (silenceFrames + 240) * 4);
    const view = new DataView(res.wavBytes.buffer);
    expect(view.getInt16(44 + silenceFrames * 4, true)).toBe(16000);
    expect(view.getInt16(44 + silenceFrames * 4 + 2, true)).toBe(16000);
  });
});

describe("createScheduledPrerollNativeOutput", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("reports negative position during silence pre-roll, hands off to loop player, and cleans up temp file", async () => {
    jest.useFakeTimers();

    const loopPlayer = {
      loop: true,
      volume: 0.8,
      playing: false,
      currentTime: 0,
      play: jest.fn(() => {
        loopPlayer.playing = true;
      }),
      pause: jest.fn(() => {
        loopPlayer.playing = false;
      }),
      release: jest.fn(),
    } as unknown as NativePlayer;

    const leadPlayer = {
      loop: false,
      volume: 0,
      playing: false,
      currentTime: 0,
      play: jest.fn(() => {
        leadPlayer.playing = true;
      }),
      pause: jest.fn(() => {
        leadPlayer.playing = false;
      }),
      release: jest.fn(),
    } as unknown as NativePlayer;

    const loopOutput: NativeOutputResource = {
      player: loopPlayer,
      uri: "file:///cache/loop.wav",
      stop: jest.fn(() => loopPlayer.pause()),
      release: jest.fn(() => loopPlayer.release()),
      setVolume: jest.fn((v) => {
        loopPlayer.volume = v;
      }),
      isRunning: () => loopPlayer.playing,
      getPositionSeconds: () => loopPlayer.currentTime,
      endAtLoopBoundary: jest.fn(),
      playAndConfirm: jest.fn(async () => true),
    };

    const deleteTempUri = jest.fn();
    const wrapped = createScheduledPrerollNativeOutput(
      loopOutput,
      "file:///cache/tot_preroll.wav",
      0.5,
      1.0,
      {
        createPlayer: () => leadPlayer,
        confirmPlay: async (p) => {
          p.play();
          return true;
        },
        deleteTempUri,
      },
    );

    expect(leadPlayer.volume).toBe(0.8);
    expect(await wrapped.playAndConfirm()).toBe(true);

    // Mid-silence pre-roll: negative position
    (leadPlayer as any).currentTime = 0.2;
    expect(wrapped.getPositionSeconds()).toBeCloseTo(-0.3, 5);

    // Exact Beat 1 arrival
    (leadPlayer as any).currentTime = 0.5;
    expect(wrapped.getPositionSeconds()).toBeCloseTo(0, 5);

    // Volume update propagates to both players
    wrapped.setVolume(0.5);
    expect(leadPlayer.volume).toBe(0.5);
    expect(loopOutput.setVolume).toHaveBeenCalledWith(0.5);

    // After leadIn + loopDuration (1.5s), hands off to loopPlayer and cleans up lead player + temp file
    jest.advanceTimersByTime(1500);
    expect(loopPlayer.play).toHaveBeenCalledTimes(1);
    expect(leadPlayer.release).toHaveBeenCalledTimes(1);
    expect(deleteTempUri).toHaveBeenCalledWith("file:///cache/tot_preroll.wav");

    (loopPlayer as any).currentTime = 0.25;
    expect(wrapped.getPositionSeconds()).toBeCloseTo(0.25, 5);

    wrapped.release();
    expect(loopOutput.release).toHaveBeenCalledTimes(1);
  });
});

/** A player whose sound starts late after play() and again after every jump. */
function slowPlayer(startLagMs: number, seekCostMs: number) {
  let base = 0;
  let runsFrom = Infinity;
  const player = {
    volume: 1, loop: false, playing: false,
    get currentTime() { return base + Math.max(0, performance.now() - runsFrom) / 1000; },
    play: jest.fn(() => { player.playing = true; runsFrom = performance.now() + startLagMs; }),
    pause: jest.fn(() => { player.playing = false; }),
    release: jest.fn(),
    seekTo: jest.fn(async (seconds: number) => { base = seconds; runsFrom = performance.now() + seekCostMs; }),
  };
  return player;
}

const endLoop = jest.fn();
function scheduled(lead: ReturnType<typeof slowPlayer>, leadIn: number, loopSeconds: number) {
  const loopStartedAt: number[] = [];
  const loop = { volume: 1, playing: false, currentTime: 0, pause: jest.fn(),
    play: jest.fn(() => { loopStartedAt.push(performance.now()); }) };
  const beatOneAt = performance.now() + leadIn * 1000;
  const output = createScheduledPrerollNativeOutput(
    { player: loop, uri: "file:///loop.wav", stop: jest.fn(), release: jest.fn(), endAtLoopBoundary: endLoop } as unknown as NativeOutputResource,
    "file:///lead.wav", leadIn, loopSeconds,
    {
      createPlayer: () => lead as unknown as NativePlayer,
      confirmPlay: async (player) => { player.play(); return true; },
      deleteTempUri: jest.fn(), beatOneAt,
    },
  );
  return { output, beatOneAt, loopStartedAt };
}

describe("slow first playback", () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it.each([
    [300, 60], [150, 90], [600, 120], [60, 40],
  ])("lands beat one on time when sound starts %i ms late and a jump costs %i ms", async (lag, cost) => {
    const lead = slowPlayer(lag, cost);
    const { output, beatOneAt } = scheduled(lead, 2.4, 4);
    await output.playAndConfirm!();
    await jest.advanceTimersByTimeAsync(beatOneAt - performance.now());
    expect(Math.abs(output.getPositionSeconds())).toBeLessThan(0.013);
    expect(lead.seekTo.mock.calls.length).toBeLessThanOrEqual(3);
    output.release();
  });

  it("leaves a prompt player alone", async () => {
    const lead = slowPlayer(5, 100);
    const { output } = scheduled(lead, 2.4, 4);
    await output.playAndConfirm!();
    await jest.advanceTimersByTimeAsync(2400);
    expect(lead.seekTo).not.toHaveBeenCalled();
    output.release();
  });

  it("never jumps when beat one is too close to recover", async () => {
    const lead = slowPlayer(200, 100);
    const { output } = scheduled(lead, 0.6, 4);
    await output.playAndConfirm!();
    await jest.advanceTimersByTimeAsync(700);
    expect(lead.seekTo).not.toHaveBeenCalled();
    output.release();
  });

  it("starts the loop where the first pass ends, once", async () => {
    const lead = slowPlayer(80, 60);
    const { output, beatOneAt, loopStartedAt } = scheduled(lead, 2.4, 4);
    await output.playAndConfirm!();
    await jest.advanceTimersByTimeAsync(7000);
    expect(loopStartedAt).toHaveLength(1);
    // Called early by the measured start lag, so the loop is heard on the beat.
    expect(Math.abs(loopStartedAt[0] + 80 - (beatOneAt + 4000))).toBeLessThan(20);
    output.release();
  });

  it("stops measuring after a cancel", async () => {
    const lead = slowPlayer(300, 60);
    const { output, loopStartedAt } = scheduled(lead, 2.4, 4);
    await output.playAndConfirm!();
    output.release();
    await jest.advanceTimersByTimeAsync(7000);
    expect(lead.seekTo).not.toHaveBeenCalled();
    expect(loopStartedAt).toHaveLength(0);
  });
});

describe("ending after a pass", () => {
  const platform = Platform.OS as string;
  beforeEach(() => { jest.useFakeTimers(); Object.assign(Platform, { OS: "android" }); endLoop.mockClear(); });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); Object.assign(Platform, { OS: platform }); });

  it("keeps the last notes when most of the start lag was loading", async () => {
    jest.spyOn(outputDelay, "getRemembered").mockReturnValue(30);
    const lead = slowPlayer(200, 60);
    const { output, beatOneAt } = scheduled(lead, 2.4, 4);
    await output.playAndConfirm();
    await jest.advanceTimersByTimeAsync(beatOneAt - performance.now() + 500);
    output.endAtLoopBoundary(1.5, 2);
    await jest.advanceTimersByTimeAsync(1500 - 110);
    expect(lead.volume).toBe(1);
    await jest.advanceTimersByTimeAsync(80);
    expect(lead.volume).toBe(0);
  });

  it("mutes before Android takes the next pass's click, which is ahead of what is heard", async () => {
    const lead = slowPlayer(120, 60);
    const { output, beatOneAt } = scheduled(lead, 2.4, 4);
    await output.playAndConfirm();
    await jest.advanceTimersByTimeAsync(beatOneAt - performance.now() + 500);
    output.endAtLoopBoundary(1.5, 2);
    await jest.advanceTimersByTimeAsync(1500 - 250);
    expect(lead.volume).toBe(1);
    await jest.advanceTimersByTimeAsync(120);
    expect(lead.volume).toBe(0);
  });

  it("does the same for the loop that took over early", async () => {
    const { output, beatOneAt } = scheduled(slowPlayer(120, 60), 2.4, 4);
    await output.playAndConfirm();
    await jest.advanceTimersByTimeAsync(beatOneAt - performance.now() + 4500);
    output.endAtLoopBoundary(1.5, 2);
    expect(endLoop.mock.calls[0][0]).toBeCloseTo(1.4, 2);
  });
});
