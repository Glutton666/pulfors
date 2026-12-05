/** @jest-environment jsdom */
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { LandscapeMediaView } from "@/components/LandscapeMediaView";
import { LandscapeMediaPicker } from "@/components/LandscapeMediaPicker";
import type { VideoDriver, VideoReading } from "@/lib/note-video";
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
