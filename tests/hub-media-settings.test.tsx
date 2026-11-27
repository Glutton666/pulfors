/** @jest-environment jsdom */
import React from "react";
import { cleanup, render } from "@testing-library/react";
import { HubMediaSettings } from "@/components/settings/HubMediaSettings";

jest.mock("@expo/vector-icons", () => ({
  Ionicons: () => null,
}));

let mockHubMedia: any = null;
const mockSetHubMedia = jest.fn();

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    colors: {
      accent: "#D4A846",
      accentMuted: "#806728",
      background: "#0B0E14",
      border: "#30343D",
      danger: "#FF4444",
      surface: "#1A1D24",
      surfaceLight: "#252A34",
      text: "#FFFFFF",
      textSecondary: "#C4C8D0",
      textTertiary: "#8A8F9C",
    },
    hubMedia: mockHubMedia,
    setHubMedia: mockSetHubMedia,
  }),
}));

jest.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => ({ language: "en" }),
}));

jest.mock("@/components/NoteVideoPlayer", () => ({
  NoteVideoPlayer: () => <div data-testid="player-stub" />,
}));

jest.mock("@/lib/note-video-files", () => ({
  pickNoteMedia: jest.fn(),
  discardUncommittedNoteVideo: jest.fn(() => Promise.resolve()),
}));

jest.mock("@/lib/profile-storage", () => ({
  activeStorageProfile: () => "default",
}));

afterEach(() => {
  cleanup();
  mockHubMedia = null;
  mockSetHubMedia.mockClear();
});

test("shows the preview, volume slider and metronome sync toggle together", () => {
  mockHubMedia = {
    source: { kind: "youtube", videoId: "abcdefghijk" },
    volume: 0.35,
    syncWithMetronome: true,
  };
  const view = render(<HubMediaSettings />);

  expect(view.getByTestId("player-stub")).toBeTruthy();
  expect(view.getByTestId("hub-media-volume")).toBeTruthy();
  expect(view.getByTestId("hub-media-sync-toggle")).toBeTruthy();
});
