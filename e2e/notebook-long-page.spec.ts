import { expect, test } from "@playwright/test";
import { DEFAULT_NOTEBOOK_SETTINGS } from "../lib/staff-notebook";
import { unlockPremium } from "./helpers/premium";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

test.beforeEach(({ page }) => unlockPremium(page));

for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 700 }]) {
test(`all eight rows remain reachable at ${viewport.width}x${viewport.height}`, async ({ page }) => {
  await page.setViewportSize(viewport);
  await page.addInitScript((settings) => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
      id: "long", title: "Eight rows", updatedAt: 1,
      settings: { ...settings, autoSpacing: false, rowsPerPage: 8 },
      pages: [{ id: "long-page", staffCount: 8, strokes: [], stamps:
        Array.from({ length: 8 }, (_, i) => ({
          id: `row${i}`, glyph: "quarter", x: 200, y: 102 + i * 155, size: 26,
        })),
      }],
    }]));
  }, DEFAULT_NOTEBOOK_SETTINGS);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("mode-cycle-label").click({ timeout: 60_000 });
  const dial = page.getByTestId("mode-dial-touch-frame");
  for (let i = 0; i < 6 && !/Staff notebook/i.test(await dial.getAttribute("aria-valuetext") ?? ""); i++)
    await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-library").click();
  await page.getByTestId("notebook-open-long").click();
  const scroll = page.getByTestId("notebook-vertical-scroll");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [
    { x: 120, y: 550, id: 1 }, { x: 220, y: 550, id: 2 },
  ] });
  for (let step = 1; step <= 12; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [
      { x: 120, y: 550 - step * 24, id: 1 }, { x: 220, y: 550 - step * 24, id: 2 },
    ] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(150);
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  const last = page.getByTestId("notebook-stamp-row7");
  await expect(last).toBeInViewport();
  await expect(page.getByTestId("notebook-drawing").locator("svg > g").first()).toHaveAttribute("transform", /^translate\(0 0\)/);
  await page.screenshot({ path: `generated-artifacts/notebook-long-page-${viewport.width}.jpg` });
  await scroll.evaluate(el => { el.scrollTop = 0; });
  await expect(page.getByTestId("notebook-stamp-row0")).toBeInViewport();
  await expect(page.getByTestId("notebook-drawing").getByTestId(/^notebook-stamp-row/)).toHaveCount(8);
});
}
