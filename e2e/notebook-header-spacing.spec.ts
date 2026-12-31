import { expect, test } from "@playwright/test";
import { DEFAULT_NOTEBOOK_SETTINGS } from "../lib/staff-notebook";
import { unlockPremium } from "./helpers/premium";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

test.beforeEach(({ page }) => unlockPremium(page));

test("spacing leaves headers clear and carries the signature onto the next staff", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.addInitScript((settings) => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
      id: "headers", title: "Header spacing", updatedAt: 1,
      settings: { ...settings, autoSpacing: false, rowsPerPage: 2 },
      pages: [{ id: "header-page", staffCount: 2, strokes: [], stamps: [
        { id: "clef", glyph: "clef-percussion", sectionStart: true, x: 56, y: 102, size: 26 },
        { id: "meter", glyph: "time-7-8", sectionStart: true, x: 80, y: 102, size: 26 },
        ...Array.from({ length: 8 }, (_, i) => ({
          id: `e${i}`, glyph: "eighth", x: 100 + i * 65, y: 102, size: 26,
        })),
      ] }],
    }]));
  }, DEFAULT_NOTEBOOK_SETTINGS);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("mode-cycle-label").click({ timeout: 60_000 });
  const dial = page.getByTestId("mode-dial-touch-frame");
  for (let i = 0; i < 6 && !/Staff notebook/i.test(await dial.getAttribute("aria-valuetext") ?? ""); i++) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(dial).toHaveAttribute("aria-valuetext", /Staff notebook/i);
  await page.keyboard.press("Enter");
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-library").click();
  await page.getByTestId("notebook-open-headers").click();
  await expect(page.getByTestId("notebook-library-content")).toHaveCount(0);
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-notes").click();
  const spacing = page.getByTestId("notebook-auto-space");
  if (!await spacing.isVisible()) await page.getByTestId("notebook-note-more").click();
  await spacing.click();
  const paper = page.getByTestId("notebook-drawing");
  await expect(paper.getByTestId("notebook-inherited-meter").first()).toBeVisible();
  const eighth = paper.getByTestId("notebook-stamp-e0");
  for (const id of ["clef", "meter"]) {
    const header = (await paper.getByTestId(`notebook-stamp-${id}`).boundingBox())!;
    const music = (await eighth.boundingBox())!;
    expect(music.x).toBeGreaterThan(header.x + header.width + 3);
  }
  const carried = (await paper.getByTestId("notebook-inherited-meter").first().boundingBox())!;
  const original = (await paper.getByTestId("notebook-stamp-meter").boundingBox())!;
  expect(carried.y).toBeGreaterThan(original.y + 30);
  await page.screenshot({ path: "generated-artifacts/notebook-header-spacing.jpg" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(paper.getByTestId("notebook-inherited-meter").first()).toBeVisible();
});
