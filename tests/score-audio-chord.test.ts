import { playChord, previewScoreDrum, stopPreviewNote } from "../lib/score-audio";

const audioStub = require("../tests/_stubs/expo-audio") as { createAudioPlayer: jest.Mock };
type FakePlayer = { volume: number; play: jest.Mock; pause: jest.Mock; remove: jest.Mock; release: jest.Mock };
let players: FakePlayer[] = [];
audioStub.createAudioPlayer = jest.fn(() => {
  const player = { volume: 1, play: jest.fn(), pause: jest.fn(), remove: jest.fn(), release: jest.fn() };
  players.push(player);
  return player;
});
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

beforeEach(() => { jest.useFakeTimers(); players = []; });
afterEach(() => { stopPreviewNote(); jest.useRealTimers(); });

// A note file peaks at 0.6, so the chord peaks at the summed volumes x 0.6.
test.each([[[48, 52, 55]], [[48, 52, 55, 58]]])("chord %j stays under full scale", async (notes) => {
  playChord(notes);
  await flush();
  expect(players).toHaveLength(notes.length);
  expect(players.reduce((sum, { volume }) => sum + volume * 0.6, 0)).toBeLessThanOrEqual(0.9001);
});

test("a single held note keeps the volume it was asked for", async () => {
  playChord([60], 900, 0.58);
  await flush();
  expect(players[0].volume).toBe(0.58);
});

test("players are freed once when the chord ends, and when it is cut off", async () => {
  playChord([48, 52, 55], 1050);
  await flush();
  jest.advanceTimersByTime(1000);
  for (const player of players) expect(player.release).not.toHaveBeenCalled();
  jest.advanceTimersByTime(200);
  stopPreviewNote();
  for (const player of players) expect(player.release).toHaveBeenCalledTimes(1);

  players = [];
  playChord([48, 52, 55], 1050);
  await flush();
  stopPreviewNote();
  for (const player of players) expect(player.release).toHaveBeenCalledTimes(1);
});

test("a drum hit frees its player too", async () => {
  previewScoreDrum("snare");
  await flush();
  jest.advanceTimersByTime(1000);
  expect(players[0].release).toHaveBeenCalledTimes(1);
});
