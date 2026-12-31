/** @jest-environment jsdom */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import * as ReactNative from "react-native";
import { Image } from "react-native";
import type { PracticeEntry } from "@/lib/storage";

import { NOTE_SOURCE_HEADER_LAYOUT, NoteModeView } from "@/components/NoteModeView";
import { ImageFramingModal } from "@/components/NoteModeModals";

let mockDimensions = { width: 390, height: 844, scale: 1, fontScale: 1 };

jest.mock("@/components/tutorial/LessonLayer", () => ({ LessonLayer: () => null }));
jest.mock("react-native", () => {
  const React = require("react");
  const actual = jest.requireActual("react-native");
  return {
    ...actual,
    Animated: actual.Animated,
    PanResponder: actual.PanResponder,
    useWindowDimensions: () => mockDimensions,
    FlatList: ({ data = [], renderItem, ...props }: any) =>
      React.createElement(
        actual.View,
        props,
        data.map((item: any, index: number) =>
          React.createElement(
            React.Fragment,
            { key: item?.id ?? index },
            renderItem({ item, index }),
          ),
        ),
      ),
    ScrollView: actual.ScrollView ?? actual.View,
    Modal: actual.Modal ?? (({ visible, children }: any) =>
      visible ? React.createElement(actual.View, null, children) : null),
  };
});

jest.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name, color }: { name: string; color: string }) => {
    const React = require("react");
    return React.createElement("i", {
      "data-testid": `icon-${name}`,
      "data-color": color,
    });
  },
}));

jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock("expo-linear-gradient", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    LinearGradient: ({ children, ...props }: any) =>
      React.createElement(View, props, children),
  };
});

jest.mock("@/components/GradientLetter", () => ({ GradientLetter: () => null }));

jest.mock("@/components/BeatNotebookStaff", () => ({
  BeatNotebookStaff: () => null,
}));

// Reanimated isn't loaded in Jest; the dot reports what the dial tells it.
jest.mock("@/components/DialBeatDot", () => ({
  DialBeatDot: ({ index, isActive, beatType, subdivisionCount }: any) => {
    const React = require("react");
    return React.createElement("i", {
      "data-testid": `dial-beat-${index}`, "data-active": String(isActive),
      "data-type": beatType, "data-splits": subdivisionCount,
    });
  },
}));

jest.mock("@/components/ScoreRenderer", () => ({
  ScoreRenderer: () => null,
}));

jest.mock("@/components/NoteQueueNotebook", () => ({
  QueueNotebookPaper: () => null,
  QueueNotebookPicker: () => null,
}));

// The beat UI test doesn't mount a video. The real browser transport is
// exercised separately in note-video.spec.ts.
jest.mock("@/components/NoteVideoPlatform", () => ({
  NoteVideoLocal: () => null,
  NoteVideoFrame: () => null,
}));

jest.mock("@/components/HintTooltip", () => ({
  HintBanner: () => null,
}));

jest.mock("@/lib/score-storage", () => ({
  loadScore: jest.fn().mockResolvedValue(null),
}));

jest.mock("@/lib/confirm", () => ({
  confirmDestructive: jest.fn(),
}));

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    colors: {
      accent: "#D4A846",
      background: "#0D1117",
      border: "#30363D",
      danger: "#F85149",
      surface: "#161B22",
      surfaceLight: "#21262D",
      text: "#F0F6FC",
      textSecondary: "#C9D1D9",
      textTertiary: "#8B949E",
    },
  }),
}));

jest.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => ({
    t: (_section: string, key: string) => key === "beatUnit" ? "Beat" : key,
  }),
}));

jest.mock("@/lib/scale", () => ({
  useScale: () => ({
    ms: (value: number) => value,
  }),
}));

const getLastPanResponderConfig = (
  ReactNative as unknown as { __getLastPanResponderConfig: () => any }
).__getLastPanResponderConfig;

const entry: PracticeEntry = {
  id: "entry-1",
  label: "Odd meter",
  createdAt: 1,
  mode: "beat",
  bpm: 120,
  beatsPerMeasure: 3,
  beatTypes: ["strong", "normal", "accent"],
  beatSubdivisions: {
    "1": ["strong", "normal", "mute"],
  },
  barRepeats: {},
  barLoopMode: "once",
  subdivisionPattern: ["accent"],
};

