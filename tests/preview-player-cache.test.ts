/** @jest-environment node */
import { createPreviewPlayerCache, PREVIEW_PLAYER_LIMIT } from "@/lib/preview-player-cache";

const mockMade: { source: number; play: jest.Mock; pause: jest.Mock; remove: jest.Mock; seekTo: jest.Mock }[] = [];
jest.mock("expo-audio", () => ({
  createAudioPlayer: (source: number) => {
    const player = { source, play: jest.fn(), pause: jest.fn(), remove: jest.fn(), seekTo: jest.fn() };
    mockMade.push(player);
    return player;
  },
}));

const held = () => mockMade.filter(player => player.remove.mock.calls.length === 0).map(player => player.source);

beforeEach(() => { mockMade.length = 0; });

it("holds only a few players however many sounds are heard", () => {
  const cache = createPreviewPlayerCache();
  for (let source = 1; source <= 48; source += 1) {
    cache.play(source, "test");
    expect(held().length).toBeLessThanOrEqual(PREVIEW_PLAYER_LIMIT);
  }
  expect(held()).toEqual([46, 47, 48]);
});

it("keeps the sounds in use and drops the one heard longest ago", () => {
  const cache = createPreviewPlayerCache();
  [1, 2, 3, 1, 4].forEach(source => cache.play(source, "test"));
  expect(held()).toEqual([1, 3, 4]);
});

it("plays a prepared or repeated sound from its start with the same player", () => {
  const cache = createPreviewPlayerCache();
  cache.prepare(1);
  cache.play(1, "test");
  cache.play(1, "test");
  expect(mockMade).toHaveLength(1);
  expect(mockMade[0].seekTo).toHaveBeenCalledTimes(2);
  expect(mockMade[0].play).toHaveBeenCalledTimes(2);
});

it("gives every player back on release", () => {
  const cache = createPreviewPlayerCache();
  [1, 2].forEach(source => cache.play(source, "test"));
  cache.release();
  expect(held()).toEqual([]);
});
