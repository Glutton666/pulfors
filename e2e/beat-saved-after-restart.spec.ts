import { expect, test, type Page } from "@playwright/test";

async function open(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("circular-subdivision-dial")).toBeVisible({ timeout: 90000 });
  await page.waitForTimeout(500);
}

const savedSettings = (page: Page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((name) => name !== "metronome_settings" && name.endsWith("metronome_settings"));
  return JSON.parse(localStorage.getItem(key ?? "metronome_settings") ?? "{}");
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("metronome_settings")) return;
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("metronome_settings", JSON.stringify({ bpm: 86, beatsPerMeasure: 3, beatTypes: ["accent", "normal", "normal"] }));
  });
});

test("a beat's strength set by a tap is still there after a restart", async ({ page }) => {
  test.setTimeout(120000);
  await open(page);
  const dial = (await page.getByTestId("circular-subdivision-dial").boundingBox())!;
  // accent, normal, mute, strong
  for (let tap = 0; tap < 3; tap += 1) {
    await page.mouse.click(dial.x + dial.width / 2, dial.y + 30);
    await page.waitForTimeout(150);
  }
  await expect.poll(async () => (await savedSettings(page)).beatTypes).toEqual(["strong", "normal", "normal"]);
});

test("opening the quiz leaves the beat count alone, and a wrong answer clears the field", async ({ page }) => {
  test.setTimeout(120000);
  await open(page);
  const dial = (await page.getByTestId("circular-subdivision-dial").boundingBox())!;
  const cx = dial.x + dial.width / 2, cy = dial.y + dial.height / 2, r = dial.width * 0.24;
  const at = (angle: number) => [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r] as const;
  await page.mouse.move(...at(0.8));
  await page.mouse.down();
  for (let step = 1; step <= 60; step += 1) await page.mouse.move(...at(0.8 + step * Math.PI / 4));
  await page.mouse.up();
  const field = page.getByTestId("bpm-easter-egg-input");
  await expect(field).toBeVisible();
  await field.fill("300");
  await field.press("Enter");
  await expect(page.getByTestId("bpm-easter-egg-hint")).toContainText(/\S/);
  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("placeholder", "300");
  await page.waitForTimeout(1200);
  expect((await savedSettings(page)).beatsPerMeasure).toBe(3);
});