const handlers = {
  onAddToQueue: jest.fn(),
  onRemoveFromQueue: jest.fn(),
  onReorderQueue: jest.fn(),
  onInsertNext: jest.fn(),
  onPlayModeChange: jest.fn(),
  onTogglePlay: jest.fn(),
  onSave: jest.fn().mockResolvedValue(true),
  onReset: jest.fn(),
  onExitNoteMode: jest.fn(),
};

describe("Note mode beat progress", () => {
  it("shows the current entry beat and active subdivision, then resets for a new item", () => {
    const { getByTestId, queryByTestId, rerender } = render(
      <NoteModeView
        {...handlers}
        queue={[entry]}
        barEntries={[]}
        playMode="once"
        currentIndex={0}
        isPlaying
        currentBeat={1}
        activeSubNote={2}
      />,
    );

    expect(getByTestId("note-current-beat").textContent).toBe("2");
    expect(getByTestId("note-subdivision-2")).toBeTruthy();
    expect(queryByTestId("note-subdivision-3")).toBeNull();

    const nextEntry = { ...entry, id: "entry-2", beatsPerMeasure: 5, beatSubdivisions: {} };
    rerender(
      <NoteModeView
        {...handlers}
        queue={[nextEntry]}
        barEntries={[]}
        playMode="once"
        currentIndex={0}
        isPlaying
        currentBeat={-1}
        activeSubNote={-1}
      />,
    );

    expect(getByTestId("note-current-beat").textContent).toBe("—");
    expect(getByTestId("note-beat-progress").textContent).toContain("/ 5");
    expect(queryByTestId("note-subdivision-0")).toBeNull();
  });

  it("draws a beat entry as its dial, with tempo, meter and repeat state", () => {
    const { getByTestId } = render(
      <NoteModeView {...handlers} queue={[entry]} barEntries={[]} playMode="once" currentIndex={0} isPlaying
        currentBeat={1} activeSubNote={0} previewDenominator={8} />,
    );
    const dots = [0, 1, 2].map((beat) => getByTestId(`dial-beat-${beat}`));
    expect(dots.map((dot) => dot.getAttribute("data-type"))).toEqual(["strong", "normal", "accent"]);
    expect(dots.map((dot) => dot.getAttribute("data-active"))).toEqual(["false", "true", "false"]);
    expect(dots[1].getAttribute("data-splits")).toBe("3");
    // The splits sit below the dial, like Beat mode's subdivision bar.
    expect(getByTestId("note-beat-dial").contains(getByTestId("note-subdivision-2"))).toBe(false);
    expect(getByTestId("note-entry-status").textContent).toBe("120BPM · 3/8 · repeatUntilNext");
  });

  const barEntry: PracticeEntry = {
    ...entry, id: "bars", mode: "bar", bpm: 100, beatsPerMeasure: 3,
    barRepeats: { 1: { type: "count", value: 3, bpm: 140 }, 2: { type: "count", value: 1, isEnd: true } },
    loopBlocks: [{ startBeat: 0, endBeat: 1, type: "count", value: 2 }],
  };

  it("draws a bar entry as its bars and follows the playing bar's tempo and repeats", () => {
    const { getByTestId, queryByTestId } = render(
      <NoteModeView {...handlers} queue={[barEntry]} barEntries={[]} playMode="once" currentIndex={0} isPlaying
        currentBeat={1} activeSubNote={2}
        progressInfo={{ beat: 1, barRepeatCurrent: 1, barRepeatTotal: 3, blockIndex: 0, blockRepeatCurrent: 0, blockRepeatTotal: 2 }} />,
    );
    expect(queryByTestId("dial-beat-0")).toBeNull();
    expect(getByTestId("bar-active-cell-1-2")).toBeTruthy();
    expect(getByTestId("bar-row-1").textContent).toContain("2/3");
    expect(getByTestId("bar-row-1").textContent).toContain("140");
    expect(getByTestId("bar-row-2").textContent).toContain("■");
    expect(getByTestId("bar-block-repeat-1").textContent).toBe("×2");
    expect(getByTestId("note-entry-bpm").textContent).toBe("140");
  });

  it("lists a saved random run in the order it plays", () => {
    const { getByTestId, queryByTestId } = render(
      <NoteModeView {...handlers} queue={[{ ...barEntry, loopBlocks: [], blockPlayMode: "random", randomBarOrder: [2, 1, 2, 0] }]}
        barEntries={[]} playMode="once" currentIndex={0} isPlaying currentBeat={2} activeSubNote={0}
        progressInfo={{ beat: 2, barRepeatCurrent: 0, barRepeatTotal: 1, blockIndex: -1, blockRepeatCurrent: 0, blockRepeatTotal: 1, randomSequenceIndex: 2 }} />,
    );
    expect(getByTestId("bar-row-3")).toBeTruthy();
    expect(getByTestId("bar-active-cell-2-0")).toBeTruthy();
    expect(queryByTestId("bar-active-cell-0-0")).toBeNull();
  });

  it("shows only the playing bar over a photo", () => {
    const { getByTestId, queryByTestId } = render(
      <NoteModeView {...handlers} queue={[{ ...barEntry, imageUri: "file:///practice.jpg" }]} barEntries={[]}
        playMode="once" currentIndex={0} isPlaying currentBeat={2} activeSubNote={0} />,
    );
    expect(queryByTestId("note-bar-current")).toBeNull();
    fireEvent.click(getByTestId("note-metronome-bar"));
    expect(getByTestId("note-bar-current")).toBeTruthy();
    expect(getByTestId("bar-row-2")).toBeTruthy();
    expect(queryByTestId("bar-row-0")).toBeNull();
  });

  it("shows staff notation only for entries saved that way", () => {
    const { getByTestId, queryByTestId } = render(
      <NoteModeView {...handlers} queue={[{ ...entry, staffNotation: { denominator: 8 } }]} barEntries={[]}
        playMode="once" currentIndex={0} isPlaying currentBeat={1} activeSubNote={0} />,
    );
    expect(getByTestId("note-staff-progress")).toBeTruthy();
    expect(queryByTestId("note-current-beat")).toBeNull();
  });

  it("keeps the compact progress visible over a photo in landscape", () => {
    mockDimensions = { width: 844, height: 390, scale: 1, fontScale: 1 };
    const photoEntry = { ...entry, imageUri: "file:///practice.jpg" };
    const { getByTestId } = render(
      <NoteModeView
        {...handlers}
        queue={[photoEntry]}
        barEntries={[]}
        playMode="once"
        currentIndex={0}
        isPlaying
        currentBeat={0}
        activeSubNote={0}
      />,
    );

    // Folded to one line at first, with the name, tempo and beat.
    expect(getByTestId("note-current-entry").textContent).toBe(photoEntry.label);
    expect(getByTestId("note-metronome-bar").textContent).toContain("120 BPM");
    expect(getByTestId("note-current-beat").textContent).toBe("1");
    fireEvent.click(getByTestId("note-metronome-bar"));
    expect(getByTestId("note-beat-progress")).toBeTruthy();
    mockDimensions = { width: 390, height: 844, scale: 1, fontScale: 1 };
  });
});

