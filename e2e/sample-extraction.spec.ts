import { expect, test, type Page } from "@playwright/test";

test.use({
  baseURL: process.env.SETTINGS_TEST_URL,
  viewport: { width: 390, height: 844 },
  permissions: ["microphone"],
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});

function fixture(silent = false): Buffer {
  const rate = 44100, length = rate * 12;
  const bytes = Buffer.alloc(44 + length * 2);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(length * 2, 40);
  if (!silent) for (let i = 0; i < length; i++) {
    const relative = i / rate - 5.05;
    const amplitude = relative >= 0 && relative < 0.2 ? 0.6 * Math.exp(-relative * 25) : 0;
    bytes.writeInt16LE(Math.round(Math.sin(relative * Math.PI * 1600) * amplitude * 32767), 44 + i * 2);
  }
  return bytes;
}
async function openSounds(page: Page) {
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 90000 });
  const skip = page.getByText(/^(Skip|건너뛰기)$/).first();
  if (await skip.isVisible()) await skip.click();
  const { width, height } = page.viewportSize()!;
  await page.getByTestId("mode-cycle-label").click();
  await page.waitForTimeout(400);
  await page.mouse.click(width / 2 - 58, 86);
  await page.waitForTimeout(300);
  await page.mouse.click(width / 2, height * 0.7);
  await page.getByRole("menuitem", { name: /^(Settings|설정)$/i }).click();
  await page.getByText(/^(Sound|사운드)$/).click();
}
async function openExtraction(page: Page) {
  await openSounds(page);
  await page.getByTestId("settings-sample-extraction").click();
}
async function importFixture(page: Page, silent = false) {
  await page.getByTestId("extraction-library-complete").click();
  const chosen = page.waitForEvent("filechooser");
  await page.getByTestId("extraction-audio").click();
  await (await chosen).setFiles({ name: "hit.wav", mimeType: "audio/wav", buffer: fixture(silent) });
  await expect(page.getByTestId("extraction-waveform")).toBeVisible({ timeout: 30000 });
}
async function select(page: Page, start: string, end: string) {
  await page.getByTestId("extraction-start").fill(start);
  await page.getByTestId("extraction-end").click();
  await page.getByTestId("extraction-end").fill(end);
  await page.getByTestId("extraction-zoom-in").click();
}
async function records(page: Page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.endsWith(":metronome_extracted_samples_v1"))
      ?? "metronome_extracted_samples_v1";
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  });
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_lab_unlocked", "true");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
  });
});
test("import → manual selection → processed save → apply S/A/N → reopen bounded original", async ({ page }) => {
  test.setTimeout(180000);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await openExtraction(page);
  await importFixture(page);
  await select(page, "5", "5.3");
  await page.getByTestId("extraction-findHits").click();
  await expect(page.getByTestId("extraction-candidate-0")).toBeVisible();
  await page.getByTestId("extraction-candidate-0").click();
  await page.getByTestId("extraction-stop").click();
  await select(page, "5", "5.3");
  await page.screenshot({ path: "generated-artifacts/sample-extraction-region.jpg" });
  await page.getByTestId("extraction-setup-next").click();
  await page.getByTestId("extraction-original").click();
  await expect(page.getByTestId("extraction-playing")).toBeVisible();
  await page.getByTestId("extraction-processed").click();
  await expect(page.getByTestId("extraction-playing")).toBeVisible();
  await page.getByTestId("extraction-stop").click();
  await page.getByTestId("extraction-normalize").click();
  await page.getByTestId("extraction-setup-next").click();
  await page.getByTestId("extraction-name").fill("My extracted tap");
  await page.getByTestId("extraction-setup-next").click();
  await page.getByTestId("extraction-setup-complete").click();
  await expect(page.getByTestId("extraction-saved")).toBeVisible({ timeout: 30000 });
  const list = await records(page);
  expect(list).toHaveLength(1);
  expect(list[0].sourceDuration).toBeCloseTo(6.3);
  expect(list[0].start).toBeCloseTo(3);
  expect(list[0].end).toBeCloseTo(3.3);
  expect(list[0].effects.normalize).toBe(false);
  expect(list[0].sourceUri).toMatch(/^data:audio\/wav;base64,/);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByTestId("extraction-done").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("extraction-done")).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("extraction-role-accent").click();
  await page.getByTestId("extraction-apply").click();
  await expect(page.getByText(/Applied to the selected sound set|선택한 사운드 세트에 적용했습니다/)).toBeVisible();
  const config = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.endsWith(":metronome_custom_sound_sets")) ?? "metronome_custom_sound_sets";
    return JSON.parse(localStorage.getItem(key) ?? "{}").custom1;
  });
  expect(config.accent.type).toBe("custom");
  expect(config.strong.type).toBe("builtin");
  await page.getByTestId("extraction-done").click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await openExtraction(page);
  await page.getByTestId(`extraction-edit-${list[0].id}`).click();
  await expect(page.getByTestId("extraction-start")).toHaveValue("3.00000");
  await expect(page.getByTestId("extraction-end")).toHaveValue("3.30000");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId("extraction-setup-next")).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("extraction-start").fill("2.9");
  await page.getByTestId("extraction-end").click();
  await page.getByTestId("extraction-setup-next").click();
  await expect(page.getByRole("switch", { name: /Normalize volume|음량 맞춤/ })).not.toBeChecked();
  await page.getByTestId("extraction-setup-next").click();
  await expect(page.getByTestId("extraction-name")).toHaveValue("My extracted tap");
  await page.getByTestId("extraction-name").fill("Edited tap");
  await page.getByTestId("extraction-setup-next").click();
  await page.getByTestId("extraction-setup-complete").click();
  await expect(page.getByTestId("extraction-saved")).toBeVisible({ timeout: 30000 });
  const edited = await records(page);
  expect(edited).toHaveLength(1);
  expect(edited[0].name).toBe("Edited tap");
  expect(edited[0].sourceDuration).toBeLessThanOrEqual(6.3);
});
test("no detected hits allows manual selection and draft resumes without full original", async ({ page }) => {
  test.setTimeout(180000);
  await page.addInitScript(() => { localStorage.setItem("metronome_language", "ko"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await openExtraction(page); await importFixture(page, true);
  await select(page, "5", "5.3");
  await page.getByTestId("extraction-findHits").click();
  await expect(page.getByTestId("extraction-chooseManually")).toBeVisible();
  await page.getByTestId("extraction-chooseManually").click();
  await page.getByTestId("extraction-setup-next").click();
  await expect(page.getByText("앞 무음 제거", { exact: true })).toBeVisible();
  await page.screenshot({ path: "generated-artifacts/sample-extraction-effects-ko.jpg" });
  await page.getByTestId("extraction-close").click();
  await page.getByTestId("settings-sample-extraction").click();
  await expect(page.getByTestId("extraction-processed")).toBeVisible();
  await page.getByTestId("extraction-setup-next").click();
  await page.getByTestId("extraction-name").fill("Silent manual sample");
  await page.getByTestId("extraction-setup-next").click();
  await page.getByTestId("extraction-setup-complete").click();
  await expect(page.getByTestId("extraction-saved")).toBeVisible({ timeout: 30000 });
  expect((await records(page))[0].sourceDuration).toBeCloseTo(6.3);
});
test("microphone recording opens the same region editor", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await openExtraction(page);
  await page.getByTestId("extraction-library-complete").click();
  await page.getByTestId("extraction-record").click();
  await expect(page.getByTestId("extraction-stopRecording")).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByTestId("extraction-stopRecording").click();
  await expect(page.getByTestId("extraction-waveform")).toBeVisible({ timeout: 30000 });
});
test("supported local video decodes to a waveform without uploading", async ({ page }) => {
  test.skip(!process.env.EXTRACTION_VIDEO_FIXTURE, "Supply a local video fixture to exercise the browser codec.");
  test.setTimeout(120000);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await openExtraction(page);
  await page.getByTestId("extraction-library-complete").click();
  const chosen = page.waitForEvent("filechooser");
  await page.getByTestId("extraction-video").click();
  await (await chosen).setFiles(process.env.EXTRACTION_VIDEO_FIXTURE!);
  await expect(page.getByTestId("extraction-waveform")).toBeVisible({ timeout: 30000 });
});
