import {
  computeBeatSettingsSideInset,
  computeBeatSettingsTopInset,
  fixedModeDialAnchor,
  MODE_DIAL_ANCHOR_LIFT,
  MODE_DIAL_ICON_SIZE,
  MODE_DIAL_FAN_RADIUS,
  MODE_HEADER_TOP_PADDING,
  MODE_HEADER_ROW_HEIGHT,
  MODE_HEADER_CONTENT_GAP,
  modeHeaderBodyTop,
} from "@/lib/mode-dial-logic";

describe("fixed mode fan safe-area placement", () => {
  it.each([0, 20, 34, 44, 59])("hugs the top edge but keeps resting icons below an inset of %i", (topInset) => {
    const anchor = fixedModeDialAnchor(393, topInset, false);
    expect(anchor).toEqual({ x: 196.5, y: Math.max(0, topInset - MODE_DIAL_ANCHOR_LIFT) });
    // The outermost readable slots sit two 34-degree steps from the centre, on
    // a 104dp arc, drawn at 76% size.
    const slotY = anchor.y + Math.cos((68 * Math.PI) / 180) * 104;
    expect(slotY - (MODE_DIAL_ICON_SIZE * 0.76) / 2).toBeGreaterThanOrEqual(topInset);
  });
  it("does not mistake the web body reserve for a notch", () => {
    expect(fixedModeDialAnchor(768, 67, true)).toEqual({ x: 384, y: 0 });
  });
  it("clears a landscape side-notch viewport without a negative top anchor", () => {
    expect(fixedModeDialAnchor(852, -1, false)).toEqual({ x: 426, y: 0 });
  });
  it.each([{ top: 0, left: 59, right: 0 }, { top: 0, left: 0, right: 59 }])(
    "keeps the complete fan inside landscape side cutouts: %o", (insets) => {
      const anchor = fixedModeDialAnchor(852, 0, false, insets);
      expect(anchor.x - MODE_DIAL_FAN_RADIUS).toBeGreaterThanOrEqual(insets.left + 8);
      expect(anchor.x + MODE_DIAL_FAN_RADIUS).toBeLessThanOrEqual(852 - insets.right - 8);
    },
  );
  it("uses real web safe-area insets but ignores the unrelated body reserve", () => {
    expect(fixedModeDialAnchor(393, 67, true, { top: 59, left: 0, right: 0 }))
      .toEqual({ x: 196.5, y: 43 });
  });
  it("prefers current safe-area data after rotation over an older header measurement", () => {
    expect(fixedModeDialAnchor(393, 20, false, { top: 59, left: 0, right: 0 }).y).toBe(43);
  });
});

describe("shared mode header body spacing", () => {
  it("keeps web body directly below the shared header with minimal gap instead of legacy 67px reserve", () => {
    const expected = MODE_HEADER_TOP_PADDING + MODE_HEADER_ROW_HEIGHT + MODE_HEADER_CONTENT_GAP;
    expect(modeHeaderBodyTop(0)).toBe(expected);
    expect(modeHeaderBodyTop(0, MODE_HEADER_TOP_PADDING + MODE_HEADER_ROW_HEIGHT)).toBe(expected);
  });

  it("respects native safe-area top insets and measured header height", () => {
    expect(modeHeaderBodyTop(47)).toBe(47 + MODE_HEADER_TOP_PADDING + MODE_HEADER_ROW_HEIGHT + MODE_HEADER_CONTENT_GAP);
    expect(modeHeaderBodyTop(47, 105)).toBe(105 + MODE_HEADER_CONTENT_GAP);
  });
});

describe("Beat settings button side inset across aspect ratios", () => {
  it("applies 10% horizontal margin in portrait without overlapping the centered mode title", () => {
    for (const [w, h] of [
      [320, 568],
      [360, 780],
      [390, 844],
      [412, 915],
      [768, 1024],
    ]) {
      const inset = computeBeatSettingsSideInset(w, h, false);
      expect(inset).toBe(Math.round(w * 0.1));
      // Settings button (44dp) left edge must stay clear of centered ~110dp mode title
      const buttonLeft = w - inset - 44;
      const titleRight = w / 2 + 55;
      expect(buttonLeft - titleRight).toBeGreaterThanOrEqual(20);
    }
  });

  it("uses 6% on 4:3 tablet landscape and 4% (capped) on wide phone/desktop landscape", () => {
    expect(computeBeatSettingsSideInset(1024, 768, true)).toBe(61);
    expect(computeBeatSettingsSideInset(844, 390, true)).toBe(34);
    expect(computeBeatSettingsSideInset(915, 412, true)).toBe(37);
    expect(computeBeatSettingsSideInset(1440, 900, true)).toBe(64);
    expect(computeBeatSettingsSideInset(1600, 900, true)).toBe(48);
  });

  it("keeps vertical top spacing compact so the settings button stays clear of the beat dial", () => {
    expect(computeBeatSettingsTopInset(568, false)).toBe(28);
    expect(computeBeatSettingsTopInset(780, false)).toBe(39);
    expect(computeBeatSettingsTopInset(844, false)).toBe(42);
    expect(computeBeatSettingsTopInset(915, false)).toBe(44);
    expect(computeBeatSettingsTopInset(390, true)).toBe(12);
    expect(computeBeatSettingsTopInset(768, true)).toBe(23);
  });

  it("clamps top spacing on very short and very tall viewports", () => {
    expect(computeBeatSettingsTopInset(200, false)).toBe(16);
    expect(computeBeatSettingsTopInset(1600, false)).toBe(44);
    expect(computeBeatSettingsTopInset(200, true)).toBe(12);
    expect(computeBeatSettingsTopInset(1600, true)).toBe(28);
  });
});
