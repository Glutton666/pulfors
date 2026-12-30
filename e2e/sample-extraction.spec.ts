import { expect, test, type Page } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";

test.use({
  baseURL: process.env.SETTINGS_TEST_URL,
  viewport: { width: 390, height: 844 }, hasTouch: true, permissions: ["microphone"],
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});
test.setTimeout(180000);
function fixture(silent = false): Buffer {
  const rate = 44100, length = rate * 12, bytes = Buffer.alloc(44 + length * 2);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(length * 2, 40);
  if (!silent) for (let i = 0; i < length; i++) {
    const time = i / rate;
    const hit = [5.05, 8.05].map(at => {
      const elapsed = time - at;
      return elapsed >= 0 && elapsed < 0.2 ? 0.3 * Math.exp(-elapsed * 25) * Math.sin(elapsed * Math.PI * 1600) : 0;
    }).reduce((a, b) => a + b, 0);
    bytes.writeInt16LE(Math.round(hit * 32767), 44 + i * 2);
  }
  return bytes;
}
async function openLibrary(page: Page) {
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 90000 });
  const skip = page.getByText(/^(Skip|건너뛰기)$/).first();
  if (await skip.isVisible()) await skip.click();
  const { width, height } = page.viewportSize()!;
  await page.getByTestId("mode-cycle-label").click(); await page.waitForTimeout(400);
  await page.mouse.click(width / 2 - 58, 86); await page.waitForTimeout(300);
  await page.mouse.click(width / 2, height * 0.7);
  await page.getByTestId("menu-lab").click();
  await page.getByTestId("menu-drum-kit").click();
  await page.getByTestId("drum-sound-library").click();
  await expect(page.getByTestId("sound-library")).toBeVisible();
}
async function importFixture(page: Page, silent = false) {
  await page.getByTestId("library-new").click();
  const chosen = page.waitForEvent("filechooser");
  await page.getByTestId("extraction-audio").click();
  await (await chosen).setFiles({ name: "hits.wav", mimeType: "audio/wav", buffer: fixture(silent) });
  await expect(page.getByTestId("extraction-waveform")).toBeVisible({ timeout: 30000 });
}
async function select(page: Page, start: string, end: string) {
  await page.getByTestId("extraction-start").fill(start);
  await page.getByTestId("extraction-end").click();
  await page.getByTestId("extraction-end").fill(end);
  await page.getByTestId("extraction-zoom-label").click();
}
async function records(page: Page, suffix = "metronome_extracted_samples_v1") {
  return page.evaluate(suffix => {
    const key = Object.keys(localStorage).find(key => key.endsWith(`:${suffix}`)) ?? suffix;
    return JSON.parse(localStorage.getItem(key) ?? (suffix.includes("custom_sound") ? "{}" : "[]"));
  }, suffix);
}
test.beforeEach(async ({ page }) => {
  await unlockPremium(page);
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_lab_unlocked", "true");
  });
});
test("confirming sound and set deletion keeps remaining sounds and removes empty sets", async ({ page }) => {
  await page.addInitScript(() => {
    const makeSample = (id: string) => ({
      id, revision: `revision-${id}`, name: `Sound ${id}`,
      sourceUri: `data:audio/wav;base64,${id === "alpha" ? "AAAA" : "BBBB"}`,
      sampleUri: `data:audio/wav;base64,${id === "alpha" ? "CCCC" : "DDDD"}`,
      sourceDuration: 3, start: 1, end: 1.2, duration: 0.2,
      effects: { trimSilence: false, fade: false, normalize: false },
    });
    localStorage.setItem("metronome_extracted_samples_v1", JSON.stringify([makeSample("alpha"), makeSample("beta")]));
    localStorage.setItem("metronome_sound_library_groups_v1", JSON.stringify([
      { id: "alpha-only", name: "Alpha only", sampleIds: ["alpha"] },
      { id: "shared", name: "Shared set", sampleIds: ["alpha", "beta"] },
    ]));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await openLibrary(page);

  await page.getByTestId("library-delete-sound-alpha").click();
  const soundDialog = page.getByTestId("web-alert");
  await expect(soundDialog).toBeVisible();
  await expect(soundDialog).toContainText("Sound alpha");
  await expect(soundDialog).toContainText("Alpha only");
  await expect(soundDialog).toContainText("Shared set");
  await expect(soundDialog).toContainText(/last sound|마지막 소리/);
  await page.getByTestId("web-alert-action-1").click();

  await expect.poll(async () => (await records(page)).map((sound: { id: string }) => sound.id)).toEqual(["beta"]);
  await expect.poll(async () => (await records(page, "metronome_sound_library_groups_v1"))
    .map((item: { id: string; sampleIds: string[] }) => [item.id, ...item.sampleIds])).toEqual([["shared", "beta"]]);
  await expect(page.getByTestId("library-sound-alpha")).toHaveCount(0);

  await page.getByTestId("library-delete-group-shared").click();
  const groupDialog = page.getByTestId("web-alert");
  await expect(groupDialog).toContainText("Shared set");
  await expect(groupDialog).toContainText("Sound beta");
  await expect(groupDialog).toContainText(/remain in the library|보관함에 그대로 남습니다/);
  await page.getByTestId("web-alert-action-1").click();
  await expect.poll(async () => (await records(page)).map((sound: { id: string }) => sound.id)).toEqual(["beta"]);
  await expect.poll(async () => await records(page, "metronome_sound_library_groups_v1")).toEqual([]);
  await expect(page.getByTestId("library-sound-beta")).toBeVisible();
});
test("adjust candidates by typing and touch, queue independent sounds, group and optionally create a metronome set", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" }); await openLibrary(page); await importFixture(page);
  await expect(page.getByTestId("extraction-zoom-label")).toContainText(/Zoom|배율/);
  await page.getByTestId("extraction-zoom-in").click();
  await expect(page.getByTestId("extraction-zoom-label")).toContainText("1.6");
  // Keep −/+ and ‹/› paired without orphaning a single button even at 175.9× zoom.
  for (let i = 0; i < 10; i++) await page.getByTestId("extraction-zoom-in").click();
  await expect(page.getByTestId("extraction-zoom-label")).toContainText("175.9");
  const zoomOutBox = await page.getByTestId("extraction-zoom-out").boundingBox();
  const zoomInBox = await page.getByTestId("extraction-zoom-in").boundingBox();
  const panPrevBox = await page.getByTestId("extraction-pan-earlier").boundingBox();
  const panNextBox = await page.getByTestId("extraction-pan-later").boundingBox();
  expect(Math.abs(zoomOutBox!.y - zoomInBox!.y)).toBeLessThan(2);
  expect(Math.abs(panPrevBox!.y - panNextBox!.y)).toBeLessThan(2);
  expect(zoomOutBox!.height).toBeGreaterThanOrEqual(44);
  expect(panPrevBox!.height).toBeGreaterThanOrEqual(44);
  await page.getByTestId("extraction-show-all").click();
  await page.getByTestId("extraction-region-drag").tap({ position: { x: 170, y: 65 } });
  await expect.poll(async () => Number(await page.getByTestId("extraction-end").inputValue())
    - Number(await page.getByTestId("extraction-start").inputValue())).toBeLessThan(0.31);
  await page.getByTestId("extraction-full-region").click();
  await page.getByTestId("extraction-findHits").click();
  await expect(page.getByTestId("extraction-candidate-legend")).toBeVisible();
  await expect(page.getByTestId("extraction-candidates-back")).toBeVisible();
  await page.getByTestId("extraction-candidate-0").click();
  await expect(page.getByTestId("extraction-candidate-1")).toBeVisible();
  await page.getByTestId("extraction-candidates-back").click();
  await expect(page.getByTestId("extraction-findHits")).toBeVisible();
  await expect(page.getByTestId("extraction-candidate-legend")).toHaveCount(0);
  await expect.poll(async () => Number(await page.getByTestId("extraction-end").inputValue())
    - Number(await page.getByTestId("extraction-start").inputValue())).toBeGreaterThan(11.5);
  await page.getByTestId("extraction-findHits").click();
  await page.getByTestId("extraction-candidate-0").click();
  await expect(page.getByTestId("extraction-candidate-1")).toBeVisible();
  await page.getByTestId("extraction-candidate-1").click();
  await expect.poll(async () => Number(await page.getByTestId("extraction-start").inputValue())).toBeGreaterThan(7);
  const start = page.getByTestId("extraction-start");
  await start.click(); await start.press("ControlOrMeta+A"); await start.pressSequentially("9.1", { delay: 60 });
  await page.getByTestId("extraction-zoom-label").click();
  await expect.poll(async () => Number(await start.inputValue())).toBeCloseTo(9.1, 4);
  await select(page, "5", "6");
  // Real touch events, not just numeric fill: overlapping handle lanes must
  // retain ownership instead of scrolling the wizard.
  await page.getByTestId("extraction-start-handle").scrollIntoViewIfNeeded();
  const handle = await page.getByTestId("extraction-start-handle").boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const point = { x: handle!.x + handle!.width / 2, y: handle!.y + handle!.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  for (const dx of [8, 16, 24]) {
    await page.waitForTimeout(40);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, x: point.x + dx }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(async () => Number(await start.inputValue())).toBeGreaterThan(5.05);
  await page.getByTestId("extraction-end-handle").scrollIntoViewIfNeeded();
  const endHandle = await page.getByTestId("extraction-end-handle").boundingBox();
  const endPoint = { x: endHandle!.x + endHandle!.width / 2, y: endHandle!.y + endHandle!.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [endPoint] });
  for (const dx of [8, 16, 24]) {
    await page.waitForTimeout(40);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...endPoint, x: endPoint.x + dx }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(async () => Number(await page.getByTestId("extraction-end").inputValue())).toBeGreaterThan(6.05);
  const waveform = await page.getByTestId("extraction-waveform-viewport").boundingBox();
  for (const edge of ["start", "end"]) {
    const grip = await page.getByTestId(`extraction-${edge}-grip`).boundingBox();
    const time = Number(await page.getByTestId(`extraction-${edge}`).inputValue());
    expect(Math.abs(grip!.x + grip!.width / 2 - (waveform!.x + time / 12 * waveform!.width))).toBeLessThan(1);
  }
  await page.getByTestId("extraction-waveform").screenshot({ path: "generated-artifacts/extraction-range-controls.jpg" });
  await select(page, "5", "5.3"); await page.getByTestId("extraction-confirm-region").click();
  await expect(page.getByTestId("extraction-queued-0")).toBeVisible();
  await page.getByTestId("extraction-queued-play-0").click();
  await select(page, "8", "8.3"); await page.getByTestId("extraction-confirm-region").click();
  await expect(page.getByTestId("extraction-queued-1")).toBeVisible();
  await expect(page.getByTestId("extraction-full-region")).toBeVisible();
  await page.screenshot({ path: "generated-artifacts/extraction-confirmed-regions.jpg" });
  await page.getByTestId("extraction-setup-next").click();
  await expect(page.getByTestId("extraction-name")).toBeVisible();
  // Step 2 opens zoomed in to short margins around the trimmed clip, and supports collapsing fine-tune controls.
  await expect(page.getByTestId("extraction-zoom-label")).not.toContainText("1.0×");
  await page.getByTestId("extraction-show-all").click();
  await expect(page.getByTestId("extraction-zoom-label")).toContainText("1.0×");
  await page.getByTestId("extraction-fine-edit-toggle").click();
  await expect(page.getByTestId("extraction-waveform")).toHaveCount(0);
  await expect(page.getByTestId("extraction-fine-edit-summary")).toBeVisible();
  await expect(page.getByTestId("extraction-processed-waveform")).toBeVisible();
  await expect(page.getByTestId("extraction-effect-rack")).toBeVisible();
  await page.getByTestId("extraction-name").fill("First tap");
  await page.getByTestId("extraction-effect-add").click();
  await page.getByTestId("extraction-effect-pick-eq").click();
  await page.getByTestId("effect-eq-low-inc").click();
  await page.getByTestId("extraction-original").click();
  await expect(page.getByTestId("extraction-playing")).toBeVisible();
  await page.getByTestId("extraction-processed").click();
  await expect(page.getByTestId("extraction-playing")).toBeVisible();
  await page.getByTestId("extraction-stop").click();
  await page.getByTestId("extraction-edit-clip-1").click();
  await page.getByTestId("extraction-name").fill("Second tap");
  // The second clip opens with fine-tuning shown; effects are behind it.
  await page.getByTestId("extraction-fine-edit-toggle").click();
  await page.getByTestId("extraction-effect-add").click();
  await page.getByTestId("extraction-effect-pick-compressor").click();
  await page.getByTestId("extraction-setup-next").click();
  await page.getByTestId("extraction-setup-complete").click();
  await expect(page.getByTestId("sound-library")).toBeVisible({ timeout: 30000 });
  const saved = await records(page);
  expect(saved).toHaveLength(2); expect(saved[0].sourceDuration).toBeCloseTo(6.3); expect(saved[1].sourceDuration).toBeCloseTo(6.3);
  expect(saved[0].sourceUri).not.toBe(saved[1].sourceUri);
  expect(saved[0].effects.chain?.[0]?.type).toBe("eq"); expect(saved[1].effects.chain?.[0]?.type).toBe("compressor");
  expect(await records(page, "metronome_custom_sound_sets")).toEqual({});
  for (const sound of saved) await page.getByTestId(`library-select-${sound.id}`).click();
  await page.getByTestId("library-group-name").fill("My library set");
  await page.getByTestId("library-save-group").click();
  await expect.poll(async () => (await records(page, "metronome_sound_library_groups_v1")).length).toBe(1);
  expect(await records(page, "metronome_custom_sound_sets")).toEqual({});
  await page.getByTestId(`library-convert-${saved[0].id}`).click();
  await page.getByTestId("library-metronome-name").fill("Optional metronome");
  for (const role of ["strong", "accent", "normal"]) {
    await page.getByTestId(`library-role-${role}`).click();
    await page.getByTestId(`library-role-sound-${saved[0].id}`).click();
  }
  await page.getByTestId("library-create-metronome").click();
  await expect(page.getByTestId("library-metronome-builder")).toHaveCount(0);
  expect((await records(page, "metronome_custom_sound_sets")).custom1.name).toBe("Optional metronome");
  await page.getByTestId(`library-edit-${saved[0].id}`).click();
  await expect(page.getByTestId("extraction-name")).toHaveValue("First tap");
  await page.getByTestId("extraction-fine-edit-toggle").click();
  await expect(page.getByTestId("extraction-effect-tab-0")).toBeVisible();
  await page.getByTestId("extraction-setup-discard").click();
  await expect(page.getByTestId("sound-library")).toBeVisible();
  for (const sound of saved) await page.getByTestId(`library-select-${sound.id}`).click();
  await page.getByTestId("library-use-pads").click();
  await expect(page.getByTestId("sound-library")).toHaveCount(0);
  await page.getByTestId("drum-kit-save").click();
  await expect.poll(async () => (await records(page, "@drum_kit_mapping_v1")).slice(0, 2)
    .map((pad: { source: { name: string } }) => pad?.source?.name)).toEqual(["First tap", "Second tap"]);
  expect((await records(page, "@drum_kit_mapping_v1"))[0].source.uri).not.toContain("pulfors-draft-file:");
});
test("manual fallback, overlapping regions, draft resume and independent editing remain available", async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem("metronome_language", "ko"); });
  await page.goto("/", { waitUntil: "domcontentloaded" }); await openLibrary(page); await importFixture(page, true);
  await select(page, "5", "5.3"); await page.getByTestId("extraction-findHits").click();
  await expect(page.getByTestId("extraction-chooseManually")).toBeVisible();
  await page.getByTestId("extraction-chooseManually").click();
  await page.getByTestId("extraction-confirm-region").click();
  await select(page, "5.1", "5.4"); await page.getByTestId("extraction-confirm-region").click();
  await expect(page.getByTestId("extraction-queued-1")).toBeVisible();
  await page.getByTestId("extraction-close").click();
  await page.getByTestId("drum-sound-library").click();
  await expect(page.getByTestId("extraction-edit-clip-1")).toBeVisible();
  await page.getByTestId("extraction-edit-clip-1").click();
  await page.getByTestId("extraction-name").fill("겹친 두 번째 구간");
  await expect(page.getByTestId("extraction-zoom-label")).toContainText("배율");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByTestId("extraction-setup-next").click();
  await page.getByTestId("extraction-setup-complete").click();
  await expect(page.getByTestId("sound-library")).toBeVisible();
  expect((await records(page)).map((sound: { name: string }) => sound.name)).toContain("겹친 두 번째 구간");
});
test("microphone recording opens the same region editor", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" }); await openLibrary(page);
  await page.getByTestId("library-new").click(); await page.getByTestId("extraction-record").click();
  await expect(page.getByTestId("extraction-stopRecording")).toBeVisible();
  await page.waitForTimeout(1500); await page.getByTestId("extraction-stopRecording").click();
  await expect(page.getByTestId("extraction-waveform")).toBeVisible({ timeout: 30000 });
});
test("supported local video decodes to a waveform without uploading", async ({ page }) => {
  test.skip(!process.env.EXTRACTION_VIDEO_FIXTURE, "Supply a local video fixture to exercise the browser codec.");
  await page.goto("/", { waitUntil: "domcontentloaded" }); await openLibrary(page); await page.getByTestId("library-new").click();
  const chosen = page.waitForEvent("filechooser"); await page.getByTestId("extraction-video").click();
  await (await chosen).setFiles(process.env.EXTRACTION_VIDEO_FIXTURE!);
  await expect(page.getByTestId("extraction-waveform")).toBeVisible({ timeout: 30000 });
});
