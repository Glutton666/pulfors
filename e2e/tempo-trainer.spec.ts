import { test, expect } from "@playwright/test";

test.use({ baseURL: process.env.NOTEBOOK_TEST_URL || "http://localhost:8081" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    if (!localStorage.getItem("metronome_settings")) localStorage.setItem("metronome_settings", JSON.stringify({ bpm: 100 }));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("bpm-display")).toBeVisible({ timeout: 60000 });
});

for (const mode of ["stopwatch", "timer"] as const) {
  test(`${mode}: one time condition changes tempo, can pause/reset, and validates inputs on portrait`, async ({ page }) => {
    test.setTimeout(90000);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.getByTestId("panel-toggle").click();
    if (mode === "timer") await page.getByTestId("tab-timer").click();
    await page.getByTestId("trainer-toggle").click();
    const time = page.getByTestId("trainer-interval-time");
    await time.fill("00:00");
    await time.blur();
    await expect(page.getByRole("alert")).toContainText("00:01");
    await time.fill("00:01");
    await time.blur();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page.getByTestId("trainer-basis-measures").click();
    await page.getByTestId("trainer-interval-measures").fill("4");
    await page.getByTestId("trainer-interval-measures").blur();
    await page.getByTestId("trainer-basis-time").click();
    await expect(time).toHaveValue("00:01");
    await expect(page.getByTestId("trainer-toggle")).toHaveCount(1);
    const input = await time.boundingBox();
    expect(input!.x).toBeGreaterThanOrEqual(0);
    expect(input!.x + input!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({ path: `/tmp/tempo-trainer-${mode}-portrait.png` });
    await page.getByTestId(`${mode}-start`).click();
    // Drawer closes for the countdown; BPM stays unchanged until real playback.
    await expect(page.getByTestId("bpm-display")).toHaveText("100");
    await expect(page.getByTestId("bpm-display")).not.toHaveText("100", { timeout: 15000 });
    await page.getByTestId("panel-toggle").click();
    await page.getByTestId(`${mode}-pause`).click();
    // Existing timer pause finishes the measure and returns to idle; the
    // stopwatch keeps its paused elapsed time and exposes Resume.
    await expect(page.getByTestId(mode === "timer" ? "timer-start" : "stopwatch-resume")).toBeVisible({ timeout: 12000 });
    const pausedBpm = await page.getByTestId("bpm-display").innerText();
    await page.waitForTimeout(1400);
    await expect(page.getByTestId("bpm-display")).toHaveText(pausedBpm);
    if (mode === "stopwatch") await page.getByTestId("stopwatch-reset").click();
    await page.getByTestId("trainer-toggle").click();
    await expect(time).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("landscape stopwatch applies a measure condition and its decrease has no increase cue", async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 844, height: 390 });
  const handle = page.getByTestId("landscape-panel-toggle");
  await expect(handle).toBeVisible();
  const handleBounds = await handle.boundingBox();
  // Keep the touch target wide, but tuck its outer edge slightly offscreen.
  expect(handleBounds!.x).toBeGreaterThanOrEqual(-12);
  expect(handleBounds!.x).toBeLessThan(0);
  expect(handleBounds!.width).toBeGreaterThanOrEqual(40);
  const closedTrainerToggle = await page.getByTestId("stopwatch-landscape-panel").getByTestId("trainer-toggle").boundingBox();
  expect(closedTrainerToggle).not.toBeNull();
  expect(closedTrainerToggle!.x + closedTrainerToggle!.width).toBeLessThanOrEqual(handleBounds!.x + 1);
  await handle.click();
  const toggle = page.getByTestId("stopwatch-landscape-panel").getByTestId("trainer-toggle");
  await expect(toggle).toBeVisible();
  await toggle.click();
  await page.getByTestId("trainer-basis-measures").click();
  await page.getByTestId("trainer-interval-measures").fill("2");
  await page.getByTestId("trainer-interval-measures").blur();
  await page.getByTestId("trainer-direction-down").click();
  // Landscape transport is exposed from the left-edge drawer.
  const trainer = toggle.locator("..");
  const bounds = await trainer.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(844);
  await page.screenshot({ path: "/tmp/tempo-trainer-landscape-phone.png" });
  await page.getByTestId("stopwatch-start").click();
  await expect(page.getByTestId("bpm-display")).toHaveText("98", { timeout: 15000 });
  await handle.click();
  await expect(handle).toHaveAttribute("aria-label", "Close stopwatch and timer panel");
  await handle.click();
  await expect(handle).toHaveAttribute("aria-label", "Open stopwatch and timer panel");
  expect((await handle.boundingBox())!.x).toBeLessThan(2);
});

test("a shared rule survives reload without starting the transport", async ({ page }) => {
  await page.getByTestId("panel-toggle").click();
  await page.getByTestId("trainer-toggle").click();
  await page.getByTestId("trainer-basis-measures").click();
  await page.getByTestId("trainer-interval-measures").fill("7");
  await page.getByTestId("trainer-interval-measures").blur();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("metronome_settings") || "{}").tempoTrainer?.intervalMeasures)).toBe(7);
  await page.reload();
  await expect(page.getByTestId("bpm-display")).toHaveText("100");
  await page.getByTestId("panel-toggle").click();
  await expect(page.getByTestId("trainer-interval-measures")).toHaveValue("7");
  await page.getByTestId("tab-timer").click();
  await expect(page.getByTestId("trainer-interval-measures")).toHaveValue("7");
  await expect(page.getByTestId("timer-start")).toBeVisible();
});

test("zero BPM change is valid, stays zero after direction changes and survives reload", async ({ page }) => {
  await page.getByTestId("panel-toggle").click();
  await page.getByTestId("trainer-toggle").click();
  const delta = page.getByTestId("trainer-delta");
  await delta.fill("0");
  await delta.blur();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByTestId("trainer-direction-down").click();
  await expect(delta).toHaveValue("0");
  await page.getByTestId("trainer-direction-up").click();
  await expect(delta).toHaveValue("0");
  await expect(page.getByTestId("stopwatch-start")).toBeEnabled();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("metronome_settings") || "{}").tempoTrainer?.bpmDelta)).toBe(0);
  await page.reload();
  await expect(page.getByTestId("bpm-display")).toHaveText("100");
  await page.getByTestId("panel-toggle").click();
  await expect(page.getByTestId("trainer-delta")).toHaveValue("0");
  await page.getByTestId("tab-timer").click();
  await expect(page.getByTestId("trainer-delta")).toHaveValue("0");
});
