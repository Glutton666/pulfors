import {
  RETIRED_SOUND_SET_OPTIONS, SOUND_SET_OPTIONS, soundSetLabelKey, soundSetOptionsFor,
} from "@/components/bar-mode/BarModeTypes";

describe("retired built-in sound sets", () => {
  it("are not offered for new selection", () => {
    const selectable = SOUND_SET_OPTIONS.map(o => o.key);
    for (const { key } of RETIRED_SOUND_SET_OPTIONS) expect(selectable).not.toContain(key);
  });

  it("keep a display label so saved bars do not show raw keys", () => {
    expect(soundSetLabelKey("cowbell")).toBe("ssCowbell");
    expect(soundSetLabelKey("woodblock")).toBe("ssWoodblock");
    expect(soundSetLabelKey("classic")).toBe("ssClassic");
    expect(soundSetLabelKey("custom1")).toBeUndefined();
    expect(soundSetLabelKey(undefined)).toBeUndefined();
  });

  it("list the currently saved retired sound first, and only that one", () => {
    expect(soundSetOptionsFor("marimba").map(o => o.key)).toEqual(["marimba", ...SOUND_SET_OPTIONS.map(o => o.key)]);
    expect(soundSetOptionsFor("classic")).toBe(SOUND_SET_OPTIONS);
    expect(soundSetOptionsFor(null)).toBe(SOUND_SET_OPTIONS);
  });
});
