/** @jest-environment jsdom */
import React from "react";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { TotSoundMatch } from "@/components/sync/TotSoundMatch";
import { getTotMatch, isTotMatchStale, matchedStartAt, setTotMatch } from "@/lib/sync/matched-start";
import { loadClockedLoop, planClockedStart } from "@/lib/sync/clocked-output";
import { readOwnDelays } from "@/lib/sync/own-delay";

const mockSource = { start: jest.fn(), stop: jest.fn(), connect: jest.fn(), buffer: null, loop: false };
const mockContext = {
  currentTime: 3, state: "running", destination: {},
  createBuffer: () => ({ copyToChannel: jest.fn() }),
  createGain: () => ({ gain: { value: 1 }, connect: jest.fn(), disconnect: jest.fn() }),
  createBufferSource: () => mockSource,
};
jest.mock("expo-file-system", () => ({
  File: class {
    async bytes() {
      const bytes = new Uint8Array(44 + 2000);
      const view = new DataView(bytes.buffer);
      const text = (at: number, value: string) => [...value].forEach((c, i) => { bytes[at + i] = c.charCodeAt(0); });
      text(0, "RIFF"); text(8, "WAVE"); text(12, "fmt "); text(36, "data");
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, 1000, true); view.setUint16(34, 16, true); view.setUint32(40, 2000, true);
      return bytes;
    }
  },
}));
const mockStop = jest.fn();
const mockLetGo = jest.fn();
const mockStart = jest.fn();
const mockListen = jest.fn();
const mockOwn = jest.fn();
jest.mock("@/lib/sync/sync-audio", () => ({
  SoundMatchError: class extends Error { reason: string; constructor(reason: string) { super(reason); this.reason = reason; } },
  getSyncContext: async () => mockContext,
  holdSyncOutput: () => mockLetGo,
  measureOutputClock: async () => 0,
  startTones: (...args: any[]) => mockStart(...args),
  listenForTones: (...args: any[]) => mockListen(...args),
  measureOwnRoundTrip: (...args: any[]) => mockOwn(...args),
}));
jest.mock("@/lib/permissions", () => ({ ensurePermission: async () => true }));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "ko", t: (key: string) => key }) }));
jest.mock("@/contexts/ThemeContext", () => ({ useTheme: () => ({ colors: {
  background: "#111111", border: "#333333", text: "#FFFFFF", textSecondary: "#CCCCCC", accent: "#E5B94E", danger: "#E5484D",
} }) }));

beforeEach(() => {
  jest.clearAllMocks();
  mockStart.mockResolvedValue(mockStop);
  mockOwn.mockResolvedValue({ lateMs: 120, spreadMs: 0, used: 6 });
  mockListen.mockResolvedValue({ lateMs: 83, spreadMs: 0, used: 6 });
});
afterEach(() => { cleanup(); setTotMatch(null); });

it("lets the reference phone sound alone with its own hand adjustment", async () => {
  const view = render(<TotSoundMatch soundOffset={3} />);
  fireEvent.click(view.getByTestId("tot-sound-match"));
  fireEvent.click(view.getByTestId("sound-match-reference"));
  await act(async () => { fireEvent.click(view.getByTestId("sound-match-sound")); });
  expect(mockStart.mock.calls[0][1]()).toBe(3);
  expect(getTotMatch()).toMatchObject({ role: "reference", shiftMs: 0 });
  fireEvent.click(view.getByTestId("sound-match-sound"));
  expect(mockStop).toHaveBeenCalledTimes(1);
});

it("measures the phone once, then matches silently and follows 1 ms changes while checking", async () => {
  const view = render(<TotSoundMatch soundOffset={0} />);
  fireEvent.click(view.getByTestId("tot-sound-match"));
  fireEvent.click(view.getByTestId("sound-match-member"));
  await waitFor(() => view.getByTestId("sound-match-measure"));
  await act(async () => { fireEvent.click(view.getByTestId("sound-match-measure")); });
  await act(async () => { fireEvent.click(view.getByTestId("sound-match-listen")); });
  expect(mockStart).not.toHaveBeenCalled();
  expect(view.getByTestId("sound-match-result").textContent).toContain("-37 ms");
  await act(async () => { fireEvent.click(view.getByTestId("sound-match-check")); });
  const shift = mockStart.mock.calls[0][1];
  view.rerender(<TotSoundMatch soundOffset={-1} />);
  expect(shift()).toBe(-38);
  view.unmount();
  expect(mockStop).toHaveBeenCalled();
});

it("applies a match to the scheduled start until the clock is changed", () => {
  const match = { role: "member" as const, shiftMs: -37, wallOffsetMs: 1000 };
  expect(matchedStartAt(5000, match, 1002)).toBe(3963);
  expect(isTotMatchStale(match, 1002)).toBe(false);
  expect(isTotMatchStale(match, 1100)).toBe(true);
  expect(matchedStartAt(5000, match, 1100)).toBe(3863);
});

it("drops damaged saved delays", () => {
  expect(readOwnDelays({ output: "x", delays: { speaker: "1", earphones: 40 }, fine: { speaker: 900 } }))
    .toEqual({ output: "speaker", delays: { earphones: 40 }, fine: {}, room: {}, roomKey: "" });
});

it("joins a missed start in phase instead of shifting the beat", () => {
  expect(planClockedStart(10, 8, 2)).toEqual({ when: 10, offset: 0 });
  const late = planClockedStart(10, 15, 2);
  expect(late.when).toBeCloseTo(15.08);
  expect(late.offset).toBeCloseTo(1.08);
});

it("keeps the screen on the shared time while only the sound moves", async () => {
  const output = await (await loadClockedLoop(
    { uri: "file:///loop.wav", player: { volume: 0.5 }, stop: jest.fn(), release: jest.fn() } as any,
  ))(5000, -40);
  await output.playAndConfirm();
  expect(mockSource.start.mock.calls[0][0]).toBeCloseTo(4.96);
  mockContext.currentTime = 5.25;
  expect(output.getPositionSeconds!()).toBeCloseTo(0.25);
  output.endAtLoopBoundary!(0.75, 0.5);
  expect(mockSource.stop.mock.calls[0][0]).toBeCloseTo(5.96);
  expect(mockLetGo).not.toHaveBeenCalled();
  output.release();
  expect(mockLetGo).toHaveBeenCalledTimes(1);
});