describe("Note mode play gestures and actions", () => {
  const renderIdleNoteMode = (overrides: Partial<React.ComponentProps<typeof NoteModeView>> = {}) => {
    const nextHandlers = {
      ...handlers,
      onPlayModeChange: jest.fn(),
      onTogglePlay: jest.fn(),
      onOpenSettings: jest.fn(),
      onSave: jest.fn().mockResolvedValue(true),
      ...overrides,
    };
    const view = render(
      <NoteModeView
        {...nextHandlers}
        queue={[entry]}
        barEntries={[]}
        playMode="once"
        currentIndex={0}
        isPlaying={false}
        currentBeat={-1}
        activeSubNote={-1}
      />,
    );
    return { ...view, handlers: nextHandlers };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    const Animated = ReactNative.Animated as any;
    Animated.Value.prototype.stopAnimation = jest.fn();
    Animated.sequence = jest.fn(() => ({ start: jest.fn() }));
    Animated.parallel = jest.fn(() => ({ start: jest.fn() }));
  });

  it("keeps tap playback and changes once mode to loop on long press", () => {
    const { getByTestId, handlers: nextHandlers } = renderIdleNoteMode();
    const button = getByTestId("note-play-button");

    fireEvent.click(button);
    fireEvent.contextMenu(button);

    expect(nextHandlers.onTogglePlay).toHaveBeenCalledTimes(1);
    expect(nextHandlers.onPlayModeChange).toHaveBeenCalledWith("loop");
  });

  it("keeps the idle play icon visible on the accent background and uses a stop icon while playing", () => {
    const { getByTestId, rerender } = renderIdleNoteMode();
    const button = getByTestId("note-play-button");

    const idleIconColor = getByTestId("icon-play").getAttribute("data-color");
    expect(idleIconColor).toBe("#fff");
    expect(idleIconColor).not.toBe("#D4A846");

    rerender(
      <NoteModeView
        {...handlers}
        queue={[entry]}
        barEntries={[]}
        playMode="once"
        currentIndex={0}
        isPlaying
        currentBeat={0}
        activeSubNote={0}
      />,
    );

    expect(getByTestId("note-play-button")).toBeTruthy();
    expect(getByTestId("icon-stop").getAttribute("data-color")).toBe("#fff");
  });

  it("switches to random and starts once after four shake round trips", () => {
    const { handlers: nextHandlers } = renderIdleNoteMode();
    const pan = getLastPanResponderConfig();
    const event = { nativeEvent: {} };

    pan.onPanResponderGrant(event, {});
    [-20, 20, -20, 20, -20, 20, -20, 20, -20].forEach((dx) => {
      pan.onPanResponderMove(event, { dx, dy: 0 });
    });
    pan.onPanResponderMove(event, { dx: 20, dy: 0 });

    expect(nextHandlers.onPlayModeChange).toHaveBeenCalledTimes(1);
    expect(nextHandlers.onPlayModeChange).toHaveBeenCalledWith("random");
    expect(nextHandlers.onTogglePlay).toHaveBeenCalledTimes(1);
  });

  it("places settings, save, and reset actions beside the play button", async () => {
    const { getByTestId, handlers: nextHandlers } = renderIdleNoteMode();

    fireEvent.click(getByTestId("open-note-settings"));
    await act(async () => {
      fireEvent.click(getByTestId("save-note-mode"));
    });
    fireEvent.click(getByTestId("reset-note-mode"));

    expect(nextHandlers.onOpenSettings).toHaveBeenCalledTimes(1);
    expect(nextHandlers.onSave).toHaveBeenCalledTimes(1);
    expect(require("@/lib/confirm").confirmDestructive).toHaveBeenCalledTimes(1);
  });

  it("toggles ON AIR in the playback bar and opens camera preview on play when armed", () => {
    const onOpenNoteCamera = jest.fn();
    const { getByTestId, handlers: nextHandlers } = renderIdleNoteMode({ onOpenNoteCamera });

    const onAirBtn = getByTestId("note-on-air-button");
    const playBtn = getByTestId("note-play-button");

    // Off by default -> play starts queue directly
    fireEvent.click(playBtn);
    expect(nextHandlers.onTogglePlay).toHaveBeenCalledTimes(1);
    expect(onOpenNoteCamera).not.toHaveBeenCalled();

    // Toggle ON AIR ON -> does not open camera immediately; play opens angle preview
    fireEvent.click(onAirBtn);
    expect(onOpenNoteCamera).not.toHaveBeenCalled();
    fireEvent.click(playBtn);
    expect(onOpenNoteCamera).toHaveBeenCalledTimes(1);
    expect(nextHandlers.onTogglePlay).toHaveBeenCalledTimes(1);

    // Toggle ON AIR OFF -> play starts queue directly again
    fireEvent.click(onAirBtn);
    fireEvent.click(playBtn);
    expect(nextHandlers.onTogglePlay).toHaveBeenCalledTimes(2);
    expect(onOpenNoteCamera).toHaveBeenCalledTimes(1);
  });
});

