import { expect, test } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

test("notebook mode choices stack vertically and stay usable after rotation", async ({ page }) => {
  await unlockPremium(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("mode-cycle-label").click({ timeout: 60_000 });
  const dial = page.getByTestId("mode-dial-touch-frame");
  for (let step = 0; step < 6 && !/Staff notebook/i.test(await dial.getAttribute("aria-valuetext") ?? ""); step++) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(dial).toHaveAttribute("aria-valuetext", /Staff notebook/i);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("notebook-workspace")).toBeVisible();

  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(viewport);
    await page.getByTestId("notebook-right-toggle").click();
    const ids = ["ink", "notes", "select", "settings", "library"];
    let bottom = -1;
    let center: number | null = null;
    for (const id of ids) {
      const item = page.getByTestId(`notebook-mode-${id}`);
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport({ ratio: 1 });
      const bounds = (await item.boundingBox())!;
      expect(bounds.y).toBeGreaterThanOrEqual(bottom);
      if (center !== null) expect(Math.abs(bounds.x + bounds.width / 2 - center)).toBeLessThan(1);
      center = bounds.x + bounds.width / 2;
      bottom = bounds.y + bounds.height;
    }
    await page.getByTestId("notebook-mode-notes").click();
    await expect(page.getByTestId("notebook-note-origin")).toBeVisible();
    await expect(page.getByTestId("notebook-mode-menu")).toHaveCount(0);
    await page.getByTestId("notebook-right-toggle").click();
    await page.getByTestId("notebook-mode-ink").click();
    await expect(page.getByTestId("notebook-mode-menu")).toHaveCount(0);
  }
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-settings").click();
  await expect(page.getByTestId("notebook-panel-close")).toBeVisible();
  await page.getByTestId("notebook-panel-close").click();
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-library").click();
  await expect(page.getByTestId("notebook-library-content")).toBeVisible();
});
