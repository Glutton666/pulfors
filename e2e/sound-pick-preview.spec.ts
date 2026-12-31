import { expect, test, type Page } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";

test.use({ viewport: { width: 420, height: 860 } });

const starts = (page: Page) => page.evaluate(() => (window as any).__starts as number[]);

test.beforeEach(async ({ page }) => {
  await unlockPremium(page);
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_lab_unlocked", "true");
    // Peak level of every one-shot the page actually sends to Web Audio.
    const peaks: number[] = [];
    (window as any).__starts = peaks;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer) {
        peaks.push(this.buffer.getChannelData(0).reduce((max, v) => Math.max(max, Math.abs(v)), 0));
      }
      return start.apply(this, args as any);
    };
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60_000 });
});

test("bar mode: touching a sound in the sound set picker plays it once", async ({ page }) => {
  await page.getByTestId("mode-cycle-label").click();
  await page.waitForTimeout(400);
  await page.mouse.click(210 + 58, 86);
  await page.waitForTimeout(300);
  await page.mouse.click(210, 600);
  await expect(page.getByTestId("beat-indicator-bar-mode")).toBeVisible();

  let count = (await starts(page)).length;
  for (const sound of ["digital", "cajon", "cajon"]) {
    await page.getByTestId("bar-sound-picker-open").click();
    await page.getByTestId(`bar-sound-picker-${sound}`).click();
    await expect.poll(async () => (await starts(page)).length).toBe(++count);
    expect((await starts(page)).at(-1)).toBeGreaterThan(0.1);
    await expect(page.getByTestId(`bar-sound-picker-${sound}`)).toBeHidden();
  }
});

test("settings: choosing an extra click plays the combined sound", async ({ page }) => {
  await page.getByRole("button", { name: /^(Settings|설정)$/ }).click();
  await page.getByText(/^(Sound|사운드)$/).click();
  await page.getByTestId("sound-overlay-open-classic").click();
  const before = (await starts(page)).length;
  await page.getByTestId("sound-overlay-option-digital").click();
  await expect.poll(async () => (await starts(page)).length).toBe(before + 1);
  expect((await starts(page)).at(-1)).toBeGreaterThan(0.1);
});

test("polygon: touching a layer sound plays it once", async ({ page }) => {
  await page.keyboard.press("Shift+P");
  await page.locator('[data-testid^="polygon-layer-"]').first().click();
  const chip = page.getByText("Digital", { exact: true }).last();
  await expect(chip).toBeVisible();
  const before = (await starts(page)).length;
  await chip.click();
  await expect.poll(async () => (await starts(page)).length).toBe(before + 1);
  expect((await starts(page)).at(-1)).toBeGreaterThan(0.1);
});

test("custom sound set: touching a source sound plays it", async ({ page }) => {
  await page.evaluate(() => {
    (window as any).__mediaPlays = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      (window as any).__mediaPlays++;
      return play.call(this);
    };
  });
  // Custom sets are added from global settings, reached through the main menu.
  await page.getByTestId("mode-cycle-label").click();
  await page.waitForTimeout(400);
  await page.mouse.click(210 - 58, 86);
  await page.waitForTimeout(300);
  await page.mouse.click(210, 600);
  await page.getByRole("menuitem", { name: /^(Settings|설정)$/i }).click();
  await page.getByText(/^(Sound|사운드)$/).click();
  await page.getByTestId("settings-custom-sound-add").click();
  await page.getByTestId("custom-sound-name").fill("Kit");
  await page.getByTestId("custom-sound-setup-next").click();
  const plays = () => page.evaluate(() => (window as any).__mediaPlays as number);
  const before = await plays();
  await page.getByTestId("custom-sound-setup").getByText("Digital", { exact: true }).click();
  await expect.poll(plays).toBe(before + 1);
});