describe("Note mode source header", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDimensions = { width: 320, height: 700, scale: 1, fontScale: 1 };
  });

  afterEach(() => {
    mockDimensions = { width: 390, height: 844, scale: 1, fontScale: 1 };
  });

  it("keeps space below the responsive header and preserves both actions", async () => {
    const onLoadPracticeSources = jest.fn().mockResolvedValue([entry]);
    const { getByTestId, queryByTestId } = render(
      <NoteModeView
        {...handlers}
        queue={[entry]}
        barEntries={[entry]}
        playMode="once"
        currentIndex={0}
        isPlaying={false}
        currentBeat={-1}
        activeSubNote={-1}
        onLoadPracticeSources={onLoadPracticeSources}
      />,
    );

    expect(NOTE_SOURCE_HEADER_LAYOUT.gap).toBeGreaterThan(0);
    expect(NOTE_SOURCE_HEADER_LAYOUT.bottomGap).toBeGreaterThan(0);
    expect(getByTestId("note-source-section-header")).toBeTruthy();
    expect(getByTestId("note-queue-source")).toBeTruthy();

    fireEvent.click(getByTestId("toggle-note-source-section"));
    expect(queryByTestId("note-queue-source")).toBeNull();
    expect(queryByTestId("load-note-practice-sources")).toBeNull();

    // Expand source shelf to access 불러오기 inside the collapsible shelf
    fireEvent.click(getByTestId("toggle-note-source-section"));
    await act(async () => {
      fireEvent.click(getByTestId("load-note-practice-sources"));
    });
    expect(onLoadPracticeSources).toHaveBeenCalledTimes(1);
  });

  it("orders the portrait source, flexible queue workspace, and anchored toolbar without duplicate import actions", () => {
    const { getByTestId, getAllByTestId } = render(
      <NoteModeView
        {...handlers}
        queue={[]}
        barEntries={[]}
        playMode="once"
        currentIndex={0}
        isPlaying={false}
        currentBeat={-1}
        activeSubNote={-1}
        onOpenSettings={jest.fn()}
      />,
    );
    const sourceHeader = getByTestId("note-source-section-header");
    const workspace = getByTestId("note-queue-workspace");
    const toolbar = getByTestId("note-playback-toolbar");

    expect(sourceHeader.compareDocumentPosition(workspace) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(workspace.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(getAllByTestId("load-note-practice-sources")).toHaveLength(1);
  });
});

