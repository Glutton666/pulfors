/** @jest-environment jsdom */
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { LandscapeMediaView } from "@/components/LandscapeMediaView";
import { LandscapeMediaPicker } from "@/components/LandscapeMediaPicker";
import { startMediaCountIn } from "@/lib/media-count-in";
import type { VideoDriver, VideoReading } from "@/lib/note-video";
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(), ImpactFeedbackStyle: {} }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
let mockAppStateChange: (state: string) => void;
jest.mock("react-native", () => ({ ...jest.requireActual("react-native"), AppState: {
  currentState: "active",
  addEventListener: (_: string, callback: (state: string) => void) => { mockAppStateChange = callback; return { remove: jest.fn() }; },
} }));
jest.mock("@/contexts/ThemeContext", () => ({ useTheme: () => ({ colors: {
  background: "#000", surface: "#222", border: "#444", accent: "#fb0", text: "#fff", textSecondary: "#aaa", textTertiary: "#999",
} }) }));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ t: (_: string, key: string) => key }) }));
let mockReading: (r: VideoReading) => void;
let mockRegister: (d: VideoDriver | null) => void;
let mockMounts = 0, mockUnmounts = 0;
const mockDriver = { play: jest.fn(), pause: jest.fn(), seek: jest.fn() };
jest.mock("@/components/NoteVideoPlayer", () => ({
  NoteVideoPlayer: ({ onDriver, onReading }: any) => {
    mockRegister = onDriver; mockReading = onReading;
    jest.requireActual<typeof import("react")>("react").useEffect(() => {
      mockMounts++; onDriver(mockDriver);
      onReading({ phase: "ready", seconds: 0, duration: 10, rate: 1 });
      return () => { mockUnmounts++; onDriver(null); };
    }, [onDriver, onReading]);
    return <div data-testid="video" />;
  },
}));
const media = { kind: "video" as const, source: { kind: "youtube" as const, videoId: "dQw4w9WgXcQ" } };
const reading = (phase: VideoReading["phase"]): VideoReading => ({ phase, seconds: 2, duration: 10, rate: 1 });
beforeEach(() => { jest.clearAllMocks(); mockMounts = 0; mockUnmounts = 0; });
afterEach(cleanup);
test("side changes keep one player and do not touch metronome transport", () => {
  const driverRef = { current: null as VideoDriver | null };
  const props = { media, active: true, driverRef, onEdit: jest.fn() };
  const view = render(<div style={{ flexDirection: "row" }}><LandscapeMediaView {...props} /></div>);
  fireEvent.click(view.getByTestId("landscape-media-play"));
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
  view.rerender(<div style={{ flexDirection: "row-reverse" }}><LandscapeMediaView {...props} /></div>);
  expect(mockMounts).toBe(1); expect(mockUnmounts).toBe(0);
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
  view.unmount(); expect(mockDriver.pause).toHaveBeenCalled(); expect(driverRef.current).toBeNull();
});
test("deactivation pauses without remounting or auto-resuming, including late callbacks", () => {
  const props = { media, driverRef: { current: null as VideoDriver | null }, onEdit: jest.fn() };
  const view = render(<LandscapeMediaView {...props} active />);
  view.rerender(<LandscapeMediaView {...props} active={false} />);
  const pauses = mockDriver.pause.mock.calls.length;
  act(() => { mockRegister(mockDriver); mockReading(reading("playing")); });
  expect(mockDriver.pause.mock.calls.length).toBeGreaterThan(pauses);
  view.rerender(<LandscapeMediaView {...props} active />);
  expect(mockMounts).toBe(1); expect(mockDriver.play).not.toHaveBeenCalled();
});
test("blocked embeds show a clear error and retry only on request", () => {
  const view = render(<LandscapeMediaView media={media} active driverRef={{ current: null }} onEdit={jest.fn()} />);
  act(() => mockReading(reading("blocked")));
  expect(view.getByTestId("landscape-media-error").textContent).toContain("blocked");
  expect(mockMounts).toBe(1);
  fireEvent.click(view.getByText("retry"));
  expect(mockMounts).toBe(2); expect(mockDriver.play).not.toHaveBeenCalled();
});
test("picker remains cancellable while import is pending", () => {
  const onClose = jest.fn();
  const view = render(<LandscapeMediaPicker visible media={media} busy ready error="" onClose={onClose}
    onPhoto={jest.fn()} onVideo={jest.fn()} onLink={jest.fn()} onRemove={jest.fn()} />);
  fireEvent.click(view.getByTestId("landscape-media-close"));
  expect(onClose).toHaveBeenCalledTimes(1);
});
test("metronome start plays media once; a media pause of its own is kept and a metronome stop pauses it", () => {
  const props = { media, active: true, driverRef: { current: null as VideoDriver | null }, onEdit: jest.fn() };
  const view = render(<LandscapeMediaView {...props} metronomePlaying={false} />);
  expect(mockDriver.play).not.toHaveBeenCalled();
  view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
  act(() => mockReading(reading("playing")));
  fireEvent.click(view.getByTestId("landscape-media-play"));
  expect(mockDriver.pause).toHaveBeenCalledTimes(1);
  act(() => mockReading(reading("paused")));
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
  view.rerender(<LandscapeMediaView {...props} metronomePlaying={false} />);
  expect(mockDriver.pause).toHaveBeenCalledTimes(2);
  view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
  expect(mockDriver.play).toHaveBeenCalledTimes(2);
});
test("an ended video restarts from zero when the metronome starts", () => {
  const props = { media, active: true, driverRef: { current: null as VideoDriver | null }, onEdit: jest.fn() };
  const view = render(<LandscapeMediaView {...props} metronomePlaying={false} />);
  act(() => mockReading(reading("ended")));
  view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
  expect(mockDriver.seek).toHaveBeenCalledWith(0);
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
});
test("waits for media readiness but cancels a pending start when the metronome stops", () => {
  const props = { media, active: true, driverRef: { current: null as VideoDriver | null }, onEdit: jest.fn() };
  const view = render(<LandscapeMediaView {...props} metronomePlaying={false} />);
  act(() => mockReading(reading("loading")));
  view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
  expect(mockDriver.play).not.toHaveBeenCalled();
  act(() => mockReading(reading("ready")));
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
  view.rerender(<LandscapeMediaView {...props} metronomePlaying={false} />);
  act(() => mockReading(reading("loading")));
  view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
  view.rerender(<LandscapeMediaView {...props} metronomePlaying={false} />);
  act(() => mockReading(reading("ready")));
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
});
test("backgrounding cancels a pending media start", () => {
  const props = { media, active: true, driverRef: { current: null as VideoDriver | null }, onEdit: jest.fn() };
  const view = render(<LandscapeMediaView {...props} metronomePlaying={false} />);
  act(() => mockReading(reading("loading")));
  view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
  act(() => mockAppStateChange("background"));
  act(() => mockAppStateChange("active"));
  act(() => mockReading(reading("ready")));
  expect(mockDriver.play).not.toHaveBeenCalled();
});
test("backgrounding pauses and rejects late play callbacks without resuming on return", () => {
  const view = render(<LandscapeMediaView media={media} active driverRef={{ current: null }} onEdit={jest.fn()} />);
  act(() => mockAppStateChange("background"));
  const pauses = mockDriver.pause.mock.calls.length;
  act(() => mockReading(reading("playing")));
  expect(mockDriver.pause.mock.calls.length).toBeGreaterThan(pauses);
  act(() => mockAppStateChange("active"));
  expect(mockDriver.play).not.toHaveBeenCalled();
  view.unmount();
});

