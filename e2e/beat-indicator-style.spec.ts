import { expect, test, type Page } from "@playwright/test";
import { chooseBeatDisplay, selectMode, swipeRing } from "./helpers/app";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

function savedBeatDisplay(page: Page) {
  return page.evaluate(() => {
    const keys = Object.keys(localStorage);
    const key = keys.find((candidate) => candidate !== "metronome_settings" && candidate.endsWith("metronome_settings")) ?? "metronome_settings";
    const value = JSON.parse(localStorage.getItem(key) || "{}");
    return { staff: value.modeSettings?.beat?.beatStaffNotation, obsolete: value.beatIndicatorStyle };
  });
}

test("first launch offers Ring and Staff; Staff saves and the settings choice returns to Ring", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("onboarding-next").click({ timeout: 40_000 });
  await expect(page.getByTestId("onboarding-beat-style-ring")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("onboarding-beat-style-flow")).toHaveCount(0);
  await page.getByTestId("onboarding-beat-style-staff").click();
  await expect(page.getByTestId("onboarding-beat-style-staff")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("onboarding-skip").click();
  await expect(page.getByTestId("beat-staff-area")).toBeVisible();
  await expect.poll(() => savedBeatDisplay(page)).toEqual({ staff: true, obsolete: undefined });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("beat-staff-area")).toBeVisible();
  await page.getByTestId("open-beat-settings").click();
  await expect(page.getByTestId("onboarding-beat-style-staff")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("onboarding-beat-style-ring").click();
  await page.getByTestId("settings-close").click();
  await expect(page.getByTestId("circular-subdivision-dial")).toBeVisible();
  await expect.poll(() => savedBeatDisplay(page)).toEqual({ staff: false, obsolete: undefined });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("circular-subdivision-dial")).toBeVisible();
});

test("beat count can reach sixteen in staff and circular displays", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("metronome_settings", JSON.stringify({
      bpm: 60,
      beatsPerMeasure: 15,
      beatTypes: Array(15).fill("normal"),
      subdivisions: 1,
      beatSubdivisions: {},
      subdivisionPattern: [],
      modeSettings: { beat: { beatStaffNotation: true } },
    }));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("beat-staff-area")).toBeVisible({ timeout: 40_000 });
  const play = await page.getByTestId("beat-staff-play-toggle").boundingBox();
  if (!play) throw new Error("Play button is missing");
  await page.mouse.move(play.x + play.width / 2, play.y + play.height / 2);
  await page.mouse.down();
  await page.mouse.move(play.x + play.width / 2 + 80, play.y + play.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("beat-staff-cell-15")).toBeVisible();

  await chooseBeatDisplay(page, "ring");
  await expect(page.getByTestId("circular-subdivision-dial")).toBeVisible();
  await expect(page.getByTestId("dial-beat-15")).toBeVisible();

  await expect(page.getByText("16/4", { exact: true }).first()).toBeVisible();
  await swipeRing(page, -1);
  await expect(page.getByTestId("dial-beat-14")).toBeVisible();
  await expect(page.getByTestId("dial-beat-15")).toHaveCount(0);
  await swipeRing(page, 1);
  await expect(page.getByTestId("dial-beat-15")).toBeVisible();
  await expect(page.getByText("16/4", { exact: true }).first()).toBeVisible();
});

test("Bar Mode keeps a separate Beat-style staff for each bar", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("metronome_settings", JSON.stringify({ bpm: 96, barStaffNotation: true }));
    // Bar mode has its own rhythm, so the four bars come from the practice book.
    localStorage.setItem("practice_book", JSON.stringify([{
      id: "four-bars", label: "Four bars", mode: "bar", createdAt: 1, bpm: 96, beatsPerMeasure: 4,
      beatTypes: ["strong", "normal", "accent", "mute"],
      beatSubdivisions: {
        "0": ["strong", "normal", "accent", "mute"],
        "1": ["normal", "normal"],
        "2": ["accent", "normal", "normal"],
        "3": ["mute"],
      },
      barRepeats: {}, barLoopMode: "loop", loopBlocks: [], subdivisionPattern: [],
    }]));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await selectMode(page, "practice");
  await page.getByText("Four bars", { exact: true }).click();
  const barMode = page.getByTestId("beat-indicator-bar-mode");
  await expect(barMode).toBeVisible();
  await page.getByTestId("open-bar-settings").click();
  await expect(page.getByTestId("settings-bar-display-staff")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("settings-close").click();
  for (const beat of [0, 1, 2, 3]) {
    await expect(page.getByTestId(`bar-staff-${beat}`)).toBeVisible();
    await expect(page.getByTestId(`bar-staff-svg-${beat}`)).toBeVisible();
  }
  await page.screenshot({ path: "generated-artifacts/bar-mode-beat-style-staff.png" });
});

test("legacy Flow migrates to a continuous staff with fixed notes and exactly one highlighted beat", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    if (localStorage.getItem("beat_staff_legacy_test_seeded")) return;
    localStorage.setItem("beat_staff_legacy_test_seeded", "1");
    localStorage.setItem("metronome_settings", JSON.stringify({
      bpm: 42, beatsPerMeasure: 4, beatTypes: ["strong", "normal", "accent", "mute"],
      subdivisions: 1, beatSubdivisions: { "0": ["strong", "normal", "mute"] },
      subdivisionPattern: ["accent", "normal"], beatIndicatorStyle: "flow",
      modeSettings: { beat: { beatStaffNotation: false } },
    }));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const staff = page.getByTestId("beat-notebook-staff-0");
  const glyphs = staff.locator('[data-testid^="beat-staff-symbol-"]');
  const subdivisionStaff = page.getByTestId("subdivision-staff-notation");
  await expect(staff).toBeVisible({ timeout: 40_000 });
  await expect(subdivisionStaff).toBeVisible();
  await expect(subdivisionStaff.locator('[data-testid^="beat-staff-symbol-"]')).toHaveCount(2);
  await expect.poll(() => savedBeatDisplay(page)).toEqual({ staff: true, obsolete: undefined });
  await expect(staff.locator('[data-testid^="beat-staff-line-"]')).toHaveCount(5);
  await expect(glyphs).toHaveCount(6);
  const beat0 = page.getByTestId("beat-staff-cell-0");
  const beat1 = page.getByTestId("beat-staff-cell-1");
  const current = page.getByTestId("beat-staff-current");
  await expect(current).toHaveCount(0);
  const control = page.getByTestId("beat-staff-play-toggle");
  const positions = () => glyphs.evaluateAll((elements) => elements.map((item) => {
    const { x, y, width, height } = item.getBoundingClientRect();
    return [x, y, width, height];
  }));
  const before = await positions();
  await control.click();
  await expect(beat0).toHaveAttribute("aria-selected", "true");
  await expect(current).toHaveCount(1);
  await expect(beat1).toHaveAttribute("aria-selected", "true");
  await expect(beat0).toHaveAttribute("aria-selected", "false");
  expect(await positions()).toEqual(before);
  await page.screenshot({ path: "generated-artifacts/beat-style-staff-portrait.png" });
  await control.click();
  await expect(current).toHaveCount(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(staff).toBeInViewport();
  await expect(glyphs).toHaveCount(6);
  await page.screenshot({ path: "generated-artifacts/beat-style-staff-landscape.png" });
});