describe("Note image framing lifecycle", () => {
  it("preserves an existing crop while image dimensions resolve asynchronously", () => {
    let resolveSize: ((width: number, height: number) => void) | undefined;
    (Image as any).getSize = jest.fn((
      _uri: string,
      onSuccess: (width: number, height: number) => void,
    ) => {
      resolveSize = onSuccess;
    });
    const onConfirm = jest.fn();
    const crop = { scale: 1, x: 0.4, y: 0 };
    const { getByText, getByTestId } = render(
      <ImageFramingModal
        visible
        uri="file:///panorama.jpg"
        crop={crop}
        onCancel={jest.fn()}
        onConfirm={onConfirm}
      />,
    );

    act(() => {
      resolveSize?.(1000, 500);
    });
    fireEvent.click(getByText("applyFrame").closest("button")!);

    expect(onConfirm).toHaveBeenCalledWith({
      ...crop,
      aspectRatio: 390 / 844,
    });
  });

  it("saves a changed frame size", () => {
    (Image as any).getSize = jest.fn((
      _uri: string,
      onSuccess: (width: number, height: number) => void,
    ) => onSuccess(1000, 500));
    const onConfirm = jest.fn();
    const { getByText, getByTestId } = render(
      <ImageFramingModal
        visible
        uri="file:///panorama.jpg"
        onCancel={jest.fn()}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(getByTestId("icon-expand-outline").closest("button")!);
    fireEvent.click(getByText("applyFrame").closest("button")!);

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({
      aspectRatio: Number((390 / 844 + 0.1).toFixed(2)),
    }));
  });

  it("keeps draft framing when the screen rotates", () => {
    (Image as any).getSize = jest.fn((
      _uri: string,
      onSuccess: (width: number, height: number) => void,
    ) => onSuccess(1000, 500));
    const onConfirm = jest.fn();
    const modal = (
      <ImageFramingModal
        visible
        uri="file:///panorama.jpg"
        onCancel={jest.fn()}
        onConfirm={onConfirm}
      />
    );
    const view = render(modal);

    fireEvent.click(view.getByTestId("icon-expand-outline").closest("button")!);
    act(() => {
      mockDimensions = { width: 844, height: 390, scale: 1, fontScale: 1 };
      view.rerender(modal);
    });
    fireEvent.click(view.getByText("applyFrame").closest("button")!);

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({
      aspectRatio: Number((390 / 844 + 0.1).toFixed(2)),
    }));
    mockDimensions = { width: 390, height: 844, scale: 1, fontScale: 1 };
  });
});