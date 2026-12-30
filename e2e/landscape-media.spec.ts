import { expect, test, type Page } from "@playwright/test";
import { recordClip } from "./helpers/media";
test.use({ baseURL: process.env.SETTINGS_TEST_URL, viewport: { width: 1440, height: 900 },
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });
async function start(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem("local_profiles_v1")) {
      localStorage.setItem("metronome_onboarding_done", "1");
      localStorage.setItem("metronome_onboarding_lang_done", "1");
      localStorage.setItem("metronome_language", "ko");
      localStorage.setItem("metronome_settings", JSON.stringify({ bpm: 80, showLandscapeImage: true, landscapeReversed: false }));
    }
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("landscape-media-view")).toBeVisible({ timeout: 90000 });
}
test("validated link persists, moves to the main area, and is removable", async ({ page }) => {
  test.setTimeout(120000);
  await start(page);
  await page.getByTestId("landscape-media-edit").click();
  await page.getByTestId("landscape-media-link").fill("https://untrusted.example/watch");
  await page.getByTestId("landscape-media-save-link").click();
  await expect(page.getByTestId("landscape-media-picker").getByRole("alert")).toContainText("유튜브");
  await page.getByTestId("landscape-media-link").fill("https://youtu.be/dQw4w9WgXcQ");
  await page.getByTestId("landscape-media-save-link").click();
  await expect(page.getByTestId("landscape-media-picker")).toHaveCount(0);
  await expect(page.getByTestId("note-video-player")).toBeVisible();
  const frame = page.locator('iframe[title="YouTube"]');
  await expect(frame).toBeVisible();
  const before = await page.getByTestId("landscape-media-view").boundingBox();
  await page.getByTestId("open-beat-settings").click();
  await page.getByText(/^(테마|Theme)$/).click();
  await page.getByTestId("settings-landscape-media-swap").scrollIntoViewIfNeeded();
  await page.getByTestId("settings-landscape-media-swap").click();
  await page.getByTestId("settings-close").click();
  const after = await page.getByTestId("landscape-media-view").boundingBox();
  // Swapped, the media takes the large area on the left.
  expect(after!.x).toBeLessThan(before!.x);
  expect(after!.width).toBeGreaterThan(before!.width);
  await expect(page.getByTestId("bpm-display")).toHaveText("80");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("note-video-player")).toBeVisible({ timeout: 60000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("note-video-player")).toHaveCount(0);
  await page.setViewportSize({ width: 667, height: 375 });
  await expect(page.getByTestId("landscape-media-play")).toBeInViewport({ ratio: 1 });
  await page.getByTestId("landscape-media-edit").click();
  await page.getByTestId("landscape-media-remove").scrollIntoViewIfNeeded();
  await page.getByTestId("landscape-media-remove").click();
  await expect(page.getByTestId("note-video-player")).toHaveCount(0);
  await page.screenshot({ path: "generated-artifacts/landscape-media-small.jpg" });
});
test("local video imports into profile storage, plays independently, and restores", async ({ page }) => {
  test.setTimeout(120000);
  await start(page);
  const clip = await recordClip(page);
  await page.getByTestId("landscape-media-edit").click();
  await page.getByTestId("landscape-media-open-setup").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("note-video-pick").click();
  await (await chooser).setFiles({ name: "practice.webm", mimeType: "video/webm", buffer: clip });
  await page.getByTestId("note-media-setup-next").click();
  await page.getByTestId("note-media-setup-next").click();
  await page.getByTestId("note-media-setup-complete").click();
  await expect(page.getByTestId("note-media-setup")).toHaveCount(0);
  const video = page.locator("video");
  await expect(video).toBeVisible({ timeout: 30000 });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
  const stopped = await page.getByTestId("play-button").textContent();
  // Starting media alone leaves the metronome stopped.
  await page.getByTestId("landscape-media-play").click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
  await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("landscape-media-play").click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  // Starting the metronome also starts the paused media.
  await page.getByTestId("play-button").click();
  await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
  await page.getByTestId("landscape-media-play").click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("landscape-media-play").click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
  // Stopping the metronome stops the media with it.
  await page.getByTestId("play-button").click();
  await expect(page.getByTestId("play-button")).toHaveText(stopped!);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await page.getByTestId("open-beat-settings").click();
  await page.getByText(/^(테마|Theme)$/).click();
  await page.getByTestId("settings-landscape-media-swap").scrollIntoViewIfNeeded();
  await page.getByTestId("settings-landscape-media-swap").click();
  await page.getByTestId("settings-close").click();
  // In the main area the media stays usable next to the stopped metronome.
  await expect(page.getByTestId("beat-media-main").locator("video")).toBeVisible();
  await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("landscape-media-play").click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
  await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("mode-cycle-label").click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("beat-indicator-bar-mode")).toBeVisible();
  // Bar shows the same media beside it, stopped.
  await expect(page.getByTestId("beat-media-main")).toHaveCount(0);
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("video")).toBeVisible({ timeout: 60000 });
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
});
test("existing photo restores and a newly picked photo remains after reopening", async ({ page }) => {
  test.setTimeout(90000);
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNVsAAAAASUVORK5CYII=";
  await page.addInitScript(value => localStorage.setItem("metronome_landscape_image", `data:image/png;base64,${value}`), png);
  await start(page);
  await expect(page.getByTestId("landscape-media-photo")).toBeVisible();
  await page.getByTestId("landscape-media-edit").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("landscape-media-pick-photo").click();
  await (await chooser).setFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(page.getByTestId("landscape-media-picker")).toHaveCount(0);
  await expect(page.getByTestId("landscape-media-photo")).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("landscape-media-photo")).toBeVisible({ timeout: 60000 });
  await expect(page.locator("video")).toHaveCount(0);
});
