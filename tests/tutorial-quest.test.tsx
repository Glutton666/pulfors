/** @jest-environment jsdom */
import React from "react";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

import { SettingsModal } from "@/components/SettingsModal";
import { AppMaintenance } from "@/components/settings/AppMaintenance";
import { SettingsProfileTab } from "@/components/settings/SettingsProfileTab";
import { Linking } from "react-native";
import { PUBLIC_WEBSITE_URL } from "@/constants/website";

let mockLanguage: "en" | "ko" = "en";

// This suite exercises tutorial/settings navigation, not the native SVG editor.
// Extraction is covered by its own real-browser workflow and lifecycle tests.
jest.mock("../components/brand/LogoBanner", () => ({ LogoBanner: () => null }));
jest.mock("@/components/sample-extraction/SampleExtractionModal", () => ({
  SampleExtractionModal: () => null,
}));

jest.mock("react-native", () => ({
  ...jest.requireActual("react-native"),
  Linking: { openURL: jest.fn() },
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: () => null,
  MaterialCommunityIcons: () => null,
}));

jest.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => ({
    language: mockLanguage,
    setLanguage: jest.fn(),
    t: (_section: string, key: string) => {
      const settings: Record<string, { en: string; ko: string }> = {
        showTutorialAgain: { en: "Show tutorial again", ko: "튜토리얼 다시 보기" },
        showTutorialAgainHint: { en: "Replay the tutorial for the current mode", ko: "현재 화면의 기능 안내를 다시 봐요" },
        resetTutorials: { en: "Reset tutorials", ko: "튜토리얼 초기화" },
        title: { en: "Settings", ko: "설정" },
        beatTitle: { en: "Beat settings", ko: "비트 설정" },
        themeTab: { en: "Theme", ko: "테마" },
        soundTab: { en: "Sound", ko: "사운드" },
        profileTab: { en: "Profile", ko: "프로필" },
        nickname: { en: "Nickname", ko: "닉네임" },
        primaryInstrument: { en: "Primary instrument", ko: "주 악기" },
        primaryInstrumentHint: { en: "Choose your instrument", ko: "악기를 선택하세요" },
        primaryInstrumentSearchPlaceholder: { en: "Search instruments", ko: "악기 검색" },
        primaryInstrumentNone: { en: "None", ko: "없음" },
        noRooms: { en: "No practice rooms", ko: "연습실이 없어요" },
        labUnlockedTitle: { en: "Lab Unlocked", ko: "실험실 해금" },
        labUnlockedMessage: { en: "The Lab menu is now unlocked.", ko: "실험실 메뉴가 해금됐어요." },
      };
      return settings[key]?.[mockLanguage] ?? key;
    },
  }),
}));

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    colors: {
      accent: "#D9A441",
      accentDim: "#332A18",
      accentMuted: "#806728",
      backgroundSecondary: "#151820",
      border: "#30343D",
      danger: "#FF4444",
      overlay06: "rgba(255,255,255,0.06)",
      overlay08: "rgba(255,255,255,0.08)",
      surface: "#1A1D24",
      surfaceLight: "#252A34",
      text: "#FFFFFF",
      textSecondary: "#C4C8D0",
      textTertiary: "#8A8F9C",
      white: "#FFFFFF",
    },
    themeColor: "gold",
    customHex: "#D9A441",
    themeMode: "night",
    setThemeColor: jest.fn(),
    setCustomHex: jest.fn(),
    setThemeMode: jest.fn(),
    hubImages: [],
    addHubImage: jest.fn(),
    removeHubImage: jest.fn(),
    updateHubImageBeatTypes: jest.fn(),
  }),
}));

jest.mock("@/lib/scale", () => ({
  useScale: () => ({
    isLandscape: false,
    isTablet: false,
    ms: (value: number) => value,
  }),
}));

jest.mock("@/components/AnimatedModal", () => ({
  AnimatedModal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? <div>{children}</div> : null,
}));

jest.mock("@/components/settings/SettingsThemeTab", () => ({
  SettingsThemeTab: ({ scope }: { scope: string }) => <div data-testid={`theme-tab-${scope}`} />,
}));

jest.mock("@/components/settings/SettingsSoundTab", () => ({
  SettingsSoundTab: () => <div data-testid="sound-tab" />,
}));

jest.mock("@/components/settings/SettingsKeyboardTab", () => ({
  SettingsKeyboardTab: () => <div data-testid="keyboard-tab" />,
}));

