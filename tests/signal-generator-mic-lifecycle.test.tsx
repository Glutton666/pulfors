/** @jest-environment jsdom */
import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CustomTuningSetsPanel } from "@/components/signal-generator/CustomTuningSetsPanel";
import { loadCustomTuningSets, saveCustomTuningSets } from "@/lib/custom-tuning-sets";
import { clearSetupDraft } from "@/lib/setup-drafts";
import { SIGNAL_SENSITIVITY_KEY } from "@/lib/signal-noise-gate";

type AudioRecordListener = (data: { buffer: { sampleRate: number; getChannelData: () => Float32Array } }) => void;

const mockAudioRecordListeners = new Set<AudioRecordListener>();

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

jest.mock("react-native", () => {
  const React = require("react");
  const actual = jest.requireActual("react-native");
  const FlatList = ({
    data,
    renderItem,
  }: {
    data: unknown[];
    renderItem: (info: { item: unknown; index: number }) => unknown;
  }) => React.createElement(
    "div",
    null,
    data.map((item, index) => React.cloneElement(
      renderItem({ item, index }) as React.ReactElement,
      { key: index },
    )),
  );
  return {
    ...actual,
    KeyboardAvoidingView: actual.View,
    FlatList,
    Pressable: React.forwardRef(function MockPressable({
      children, testID, onPress, onPressIn, onPressOut, onLongPress, disabled,
      accessibilityLabel,
    }: any, ref: React.Ref<HTMLButtonElement>) { return React.createElement("button", {
      ref,
      "data-testid": testID,
      "aria-label": accessibilityLabel,
      disabled,
      onClick: onPress,
      onMouseDown: onPressIn,
      onMouseUp: onPressOut,
      onContextMenu: (event: React.MouseEvent) => { event.preventDefault(); onLongPress?.(); },
    }, typeof children === "function" ? children({ pressed: false }) : children); }),
    TextInput: React.forwardRef(function MockTextInput({
      value, onChangeText, onBlur, onSubmitEditing, testID,
    }: {
      value: string;
      onChangeText: (value: string) => void;
      onBlur?: () => void;
      onSubmitEditing?: (event: { nativeEvent: { text: string } }) => void;
      testID?: string;
    }, ref: React.Ref<HTMLInputElement>) { return React.createElement("input", {
      ref,
      value,
      "data-testid": testID,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChangeText(event.target.value),
      onBlur,
      onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter") onSubmitEditing?.({ nativeEvent: { text: event.currentTarget.value } });
      },
    }); }),
  };
});

jest.mock("@/lib/audio-session", () => ({
  acquireAudioSession: jest.fn(async () => {}),
  releaseAudioSession: jest.fn(async () => {}),
}));

jest.mock("react-native-audio-api", () => {
  const audioRecord = {
    start: jest.fn(async () => ({ status: "success" })),
    stop: jest.fn(async () => ({ status: "success" })),
    onError: jest.fn(),
    clearOnError: jest.fn(),
    clearOnAudioReady: jest.fn(),
    onAudioReady: jest.fn((_options: unknown, listener: AudioRecordListener) => {
      mockAudioRecordListeners.add(listener);
      return { status: "success" };
    }),
    __emit(samples: Float32Array, sampleRate = 44100) {
      mockAudioRecordListeners.forEach((listener) => listener({
        buffer: { sampleRate, getChannelData: () => samples },
      }));
    },
    __reset() {
      mockAudioRecordListeners.clear();
    },
  };
  return {
    __esModule: true,
    AudioRecorder: jest.fn(() => {
      let ownListener: AudioRecordListener | null = null;
      return {
        ...audioRecord,
        onAudioReady: (options: unknown, listener: AudioRecordListener) => {
          ownListener = listener;
          return audioRecord.onAudioReady(options, listener);
        },
        clearOnAudioReady: () => {
          audioRecord.clearOnAudioReady();
          if (ownListener) mockAudioRecordListeners.delete(ownListener);
          ownListener = null;
        },
      };
    }),
    AudioManager: { setAudioSessionOptions: jest.fn() },
    __recorder: audioRecord,
  };
});

jest.mock("@expo/vector-icons", () => {
  const Icon = () => null;
  return { Ionicons: Icon, MaterialCommunityIcons: Icon };
});

