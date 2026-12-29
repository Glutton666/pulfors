/** @jest-environment jsdom */
import { Platform } from "react-native";
import { playWebRenderedLoop } from "@/lib/audio-renderer";

const SECOND = 44_100;
let now = 10;
const start = jest.fn();
const stop = jest.fn();
const node = () => ({ connect: jest.fn(), disconnect: jest.fn(), gain: { value: 1 } });

class FakeAudioContext {
  state = "running";
  destination = {};
  get currentTime() { return now; }
  createGain = node;
  createBufferSource = () => ({ ...node(), start, stop });
  createBuffer = (_channels: number, length: number, rate: number) => ({
    duration: length / rate, getChannelData: () => new Float32Array(length),
  });
}

beforeAll(() => {
  (Platform as unknown as { OS: string }).OS = "web";
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
});
beforeEach(() => { now = 10; start.mockClear(); stop.mockClear(); });

const play = (offset: number) =>
  playWebRenderedLoop(new Float32Array(3 * SECOND), undefined, "both", 1, 11, true, offset);

it("begins inside the loop and counts position and boundaries from the loop's own start", () => {
  const loop = play(2);
  expect(start).toHaveBeenCalledWith(11, 2);
  now = 11;
  expect(loop.getPositionSeconds!()).toBeCloseTo(2);
  expect(loop.getNextBoundaryTime!()).toBeCloseTo(12);
  now = 12.5;
  expect(loop.getNextBoundaryTime!()).toBeCloseTo(15);
});

it("ends on the pass end after beginning inside the loop", () => {
  const loop = play(2);
  now = 11.25;
  loop.endAtLoopBoundary?.(0.75, 3);
  expect(stop.mock.calls[0][0]).toBeCloseTo(12);
});

it.each([0, 3, -1])("plays from the beginning for an offset outside the loop (%s)", (offset) => {
  play(offset);
  expect(start).toHaveBeenCalledWith(11, 0);
});
