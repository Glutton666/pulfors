import { onboardingLayout } from "../lib/onboarding-layout";
import { hueRatioOf, hueToHex } from "../lib/hue";
import { HUE_COLORS } from "../constants/color-presets";
import { MetronomeEngine } from "../lib/metronome-engine";
import { enterOffsetMatchSchedule } from "../lib/offset-match-schedule";

describe("first-run layout", () => {
  it("stays unscaled on phones and grows on tablets, up to 1.45 times", () => {
    expect(onboardingLayout(390, 844).zoom).toBe(1);
    expect(onboardingLayout(844, 390).zoom).toBe(1);
    expect(onboardingLayout(1280, 800).zoom).toBeCloseTo(1.429, 2);
    expect(onboardingLayout(1600, 1200).zoom).toBe(1.45);
  });

  it("gives up decoration, never the title, as height runs out", () => {
    expect(onboardingLayout(390, 844)).toMatchObject({ iconAbove: true, showSubtitle: true, soundColumns: 2 });
    expect(onboardingLayout(320, 568)).toMatchObject({ iconAbove: false, showSubtitle: true, soundColumns: 3 });
    expect(onboardingLayout(320, 520)).toMatchObject({ iconAbove: false, showSubtitle: false });
    expect(onboardingLayout(844, 390)).toMatchObject({ land: true, iconAbove: false, soundColumns: 4 });
  });

  it("keeps the offset buttons at least 42 high", () => {
    for (const [w, h] of [[320, 568], [568, 320], [390, 844], [1280, 800]]) {
      expect(onboardingLayout(w, h).offsetHeight).toBeGreaterThanOrEqual(42);
    }
  });
});

describe("hue bar", () => {
  it("lands on the colors drawn in the bar and reads them back", () => {
    HUE_COLORS.slice(0, -1).forEach((hex, index) => {
      const ratio = index / (HUE_COLORS.length - 1);
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
      const picked = hueToHex(ratio);
      [r, g, b].forEach((value, channel) =>
        expect(Math.abs(parseInt(picked.slice(1 + channel * 2, 3 + channel * 2), 16) - value)).toBeLessThanOrEqual(1));
      expect(hueRatioOf(hex)).toBeCloseTo(ratio, 2);
    });
    expect(hueRatioOf("#808080")).toBe(0);
  });
});

describe("offset matching schedule", () => {
  it("lends the engine a plain 80 BPM and gives the user's pattern back", () => {
    const engine = new MetronomeEngine();
    engine.setBeatsPerMeasure(3);
    engine.setBeatTypes(["strong", "mute", "accent"]);
    engine.setBpm(143);
    engine.setHalfTime(true);
    engine.setHapticMode("off");
    engine.setAllBeatSubdivisions({ "1": ["normal", "accent"] });
    engine.setAllBarRepeats({ 2: { type: "count", value: 3 } });
    const before = JSON.stringify(engine.getScheduleInfo());

    const leave = enterOffsetMatchSchedule(engine);
    expect(engine.getBpm()).toBe(80);
    expect(engine.getHalfTime()).toBe(false);
    expect(engine.getHapticMode()).toBe("all");
    expect(engine.getAllBarRepeats()).toEqual({});
    engine.setBeatsPerMeasure(4);
    engine.setAllBeatSubdivisions({});

    leave();
    expect(engine.getBpm()).toBe(143);
    expect(engine.getHalfTime()).toBe(true);
    expect(engine.getHapticMode()).toBe("off");
    expect(JSON.stringify(engine.getScheduleInfo())).toBe(before);
    engine.cleanup();
  });
});
