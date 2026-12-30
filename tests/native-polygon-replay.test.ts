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
