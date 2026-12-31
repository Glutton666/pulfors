import { test, expect, type Page } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });
}

test.beforeEach(({ page }) => unlockPremium(page));

async function openNotebook(page: Page, mode: "night" | "day") {
  await page.addInitScript((themeMode) => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_lab_unlocked", "true");
    localStorage.setItem("metronome_theme_mode", themeMode);
  }, mode);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("mode-cycle-label").waitFor({ timeout: 60000 });
  const skip = page.getByText(/건너뛰기|Skip/i).first();
  if (await skip.isVisible()) await skip.click();
  await page.getByTestId("mode-cycle-label").click();
  const dial = page.getByTestId("mode-dial-touch-frame");
  await expect(dial).toBeVisible();
  for (let step = 0; step < 6 && !/^(Staff notebook|오선 노트)$/i.test(await dial.getAttribute("aria-valuetext") ?? ""); step++) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(dial).toHaveAttribute("aria-valuetext", /^(Staff notebook|오선 노트)$/i);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("notebook-workspace")).toBeVisible();
}

for (const mode of ["night", "day"] as const) {
  test(`notebook paper stays white and surrounding controls follow ${mode} theme`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 820 });
    await openNotebook(page, mode);
    const surface = mode === "night" ? "rgb(22, 27, 34)" : "rgb(230, 229, 221)";
    const background = mode === "night" ? "rgb(13, 17, 23)" : "rgb(250, 250, 247)";
    await expect(page.getByTestId("notebook-workspace")).toHaveCSS("background-color", background);
    await expect(page.getByTestId("notebook-playback-dock")).toHaveCSS("background-color", surface);
    await expect(page.getByTestId("notebook-tools-dock")).toHaveCSS("background-color", surface);
    const paperColor = await page.getByTestId("notebook-drawing").evaluate((node) => {
      let element: Element | null = node;
      while (element) {
        const color = getComputedStyle(element).backgroundColor;
        if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") return color;
        element = element.parentElement;
      }
      return null;
    });
    expect(paperColor).toBe("rgb(255, 255, 255)");
    await page.getByTestId("notebook-right-toggle").click();
    await page.getByTestId("notebook-mode-settings").click();
    await expect(page.getByTestId("notebook-settings-tab-sound")).toHaveCSS("background-color", surface);
    await page.screenshot({ path: `generated-artifacts/notebook-theme-${mode}.png` });
    await page.getByTestId("notebook-settings-tab-practice").click();
    await expect(page.getByTestId("notebook-title-input")).toBeVisible();
    await page.getByTestId("notebook-panel-close").click();
    await page.getByTestId("notebook-right-toggle").click();
    await page.getByTestId("notebook-mode-library").click();
    await expect(page.getByTestId("notebook-library-panel")).toHaveCSS("background-color", surface);
  });
}
