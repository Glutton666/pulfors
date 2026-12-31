/** @jest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { SettingsThemeTab } from "@/components/settings/SettingsThemeTab";
import { SettingsSoundTab, SOUND_SET_LIST_MAX_HEIGHT } from "@/components/settings/SettingsSoundTab";
import type { SettingsScope } from "@/components/SettingsModal";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: () => null,
  MaterialCommunityIcons: () => null,
}));

jest.mock("@/components/BeatNotebookStaff", () => ({
  BeatNotebookStaff: () => null,
}));

jest.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => true,
}));

jest.mock("expo-linear-gradient", () => ({
  LinearGradient: () => null,
}));

jest.mock("@/components/NoteVideoPlayer", () => ({
  NoteVideoPlayer: () => null,
}));

jest.mock("@/components/AnimatedModal", () => ({
  AnimatedModal: () => null,
}));

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    themeColor: "gold",
    customHex: "#D9A441",
    themeMode: "night",
    setThemeColor: jest.fn(),
    setCustomHex: jest.fn(),
    setThemeMode: jest.fn(),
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
    hubImages: [],
    addHubImage: jest.fn(),
    removeHubImage: jest.fn(),
    updateHubImageBeatTypes: jest.fn(),
  }),
}));

jest.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => ({
    language: "en",
    setLanguage: jest.fn(),
    t: (_section: string, key: string) => key,
  }),
}));

jest.mock("@/lib/scale", () => ({
  useScale: () => ({
    isLandscape: false,
    isTablet: false,
    ms: (value: number) => value,
  }),
}));

const themeProps: Omit<React.ComponentProps<typeof SettingsThemeTab>, "scope"> = {
  loggingEnabled: false,
  onLoggingEnabledChange: jest.fn(),
  landscapeReversed: false,
  onLandscapeReversedChange: jest.fn(),
  beatDirection: "cw",
  onBeatDirectionChange: jest.fn(),
  barMetronomeChannel: "both",
  onBarMetronomeChannelChange: jest.fn(),
  barCellOpacity: 0.5,
  onBarCellOpacityChange: jest.fn(),
  barRowHeight: 72,
  onBarRowHeightChange: jest.fn(),
  barStaffNotation: false,
  onBarStaffNotationChange: jest.fn(),
  randomBarConfig: {
    strategy: "independent",
    bundleSize: 2,
    bundleRepeats: 2,
  },
  onRandomBarConfigChange: jest.fn(),
  flashMode: "off",
  onFlashModeChange: jest.fn(),
  hapticMode: "off",
  onHapticModeChange: jest.fn(),
};

const soundProps: Omit<React.ComponentProps<typeof SettingsSoundTab>, "scope"> = {
  volume: 1,
  onVolumeChange: jest.fn(),
  sampleVolume: 0.5,
  onSampleVolumeChange: jest.fn(),
  soundSet: "classic",
  onSoundSetChange: jest.fn(),
  layerSoundSets: {},
  onLayerSoundSetsChange: jest.fn(),
  customSoundSets: {},
  onCustomSoundSetsChange: jest.fn(),
  onEditCustomSoundSet: jest.fn(),
  audioOffsetMs: 0,
  hapticOffsetMs: 0,
  onHapticOffsetChange: jest.fn(),
  onAudioOffsetChange: jest.fn(),
  timerStopMode: "immediate",
  onTimerStopModeChange: jest.fn(),
  backgroundPlay: false,
  onBackgroundPlayChange: jest.fn(),
  playbackNotifications: false,
  onPlaybackNotificationsChange: jest.fn(),
  autoResumeAfterInterruption: true,
  onAutoResumeAfterInterruptionChange: jest.fn(),
  playSoundPreview: jest.fn(),
  previewCustomSample: jest.fn(),
  playCustomSampleUri: jest.fn(async () => undefined),
};

function expandGroups(view: ReturnType<typeof render>) {
  view.queryAllByTestId(/^settings-.*-toggle$/).forEach(control => {
    if (control.getAttribute("aria-expanded") !== "true") fireEvent.click(control);
  });
  return view;
}
const renderTheme = (scope: SettingsScope) =>
  expandGroups(render(<SettingsThemeTab scope={scope} {...themeProps} />));

test("the vibration offset moves in 1 and 5 ms steps, within its limits, in every scope", () => {
  for (const scope of ["global", "beat", "bar", "note"] as const) {
    const onChange = jest.fn();
    const view = expandGroups(render(
      <SettingsSoundTab scope={scope} {...soundProps} hapticOffsetMs={-198} onHapticOffsetChange={onChange} />));
    for (const id of ["haptic-offset-5", "haptic-offset-1", "haptic-offset-reset", "haptic-offset+1", "haptic-offset+5"]) {
      fireEvent.click(view.getByTestId(id));
    }
    expect(onChange.mock.calls.flat()).toEqual([-200, -199, 0, -197, -193]);
    expect(soundProps.onAudioOffsetChange).not.toHaveBeenCalled();
    view.unmount();
  }
});

const renderSound = (scope: SettingsScope) =>
  expandGroups(render(<SettingsSoundTab scope={scope} {...soundProps} />));

afterEach(cleanup);

describe("theme settings scope visibility", () => {
  test("global settings contain shared appearance controls only", () => {
    const view = renderTheme("global");

    expect(view.getByText("themeMode")).toBeTruthy();
    expect(view.getByText("language")).toBeTruthy();
    expect(view.getByText("themeColor")).toBeTruthy();
    expect(view.queryByText("hubImages")).toBeNull();
    expect(view.queryByText("barMetronomeChannel")).toBeNull();
    expect(view.queryByText("barCellOpacity")).toBeNull();
    expect(view.queryByText("circularSubdivision")).toBeNull();
  });

  test("beat settings contain only beat-specific appearance controls", () => {
    const view = renderTheme("beat");

    expect(view.getByTestId("settings-beat-hub-images")).toBeTruthy();
    expect(view.getByText("landscapeReversed")).toBeTruthy();
    expect(view.getByText("beatDirection")).toBeTruthy();
    expect(view.getByTestId("onboarding-beat-style-ring")).toBeTruthy();
    expect(view.getByTestId("onboarding-beat-style-staff")).toBeTruthy();
    expect(view.queryByText("showLandscapeImage")).toBeNull();
    expect(view.queryByText("Hub video and audio")).toBeNull();
    expect(view.queryByText("circularSubdivision")).toBeNull();
    expect(view.queryByText("circularSubdivisionHint")).toBeNull();
    expect(view.queryByTestId("circular-subdivision-toggle")).toBeNull();
    expect(view.queryByText("themeMode")).toBeNull();
    expect(view.queryByText("barMetronomeChannel")).toBeNull();
    expect(view.queryByText("barCellOpacity")).toBeNull();
  });

  test("bar settings contain channel and bar-specific appearance controls", () => {
    const view = renderTheme("bar");

    expect(view.getByText("barMetronomeChannel")).toBeTruthy();
    expect(view.queryByText("circularSubdivision")).toBeNull();
    expect(view.getByText("barCellOpacity")).toBeTruthy();
    expect(view.getByText("barRowHeight")).toBeTruthy();
    expect(view.getAllByText("barStaffNotation").length).toBeGreaterThan(0);
    expect(view.getByTestId("settings-bar-display-standard")).toBeTruthy();
    expect(view.getByTestId("settings-bar-display-staff")).toBeTruthy();
    expect(view.getByText("barRandomStrategy")).toBeTruthy();
    expect(view.queryByText("hubImages")).toBeNull();
    expect(view.queryByText("themeMode")).toBeNull();
  });

  test("staff notation preserves the stored beat direction and disables direction choices", () => {
    const onDirectionChange = jest.fn();
    const view = renderTheme("beat");
    view.rerender(
      <SettingsThemeTab
        scope="beat"
        {...themeProps}
        beatStaffNotation
        onBeatDirectionChange={onDirectionChange}
      />,
    );
    const clockwise = view.getByTestId("beat-direction-cw") as HTMLButtonElement;
    const counterclockwise = view.getByTestId("beat-direction-ccw") as HTMLButtonElement;
    expect(clockwise.disabled).toBe(true);
    expect(counterclockwise.disabled).toBe(true);
    fireEvent.click(clockwise);
    expect(onDirectionChange).not.toHaveBeenCalled();
  });

  test("bar display preview choices update the stored notation preference", () => {
    const onChange = jest.fn();
    const view = renderTheme("bar");
    view.rerender(
      <SettingsThemeTab
        scope="bar"
        {...themeProps}
        onBarStaffNotationChange={onChange}
      />,
    );
    fireEvent.click(view.getByTestId("settings-bar-display-staff"));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  test("note settings do not expose beat or bar appearance controls", () => {
    const view = renderTheme("note");

    expect(view.queryByText("themeMode")).toBeNull();
    expect(view.queryByText("hubImages")).toBeNull();
    expect(view.queryByText("barMetronomeChannel")).toBeNull();
    expect(view.queryByText("barCellOpacity")).toBeNull();
  });
});

describe("settings revision order", () => {
  const precedes = (view: ReturnType<typeof render>, first: string, second: string) => {
    const firstNode = view.getByTestId(first);
    const secondNode = view.getByTestId(second);
    expect(firstNode.compareDocumentPosition(secondNode) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  };

  test("beat theme controls follow the agreed sequence", () => {
    const view = renderTheme("beat");
    precedes(view, "settings-beat-display", "settings-beat-direction");
    precedes(view, "settings-beat-direction", "settings-theme-flash");
    precedes(view, "settings-theme-flash", "settings-theme-haptics");
    precedes(view, "settings-theme-haptics", "settings-beat-landscape-reversed");
    precedes(view, "settings-beat-landscape-reversed", "settings-beat-hub-images");
  });

  test("bar theme controls precede retained options", () => {
    const view = renderTheme("bar");
    precedes(view, "settings-bar-display", "settings-bar-opacity");
    precedes(view, "settings-bar-opacity", "settings-bar-row-height");
    precedes(view, "settings-bar-row-height", "settings-theme-flash");
    precedes(view, "settings-theme-flash", "settings-theme-haptics");
    precedes(view, "settings-theme-haptics", "settings-bar-channel");
    precedes(view, "settings-bar-channel", "settings-bar-random");
  });

  test("sound sections retain their order and extras follow the requested sequence", () => {
    const view = expandGroups(render(<SettingsSoundTab scope="global" {...soundProps} labUnlocked />));
    precedes(view, "settings-sound-volume", "settings-sound-offset");
    precedes(view, "settings-sound-offset", "settings-sound-tone");
    precedes(view, "settings-sound-tone", "settings-sound-set");
    precedes(view, "settings-sound-set", "settings-sound-voice");
    precedes(view, "settings-sound-voice", "settings-sound-timer");
    precedes(view, "settings-sound-timer", "settings-sound-background");
    view.unmount();
    const barView = renderSound("bar");
    expect(barView.queryByTestId("settings-sound-samples")).toBeNull();
  });
});

describe("sound settings scope visibility", () => {
  test("locked voice settings retain selection and cannot change until Lab unlocks", () => {
    const onLanguage = jest.fn(), onOutput = jest.fn(), onSpeaker = jest.fn();
    const props = {
      ...soundProps, voiceCountLanguage: "en" as const, voiceCountOutput: "voice-only" as const,
      voiceCountSpeaker: "male" as const, onVoiceCountLanguageChange: onLanguage,
      onVoiceCountOutputChange: onOutput, onVoiceCountSpeakerChange: onSpeaker,
    };
    const view = expandGroups(render(<SettingsSoundTab scope="global" {...props} labUnlocked={false} />));
    // Sub-options for voice count are hidden when locked (free / web).
    expect(view.queryByTestId("settings-sound-voice")).toBeNull();
    expect(onLanguage).not.toHaveBeenCalled();
    expect(onOutput).not.toHaveBeenCalled();
    expect(onSpeaker).not.toHaveBeenCalled();
    view.rerender(<SettingsSoundTab scope="global" {...props} labUnlocked />);
    expandGroups(view);
    expect(view.getByTestId("settings-sound-voice")).toBeTruthy();
    expect(view.queryByTestId("voice-count-lab-locked")).toBeNull();
    fireEvent.click(view.getByTestId("voice-count-language-off"));
    fireEvent.click(view.getByTestId("voice-count-output-mixed"));
    fireEvent.click(view.getByTestId("voice-count-speaker-female"));
    expect(onLanguage).toHaveBeenCalledWith("off");
    expect(onOutput).toHaveBeenCalledWith("mixed");
    expect(onSpeaker).toHaveBeenCalledWith("female");
  });
  test("sample extraction is no longer an entry in common settings", () => {
    const view = expandGroups(render(<SettingsSoundTab scope="global" {...soundProps} labUnlocked />));
    expect(view.queryByTestId("settings-sample-extraction")).toBeNull();
  });
  test.each(["global", "beat", "bar"] as const)("only retained sound sets are selectable with overlay controls in %s", (scope) => {
    const choose = jest.fn();
    const view = expandGroups(render(<SettingsSoundTab scope={scope} {...soundProps} onSoundSetChange={choose} />));
    const sets = ["classic", "digital", "jamblock", "sine", "blip", "clave", "cajon", "tempo",
      "clearClick", "brightTick", "sparkTap", "crispSnap", "roundTap", "resonantTap", "deepKnock", "drySnap"];
    for (const removed of ["woodblock", "cowbell", "marimba", "stick"]) {
      expect(view.queryByTestId(`sound-set-row-${removed}`)).toBeNull();
      expect(view.queryByTestId(`sound-set-overlay-edit-${removed}`)).toBeNull();
    }
    for (const set of sets) {
      const row = view.getByTestId(`sound-set-row-${set}`);
      expect((row as HTMLButtonElement).disabled).toBe(false);
      expect((view.getByTestId(`sound-overlay-open-${set}`) as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(row);
      expect(choose).toHaveBeenLastCalledWith(set);
    }
    expect(choose).toHaveBeenCalledTimes(sets.length);
  });

  test("volume goes past 100% and explains the changed tone only there", () => {
    const view = expandGroups(render(
      <SettingsSoundTab scope="global" {...soundProps} volume={1.5} />,
    ));

    expect(view.getAllByText("150%").length).toBeGreaterThan(0);
    expect(view.queryByText("volumeBoostHint")).not.toBeNull();
    cleanup();
    expect(expandGroups(render(
      <SettingsSoundTab scope="global" {...soundProps} volume={1} />,
    )).queryByText("volumeBoostHint")).toBeNull();
  });

  test("playback popup switch appears only in global settings", () => {
    expect(renderSound("global").getByText("playbackNotifications")).toBeTruthy();
    cleanup();
    expect(renderSound("beat").queryByText("playbackNotifications")).toBeNull();
    cleanup();
    expect(renderSound("bar").queryByText("playbackNotifications")).toBeNull();
  });

  test("sample volume is hidden globally and in note settings", () => {
    expect(renderSound("global").queryByText("sampleVolume")).toBeNull();
    cleanup();
    expect(renderSound("note").queryByText("sampleVolume")).toBeNull();
  });

  test("bar sample volume is configured at the sample instead of the settings tab", () => {
    expect(renderSound("bar").queryByText("sampleVolume")).toBeNull();
  });

  test("sound set list is bounded to about four visible rows inside a scroll container while keeping custom add accessible", () => {
    expect(SOUND_SET_LIST_MAX_HEIGHT).toBeGreaterThanOrEqual(184);
    expect(SOUND_SET_LIST_MAX_HEIGHT).toBeLessThanOrEqual(220);
    const view = renderSound("global");
    const scrollList = view.getByTestId("sound-set-scroll-list");
    expect(scrollList.contains(view.getByTestId("sound-set-row-classic"))).toBe(true);
    expect(scrollList.contains(view.getByTestId("sound-set-row-drySnap"))).toBe(true);
    const addBtn = view.getByTestId("settings-custom-sound-add");
    expect(scrollList.contains(addBtn)).toBe(false);
  });
});

describe("sound fader apply button", () => {
  function setup(position = { x: 0.4, y: -0.2 }) {
    const onTonePositionChange = jest.fn();
    const playTonePreview = jest.fn();
    const props = { ...soundProps, tonePosition: position, onTonePositionChange, playTonePreview };
    const view = expandGroups(render(<SettingsSoundTab scope="global" {...props} />));
    return { view, props, onTonePositionChange, playTonePreview };
  }
  const center = (view: ReturnType<typeof render>) => fireEvent.click(view.getByTestId("xy-tone-pad-reset"));

  test("moving the dot neither saves nor plays until Apply is pressed", () => {
    const { view, onTonePositionChange, playTonePreview } = setup();
    center(view);
    expect(view.getByText("soundFaderPending")).toBeTruthy();
    expect(onTonePositionChange).not.toHaveBeenCalled();
    expect(playTonePreview).not.toHaveBeenCalled();
    fireEvent.click(view.getByTestId("sound-fader-apply"));
    expect(onTonePositionChange.mock.calls).toEqual([[{ x: 0, y: 0 }]]);
    expect(playTonePreview.mock.calls).toEqual([["classic"]]);
  });

  test("undo returns to the saved sound", () => {
    const { view, onTonePositionChange } = setup();
    center(view);
    fireEvent.click(view.getByTestId("sound-fader-revert"));
    expect(view.queryByText("soundFaderPending")).toBeNull();
    expect(onTonePositionChange).not.toHaveBeenCalled();
  });

  test("an applied sound can be heard again without saving again", () => {
    const { view, onTonePositionChange, playTonePreview } = setup();
    fireEvent.click(view.getByTestId("sound-fader-apply"));
    expect(playTonePreview).toHaveBeenCalledTimes(1);
    expect(onTonePositionChange).not.toHaveBeenCalled();
  });

  test("an unapplied position is never applied to another sound", () => {
    const { view, props, onTonePositionChange } = setup();
    center(view);
    view.rerender(<SettingsSoundTab scope="global" {...props} soundSet="digital" />);
    expect(view.queryByText("soundFaderPending")).toBeNull();
    fireEvent.click(view.getByTestId("sound-fader-apply"));
    expect(onTonePositionChange).not.toHaveBeenCalled();
  });
});
