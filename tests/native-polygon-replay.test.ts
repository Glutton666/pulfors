import { createNativeAudioOutput } from "@/lib/native-audio-output";
import { setPoolSources } from "@/hooks/useLeveledPolygonPools";

/** Behaves like the Android player: after its end, only a rewind or a new source brings sound back. */
class FakePlayer {
  volume = 1;
  wantsPlay = false;
  ended = false;
  /** One entry per time this player was heard. */
  constructor(private heard: string[], private name: string) {}
  private sound() { if (this.wantsPlay && !this.ended) { this.heard.push(this.name); this.ended = true; } }
  play() { this.wantsPlay = true; this.sound(); }
  pause() { this.wantsPlay = false; }
  async seekTo(_seconds: number) { this.ended = false; this.sound(); }
  replace(_source: unknown) { this.ended = false; this.sound(); }
  get currentTime() { return this.ended ? 0.12 : 0; }
  release() {}
}

jest.mock("expo-audio", () => ({ createAudioPlayer: jest.fn() }));

const makePool = (heard: string[]) => Object.fromEntries(["strong", "high", "low"].flatMap(role =>
  ["A", "B", "C", "D"].map(slot => [`${role}${slot}`, new FakePlayer(heard, `${role}${slot}`)]))) as never;

it("keeps sounding after every player of a polygon sound was used once", () => {
  const heard: string[] = [];
  const pool = makePool(heard);
  const output = createNativeAudioOutput();
  const cursors = new Map<string, number>();
  for (let hit = 1; hit <= 40; hit++) {
    expect(output.polygon({ classic: pool }, "classic", hit % 4 === 1 ? "high" : "low", 1, cursors)).toBe(true);
    expect(heard).toHaveLength(hit);
  }
});

it("starts again after a stop, also with players another mode has used", () => {
  const heard: string[] = [];
  const pool = makePool(heard);
  const output = createNativeAudioOutput();
  const cursors = new Map<string, number>();
  for (let round = 0; round < 3; round++) {
    for (const player of Object.values(pool) as FakePlayer[]) { player.play(); player.pause(); }
    heard.length = 0;
    for (let hit = 0; hit < 5; hit++) output.polygon({ classic: pool }, "classic", "high", 1, cursors);
    expect(heard).toHaveLength(5);
    output.stopPool(pool);
  }
});

it("makes no sound by itself when the files are exchanged", () => {
  const heard: string[] = [];
  const pool = makePool(heard);
  const output = createNativeAudioOutput();
  const cursors = new Map<string, number>();
  for (let hit = 0; hit < 6; hit++) output.polygon({ classic: pool }, "classic", "high", 1, cursors);
  setPoolSources(pool, { strong: 1, high: 2, low: 3 } as never);
  expect(heard).toHaveLength(6);
  output.polygon({ classic: pool }, "classic", "high", 1, cursors);
  expect(heard).toHaveLength(7);
});

/** Its sound is over a while after the start, and a rewind before that cuts it off. */
class RingingPlayer {
  volume = 1;
  duration = 0.02;
  isLoaded = true;
  private at: number | null = null;
  private wantsPlay = false;
  constructor(private log: { heard: number; cut: number }) {}
  play() { this.wantsPlay = true; if (this.at === null) { this.at = performance.now(); this.log.heard++; } }
  pause() { if (this.wantsPlay && this.at !== null && performance.now() - this.at < 130) this.log.cut++; this.wantsPlay = false; }
  async seekTo() { this.at = null; }
  get currentTime() { return this.at === null || performance.now() === this.at ? 0 : 0.02; }
}

it("keeps every sound when four of the same kind start together", () => {
  jest.useFakeTimers();
  const log = { heard: 0, cut: 0 };
  const pool = Object.fromEntries(["strong", "high", "low"].flatMap(role =>
    ["A", "B", "C", "D"].map(slot => [`${role}${slot}`, new RingingPlayer(log)]))) as never;
  const output = createNativeAudioOutput();
  const cursors = new Map<string, number>();
  // One bar of a split shape over three others, as played on the phone.
  const bar = [0, 0, 0, 0, 466, 930, 930, 1240, 1395, 1550, 1860, 1860, 1860, 2093];
  for (let round = 0; round < 5; round++) {
    let at = 0;
    for (const next of bar) {
      jest.advanceTimersByTime(next - at);
      at = next;
      output.polygon({ classic: pool }, "classic", "high", 1, cursors);
    }
    jest.advanceTimersByTime(2791 - at);
  }
  expect(log).toEqual({ heard: bar.length * 5, cut: 0 });
  expect(jest.getTimerCount()).toBe(0);
  jest.useRealTimers();
});

it("waits for loading before a start, but not forever", async () => {
  jest.useFakeTimers();
  const player = { loop: false, volume: 1, isLoaded: false, pause: jest.fn(), play: jest.fn() };
  (jest.requireMock("expo-audio").createAudioPlayer as jest.Mock).mockReturnValue(player);
  const output = createNativeAudioOutput().rendered("file:///a.wav");
  const done = jest.fn();
  void output.ready!().then(done);
  await jest.advanceTimersByTimeAsync(140);
  expect(done).not.toHaveBeenCalled();
  player.isLoaded = true;
  await jest.advanceTimersByTimeAsync(10);
  expect(done).toHaveBeenCalledTimes(1);
  player.isLoaded = false;
  void output.ready!().then(done);
  await jest.advanceTimersByTimeAsync(2000);
  expect(done).toHaveBeenCalledTimes(2);
  jest.useRealTimers();
});