jest.mock("@/components/settings/SoundPreviewPlayers", () => ({
  SoundPreviewPlayers: () => null,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("expo-clipboard", () => ({
  setStringAsync: jest.fn(async () => undefined),
}));

jest.mock("@/lib/practice-room", () => ({
  loadPracticeRooms: jest.fn(async () => []),
  loadLabUnlocked: jest.fn(async () => false),
  addPracticeRoom: jest.fn(async () => null),
  getOptionalPracticeRoomLocation: jest.fn(async () => undefined),
  hasPracticeRoomLocation: jest.fn(() => false),
  deletePracticeRoom: jest.fn(async () => undefined),
  renamePracticeRoom: jest.fn(async () => undefined),
  isLabPracticeRoomName: jest.fn((name: string) => name.trim().toLowerCase() === "lab"),
  requestLocationPermission: jest.fn(async () => false),
}));

jest.mock("@/lib/activity-log", () => ({
  loadGoals: jest.fn(async () => []),
  saveGoals: jest.fn(async () => undefined),
}));

const settingsProps = (overrides: Record<string, unknown> = {}) => ({
  visible: true,
  onClose: jest.fn(),
  volume: 1,
  onVolumeChange: jest.fn(),
  sampleVolume: 0.5,
  onSampleVolumeChange: jest.fn(),
  backgroundPlay: false,
  onBackgroundPlayChange: jest.fn(),
  playbackNotifications: false,
  onPlaybackNotificationsChange: jest.fn(),
  autoResumeAfterInterruption: true,
  onAutoResumeAfterInterruptionChange: jest.fn(),
  soundSet: "classic" as const,
  onSoundSetChange: jest.fn(),
  tonePosition: { x: 0, y: 0 },
    prepareTonePreview: jest.fn(),
  onTonePositionChange: jest.fn(),
  layerSoundSets: {},
  onLayerSoundSetsChange: jest.fn(),
  flashMode: "off" as const,
  onFlashModeChange: jest.fn(),
  hapticMode: "off" as const,
  onHapticModeChange: jest.fn(),
  audioOffsetMs: 0,
  hapticOffsetMs: 0,
  onHapticOffsetChange: jest.fn(),
  onAudioOffsetChange: jest.fn(),
  timerStopMode: "immediate" as const,
  onTimerStopModeChange: jest.fn(),
  loggingEnabled: false,
  onLoggingEnabledChange: jest.fn(),
  username: "",
  onUsernameChange: jest.fn(),
  roomTrackingActive: false,
  trackingRoomName: null,
  onStartRoomTracking: jest.fn(),
  onStopRoomTracking: jest.fn(),
  customSoundSets: {},
  onCustomSoundSetsChange: jest.fn(),
  landscapeReversed: false,
  onLandscapeReversedChange: jest.fn(),
  showLandscapeImage: true,
  onShowLandscapeImageChange: jest.fn(),
  beatDirection: "cw" as const,
  onBeatDirectionChange: jest.fn(),
  barMetronomeChannel: "both" as const,
  onBarMetronomeChannelChange: jest.fn(),
  barCellOpacity: 0.5,
  onBarCellOpacityChange: jest.fn(),
  barRowHeight: 72,
  onBarRowHeightChange: jest.fn(),
  barStaffNotation: false,
  onBarStaffNotationChange: jest.fn(),
  beatStaffNotation: false,
  onBeatStaffNotationChange: jest.fn(),
  randomBarConfig: { strategy: "independent" as const, bundleSize: 2, bundleRepeats: 2 },
  onRandomBarConfigChange: jest.fn(),
  ...overrides,
});

const profileProps = (overrides: Record<string, unknown> = {}) => ({
  visible: true,
  username: "",
  onUsernameChange: jest.fn(),
  primaryInstrumentId: null,
  onPrimaryInstrumentChange: jest.fn(),
  roomTrackingActive: false,
  trackingRoomName: null,
  onStartRoomTracking: jest.fn(),
  onStopRoomTracking: jest.fn(),
  ...overrides,
});

afterEach(() => {
  cleanup();
  mockLanguage = "en";
});

describe("tutorial replay and reset settings", () => {
  test("app management replays each mode lesson", () => {
    const onShowLesson = jest.fn();
    const view = render(<AppMaintenance onShowLesson={onShowLesson} />);
    for (const mode of ["beat", "bar", "note"]) fireEvent.click(view.getByTestId(`settings-lesson-${mode}`));
    expect(onShowLesson.mock.calls).toEqual([["beat"], ["bar"], ["note"]]);
  });

  test("mode practice tab keeps settings open and renders its content in place", async () => {
    const onClose = jest.fn();
    const embeddedBook = <div data-testid="embedded-book">book</div>;
    const view = render(
      <SettingsModal
        {...settingsProps({
          scope: "beat",
          onClose,
          practiceBookContent: embeddedBook,
        })}
      />,
    );

    fireEvent.click(view.getByRole("button", { name: "practiceTab" }));

    await waitFor(() => expect(view.getByTestId("embedded-book")).toBeTruthy());
    expect(view.getByText("Beat settings")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();

    view.rerender(
      <SettingsModal
        {...settingsProps({
          scope: "global",
          onClose,
        })}
      />,
    );

    await waitFor(() => expect(view.getByTestId("theme-tab-global")).toBeTruthy());
    expect(view.queryByTestId("embedded-book")).toBeNull();
  });

  test.each(["global", "beat"] as const)("does not add tutorial controls to %s settings", (scope) => {
    const view = render(
      <SettingsModal
        {...settingsProps({ scope })}
      />,
    );

    expect(view.queryByText("Show tutorial again")).toBeNull();
    expect(view.queryByText("Reset tutorials")).toBeNull();
    expect(view.getByTestId(`theme-tab-${scope}`)).toBeTruthy();
  });

  test("does not show mode tutorial controls for stage-scoped settings", () => {
    const view = render(<SettingsModal {...settingsProps({ scope: "stage" })} />);

    expect(view.queryByText("Show tutorial again")).toBeNull();
    expect(view.queryByText("Reset tutorials")).toBeNull();
  });

  test("profile settings do not expose disabled tutorial controls", async () => {
    const view = render(
      <SettingsProfileTab
        {...profileProps()}
      />,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(view.queryByText("Show tutorial again")).toBeNull();
    expect(view.queryByText("Reset tutorials")).toBeNull();
  });

  test("profile always exposes the public website and opens it externally", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    try {
      const view = render(<SettingsProfileTab {...profileProps()} />);
      expect(view.getByText(PUBLIC_WEBSITE_URL)).toBeTruthy();
      fireEvent.click(view.getByTestId("settings-open-website"));
      await waitFor(() => expect(openURL).toHaveBeenCalledWith(PUBLIC_WEBSITE_URL));
    } finally {
      openURL.mockRestore();
    }
  });
});