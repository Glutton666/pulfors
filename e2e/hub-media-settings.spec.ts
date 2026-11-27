import { expect, test, type Page } from "@playwright/test";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

async function readHubMedia(page: Page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => item.endsWith("metronome_hub_media"));
    return key ? JSON.parse(localStorage.getItem(key) || "null") : null;
  });
}

test("hub accepts a YouTube link, stores sync preference and exposes preview volume controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
  });
  await page.route("https://www.youtube.com/**", (route) => route.abort());
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("open-beat-settings").click({ timeout: 40_000 });
  await page.getByRole("button", { name: /Beat display and images/ }).click();
  await page.getByTestId("hub-media-settings").scrollIntoViewIfNeeded();

  await page.getByTestId("hub-media-link-input").fill("https://youtu.be/abcdefghijk");
  await page.getByTestId("hub-media-add-link").click();
  await expect.poll(() => readHubMedia(page)).toEqual({
    source: { kind: "youtube", videoId: "abcdefghijk" },
    volume: 1,
    syncWithMetronome: false,
  });
  await expect(page.getByTestId("hub-media-player")).toBeVisible();
  const volume = page.getByTestId("hub-media-volume");
  await expect(volume).toBeVisible();
  const sliderBox = await volume.boundingBox();
  expect(sliderBox).not.toBeNull();
  await volume.click({ position: { x: sliderBox!.width * 0.45, y: sliderBox!.height / 2 } });
  await expect.poll(async () => (await readHubMedia(page))?.volume).toBeCloseTo(0.45, 1);
  await page.screenshot({ path: "generated-artifacts/hub-media-settings-mobile.jpg", fullPage: true });

  const sync = page.getByTestId("hub-media-sync-toggle");
  await sync.click();
  await expect.poll(async () => (await readHubMedia(page))?.syncWithMetronome).toBe(true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("open-beat-settings").click({ timeout: 40_000 });
  await page.getByRole("button", { name: /Beat display and images/ }).click();
  await page.getByTestId("hub-media-settings").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("hub-media-player")).toBeVisible();
  await expect(page.getByTestId("hub-media-sync-toggle")).toBeVisible();
  await expect.poll(async () => (await readHubMedia(page))?.syncWithMetronome).toBe(true);
  await expect.poll(async () => (await readHubMedia(page))?.volume).toBeCloseTo(0.45, 1);
});
