import { expect, test } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";

test.use({
  baseURL: process.env.SETTINGS_TEST_URL,
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  },
});
test.setTimeout(90000);

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`archived score entries stay hidden at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await unlockPremium(page);
    await page.addInitScript(() => {
      localStorage.setItem("metronome_onboarding_done", "1");
      localStorage.setItem("metronome_onboarding_lang_done", "1");
      localStorage.setItem("metronome_lab_unlocked", "true");
      if (!localStorage.getItem("retired_score_seed")) {
        localStorage.setItem("retired_score_seed", "1");
        localStorage.setItem("practice_book", JSON.stringify([{
          id: "retired-item", mode: "score", scoreId: "retired-doc", label: "Retired score example",
          createdAt: 1, bpm: 120, beatsPerMeasure: 4, beatTypes: ["normal"], beatSubdivisions: {},
          barRepeats: {}, barLoopMode: "once", subdivisionPattern: [],
        }]));
      }
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
    const skip = page.getByText(/Skip|건너뛰기/).first();
    if (await skip.isVisible()) await skip.click();
    await page.getByTestId("mode-cycle-label").click();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await page.getByTestId("menu-lab").click();
    await expect(page.getByTestId("menu-score")).toHaveCount(0);
    await expect(page.getByTestId("menu-staff-notebook")).toHaveCount(0);
    const stored = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith("practice_book"))
      .flatMap((key) => JSON.parse(localStorage.getItem(key) ?? "[]"))
      .some((entry) => entry.scoreId === "retired-doc"));
    expect(stored).toBe(true);
  });
}
