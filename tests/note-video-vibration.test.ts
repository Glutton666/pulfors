/** @jest-environment jsdom */
const mockImpact = jest.fn();
jest.mock("expo-haptics", () => ({
  impactAsync: (style: string) => { mockImpact(style); return Promise.resolve(); },
  ImpactFeedbackStyle: { Heavy: "heavy", Light: "light", Soft: "soft" },
}));

import { Platform } from "react-native";
import { MetronomeEngine } from "@/lib/metronome-engine";

const originalOS = Platform.OS;
beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); (Platform as any).OS = "android"; });
afterEach(() => { jest.useRealTimers(); (Platform as any).OS = originalOS; });

function beats(mode: "all" | "accent" | "off", delay = 0) {
  const engine = new MetronomeEngine();
  engine.setBeatsPerMeasure(3);
  engine.setBeatTypes(["strong", "normal", "mute"]);
  engine.setHapticMode(mode);
  for (const tick of engine.getScheduleInfo().ticks) engine.emitVideoClick(tick, delay);
  return engine;
}

it("vibrates with the beats of a practice item that has a video", () => {
  beats("all");
  jest.advanceTimersByTime(1);
  expect(mockImpact).toHaveBeenCalledTimes(2);
});

it("follows the vibration setting", () => {
  beats("accent");
  beats("off");
  jest.advanceTimersByTime(1);
  expect(mockImpact).toHaveBeenCalledTimes(1);
});

it("waits for the moment the click is heard", () => {
  beats("accent", 120);
  jest.advanceTimersByTime(119);
  expect(mockImpact).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(mockImpact).toHaveBeenCalledTimes(1);
});
