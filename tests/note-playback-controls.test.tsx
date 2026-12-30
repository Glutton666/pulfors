/** @jest-environment jsdom */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { NotePlaybackControls } from "@/components/NotePlaybackControls";

jest.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name, color }: { name: string; color: string }) =>
    jest.requireActual("react").createElement("i", { "data-testid": `icon-${name}`, "data-color": color }),
}));
jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ colors: new Proxy({}, { get: (_target, key) => (key === "accent" ? "#d4a846" : "#111111") }) }),
}));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ t: (_section: string, key: string) => key }) }));
jest.mock("@/lib/scale", () => ({ useScale: () => ({ ms: (value: number) => value }) }));

const base = { label: "stop", hasNext: true, onToggle: () => {} };

describe("NotePlaybackControls", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const later = () => act(() => { jest.advanceTimersByTime(3500); });

  it("fades while playing and still acts on the first tap", () => {
    const onToggle = jest.fn();
    const { getByTestId } = render(<NotePlaybackControls {...base} state="stop" overMedia onToggle={onToggle} />);
    expect(getByTestId("icon-play-skip-forward").getAttribute("data-color")).toBe("#d4a846");
    later();
    // Faded over a photo: white icons on dark glass.
    expect(getByTestId("icon-play-skip-forward").getAttribute("data-color")).toBe("#fff");
    fireEvent.click(getByTestId("note-play-button"));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("stays clear while paused, where the button is what comes next", () => {
    const { getByTestId } = render(<NotePlaybackControls {...base} state="play" overMedia />);
    later();
    expect(getByTestId("icon-play-skip-forward").getAttribute("data-color")).toBe("#d4a846");
  });

  it("shows the exit button only for media entries, and no next button for a single item", () => {
    const { queryByTestId, rerender } = render(<NotePlaybackControls {...base} state="pause" onClose={() => {}} />);
    expect(queryByTestId("note-video-close")).toBeTruthy();
    rerender(<NotePlaybackControls {...base} state="stop" hasNext={false} />);
    expect(queryByTestId("note-video-close")).toBeNull();
    expect(queryByTestId("note-next-entry")).toBeNull();
  });
});
