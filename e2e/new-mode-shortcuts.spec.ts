import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_NOTEBOOK_SETTINGS } from "../lib/staff-notebook";
import { unlockPremium } from "./helpers/premium";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });
test.setTimeout(90_000);

async function start(page: Page) {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("metronome_settings", JSON.stringify({
      bpm: 120, beatsPerMeasure: 4, beatDenominator: 4, subdivisionPattern: ["accent", "normal"],
      beatSubdivisions: { "0": ["strong", "normal"] },
    }));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("play-button")).toBeVisible({ timeout: 60_000 });
}
async function settings(page: Page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k !== "metronome_settings" && k.endsWith("metronome_settings"));
    return JSON.parse(localStorage.getItem(key ?? "metronome_settings") ?? "{}");
  });
}
async function skipTutorial(page: Page) {
  const skip = page.getByText(/^(Skip|건너뛰기)$/).first();
  if (await skip.isVisible()) await skip.click();
}

test("Beat saves with Ctrl+S, changes denominator and resets only after four alternating presses", async ({ page }) => {
  await start(page);
  await page.keyboard.press("PageUp");
  await expect.poll(async () => (await settings(page)).beatDenominator).toBe(8);
  await page.keyboard.press("PageUp");
  await expect.poll(async () => (await settings(page)).beatDenominator).toBe(8);
  await page.keyboard.press("PageDown");
  await expect.poll(async () => (await settings(page)).beatDenominator).toBe(4);
  await page.keyboard.press("Control+s");
  const name = page.getByPlaceholder(/Name \(e.g.|이름 \(예:/);
  await expect(name).toBeVisible();
  await name.fill("Keyboard beat");
  // Home, Alt+digit and page keys retain their normal text-field meaning.
  await name.press("Home");
  await name.press("Alt+2");
  await expect(page.getByTestId("beat-indicator-bar-mode")).toHaveCount(0);
  await name.press("Enter");
  await expect(name).toHaveCount(0);
  const before = await settings(page);
  await page.keyboard.down("Control");
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowLeft"]) await page.keyboard.press(key);
  expect((await settings(page)).beatSubdivisions).toEqual(before.beatSubdivisions);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.up("Control");
  await expect.poll(async () => (await settings(page)).beatSubdivisions).toEqual({});
  expect((await settings(page)).beatsPerMeasure).toBe(4);
  expect((await settings(page)).bpm).toBe(120);
  await page.keyboard.press("Home");
  await expect(page.getByTestId("mode-dial-touch-frame")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("mode-dial-touch-frame")).toHaveCount(0);
});

test("Bar inserts after selection, reorders the selected bar, deletes it, and preserves Backspace", async ({ page }) => {
  await start(page);
  await page.keyboard.press("Alt+2");
  await expect(page.getByTestId("beat-indicator-bar-mode")).toBeVisible();
  await skipTutorial(page);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Enter");
  await expect(page.getByTestId("bar-row-2")).toBeVisible();
  await page.getByTestId("bar-row-1").click();
  await page.keyboard.press("Shift+3");
  await expect(page.getByTestId("bar-count-value")).toHaveText("×3");
  await page.keyboard.press("Control+ArrowLeft");
  await expect(page.getByTestId("bar-count-value")).toHaveText("×3");
  // Insertion follows the moved selection; the newly inserted bar becomes selected.
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("bar-row-3")).toBeVisible();
  await page.keyboard.press("KeyN");
  await page.keyboard.press("KeyN");
  await page.keyboard.press("Backspace");
  await expect(page.getByTestId("bar-row-3")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("bar-row-3")).toHaveCount(0);
  await page.getByTestId("bar-row-0").click();
  await expect(page.getByTestId("bar-count-value")).toHaveText("×3");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("beat-indicator-bar-mode")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("play-button")).toBeVisible();
});

test("Staff notebook has new/edit keys and all common destinations remain reachable", async ({ page }) => {
  await unlockPremium(page);
  await page.addInitScript(defaults => {
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
      id: "keys-notebook", title: "Keyboard pages", updatedAt: 1,
      settings: { ...defaults, autoSpacing: false, rowsPerPage: 4 },
      pages: [
        { id: "keys-first", staffCount: 4, strokes: [], stamps: [
          { id: "keys-a", glyph: "quarter", x: 130, y: 102, size: 26 },
          { id: "keys-b", glyph: "quarter", x: 420, y: 102, size: 26 },
        ] },
        { id: "keys-second", staffCount: 4, strokes: [], stamps: [] },
      ],
    }]));
  }, DEFAULT_NOTEBOOK_SETTINGS);
  await start(page);
  await page.keyboard.press("Alt+3");
  await expect(page.getByTestId("notebook-workspace")).toBeVisible();
  await skipTutorial(page);
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-library").click();
  await page.getByTestId("notebook-open-keys-notebook").click();
  await expect(page.getByTestId("notebook-library-panel")).toHaveCount(0);
  const stamps = page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]');
  await expect(stamps).toHaveCount(2);
  await page.keyboard.press("PageDown");
  await expect(stamps).toHaveCount(0);
  await page.keyboard.press("PageUp");
  await expect(stamps).toHaveCount(2);
  const positions = () => stamps.evaluateAll(es => es.map(el => el.getBoundingClientRect().x));
  const originalPositions = await positions();
  await page.keyboard.press("Alt+l");
  await expect.poll(positions).not.toEqual(originalPositions);
  const bpm = page.getByTestId("notebook-bpm");
  const before = Number(await bpm.inputValue());
  await page.keyboard.press("Control+ArrowRight");
  await expect(bpm).toHaveValue(String(before + 1));
  await page.keyboard.press("Control+ArrowLeft");
  await expect(bpm).toHaveValue(String(before));
  await page.keyboard.press("Control+ArrowUp");
  await expect(page.getByTestId("notebook-meter")).toContainText("2/4");
  await page.keyboard.press("Control+ArrowDown");
  await expect(page.getByTestId("notebook-meter")).toContainText("1/4");
  await page.keyboard.press("Digit3");
  await expect(stamps).toHaveCount(3);
  await page.keyboard.press("Alt+l");
  await page.keyboard.press("Alt+a");
  await expect(page.getByTestId("web-alert")).toBeVisible();
  await page.getByText("Discard", { exact: true }).click();
  await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(0);
  // PageDown is bounded and never creates pages by itself.
  await page.keyboard.press("PageDown");
  await page.keyboard.press("PageUp");
  await expect(page.getByTestId("notebook-workspace")).toBeVisible();
  await page.keyboard.press("Home");
  await expect(page.getByTestId("mode-dial-touch-frame")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+4");
  await expect(page.getByTestId("notebook-workspace")).toHaveCount(0);
  await skipTutorial(page);
  await page.keyboard.press("Alt+5");
  await expect(page.getByTestId("practice-tab-beat")).toBeVisible();
  await page.keyboard.press("Alt+6");
  await expect(page.getByTestId("practice-tab-beat")).toHaveCount(0);
  await page.keyboard.press("Alt+1");
  await expect(page.getByTestId("play-button")).toBeVisible();
});
