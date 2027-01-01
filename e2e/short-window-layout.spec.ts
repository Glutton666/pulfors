import { expect, test, type Page } from "@playwright/test";

async function open(page: Page, settings: object) {
  await page.addInitScript((saved) => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "ko");
    localStorage.setItem("metronome_settings", JSON.stringify(saved));
  }, settings);
  await page.goto("/", { waitUntil: "domcontentloaded" });
}

const box = async (page: Page, id: string) => (await page.getByTestId(id).first().boundingBox())!;

test.describe("half-height window", () => {
  test.use({ viewport: { width: 384, height: 391 } });

  test("the dial gets smaller instead of covering the mode name", async ({ page }) => {
    test.setTimeout(120000);
    await open(page, { bpm: 86, beatsPerMeasure: 3 });
    await expect(page.getByTestId("circular-subdivision-dial")).toBeVisible({ timeout: 90000 });
    await page.waitForTimeout(800);
    const label = await box(page, "mode-cycle-label");
    const dial = await box(page, "circular-subdivision-dial");
    expect(dial.y).toBeGreaterThanOrEqual(label.y + label.height - 12);
  });
});

test.describe("phone on its side", () => {
  test.use({ viewport: { width: 832, height: 384 } });

  test("the sound row of bar mode is inside the screen", async ({ page }) => {
    test.setTimeout(120000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, {
      insets: { top: 28, topMax: 28, left: 33, leftMax: 33, bottom: 16, bottomMax: 16, right: 0, rightMax: 0 },
    } as never);
    await open(page, { bpm: 86, showLandscapeImage: true });
    await page.getByTestId("mode-cycle-label").waitFor({ timeout: 90000 });
    await page.getByTestId("mode-cycle-label").click();
    await expect(page.getByTestId("mode-dial-touch-frame")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("beat-indicator-bar-mode")).toBeVisible();
    await expect(page.getByTestId("bar-sound-picker-open")).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: "test-results/land-bar.png" });
    const column = await box(page, "bar-landscape-side-column");
    const sound = await box(page, "bar-sound-picker-open");
    expect(sound.y + sound.height).toBeLessThanOrEqual(column.y + column.height);
    const play = await box(page, "bar-play-button");
    const minus = await box(page, "bar-bpm-minus");
    // The minus sign is in the middle of its touch area.
    expect(play.x + play.width).toBeLessThanOrEqual(minus.x + minus.width / 2 - 6);
    // The column reaches beside the mode label: its top row still takes taps.
    await page.getByTestId("bar-sound-picker-open").click({ trial: true });
    await page.getByTestId("mode-cycle-label").click({ trial: true });
  });
});
