import fs from "node:fs";
import path from "node:path";

const mockSetStyle = jest.fn(async (_name: string) => true);
jest.mock("../modules/splash-theme/src", () => ({ __esModule: true, default: { setStyle: (name: string) => mockSetStyle(name) } }));
import { ACCENT_PRESETS } from "../constants/colors";
import { applySplashTheme } from "../lib/splash-theme";
import { RES_DIR, splashResources } from "../scripts/generate-splash-themes";

test("the committed splash resources match the logo colors", () => {
  const files = splashResources();
  for (const [file, content] of Object.entries(files)) {
    expect(fs.readFileSync(path.join(RES_DIR, file), "utf8")).toBe(content);
  }
});

test("every color and mode asks for a style that exists", async () => {
  const styles = splashResources()["values-v31/pulfors_splash_styles.xml"];
  for (const preset of Object.keys(ACCENT_PRESETS) as (keyof typeof ACCENT_PRESETS)[]) {
    for (const mode of ["night", "day"] as const) {
      await applySplashTheme(preset, "#D4A846", mode);
      expect(styles).toContain(`<style name="${mockSetStyle.mock.lastCall![0]}"`);
    }
  }
});

test("a custom color uses the closest preset, and a failure stays quiet", async () => {
  await applySplashTheme("custom", "#5AA5FC", "day");
  expect(mockSetStyle).toHaveBeenLastCalledWith("pulfors_splash_blue_day");
  mockSetStyle.mockRejectedValueOnce(new Error("no screen"));
  await expect(applySplashTheme("red", "#D4A846", "night")).resolves.toBeUndefined();
});
