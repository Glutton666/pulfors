import { expect, test, type Page } from "@playwright/test";
test.use({ baseURL: process.env.SETTINGS_TEST_URL, viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });
async function openSoundSettings(page: Page) {
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 90000 });
  const skip = page.getByText(/^(Skip|건너뛰기)$/).first();
  if (await skip.isVisible()) await skip.click();
  const viewport = page.viewportSize()!;
  await page.getByTestId("mode-cycle-label").click();
  await page.waitForTimeout(400);
  await page.mouse.click(viewport.width / 2 - 58, 86);
  await page.waitForTimeout(300);
  await page.mouse.click(viewport.width / 2, viewport.height * 0.7);
  await page.getByRole("menuitem", { name: /^(Settings|설정)$/i }).click();
  await page.getByText(/^(Sound|사운드)$/).click();
  await page.getByTestId("settings-sound-set-toggle").click();
}
test("settings uses the real sound wizard, restores its preview page, and saves only at Finish", async ({ page }) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await openSoundSettings(page);
  await page.getByTestId("settings-custom-sound-add").click();
  await page.getByTestId("custom-sound-name").fill("Discard this");
  await page.getByTestId("custom-sound-setup-discard").click();
  await page.getByTestId("custom-sound-name").fill("Wizard kit");
  for (let step = 0; step < 4; step++) await page.getByTestId("custom-sound-setup-next").click();
  await page.getByLabel(/Preview BPM|미리듣기 BPM/).fill("96");
  for (const viewport of [{ width: 844, height: 390 }, { width: 390, height: 450 }]) {
    await page.setViewportSize(viewport);
    await expect(page.getByTestId("custom-sound-setup-next")).toBeInViewport({ ratio: 1 });
  }
  await page.getByTestId("custom-sound-close").click();
  await expect(page.getByTestId("custom-sound-setup")).toHaveCount(0);
  if (await page.getByTestId("settings-sound-set-toggle").getAttribute("aria-expanded") !== "true") {
    await page.getByTestId("settings-sound-set-toggle").click();
  }
  await page.getByTestId("settings-custom-sound-add").click();
  await expect(page.getByLabel(/Preview BPM|미리듣기 BPM/)).toHaveValue("96");
  await page.getByTestId("custom-sound-setup-next").click();
  await page.getByTestId("custom-sound-setup-review-name").click();
  await expect(page.getByTestId("custom-sound-name")).toHaveValue("Wizard kit");
  await page.getByTestId("custom-sound-name").fill("Wizard final");
  for (let step = 0; step < 5; step++) await page.getByTestId("custom-sound-setup-next").click();
  await page.getByTestId("custom-sound-setup-complete").click();
  await expect(page.getByTestId("custom-sound-setup")).toHaveCount(0);
  await expect(page.getByTestId("sound-set-row-custom1")).toContainText("Wizard final");
  await page.reload({ waitUntil: "domcontentloaded" });
  await openSoundSettings(page);
  await expect(page.getByTestId("sound-set-row-custom1")).toContainText("Wizard final");
});
