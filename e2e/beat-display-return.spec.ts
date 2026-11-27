import { expect, test, type Page } from "@playwright/test";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

async function toggleStaff(page: Page) {
  await page.getByTestId("open-beat-settings").click();
  await expect(page.getByTestId("settings-close")).toBeVisible();
  const toggle = page.getByRole("switch", { name: "Beat staff", exact: true });
  if (!await toggle.isVisible()) await page.getByTestId("settings-theme-beat-toggle").click();
  await toggle.click();
  await page.getByTestId("settings-close").click();
  await expect(page.getByTestId("settings-close")).toHaveCount(0);
}

async function swipeRing(page: Page, direction: number) {
  const bounds = await page.getByTestId("circular-subdivision-dial").boundingBox();
  if (!bounds) throw new Error("Missing circular beat indicator");
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  // Begin between the hub and dots, avoiding the subdivision long-press gesture.
  const radius = bounds.width * 0.36;
  await page.mouse.move(cx + radius, cy);
  await page.mouse.down();
  for (let step = 1; step <= 15; step++) {
    const angle = direction * step * Math.PI / 24;
    await page.mouse.move(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
  }
  await page.mouse.up();
}

test("returning from staff reconnects ring gestures and keeps playback animated", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("metronome_settings", JSON.stringify({
      bpm: 120, beatsPerMeasure: 4, subdivisions: 1,
      modeSettings: { beat: { beatStaffNotation: true } },
    }));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("beat-staff-area")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("beat-staff-play-toggle")).toHaveAccessibleName("Play");
  await page.screenshot({ path: "generated-artifacts/beat-staff-classic-play-button.png" });
  await toggleStaff(page);
  await expect(page.getByTestId("circular-subdivision-dial")).toBeVisible();
  await swipeRing(page, 1);
  await expect(page.getByTestId("dial-beat-4")).toBeVisible();
  await swipeRing(page, -1);
  await expect(page.getByTestId("dial-beat-4")).toHaveCount(0);

  for (let pass = 0; pass < 2; pass++) {
    await toggleStaff(page);
    await page.getByTestId("beat-staff-play-toggle").click();
    await expect(page.getByTestId("beat-staff-play-toggle")).toHaveAccessibleName("Stop");
    await expect(page.getByTestId("beat-staff-current")).toBeVisible();
    await page.getByTestId("beat-staff-play-toggle").click();
    await expect(page.getByTestId("beat-staff-current")).toHaveCount(0);
    await toggleStaff(page);
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "true");
    const glow = page.getByTestId("beat-center-glow");
    const pulse = await glow.getAttribute("data-visual-pulse");
    await expect.poll(() => glow.getAttribute("data-visual-pulse")).not.toBe(pulse);
    await expect.poll(() => glow.evaluate(el => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.05);
    // Verify an actual dot's style, not just the center's playback metadata.
    const dot = page.getByTestId("dial-beat-1").locator(":scope > div").first();
    const color = await dot.evaluate(el => getComputedStyle(el).backgroundColor);
    await expect.poll(() => dot.evaluate(el => getComputedStyle(el).backgroundColor), {
      intervals: [50], timeout: 5000,
    }).not.toBe(color);
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "false");
  }
  await swipeRing(page, 1);
  await expect(page.getByTestId("dial-beat-4")).toBeVisible();
});
