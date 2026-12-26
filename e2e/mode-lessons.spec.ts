import { expect, test, type Page } from "@playwright/test";

test.setTimeout(120_000);

async function open(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
  });
  await page.goto("/");
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

const centerOf = async (page: Page, testId: string) => {
  const box = (await page.getByTestId(testId).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test.describe("first entry", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the beat lesson waits for the real gesture, and only the lit area responds", async ({ page }) => {
    await open(page);
    await page.getByTestId("lesson-start").click({ timeout: 60_000 });
    await page.getByTestId("lesson-next").click();
    await expect(page.getByTestId("lesson-title")).toHaveText("Turn clockwise to add a beat");
    const dial = (await page.getByTestId("circular-subdivision-dial").boundingBox())!;
    const [cx, cy, radius] = [dial.x + dial.width / 2, dial.y + dial.height / 2, dial.width * 0.34];
    const at = (angle: number) => [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius] as const;
    await expect(page.getByTestId("lesson-blocker-3")).toBeAttached();
    await page.mouse.move(...at(-0.87));
    await page.mouse.down();
    for (let i = 1; i <= 12; i += 1) await page.mouse.move(...at(-0.87 + i * 0.12));
    await page.mouse.up();
    await expect(page.getByTestId("lesson-title")).toHaveText("Now 5 beats!");
    // Outside the lit dial nothing reaches the app.
    const slider = await centerOf(page, "subdivision-gesture-wrapper");
    await drag(page, slider, { x: slider.x + 90, y: slider.y });
    await expect(page.getByTestId("lesson-title")).toHaveText("Now 5 beats!");

    await page.getByTestId("lesson-skip").click();
    await page.getByTestId("lesson-close").click();
    await expect(page.getByTestId("dial-beat-4")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("dial-beat-3")).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1000);
    await expect(page.getByTestId("lesson-layer")).toHaveCount(0);
  });
});

test("a bar is reordered by dragging its number", async ({ page }) => {
  await open(page);
  await expect(page.getByTestId("dial-beat-0")).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press("Alt+Digit2");
  await expect(page.getByTestId("bar-editor-panel")).toBeVisible();
  const pattern = await centerOf(page, "subdivision-gesture-wrapper");
  await drag(page, pattern, { x: pattern.x, y: 300 });
  await expect(page.getByTestId("bar-row-0")).toBeVisible();
  await drag(page, pattern, { x: pattern.x + 90, y: pattern.y });
  await drag(page, pattern, { x: pattern.x, y: 350 });
  await expect(page.getByTestId("bar-row-1")).toBeVisible();
  const parts = (row: number) => page.getByTestId(`bar-row-${row}`).locator("*").count();
  const [first, second] = [await parts(0), await parts(1)];
  expect(second).toBeGreaterThan(first);
  const row = (await page.getByTestId("bar-row-1").boundingBox())!;
  await drag(page, { x: row.x + 14, y: row.y + row.height / 2 }, { x: row.x + 14, y: row.y - row.height / 2 });
  await expect.poll(() => parts(0)).toBe(second);
});
