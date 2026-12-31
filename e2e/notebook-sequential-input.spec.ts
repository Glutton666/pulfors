import { expect, test } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";
if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

test.beforeEach(({ page }) => unlockPremium(page));

for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
  test(`sequential dotted notes do not overlap at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      localStorage.setItem("metronome_onboarding_done", "1");
      localStorage.setItem("metronome_onboarding_lang_done", "1");
      localStorage.setItem("metronome_language", "en");
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByTestId("mode-cycle-label").click({ timeout: 60_000 });
    const dial = page.getByTestId("mode-dial-touch-frame");
    for (let i = 0; i < 6 && !/Staff notebook/i.test(await dial.getAttribute("aria-valuetext") ?? ""); i++)
      await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.getByTestId("notebook-right-toggle").click();
    await page.getByTestId("notebook-mode-notes").click();
    const notes = page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]');
    for (let i = 1; i <= 8; i++) {
      await page.keyboard.press("Shift+5");
      await expect(notes).toHaveCount(i);
    }
    const expectClear = async () => {
      const boxes = await notes.evaluateAll(elements => elements.map(el => {
        const box = el.getBoundingClientRect();
        return { x: box.x, y: box.y, right: box.right };
      }).sort((a, b) => Math.abs(a.y - b.y) < 30 ? a.x - b.x : a.y - b.y));
      boxes.slice(1).forEach((box, i) => {
        if (Math.abs(box.y - boxes[i].y) < 30) expect(box.x).toBeGreaterThan(boxes[i].right);
      });
    };
    await expectClear();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Shift+5");
    await expect(notes).toHaveCount(9);
    await expectClear();
    await page.keyboard.press("Control+z");
    await expect(notes).toHaveCount(8);
    await expectClear();
    await page.screenshot({ path: `generated-artifacts/notebook-sequential-${viewport.width}.jpg` });
  });
}
