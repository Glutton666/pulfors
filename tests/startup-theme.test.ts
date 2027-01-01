jest.unmock("@/lib/profile-storage");
import { peekStartupTheme, resolveSavedThemeColor } from "../lib/startup-theme";

const AsyncStorage = require("./_stubs/async-storage");
beforeEach(() => AsyncStorage.__reset());

test("new installs start in the logo green", async () => {
  expect(resolveSavedThemeColor(null, null)).toBe("pulfors");
  expect((await peekStartupTheme()).themeColor).toBe("pulfors");
});

test("people who already used the app keep the color they see", () => {
  expect(resolveSavedThemeColor(null, JSON.stringify({ bpm: 90 }))).toBe("gold");
  expect(resolveSavedThemeColor(null, JSON.stringify({ themeColor: "gold" }))).toBe("gold");
  expect(resolveSavedThemeColor("blue", JSON.stringify({ themeColor: "gold" }))).toBe("blue");
  expect(resolveSavedThemeColor("removed-color", "{broken")).toBe("gold");
});

test("the loading screen reads the active profile, not another one", async () => {
  await AsyncStorage.setItem("local_profiles_v1", JSON.stringify({
    version: 1, activeId: "b", profiles: [{ id: "a", name: "" }, { id: "b", name: "" }],
  }));
  await AsyncStorage.setItem("local_profile:a:metronome_theme_color", "red");
  await AsyncStorage.setItem("local_profile:b:metronome_theme_color", "custom");
  await AsyncStorage.setItem("local_profile:b:metronome_custom_hex", "#123456");
  await AsyncStorage.setItem("local_profile:b:metronome_theme_mode", "day");
  expect(await peekStartupTheme()).toEqual({ themeColor: "custom", customHex: "#123456", themeMode: "day" });
});

test("damaged profile data never blocks the loading screen", async () => {
  await AsyncStorage.setItem("local_profiles_v1", "{broken");
  expect((await peekStartupTheme()).themeColor).toBe("pulfors");
});
