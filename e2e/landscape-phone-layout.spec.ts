import { expect, test, type Page } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";

// A 20:9 phone on its side, with the camera cutout on the left.
test.use({
  viewport: { width: 832, height: 384 },
  permissions: ["camera", "microphone"],
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

async function open(page: Page, landscapeReversed: boolean) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, {
    insets: { top: 28, topMax: 28, left: 33, leftMax: 33, bottom: 16, bottomMax: 16, right: 0, rightMax: 0 },
  } as never);
  await page.addInitScript((reversed) => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "ko");
    localStorage.setItem("metronome_settings", JSON.stringify({ bpm: 120, showLandscapeImage: true, landscapeReversed: reversed }));
  }, landscapeReversed);
  await unlockPremium(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("landscape-media-view")).toBeVisible({ timeout: 90000 });
}

const box = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;

for (const reversed of [false, true]) {
  test(`${reversed ? "swapped" : "default"} sides: nothing overlaps and the replay fills the beat area`, async ({ page }) => {
    test.setTimeout(150000);
    await open(page, reversed);
    const tab = await box(page, "landscape-panel-toggle");
    const drawer = await box(page, "stopwatch-landscape-panel");
    const settings = await box(page, "open-beat-settings");
    const onAir = page.getByRole("button", { name: "ON AIR" });
    const air = (await onAir.boundingBox())!;
    const slider = await box(page, "bpm-slider");
    // Swapped, the media is on the left and the dial is on the right with the controls.
    const dial = await box(page, "circular-subdivision-dial");
    const media = await box(page, "landscape-media-view");
    expect(reversed ? media.x + media.width <= dial.x : dial.x + dial.width <= media.x).toBe(true);
    expect(tab.x).toBeLessThanOrEqual(0);
    expect(drawer.x + drawer.width).toBeLessThanOrEqual(0);
    // Swapped, ON AIR is below the settings button; otherwise it is beside the mode label.
    const label = await box(page, "mode-cycle-label");
    if (reversed) expect(air.y).toBeGreaterThanOrEqual(settings.y + settings.height);
    else expect(air.x).toBeGreaterThanOrEqual(label.x + label.width);
    expect(air.x).toBeGreaterThanOrEqual(tab.x + tab.width);
    expect(slider.y + slider.height).toBeLessThanOrEqual(384 - 16);

    await onAir.click();
    // Tapping the preview starts recording and the metronome.
    await page.getByTestId("beat-live-camera-view").click();
    await expect(page.getByTestId("beat-live-camera-view")).toContainText("촬영 중");
    await page.waitForTimeout(3500);
    await expect(page.getByTestId("beat-camera-view-toggle")).toBeDisabled();
    await onAir.click();
    await expect(page.getByTestId("beat-live-camera-view")).toBeVisible();
    const live = await box(page, "beat-live-camera-view");
    const x = live.x + live.width / 2, y = live.y + live.height / 2;
    await page.mouse.move(x + 30, y);
    await page.mouse.down();
    await page.mouse.move(x - 40, y, { steps: 6 });
    await page.mouse.up();

    const replay = await box(page, "replay-tap-beat-to-save");
    expect(replay.width).toBeGreaterThan(400);
    expect(replay.height).toBeGreaterThan(230);
    expect(replay.x).toBeGreaterThanOrEqual(tab.x + tab.width);
    const controls = await box(page, "beat-replay-controls");
    expect(replay.x + replay.width).toBeLessThanOrEqual(controls.x);
    await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);

    await page.getByTestId("replay-tap-beat-to-save").click();
    await page.getByTestId("replay-save-no").click();
    await expect(page.getByTestId("beat-live-camera-view")).toBeVisible();
    expect((await box(page, "beat-live-camera-view")).x).toBeCloseTo(live.x, 0);
  });
}

const STARTS: [string, (page: Page) => Promise<void>][] = [
  ["the play button", (page) => page.getByTestId("play-button").click()],
  ["the stopwatch", async (page) => {
    await page.getByTestId("landscape-panel-toggle").click();
    await page.getByTestId("stopwatch-start").click();
  }],
  ["a TOT start", async (page) => {
    await page.getByTestId("landscape-panel-toggle").click();
    await page.getByTestId("tot-counter-toggle").click();
    await page.getByTestId("tot-counter-start").click();
  }],
];

for (const [name, start] of STARTS) {
  test(`ON AIR shows a preview and ${name} starts recording`, async ({ page }) => {
    test.setTimeout(150000);
    await open(page, false);
    await page.getByTestId("beat-on-air-button").click();
    const view = page.getByTestId("beat-live-camera-view");
    await expect(view).toContainText("미리보기");
    await expect(page.getByTestId("camera-angle-preview-modal")).toHaveCount(0);
    await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
    await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "false");

    await start(page);
    await expect(view).toContainText("촬영 중", { timeout: 80000 });
    await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "true");
  });
}

test("ON AIR again closes the preview, and the metronome then records nothing", async ({ page }) => {
  test.setTimeout(150000);
  await open(page, false);
  await page.getByTestId("beat-on-air-button").click();
  await expect(page.getByTestId("beat-live-camera-view")).toContainText("미리보기");
  await page.getByTestId("beat-on-air-button").click();
  await expect(page.getByTestId("beat-live-camera-view")).toHaveCount(0);
  await page.getByTestId("play-button").click();
  await expect(page.getByTestId("play-button")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("beat-live-camera-view")).toHaveCount(0);
});
