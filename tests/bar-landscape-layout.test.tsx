/** @jest-environment jsdom */
import React from "react";
import { View, Text } from "react-native";
import { cleanup, fireEvent, render } from "@testing-library/react";

jest.mock("react-native", () => {
  const actual = jest.requireActual("react-native");
  const ReactMod = require("react");
  const View = ReactMod.forwardRef(({ children, testID, style, dataSet }: any, ref: any) => {
    const flatStyle = Array.isArray(style)
      ? Object.assign({}, ...style.filter(Boolean))
      : style || undefined;
    const dataAttrs: Record<string, string> = {};
    if (dataSet && typeof dataSet === "object") {
      for (const [k, v] of Object.entries(dataSet)) {
        const kebab = k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
        dataAttrs[`data-${kebab}`] = String(v);
      }
    }
    return ReactMod.createElement(
      "div",
      { "data-testid": testID, style: flatStyle, ref, ...dataAttrs },
      children,
    );
  });
  const FlatList = ReactMod.forwardRef(({ data = [], renderItem, keyExtractor, ListEmptyComponent, testID, style }: any, _ref: any) =>
    ReactMod.createElement(
      View,
      { testID, style },
      data.length === 0 && ListEmptyComponent
        ? typeof ListEmptyComponent === "function"
          ? ReactMod.createElement(ListEmptyComponent)
          : ListEmptyComponent
        : data.map((item: any, index: number) =>
            ReactMod.createElement(
              ReactMod.Fragment,
              { key: keyExtractor ? keyExtractor(item, index) : String(index) },
              renderItem({ item, index }),
            ),
          ),
    ),
  );
  const Switch = ({ testID, value, onValueChange }: any) =>
    ReactMod.createElement("button", { "data-testid": testID, role: "switch", "aria-checked": value, onClick: () => onValueChange(!value) });
  return { ...actual, View, FlatList, Switch };
});

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  selectionAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
  NotificationFeedbackType: { Success: "success" },
}));

jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock("expo-linear-gradient", () => ({
  LinearGradient: () => null,
}));

jest.mock("@/components/AnimatedModal", () => ({
  AnimatedModal: () => null,
}));

jest.mock("@/components/BeatNotebookStaff", () => ({
  BeatNotebookStaff: () => null,
}));

jest.mock("@/components/NoteVideoPlayer", () => ({
  NoteVideoPlayer: () => null,
}));

jest.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => true,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: () => null,
  Feather: () => null,
  MaterialCommunityIcons: () => null,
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
      backgroundSecondary: "#1A1A1A",
      surface: "#1E1E1E",
      surfaceLight: "#2A2A2A",
      border: "#333333",
      overlay06: "rgba(255,255,255,0.06)",
      overlay10: "rgba(255,255,255,0.1)",
      text: "#FFFFFF",
      textSecondary: "#CCCCCC",
      textTertiary: "#888888",
      accent: "#E5B94E",
      accentDim: "rgba(229,185,78,0.2)",
      accentMuted: "rgba(229,185,78,0.4)",
      danger: "#E5484D",
      beatNormal: "#888888",
      beatAccent: "#E5B94E",
      beatStrong: "#FF6B4A",
      beatMute: "#444444",
    },
    themeColor: "gold",
    themeMode: "night",
    setThemeColor: jest.fn(),
    setThemeMode: jest.fn(),
    customHex: "#E5B94E",
    setCustomHex: jest.fn(),
    hubImages: [],
    addHubImage: jest.fn(),
    removeHubImage: jest.fn(),
    updateHubImageBeatTypes: jest.fn(),
  }),
}));

jest.mock("@/lib/scale", () => ({
  useScale: () => ({
    ms: (v: number) => v,
    isTablet: false,
    isLandscape: true,
    width: 844,
    height: 390,
    screenWidth: 844,
    screenHeight: 390,
  }),
}));

jest.mock("@/components/bar-mode/BarSymbolDrawer", () => ({
  BarSymbolDrawer: () => {
    const ReactMod = require("react");
    const { View: RNView } = require("react-native");
    return ReactMod.createElement(RNView, { testID: "mock-bar-symbol-drawer" });
  },
}));

jest.mock("@/components/bar-mode/BarEditorPanel", () => ({
  BarEditorPanel: () => {
    const ReactMod = require("react");
    const { View: RNView } = require("react-native");
    return ReactMod.createElement(RNView, { testID: "mock-bar-editor-panel" });
  },
}));

jest.mock("@/components/bar-mode/SwipeableBarRow", () => ({
  SwipeableBarRow: ({ beatIndex }: { beatIndex: number }) => {
    const ReactMod = require("react");
    const { View: RNView } = require("react-native");
    return ReactMod.createElement(RNView, { testID: `mock-bar-row-${beatIndex}` });
  },
}));

jest.mock("@/components/bar-mode/BarVoltaModal", () => ({
  BarVoltaModal: () => null,
}));

jest.mock("@/components/bar-mode/BarBlockEditModal", () => ({
  BarBlockEditModal: () => null,
}));

import { BarModeView, type BarModeViewProps } from "@/components/BarModeView";
import { SettingsThemeTab } from "@/components/settings/SettingsThemeTab";
import { DEFAULT_PRACTICE_CAMERA_SETTINGS } from "@/lib/practice-camera-types";

afterEach(() => {
  cleanup();
});

