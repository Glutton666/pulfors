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

import { isNoteAudioSource, readNoteVideo, type NoteVideoSource } from "@/lib/note-video";
import { sanitizeBackupData } from "@/lib/backup/shared";
import { isLandscapeAudioMedia, readLandscapeMedia } from "@/lib/landscape-media";
import { frameHtml, NoteVideoPlayer } from "@/components/NoteVideoPlayer";
import { LandscapeMediaPicker } from "@/components/LandscapeMediaPicker";

afterEach(() => {
  cleanup();
});

const OLD_AUDIO_ONLY = {
  source: { kind: "youtube", videoId: "dQw4w9WgXcQ", audioOnly: true },
  startSeconds: 12,
  firstBeatSeconds: 13,
  countInMeasures: 0,
  offsetMs: 40,
  volume: 0.5,
};
const VIDEO_SOURCE = { kind: "youtube", videoId: "dQw4w9WgXcQ" };

describe("YouTube links always show the video", () => {
  it("opens items saved as audio-only as a video and keeps their other settings", () => {
    const note = readNoteVideo(OLD_AUDIO_ONLY);
    expect(note).toEqual({ ...OLD_AUDIO_ONLY, source: VIDEO_SOURCE });
    expect(isNoteAudioSource(note!.source)).toBe(false);

    const landscape = readLandscapeMedia({ kind: "media", attachment: OLD_AUDIO_ONLY });
    expect(landscape).toEqual({ kind: "media", attachment: { ...OLD_AUDIO_ONLY, source: VIDEO_SOURCE } });
    expect(isLandscapeAudioMedia(landscape)).toBe(false);
  });

  it("drops the audio-only flag when restoring a backup", () => {
    const restored = sanitizeBackupData({
      metronome_hub_media: JSON.stringify({ source: OLD_AUDIO_ONLY.source, volume: 0.5, syncWithMetronome: true }),
    });
    expect(JSON.parse(restored.metronome_hub_media!)).toEqual({
      source: VIDEO_SOURCE,
      volume: 0.5,
      syncWithMetronome: true,
    });
  });

  it("shows the player even if an audio-only source reaches it unread", () => {
    const view = render(
      <NoteVideoPlayer
        source={OLD_AUDIO_ONLY.source as NoteVideoSource}
        volume={1}
        onDriver={jest.fn()}
        onReading={jest.fn()}
      />,
    );
    expect(view.getByTestId("mock-youtube-frame").parentElement).toBe(view.getByTestId("note-video-player"));
    expect(view.queryByTestId("note-audio-card")).toBeNull();
  });

  it("loads the embed without waiting for the API script, over a thumbnail and a label", () => {
    const page = new DOMParser().parseFromString(frameHtml("dQw4w9WgXcQ", "https://app.test", "영상 불러오는 중…"), "text/html");
    const src = new URL(page.querySelector("iframe#player")!.getAttribute("src")!);
    expect(src.origin + src.pathname).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ");
    expect(Object.fromEntries(src.searchParams)).toEqual({ playsinline: "1", rel: "0", enablejsapi: "1", origin: "https://app.test" });
    expect(page.getElementById("loading")!.textContent).toBe("영상 불러오는 중…");
    expect(page.querySelector("style")!.textContent).toContain("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  });

  it("applies a link from the picker without an audio-only choice", () => {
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
    expect(view.queryByTestId("landscape-media-youtube-audio-only")).toBeNull();
    fireEvent.change(view.getByTestId("landscape-media-link"), { target: { value: "https://youtu.be/dQw4w9WgXcQ" } });
    fireEvent.click(view.getByTestId("landscape-media-save-link"));
    expect(onLink).toHaveBeenCalledWith("https://youtu.be/dQw4w9WgXcQ");
  });
});