const configured = (loopAlignment: "immediate" | "cycle") => ({ kind: "media" as const, attachment: {
  source: media.source, startSeconds: 1, firstBeatSeconds: 1, endSeconds: 5, loopAlignment, countInMeasures: 0, offsetMs: 0,
} });
const at = (phase: VideoReading["phase"], seconds: number): VideoReading => ({ phase, seconds, duration: 10, rate: 1 });
function startWithMetronome(loopAlignment: "immediate" | "cycle", cycle: { elapsedMs: number; remainingMs: number }) {
  const props = { media: configured(loopAlignment), active: true, driverRef: { current: null as VideoDriver | null },
    onEdit: jest.fn(), getCyclePosition: () => cycle };
  const view = render(<LandscapeMediaView {...props} metronomePlaying={false} />);
  view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
  act(() => mockReading(at("playing", 1)));
  jest.clearAllMocks();
  return { view, props };
}
test("the saved end point restarts the media at once, and late positions do not restart it twice", () => {
  startWithMetronome("immediate", { elapsedMs: 900, remainingMs: 1100 });
  act(() => mockReading(at("playing", 4.9)));
  expect(mockDriver.seek).not.toHaveBeenCalled();
  act(() => { mockReading(at("playing", 5.02)); mockReading(at("playing", 5.07)); });
  expect(mockDriver.seek.mock.calls).toEqual([[1]]);
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
  act(() => mockReading(at("playing", 1.1)));
  act(() => mockReading(at("playing", 5.01)));
  expect(mockDriver.seek).toHaveBeenCalledTimes(2);
});
test("cycle repeat waits for the metronome's next first beat", () => {
  jest.useFakeTimers();
  startWithMetronome("cycle", { elapsedMs: 900, remainingMs: 1100 });
  act(() => mockReading(at("playing", 5.02)));
  expect(mockDriver.pause).toHaveBeenCalled();
  expect(mockDriver.seek).toHaveBeenCalledWith(1);
  act(() => { jest.advanceTimersByTime(1090); });
  expect(mockDriver.play).not.toHaveBeenCalled();
  act(() => { jest.advanceTimersByTime(20); });
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});
test("an end point on a first beat that just passed does not wait another cycle", () => {
  startWithMetronome("cycle", { elapsedMs: 40, remainingMs: 1960 });
  act(() => mockReading(at("playing", 5.02)));
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
});
test("stopping the metronome cancels a waiting repeat", () => {
  jest.useFakeTimers();
  const { view, props } = startWithMetronome("cycle", { elapsedMs: 900, remainingMs: 1100 });
  act(() => mockReading(at("playing", 5.02)));
  view.rerender(<LandscapeMediaView {...props} metronomePlaying={false} />);
  act(() => { jest.advanceTimersByTime(3000); });
  expect(mockDriver.play).not.toHaveBeenCalled();
  jest.useRealTimers();
});
test("media played on its own stops at the end point", () => {
  render(<LandscapeMediaView media={configured("cycle")} active driverRef={{ current: null }} onEdit={jest.fn()} />);
  jest.clearAllMocks();
  act(() => mockReading(at("playing", 5.02)));
  expect(mockDriver.pause).toHaveBeenCalledTimes(1);
  expect(mockDriver.seek).not.toHaveBeenCalled();
});
test("without an end point, configured media repeats at its natural end but a plain link plays once", () => {
  const { attachment } = configured("immediate");
  const { endSeconds: _end, ...noEnd } = attachment;
  const { loopAlignment: _loop, ...plain } = noEnd;
  for (const [att, plays] of [[noEnd, 1], [plain, 0]] as const) {
    const props = { media: { kind: "media" as const, attachment: att }, active: true,
      driverRef: { current: null as VideoDriver | null }, onEdit: jest.fn() };
    const view = render(<LandscapeMediaView {...props} metronomePlaying={false} />);
    view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
    act(() => mockReading(at("playing", 9.9)));
    jest.clearAllMocks();
    act(() => { mockReading(at("ended", 10)); mockReading(at("ended", 10)); });
    expect(mockDriver.play).toHaveBeenCalledTimes(plays);
    view.unmount();
  }
});
test("the media cannot be changed while the metronome plays", () => {
  const onEdit = jest.fn();
  const props = { media, active: true, driverRef: { current: null as VideoDriver | null }, onEdit };
  const view = render(<LandscapeMediaView {...props} metronomePlaying editLocked />);
  fireEvent.click(view.getByTestId("landscape-media-edit"));
  expect(onEdit).not.toHaveBeenCalled();
  view.rerender(<LandscapeMediaView {...props} metronomePlaying={false} />);
  fireEvent.click(view.getByTestId("landscape-media-edit"));
  expect(onEdit).toHaveBeenCalledTimes(1);
});