function makeBarProps(overrides: Partial<BarModeViewProps> = {}): BarModeViewProps {
  return {
    beatsPerMeasure: 4,
    onBeatsChange: jest.fn(),
    beatTypes: ["strong", "normal", "normal", "normal"],
    onBeatTypeChange: jest.fn(),
    beatSubdivisions: {},
    onBeatSubdivisionChange: jest.fn(),
    barRepeats: {},
    onBarRepeatChange: jest.fn(),
    loopBlocks: [],
    onLoopBlocksChange: jest.fn(),
    isPlaying: false,
    isPreparing: false,
    currentBeat: 0,
    activeSubNote: 0,
    onTogglePlay: jest.fn(),
    barLoopMode: "loop",
    onBarLoopModeChange: jest.fn(),
    blockPlayMode: "sequential",
    onBlockPlayModeChange: jest.fn(),
    barStartBeat: 0,
    onBarStartBeatSelect: jest.fn(),
    colors: {
      background: "#111111",
      surface: "#1E1E1E",
      surfaceLight: "#2A2A2A",
      border: "#333333",
      text: "#FFFFFF",
      textSecondary: "#CCCCCC",
      textTertiary: "#888888",
      accent: "#E5B94E",
      accentDim: "rgba(229,185,78,0.2)",
      danger: "#E5484D",
      beatNormal: "#888888",
      beatAccent: "#E5B94E",
      beatStrong: "#FF6B4A",
      beatMute: "#444444",
    } as any,
    ms: (v: number) => v,
    ...overrides,
  };
}

describe("Bar Mode landscape layout & settings", () => {
  it("renders a 2-column landscape layout with list on the left and media above editor drawer on the right", () => {
    const view = render(
      <BarModeView
        {...makeBarProps({
          isLandscape: true,
          landscapeMediaMain: false,
          landscapeMediaPanel: (
            <View testID="mock-media-panel">
              <Text>Media</Text>
            </View>
          ),
        })}
      />,
    );

    const workspace = view.getByTestId("bar-landscape-workspace");
    expect(workspace.style.flexDirection).toBe("row");

    const listCol = view.getByTestId("bar-landscape-main-column");
    expect(listCol.contains(view.getByTestId("bar-mode-drop-area"))).toBe(true);

    const sideCol = view.getByTestId("bar-landscape-side-column");
    const mediaSlot = view.getByTestId("bar-landscape-slot");
    const editorPanel = view.getByTestId("mock-bar-editor-panel");
    expect(sideCol.contains(mediaSlot)).toBe(true);
    expect(mediaSlot.contains(view.getByTestId("mock-media-panel"))).toBe(true);
    expect(sideCol.contains(editorPanel)).toBe(true);
    // Media slot precedes the editor panel in DOM order (top -> bottom)
    expect(mediaSlot.compareDocumentPosition(editorPanel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("swapped: the media is main on the left, the list sits above the editor, and play shows one row", () => {
    const props = makeBarProps({
      isLandscape: true,
      landscapeMediaMain: true,
      landscapeMediaPanel: <View testID="mock-media-panel" />,
    });
    const view = render(<BarModeView {...props} />);
    const list = () => view.getByTestId("bar-mode-drop-area");
    expect(view.getByTestId("bar-landscape-main-column").contains(view.getByTestId("mock-media-panel"))).toBe(true);
    expect(view.getByTestId("bar-landscape-slot").contains(list())).toBe(true);
    expect(list().style.height).toBe("");
    view.rerender(<BarModeView {...props} isPlaying />);
    expect(list().style.height).toBe("44px");
  });

  it("keeps portrait vertical stacking when isLandscape is false", () => {
    const view = render(<BarModeView {...makeBarProps({ isLandscape: false })} />);

    expect(view.queryByTestId("bar-landscape-workspace")).toBeNull();
    expect(view.getByTestId("bar-mode-drop-area")).toBeTruthy();
    expect(view.getByTestId("mock-bar-editor-panel")).toBeTruthy();
  });

  it("exposes independent bar landscape swap and practice camera controls in Bar settings", () => {
    const onBeatSwap = jest.fn();
    const onBarSwap = jest.fn();
    const onCameraChange = jest.fn();

    const view = render(
      <SettingsThemeTab
        scope="bar"
        loggingEnabled={false}
        onLoggingEnabledChange={jest.fn()}
        landscapeReversed={false}
        onLandscapeReversedChange={onBeatSwap}
        barLandscapeReversed={false}
        onBarLandscapeReversedChange={onBarSwap}
        beatDirection="cw"
        onBeatDirectionChange={jest.fn()}
        barMetronomeChannel="both"
        onBarMetronomeChannelChange={jest.fn()}
        barCellOpacity={0.55}
        onBarCellOpacityChange={jest.fn()}
        barRowHeight={44}
        onBarRowHeightChange={jest.fn()}
        barStaffNotation={false}
        onBarStaffNotationChange={jest.fn()}
        beatStaffNotation={false}
        onBeatStaffNotationChange={jest.fn()}
        randomBarConfig={{ strategy: "independent", bundleSize: 1, bundleRepeats: 1 }}
        onRandomBarConfigChange={jest.fn()}
        flashMode="accent"
        onFlashModeChange={jest.fn()}
        hapticMode="all"
        onHapticModeChange={jest.fn()}
        practiceCameraSettings={{ ...DEFAULT_PRACTICE_CAMERA_SETTINGS }}
        onPracticeCameraSettingsChange={onCameraChange}
      />,
    );

    expect(view.getByTestId("settings-bar-landscape-reversed")).toBeTruthy();
    expect(view.getByTestId("settings-practice-camera")).toBeTruthy();

    fireEvent.click(view.getByTestId("settings-bar-landscape-swap"));
    expect(onBarSwap).toHaveBeenCalledWith(true);
    expect(onBeatSwap).not.toHaveBeenCalled();
  });
});