jest.mock("@/components/AnimatedModal", () => {
  const React = require("react");
  return {
    AnimatedModal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
      visible ? React.createElement("div", null, children) : null,
  };
});

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    colors: require("@/constants/colors").default,
  }),
}));

jest.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => ({
    language: "en",
    t: (section: string, key: string) => `${section}.${key}`,
  }),
}));

jest.mock("@/lib/scale", () => ({
  useScale: () => ({
    screenWidth: 375,
    screenHeight: 812,
    minDim: 375,
    isTablet: false,
    ms: (value: number) => value,
  }),
}));

jest.mock("@/lib/signal-generator-engine", () => ({
  SignalGeneratorEngine: class {
    stopWeb = jest.fn();
  },
  generateToneBase64: jest.fn(() => ""),
}));

jest.mock("@/lib/error-tracking", () => ({
  captureBreadcrumb: jest.fn(),
}));

jest.mock("expo-audio", () => ({
  __esModule: true,
  AudioModule: {},
  createAudioPlayer: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({
    status: "granted",
    canAskAgain: true,
  })),
}));

const NativeApi = require("react-native-audio-api");
const AudioRecord = NativeApi.__recorder as {
  start: jest.Mock;
  stop: jest.Mock;
  onAudioReady: jest.Mock;
  onError: jest.Mock;
  __emit: (samples: Float32Array, sampleRate?: number) => void;
  __reset: () => void;
};
const { SignalGeneratorModal, TuningGuideModal } = require("@/components/SignalGeneratorModal") as typeof import("@/components/SignalGeneratorModal");

function makeProps() {
  return {
    visible: true,
    onClose: jest.fn(),
    onOpenTuningGuide: jest.fn(),
  };
}

function validPcm440(sampleRate = 44100, frequency = 440) {
  const samples = new Float32Array(8192);
  for (let i = 0; i < 8192; i++) {
    samples[i] = Math.sin(2 * Math.PI * frequency * i / sampleRate) * 0.4;
  }
  return samples;
}

async function startNativeMic() {
  const view = render(<SignalGeneratorModal {...makeProps()} />);
  await act(async () => {
    fireEvent.click(view.getByTestId("signal-mic-toggle"));
    jest.advanceTimersByTime(260);
    await Promise.resolve();
  });
  return view;
}

