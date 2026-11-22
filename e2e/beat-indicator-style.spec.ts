import { expect, test, type Page } from "@playwright/test";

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

test("first launch offers Ring and Staff; Staff saves and the existing settings toggle returns to Ring", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("onboarding-next").click({ timeout: 40_000 });
  await page.getByTestId("onboarding-next").click();
  await expect(page.getByTestId("onboarding-beat-style-ring")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("onboarding-beat-style-flow")).toHaveCount(0);
  await page.getByTestId("onboarding-beat-style-staff").click();
  await expect(page.getByTestId("onboarding-beat-style-staff")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("onboarding-next").click();
  await expect(page.getByTestId("beat-staff-area")).toBeVisible();
  await expect.poll(() => savedBeatDisplay(page)).toEqual({ staff: true, obsolete: undefined });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("beat-staff-area")).toBeVisible();
  await page.getByTestId("open-beat-settings").click();
  const switcher = page.getByRole("switch", { name: /Beat staff|비트 오선 표시/, checked: true });
  await expect(switcher).toBeVisible();
  await switcher.click();
  await page.getByTestId("settings-close").click();
  await expect(page.getByTestId("circular-subdivision-dial")).toBeVisible();
  await expect.poll(() => savedBeatDisplay(page)).toEqual({ staff: false, obsolete: undefined });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("circular-subdivision-dial")).toBeVisible();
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
