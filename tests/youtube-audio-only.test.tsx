/** @jest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";

jest.mock("react-native", () => {
  const actual = jest.requireActual("react-native");
  const ReactMod = require("react");
  const TextInput = ReactMod.forwardRef(
    ({ testID, value, onChangeText, placeholder, editable = true }: any, ref: any) =>
      ReactMod.createElement("input", {
        "data-testid": testID,
        ref,
        value: value ?? "",
        placeholder,
        disabled: !editable,
        onChange: (e: any) => onChangeText?.(e.target.value),
      }),
  );
  return { ...actual, TextInput };
});

jest.mock("@expo/vector-icons", () => ({
  Ionicons: () => null,
}));

jest.mock("@/contexts/LanguageContext", () => {
  const { createT } = require("@/lib/i18n");
  return {
    useLanguage: () => ({ language: "ko", setLanguage: jest.fn(), t: createT("ko") }),
  };
});

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    colors: {
      background: "#111111",
      surface: "#1E1E1E",
      border: "#333333",
      text: "#FFFFFF",
      textSecondary: "#CCCCCC",
      textTertiary: "#888888",
      accent: "#E5B94E",
      accentDim: "rgba(229,185,78,0.2)",
      danger: "#E5484D",
    },
  }),
}));

jest.mock("@/components/NoteVideoPlatform", () => {
  const ReactMod = require("react");
  const { View: RNView } = require("react-native");
  return {
    NoteVideoFrame: () => ReactMod.createElement(RNView, { testID: "mock-youtube-frame" }),
    NoteVideoLocal: () => ReactMod.createElement(RNView, { testID: "mock-local-video" }),
  };
});

import { isNoteAudioSource, readNoteVideo } from "@/lib/note-video";
import { isLandscapeAudioMedia, readLandscapeMedia } from "@/lib/landscape-media";
import { NoteVideoPlayer } from "@/components/NoteVideoPlayer";
import { LandscapeMediaPicker } from "@/components/LandscapeMediaPicker";

afterEach(() => {
  cleanup();
});

describe("YouTube audio-only mode for Media and Queue", () => {
  it("parses and preserves audioOnly on YouTube sources in note and landscape media", () => {
    const audioAttachment = readNoteVideo({
      source: { kind: "youtube", videoId: "dQw4w9WgXcQ", audioOnly: true },
      startSeconds: 0,
      firstBeatSeconds: 0,
      countInMeasures: 0,
      offsetMs: 0,
    });
    expect(audioAttachment?.source).toEqual({
      kind: "youtube",
      videoId: "dQw4w9WgXcQ",
      audioOnly: true,
    });
    expect(isNoteAudioSource(audioAttachment!.source)).toBe(true);

    const landscape = readLandscapeMedia({ kind: "media", attachment: audioAttachment });
    expect(isLandscapeAudioMedia(landscape)).toBe(true);

    const videoAttachment = readNoteVideo({
      source: { kind: "youtube", videoId: "dQw4w9WgXcQ" },
      startSeconds: 0,
      firstBeatSeconds: 0,
      countInMeasures: 0,
      offsetMs: 0,
    });
    expect(isNoteAudioSource(videoAttachment!.source)).toBe(false);
  });

  it("hides the YouTube video screen behind an audio card when audioOnly is true", () => {
    const audioView = render(
      <NoteVideoPlayer
        source={{ kind: "youtube", videoId: "dQw4w9WgXcQ", audioOnly: true }}
        volume={1}
        onDriver={jest.fn()}
        onReading={jest.fn()}
      />,
    );
    expect(audioView.getByTestId("note-youtube-hidden-frame")).toBeTruthy();
    expect(audioView.getByTestId("note-audio-card")).toBeTruthy();
    expect(audioView.getByTestId("mock-youtube-frame")).toBeTruthy();

    cleanup();

    const videoView = render(
      <NoteVideoPlayer
        source={{ kind: "youtube", videoId: "dQw4w9WgXcQ" }}
        volume={1}
        onDriver={jest.fn()}
        onReading={jest.fn()}
      />,
    );
    expect(videoView.queryByTestId("note-youtube-hidden-frame")).toBeNull();
    expect(videoView.queryByTestId("note-audio-card")).toBeNull();
    expect(videoView.getByTestId("mock-youtube-frame")).toBeTruthy();
  });

  it("passes audioOnly=true from LandscapeMediaPicker when toggled before saving a YouTube link", () => {
    const onLink = jest.fn();
    const view = render(
      <LandscapeMediaPicker
        visible
        media={null}
        busy={false}
        ready
        error=""
        onClose={jest.fn()}
        onPhoto={jest.fn()}
        onVideo={jest.fn()}
        onLink={onLink}
        onRemove={jest.fn()}
      />,
    );

    const input = view.getByTestId("landscape-media-link");
    fireEvent.change(input, { target: { value: "https://youtu.be/dQw4w9WgXcQ" } });
    fireEvent.click(view.getByTestId("landscape-media-youtube-audio-only"));
    fireEvent.click(view.getByTestId("landscape-media-save-link"));

    expect(onLink).toHaveBeenCalledWith("https://youtu.be/dQw4w9WgXcQ", true);
  });
});