const countIn = (click = jest.fn(() => jest.fn())) => startMediaCountIn({ beats: 4, beatMs: 500, click });
function stopAt(seconds: number, cycle: { elapsedMs: number; remainingMs: number }) {
  const ctx = startWithMetronome("cycle", cycle);
  act(() => mockReading(at("playing", seconds)));
  ctx.view.rerender(<LandscapeMediaView {...ctx.props} metronomePlaying={false} />);
  return ctx;
}
test("the first start has no count-in; a restart does", () => {
  const props = { media, active: true, driverRef: { current: null as VideoDriver | null }, onEdit: jest.fn() };
  const view = render(<LandscapeMediaView {...props} metronomePlaying={false} />);
  expect(countIn()).toBeNull();
  view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
  act(() => mockReading(reading("playing")));
  expect(countIn()).toBeNull();
  view.rerender(<LandscapeMediaView {...props} metronomePlaying={false} />);
  const run = countIn();
  expect(run).not.toBeNull();
  run!.finish();
  view.rerender(<LandscapeMediaView {...props} active={false} />);
  expect(countIn()).toBeNull();
  view.unmount();
  expect(countIn()).toBeNull();
});
test("stopping pauses the media and a restart continues from the beat one before the stop", () => {
  const cycle = { elapsedMs: 0, remainingMs: 2000 };
  const { view, props } = stopAt(3.6, Object.assign(cycle, { elapsedMs: 600 }));
  expect(mockDriver.pause).toHaveBeenCalled();
  jest.clearAllMocks();
  const run = countIn()!;
  expect(mockDriver.seek.mock.calls).toHaveLength(1);
  expect(mockDriver.seek.mock.calls[0][0]).toBeCloseTo(3);
  expect(mockDriver.play).not.toHaveBeenCalled();
  act(() => mockReading(at("paused", 3)));
  cycle.elapsedMs = 0;
  view.rerender(<LandscapeMediaView {...props} metronomePlaying />);
  run.finish();
  expect(mockDriver.seek).toHaveBeenCalledTimes(1);
  expect(mockDriver.play).toHaveBeenCalledTimes(1);
});
test("cancelling the count-in keeps the position for the next try", () => {
  stopAt(3.6, { elapsedMs: 600, remainingMs: 1400 });
  countIn()!.finish();
  act(() => mockReading(at("paused", 3)));
  jest.clearAllMocks();
  countIn()!.finish();
  expect(mockDriver.seek.mock.calls[0][0]).toBeCloseTo(3);
});
test("a position the user moved to after stopping is kept", () => {
  stopAt(3.6, { elapsedMs: 600, remainingMs: 1400 });
  act(() => mockReading(at("paused", 1.5)));
  jest.clearAllMocks();
  countIn()!.finish();
  expect(mockDriver.seek).toHaveBeenCalledWith(1.5);
});
test("stopping in the first cycle or changing the start point begins at the set start", () => {
  const { view, props } = stopAt(1.6, { elapsedMs: 900, remainingMs: 1100 });
  jest.clearAllMocks();
  countIn()!.finish();
  expect(mockDriver.seek).toHaveBeenCalledWith(1);
  const changed = configured("cycle");
  changed.attachment.startSeconds = 2;
  view.rerender(<LandscapeMediaView {...props} media={changed} metronomePlaying={false} />);
  expect(countIn()).toBeNull();
});
test("finishing a count-in cancels only the clicks that have not sounded", () => {
  jest.useFakeTimers();
  stopAt(3.6, { elapsedMs: 600, remainingMs: 1400 });
  const cancels: jest.Mock[] = [];
  const click = jest.fn(() => { const cancel = jest.fn(); cancels.push(cancel); return cancel; });
  const run = countIn(click)!;
  expect(click.mock.calls.map(([first]: any) => first)).toEqual([true, false, false, false]);
  act(() => { jest.advanceTimersByTime(700); });
  run.finish();
  expect(cancels.map((cancel) => cancel.mock.calls.length)).toEqual([0, 0, 1, 1]);
  jest.useRealTimers();
});

// The react-native stub maps a context menu event to onLongPress.
const longPress = (element: HTMLElement) => fireEvent.contextMenu(element);
test("a long press on the media's play button goes back to the set start, only while stopped", () => {
  const { view, props } = stopAt(3.6, { elapsedMs: 600, remainingMs: 1400 });
  jest.clearAllMocks();
  longPress(view.getByTestId("landscape-media-play"));
  expect(mockDriver.seek.mock.calls).toEqual([[1]]);
  expect(mockDriver.play).not.toHaveBeenCalled();
  act(() => mockReading(at("paused", 1)));
  countIn()!.finish();
  expect(mockDriver.seek.mock.calls).toEqual([[1], [1]]);
  view.rerender(<LandscapeMediaView {...props} metronomePlaying editLocked />);
  jest.clearAllMocks();
  longPress(view.getByTestId("landscape-media-play"));
  expect(mockDriver.seek).not.toHaveBeenCalled();
});