describe("SignalGeneratorModal native microphone lifecycle", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    AudioRecord.__reset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("a rejected native start result reports failure and releases the recording session", async () => {
    AudioRecord.start.mockResolvedValueOnce({ status: "error", message: "native init failed" });

    const view = await startNativeMic();

    expect(NativeApi.AudioRecorder).toHaveBeenCalledTimes(1);
    expect(AudioRecord.stop).toHaveBeenCalledTimes(1);
    expect(require("@/lib/audio-session").releaseAudioSession).toHaveBeenCalledTimes(1);
    expect(view.getByText("signalGenerator.micStartFailed")).toBeTruthy();
  });

  test("native held analysis offers separate partials before comparing a chosen lug reference", async () => {
    let resolveSeek: () => void = () => {};
    const replay = {
      seekTo: jest.fn(() => new Promise<void>((resolve) => { resolveSeek = resolve; })),
      play: jest.fn(), pause: jest.fn(), remove: jest.fn(),
    };
    require("expo-audio").createAudioPlayer.mockReturnValueOnce(replay);
    const view = render(<SignalGeneratorModal {...makeProps()} />);
    const mic = view.getByTestId("signal-mic-toggle");
    await act(async () => { fireEvent.mouseDown(mic); fireEvent.contextMenu(mic); });
    const rate = 48000;
    const hit = (hz: number) => Float32Array.from({ length: rate * 0.64 }, (_, i) => {
      const time = i / rate - 0.08;
      return time < 0 ? 0 : (0.11 * Math.sin(2 * Math.PI * hz * time) +
        0.29 * Math.sin(2 * Math.PI * 310 * time)) * Math.exp(-6 * time);
    });
    const send = (samples: Float32Array) => {
      for (let i = 0; i < samples.length; i += 2048) AudioRecord.__emit(samples.subarray(i, i + 2048), rate);
    };
    act(() => {
      send(hit(200));
      send(hit(200));
    });
    await act(async () => { fireEvent.mouseUp(mic); });
    expect(view.getByTestId("signal-lug-candidate-0").textContent).toContain("200.0 Hz");
    expect(view.getByTestId("signal-lug-candidate-1").textContent).toContain("310.0 Hz");
    expect(view.queryByTestId("signal-lug-reference")).toBeNull();
    fireEvent.click(view.getByTestId("signal-analysis-play"));
    expect(replay.seekTo).toHaveBeenCalledTimes(1);
    const preview = { play: jest.fn(), pause: jest.fn(), remove: jest.fn() };
    require("expo-audio").createAudioPlayer.mockReturnValueOnce(preview);
    await act(async () => {
      fireEvent.click(view.getByTestId("signal-lug-candidate-0"));
    });
    expect(require("@/lib/signal-generator-engine").generateToneBase64)
      .toHaveBeenLastCalledWith(expect.closeTo(200, 1), expect.any(String), expect.any(Number));
    expect(preview.play).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId("signal-lug-reference")).toBeNull();
    await act(async () => { jest.advanceTimersByTime(1200); });
    expect(preview.pause).toHaveBeenCalled();
    expect(preview.remove).toHaveBeenCalled();
    await act(async () => { fireEvent.click(view.getByTestId("signal-lug-lock-candidate")); });
    await act(async () => { resolveSeek(); });
    expect(replay.play).not.toHaveBeenCalled();
    expect(view.getByTestId("signal-lug-reference").textContent).toBe("200.0 Hz");
    expect(view.getByTestId("signal-target-frequency").textContent).toContain("200.0");
    act(() => send(hit(197.6)));
    expect(view.getByTestId("signal-lug-reading").textContent).toBe("197.6 Hz");
    expect(view.getByTestId("signal-lug-difference").textContent).toBe("-2.4 Hz");
    await act(async () => { fireEvent.click(view.getByTestId("signal-lug-unlock")); });
    expect(mockAudioRecordListeners.size).toBe(1);
    expect(view.getByTestId("signal-target-frequency").textContent).toContain("200.0");
    expect(view.queryByTestId("signal-lug-comparison")).toBeNull();
  });

  test("missing native callbacks reach the watchdog state and stop removes the subscription", async () => {
    const view = await startNativeMic();

    expect(AudioRecord.start).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(view.getByText("signalGenerator.micNoInput")).toBeTruthy();

    await act(async () => {
      fireEvent.click(view.getByTestId("signal-mic-toggle"));
      jest.advanceTimersByTime(260);
      await Promise.resolve();
    });
    expect(AudioRecord.stop).toHaveBeenCalledTimes(1);
    expect(mockAudioRecordListeners.size).toBe(0);
  });

  test("malformed PCM does not poison the next normal chunk", async () => {
    const view = await startNativeMic();

    act(() => {
      AudioRecord.__emit(new Float32Array([NaN]));
    });
    expect(view.queryByTestId("signal-mic-frequency")).toBeNull();

    act(() => {
      AudioRecord.__emit(validPcm440());
    });
    expect(Number(view.getByTestId("signal-mic-frequency").textContent!.split(" ")[0])).toBeCloseTo(440, -1);
    expect(view.getByTestId("signal-mic-note").textContent).toBe("A4");
  });

  test("analysis is available directly without a details panel or automatic microphone start", () => {
    const view = render(<SignalGeneratorModal {...makeProps()} />);

    expect(view.queryByTestId("signal-details-toggle")).toBeNull();
    expect(view.queryByTestId("signal-analysis-panel")).toBeNull();
    expect(view.getByTestId("signal-target-note-picker")).toBeTruthy();
    expect(view.getByTestId("signal-target-octave-picker")).toBeTruthy();
    expect(NativeApi.AudioRecorder).not.toHaveBeenCalled();
  });

  test("holding the microphone captures past ten seconds and releasing shows results below the tuner", async () => {
    const view = render(<SignalGeneratorModal {...makeProps()} />);

    await act(async () => {
      fireEvent.mouseDown(view.getByTestId("signal-mic-toggle"));
      fireEvent.contextMenu(view.getByTestId("signal-mic-toggle"));
      await Promise.resolve();
    });

    expect(NativeApi.AudioRecorder).toHaveBeenCalledTimes(1);
    expect(AudioRecord.start).toHaveBeenCalledTimes(1);
    act(() => {
      AudioRecord.__emit(validPcm440());
      jest.advanceTimersByTime(12_000);
    });
    expect(view.queryByTestId("signal-analysis-timeline")).toBeNull();
    expect(AudioRecord.stop).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.mouseUp(view.getByTestId("signal-mic-toggle"));
      await Promise.resolve();
    });
    expect(view.getByTestId("signal-analysis-timeline")).toBeTruthy();
    expect(view.getByTestId("signal-tuner-panel")).toBeTruthy();
    expect(AudioRecord.stop).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("signal-analysis-panel").textContent).toContain("12.0s");
    act(() => {
      fireEvent.click(view.getByTestId("signal-mic-toggle"));
      jest.advanceTimersByTime(300);
    });
    expect(NativeApi.AudioRecorder).toHaveBeenCalledTimes(1);
  });

  test("release before microphone permission completes never starts recording", async () => {
    const audio = require("expo-audio");
    let grant!: (value: unknown) => void;
    audio.requestRecordingPermissionsAsync.mockImplementationOnce(() => new Promise((resolve) => { grant = resolve; }));
    const view = render(<SignalGeneratorModal {...makeProps()} />);
    await act(async () => {
      fireEvent.mouseDown(view.getByTestId("signal-mic-toggle"));
      fireEvent.contextMenu(view.getByTestId("signal-mic-toggle"));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.mouseUp(view.getByTestId("signal-mic-toggle"));
      grant({ status: "granted", canAskAgain: true });
      await Promise.resolve();
    });
    expect(NativeApi.AudioRecorder).not.toHaveBeenCalled();
    expect(view.getByTestId("signal-analysis-panel").textContent).toContain("signalGenerator.analysisTooShort");
    expect(view.queryByTestId("signal-analysis-timeline")).toBeNull();
  });

  test("closing while held stops capture and discards late results", async () => {
    const props = makeProps();
    const view = render(<SignalGeneratorModal {...props} />);
    await act(async () => {
      fireEvent.mouseDown(view.getByTestId("signal-mic-toggle"));
      fireEvent.contextMenu(view.getByTestId("signal-mic-toggle"));
      await Promise.resolve();
    });
    act(() => { AudioRecord.__emit(validPcm440()); });
    view.rerender(<SignalGeneratorModal {...props} visible={false} />);
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(AudioRecord.stop).toHaveBeenCalledTimes(1);
    view.rerender(<SignalGeneratorModal {...props} />);
    expect(view.queryByTestId("signal-analysis-panel")).toBeNull();
    expect(view.queryByTestId("signal-mic-frequency")).toBeNull();
  });

  test("releasing a reference hold during file preparation prevents late playback", async () => {
    const audio = require("expo-audio");
    const fs = require("expo-file-system/legacy");
    let finishWrite!: () => void;
    const write = jest.spyOn(fs, "writeAsStringAsync").mockImplementationOnce(() => new Promise<void>((resolve) => { finishWrite = resolve; }));
    const view = render(<SignalGeneratorModal {...makeProps()} />);
    await act(async () => {
      fireEvent.mouseDown(view.getByTestId("signal-target-edit"));
      fireEvent.contextMenu(view.getByTestId("signal-target-edit"));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.mouseUp(view.getByTestId("signal-target-edit"));
      finishWrite();
      await Promise.resolve();
    });
    expect(audio.createAudioPlayer).not.toHaveBeenCalled();
    expect(view.queryByTestId("signal-frequency-input")).toBeNull();
    write.mockRestore();
  });

  test("a missing native binary shows a rebuild message, not a permission error", async () => {
    NativeApi.AudioRecorder.mockImplementationOnce(() => { throw new Error("native module not found"); });
    const view = await startNativeMic();
    expect(view.getByText("signalGenerator.micNativeUnavailable")).toBeTruthy();
    expect(view.queryByText("signalGenerator.micPermissionRequired")).toBeNull();
  });

  test("pitch detection follows the actual 48kHz hardware buffer rate", async () => {
    const view = await startNativeMic();
    act(() => AudioRecord.__emit(validPcm440(48000), 48000));
    expect(Number(view.getByTestId("signal-mic-frequency").textContent!.split(" ")[0])).toBeCloseTo(440, -1);
    expect(view.getByTestId("signal-mic-note").textContent).toBe("A4");
    expect(NativeApi.AudioManager.setAudioSessionOptions).toHaveBeenCalledWith(expect.objectContaining({
      iosCategory: "playAndRecord", iosMode: "measurement",
    }));
  });

  test("closing during native startup cancels the late recorder and callbacks", async () => {
    let resolveStart!: (result: { status: string }) => void;
    AudioRecord.start.mockImplementationOnce(() => new Promise((resolve) => { resolveStart = resolve; }));
    const view = await startNativeMic();
    view.unmount();
    await act(async () => { resolveStart({ status: "success" }); });
    expect(AudioRecord.stop).toHaveBeenCalledTimes(1);
    expect(mockAudioRecordListeners.size).toBe(0);
  });

  test("a callback setup failure also stops and releases the session", async () => {
    AudioRecord.onAudioReady.mockReturnValueOnce({ status: "error", message: "input callback unavailable" });
    const view = await startNativeMic();
    expect(AudioRecord.start).not.toHaveBeenCalled();
    expect(AudioRecord.stop).toHaveBeenCalledTimes(1);
    expect(require("@/lib/audio-session").releaseAudioSession).toHaveBeenCalledTimes(1);
    expect(view.getByText("signalGenerator.micStartFailed")).toBeTruthy();
  });

  test("capture errors stop the recorder instead of leaving a listening UI", async () => {
    const view = await startNativeMic();
    await act(async () => {
      AudioRecord.onError.mock.calls[0][0]({ message: "input disconnected" });
    });
    expect(AudioRecord.stop).toHaveBeenCalledTimes(1);
    expect(view.getByText("signalGenerator.micStartFailed")).toBeTruthy();
    expect(mockAudioRecordListeners.size).toBe(0);
  });

  test("old lifetime callbacks cannot change a restarted tuner's result", async () => {
    const view = await startNativeMic();
    const oldCallback = AudioRecord.onAudioReady.mock.calls[0][1];
    await act(async () => {
      fireEvent.click(view.getByTestId("signal-mic-toggle"));
      jest.advanceTimersByTime(260);
    });
    await act(async () => {
      fireEvent.click(view.getByTestId("signal-mic-toggle"));
      jest.advanceTimersByTime(260);
    });
    act(() => {
      oldCallback({ buffer: { sampleRate: 44100, getChannelData: () => validPcm440() } });
    });
    expect(view.queryByTestId("signal-mic-frequency")).toBeNull();
    act(() => AudioRecord.__emit(validPcm440()));
    expect(view.getByTestId("signal-mic-note").textContent).toBe("A4");
  });

  test("a restart waits for a cancelled pending native start to be fully stopped", async () => {
    let resolveStart!: (result: { status: string }) => void;
    AudioRecord.start.mockImplementationOnce(() => new Promise((resolve) => { resolveStart = resolve; }));
    const view = await startNativeMic();
    await act(async () => {
      fireEvent.click(view.getByTestId("signal-mic-toggle"));
      jest.advanceTimersByTime(260);
    });
    await act(async () => {
      fireEvent.click(view.getByTestId("signal-mic-toggle"));
      jest.advanceTimersByTime(260);
    });
    expect(NativeApi.AudioRecorder).toHaveBeenCalledTimes(1);
    await act(async () => { resolveStart({ status: "success" }); });
    expect(AudioRecord.stop).toHaveBeenCalledTimes(1);
    expect(NativeApi.AudioRecorder).toHaveBeenCalledTimes(2);
    act(() => AudioRecord.__emit(validPcm440()));
    expect(view.getByTestId("signal-mic-note").textContent).toBe("A4");
  });

  test("the default tuner has a target but never auto-starts recording", () => {
    const view = render(<SignalGeneratorModal {...makeProps()} />);
    expect(view.getByTestId("signal-target-frequency").textContent).toContain("440.0");
    expect(view.getByTestId("signal-tuner-cents").textContent).toBe("—");
    expect(view.queryByTestId("signal-details")).toBeNull();
    expect(view.queryByTestId("signal-mic-frequency")).toBeNull();
    expect(NativeApi.AudioRecorder).not.toHaveBeenCalled();
    expect(require("expo-audio").requestRecordingPermissionsAsync).not.toHaveBeenCalled();
  });

  test("target step controls and direct input keep one target with bounded adjustment", () => {
    const view = render(<SignalGeneratorModal {...makeProps()} />);
    fireEvent.click(view.getByTestId("signal-target-increase"));
    expect(view.getByTestId("signal-target-frequency").textContent).toContain("441.0");
    fireEvent.click(view.getByTestId("signal-target-decrease"));
    expect(view.getByTestId("signal-target-frequency").textContent).toContain("440.0");
    fireEvent.click(view.getByTestId("signal-target-edit"));
    const input = view.getByTestId("signal-frequency-input");
    fireEvent.change(input, { target: { value: "20" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect((view.getByTestId("signal-target-decrease") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(view.getByTestId("signal-target-edit"));
    fireEvent.change(view.getByTestId("signal-frequency-input"), { target: { value: "20000" } });
    fireEvent.keyDown(view.getByTestId("signal-frequency-input"), { key: "Enter" });
    expect((view.getByTestId("signal-target-increase") as HTMLButtonElement).disabled).toBe(true);
  });

  test("live cents have both signs, target capture yields zero, and silence clears the result", async () => {
    const view = await startNativeMic();
    act(() => AudioRecord.__emit(validPcm440(44100, 450)));
    expect(view.getByTestId("signal-tuner-cents").textContent).toMatch(/^\+/);
    // Dominant-partial hysteresis rejects one-frame jumps; a sustained new
    // tone should replace the old one rather than oscillating between them.
    act(() => {
      AudioRecord.__emit(validPcm440(44100, 430));
      jest.advanceTimersByTime(190);
      AudioRecord.__emit(validPcm440(44100, 430));
    });
    expect(view.getByTestId("signal-tuner-cents").textContent).toMatch(/^-/);
    fireEvent.click(view.getByTestId("signal-use-detected"));
    expect(view.getByTestId("signal-tuner-cents").textContent).toBe("0¢");
    expect(view.getByTestId("signal-target-frequency").textContent).toContain(view.getByTestId("signal-mic-frequency").textContent!);
    act(() => AudioRecord.__emit(new Float32Array(8192)));
    expect(view.queryByTestId("signal-mic-frequency")).toBeNull();
    expect(view.getByTestId("signal-tuner-cents").textContent).toBe("—");
    expect(view.getAllByText("signalGenerator.noSignal").length).toBeGreaterThan(0);
  });

  test("sensitivity numeric input persists tenths and immediately rejects quieter PCM", async () => {
    await AsyncStorage.removeItem(SIGNAL_SENSITIVITY_KEY);
    const view = await startNativeMic();
    act(() => AudioRecord.__emit(validPcm440()));
    expect(view.getByTestId("signal-mic-frequency")).toBeTruthy();
    await act(async () => {
      const input = view.getByTestId("signal-sensitivity-input");
      fireEvent.change(input, { target: { value: "0.5" } });
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(await AsyncStorage.getItem(SIGNAL_SENSITIVITY_KEY)).toBe("0.5");
    act(() => AudioRecord.__emit(validPcm440().map(value => value * 0.1)));
    expect(view.queryByTestId("signal-mic-frequency")).toBeNull();
    await AsyncStorage.removeItem(SIGNAL_SENSITIVITY_KEY);
  });

  test("capture registration waits for a real frequency and explicitly saves it", async () => {
    const onCapture = jest.fn(async () => {});
    const onCancel = jest.fn();
    const view = render(<SignalGeneratorModal {...makeProps()} captureRequest={{ id: 1, label: "Drums · Tom · Bottom", onCapture, onCancel }} />);
    expect((view.getByTestId("tuning-capture-save") as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { jest.advanceTimersByTime(300); await Promise.resolve(); });
    act(() => AudioRecord.__emit(validPcm440()));
    await act(async () => { fireEvent.click(view.getByTestId("tuning-capture-save")); });
    expect(onCapture).toHaveBeenCalledWith(expect.closeTo(440, -1));
    expect(onCancel).not.toHaveBeenCalled();
  });

  test("custom guide creates a set, group and head, persists it, and requests capture", async () => {
    await AsyncStorage.removeItem("metronome_custom_tuning_sets_v1");
    const request = jest.fn();
    const view = render(<CustomTuningSetsPanel visible lang="en" onSelectFreq={jest.fn()} onRequestCapture={request} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(view.getByTestId("custom-tuning-add-set"));
    fireEvent.change(view.getByTestId(/^custom-tuning-set-name-/), { target: { value: "Drums" } });
    fireEvent.click(view.getByTestId("custom-tuning-setup-next"));
    fireEvent.click(view.getByTestId(/^custom-tuning-add-group-/));
    fireEvent.change(view.getByTestId(/^custom-tuning-group-name-/), { target: { value: "Small tom" } });
    fireEvent.click(view.getByTestId(/^custom-tuning-add-target-/));
    fireEvent.change(view.getByTestId(/^custom-tuning-target-name-/), { target: { value: "Bottom" } });
    fireEvent.click(view.getByTestId("custom-tuning-setup-next"));
    fireEvent.click(view.getByTestId(/^custom-tuning-edit-/));
    expect((view.getByTestId("custom-tuning-setup-next") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(view.getByText("Note", { exact: true }));
    expect(view.queryByTestId(/^custom-tuning-frequency-input-/)).toBeNull();
    fireEvent.click(within(view.getByTestId("custom-tuning-note-picker")).getByRole("button", { name: "Note F#" }));
    fireEvent.click(within(view.getByTestId("custom-tuning-octave-picker")).getByRole("button", { name: "Octave 2" }));
    expect(view.getByTestId("custom-tuning-note-frequency").textContent).toBe("92.5 Hz");
    fireEvent.click(view.getByTestId(/^custom-tuning-frequency-apply-/));
    await act(async () => { fireEvent.click(view.getByTestId(/^custom-tuning-detect-/)); });
    const [label, captured] = request.mock.calls[0];
    expect(label).toBe("Drums · Small tom · Bottom");
    await act(async () => { await captured(246.94); });
    expect(await loadCustomTuningSets()).toEqual([]);
    expect(view.getByTestId(/^custom-tuning-select-/).getAttribute("aria-label")).toContain("246.94");
    fireEvent.click(view.getByTestId("custom-tuning-setup-next"));
    expect(view.queryByTestId(/^custom-tuning-frequency-input-/)).toBeNull();
    await act(async () => { fireEvent.click(view.getByTestId("custom-tuning-setup-complete")); });
    expect((await loadCustomTuningSets())[0].groups[0].targets[0].frequency).toBe(246.94);
    view.unmount();
    await clearSetupDraft("custom-tuning-sets");
  });

  test("deleting the last tuning set persists an empty library through reopening", async () => {
    await clearSetupDraft("custom-tuning-sets");
    await saveCustomTuningSets([{ id: "last-set", name: "Last", groups: [
      { id: "last-group", name: "Tom", targets: [{ id: "last-target", name: "Head", frequency: 100 }] },
    ] }]);
    let view = render(<CustomTuningSetsPanel visible lang="en" onSelectFreq={jest.fn()} onRequestCapture={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(view.getByTestId("custom-tuning-setup-next"));
    fireEvent.click(view.getByTestId("custom-tuning-delete-set-last-set"));
    fireEvent.click(view.getByTestId("custom-tuning-delete-set-last-set"));
    for (let i = 0; i < 3; i++) fireEvent.click(view.getByTestId("custom-tuning-setup-next"));
    await act(async () => { fireEvent.click(view.getByTestId("custom-tuning-setup-complete")); });
    expect(await loadCustomTuningSets()).toEqual([]);
    view.unmount();
    view = render(<CustomTuningSetsPanel visible lang="en" onSelectFreq={jest.fn()} onRequestCapture={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(view.getByTestId("custom-tuning-setup-next"));
    expect(view.queryByTestId("custom-tuning-delete-set-last-set")).toBeNull();
    expect(await loadCustomTuningSets()).toEqual([]);
    view.unmount();
    await clearSetupDraft("custom-tuning-sets");
  });

  test("capture handoff unmounts the editor, writes the candidate draft, and restores it on remount", async () => {
    await AsyncStorage.removeItem("metronome_custom_tuning_sets_v1");
    function HandoffHarness() {
      const [guideVisible, setGuideVisible] = React.useState(true);
      const [capture, setCapture] = React.useState<((frequency: number) => Promise<void>) | null>(null);
      return <div>
        <TuningGuideModal visible={guideVisible} lang="en" accentColor="#d24a35" accentDim="#f3dfd8"
          onClose={() => setGuideVisible(false)} onSelectFreq={jest.fn()}
          onRequestCapture={(_label, callback) => { setCapture(() => callback); setGuideVisible(false); }} />
        {!guideVisible && <button data-testid="return-from-capture" onClick={async () => {
          await capture?.(246.94);
          setGuideVisible(true);
        }}>Return</button>}
      </div>;
    }
    const view = render(<HandoffHarness />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(view.getByTestId("custom-tuning-add-set"));
    fireEvent.change(view.getByTestId(/^custom-tuning-set-name-/), { target: { value: "Drums" } });
    fireEvent.click(view.getByTestId("custom-tuning-setup-next"));
    fireEvent.click(view.getByTestId(/^custom-tuning-add-group-/));
    fireEvent.change(view.getByTestId(/^custom-tuning-group-name-/), { target: { value: "Small tom" } });
    fireEvent.click(view.getByTestId(/^custom-tuning-add-target-/));
    fireEvent.change(view.getByTestId(/^custom-tuning-target-name-/), { target: { value: "Bottom" } });
    fireEvent.click(view.getByTestId("custom-tuning-setup-next"));
    await act(async () => { fireEvent.click(view.getByTestId(/^custom-tuning-detect-/)); });
    expect(view.getByTestId("return-from-capture")).toBeTruthy();
    await act(async () => { fireEvent.click(view.getByTestId("return-from-capture")); });
    expect(await view.findByTestId(/^custom-tuning-select-/)).toBeTruthy();
    expect(view.getByTestId(/^custom-tuning-select-/).getAttribute("aria-label")).toContain("246.94");
    expect(await loadCustomTuningSets()).toEqual([]);
    view.unmount();
    await clearSetupDraft("custom-tuning-sets");
  });

  test("guide selection changes the same visible target used for pitch comparison", async () => {
    const props = makeProps();
    const view = render(<SignalGeneratorModal {...props} />);
    fireEvent.click(view.getByTestId("signal-tuning-guide"));
    const [initialFrequency, onSelect] = props.onOpenTuningGuide.mock.calls[0];
    expect(initialFrequency).toBe(440);
    act(() => onSelect(432));
    expect(view.getByTestId("signal-target-frequency").textContent).toContain("432.0");
    await act(async () => {
      fireEvent.click(view.getByTestId("signal-mic-toggle"));
      jest.advanceTimersByTime(260);
    });
    act(() => AudioRecord.__emit(validPcm440()));
    const detected = Number(view.getByTestId("signal-mic-frequency").textContent);
    expect(view.getByTestId("signal-tuner-cents").textContent).toBe(`+${Math.round(1200 * Math.log2(detected / 432))}¢`);
  });

  test("reference playback and its updates use the visible target frequency", async () => {
    const audio = require("expo-audio");
    const tone = require("@/lib/signal-generator-engine").generateToneBase64;
    audio.createAudioPlayer.mockImplementation(() => ({
      pause: jest.fn(), play: jest.fn(), remove: jest.fn(), loop: false, volume: 1,
    }));
    const view = render(<SignalGeneratorModal {...makeProps()} />);
    fireEvent.click(view.getByTestId("signal-target-increase"));
    await act(async () => { fireEvent.click(view.getByTestId("signal-toggle")); });
    expect(tone).toHaveBeenLastCalledWith(441, "sine", expect.any(Number));
    expect(view.getByText("signalGenerator.referenceStop")).toBeTruthy();
    fireEvent.click(view.getByTestId("signal-target-increase"));
    await act(async () => { jest.advanceTimersByTime(80); });
    expect(tone).toHaveBeenLastCalledWith(442, "sine", expect.any(Number));
    fireEvent.click(view.getByTestId("signal-toggle"));
    expect(view.getByText("signalGenerator.referencePlay")).toBeTruthy();
  });
});