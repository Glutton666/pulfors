import { expect, test, type Page } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";

test.use({
  baseURL: process.env.SETTINGS_TEST_URL,
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  isMobile: false, hasTouch: false,
});
test.setTimeout(100000);
async function next(page: Page) {
  await page.getByTestId("mode-cycle-label").click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
}
test("media attachments require a playback choice and only the chosen player starts", async ({ page }) => {
  await unlockPremium(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("practice_book", JSON.stringify([{
      id: "media-beat", label: "Keep media", createdAt: 1, mode: "beat", bpm: 120,
      beatsPerMeasure: 2, beatTypes: ["strong", "normal"], beatSubdivisions: {}, barRepeats: {},
      subdivisionPattern: [], barLoopMode: "loop",
      noteVideo: { source: { kind: "youtube", videoId: "dQw4w9WgXcQ" }, startSeconds: 0,
        firstBeatSeconds: 0, offsetMs: 0, countInMeasures: 0, volume: .5 },
    }]));
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
      id: "media-sheet", title: "Media sheet", updatedAt: 1,
      settings: { bpm: 120, beatsPerMeasure: 1, notationMeter: { beats: 4, unit: 4 }, measuresPerRow: 2,
        lineUnit: "measure", follow: true, playbackZoom: 1, random: false, offsetX: 0, offsetY: 0, snap: true },
      pages: [{ id: "p0", staffCount: 6, strokes: [], stamps: [] }],
    }]));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  await page.keyboard.press("Alt+4");
  await page.getByTestId("load-note-practice-sources").click();
  await page.getByRole("checkbox", { name: /Keep media/ }).click();
  await page.getByRole("button", { name: "Load selected" }).click();
  await page.getByTestId("note-queue-source").getByText("Keep media", { exact: true }).click();
  await page.getByTestId("note-item-attachment-0").click();
  await page.getByTestId("note-attachment-notebook").click();
  await page.getByTestId("note-notebook-doc-media-sheet").click();
  await expect(page.getByTestId("note-notebook-apply")).toBeDisabled();
  await page.getByTestId("note-notebook-play-score").click();
  await page.screenshot({ path: "generated-artifacts/notebook-playback-choice.png" });
  await page.getByTestId("note-notebook-apply").click();
  await page.getByTestId("note-play-button").click();
  await expect(page.getByTestId("note-notebook-playback")).toBeVisible();
  await expect(page.getByTestId("note-video-stage")).toHaveCount(0);
  await page.getByTestId("note-play-button").click();
  await page.getByTestId("note-item-notebook-0").click();
  await expect(page.getByTestId("note-notebook-play-score")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("note-notebook-play-media").click();
  await page.getByTestId("note-notebook-apply").click();
  await page.getByTestId("save-note-mode").click();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith("practice_book"))
    .flatMap((key) => JSON.parse(localStorage.getItem(key) ?? "[]"))
    .find((item) => item.mode === "note")?.noteQueueEntries?.[0])).toMatchObject({
      mode: "beat", noteVideo: { source: { kind: "youtube" } }, queueNotebook: { playbackSource: "media" },
    });
  await page.getByTestId("note-play-button").click();
  await expect(page.getByTestId("note-video-stage")).toBeVisible();
  await expect(page.getByTestId("note-notebook-playback")).toHaveCount(0);
});
test("mode-specific chrome and tabs survive short landscape; a selected Beat keeps its source when a score is attached", async ({ page }) => {
  await unlockPremium(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    if (localStorage.getItem("screen_revision_seed")) return;
    localStorage.setItem("screen_revision_seed", "1");
    localStorage.setItem("metronome_settings", JSON.stringify({ showLandscapeImage: false }));
    localStorage.setItem("practice_book", JSON.stringify([{
      id: "selected-beat", label: "Keep my Beat", createdAt: 1, mode: "beat", bpm: 240,
      beatsPerMeasure: 2, beatTypes: ["strong", "normal"], beatSubdivisions: {}, barRepeats: {},
      subdivisionPattern: [], barLoopMode: "loop",
    }]));
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
      id: "attachment", title: "Attached sheet", updatedAt: 1,
      settings: { bpm: 84, beatsPerMeasure: 1, notationMeter: { beats: 2, unit: 4 }, measuresPerRow: 2,
        lineUnit: "measure", follow: true, playbackZoom: 1, random: false, offsetX: 0, offsetY: 0, snap: true, showBarlines: true },
      pages: [{ id: "p0", staffCount: 2, strokes: [], stamps: [] }, { id: "p1", staffCount: 2, strokes: [], stamps: [] }],
    }]));
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("panel-toggle")).toBeVisible({ timeout: 60000 });
  for (const viewport of [{ width: 844, height: 390 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await expect(page.getByTestId("landscape-panel-toggle")).toBeVisible();
    await expect(page.getByTestId("open-bar-mode")).toHaveCount(0);
    await expect(page.getByTestId("open-note-mode")).toHaveCount(0);
    await page.getByTestId("open-beat-settings").first().click();
    await expect(page.getByTestId("settings-beat-direction")).toBeVisible();
    await page.getByRole("button", { name: /Keyboard|키보드/i, exact: true }).scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: /Keyboard|키보드/i, exact: true }).click();
    await page.getByTestId("settings-close").click();
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await next(page); // Bar
  await expect(page.getByTestId("landscape-panel-toggle")).toHaveCount(0);
  await page.getByTestId("open-bar-settings").click();
  await page.getByRole("button", { name: /Practice|연습장/i }).first().scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: /Practice|연습장/i }).first().click();
  await expect(page.getByTestId("embedded-practice-book")).toBeVisible();
  await page.getByRole("button", { name: /Keyboard|키보드/i, exact: true }).scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: /Keyboard|키보드/i, exact: true }).click();
  await expect(page.locator('[data-testid^="settings-keyboard-"]').first()).toBeVisible();
  await expect.poll(() => page.locator('[data-testid^="settings-keyboard-"]').first().evaluate((element) => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      if (Number(getComputedStyle(node).opacity) < .9) return false;
    }
    return true;
  })).toBe(true);
  await page.waitForTimeout(400);
  await page.screenshot({ path: "generated-artifacts/bar-settings-landscape.png" });
  await page.getByTestId("settings-close").click();
  await next(page); // Notebook
  await expect(page.getByTestId("landscape-panel-toggle")).toHaveCount(0);
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-settings").click();
  await page.getByTestId("notebook-settings-tab-sound").click();
  await expect(page.getByTestId("notebook-settings-bpm")).toBeVisible();
  await page.getByTestId("notebook-panel-close").click();
  await next(page); // Note
  await expect(page.getByTestId("landscape-panel-toggle")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("load-note-practice-sources").click();
  await page.getByRole("checkbox", { name: /Keep my Beat/ }).click();
  await page.getByRole("button", { name: "Load selected" }).click();
  await page.getByTestId("note-queue-source").getByText("Keep my Beat", { exact: true }).click();
  await page.getByTestId("note-item-attachment-0").click();
  await page.getByTestId("note-attachment-notebook").click();
  await page.getByTestId("note-notebook-doc-attachment").click();
  await page.getByTestId("note-notebook-rows-1").click();
  await page.getByTestId("note-notebook-measures-2").click();
  await page.getByTestId("note-notebook-barlines").locator("input").uncheck();
  await page.getByTestId("note-notebook-apply").click();
  await expect(page.getByTestId("note-queue-item-0")).toContainText("Keep my Beat");
  await expect(page.getByTestId("note-queue-item-0")).toContainText("Repeat until Next");
  await page.getByTestId("save-note-mode").click();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith("practice_book"))
    .flatMap((key) => JSON.parse(localStorage.getItem(key) ?? "[]"))
    .find((item) => item.mode === "note")?.noteQueueEntries?.[0])).toMatchObject({
      mode: "beat", bpm: 240, queueNotebook: { rows: 1, measures: 2, showBarlines: false },
    });
  await page.getByTestId("note-play-button").click();
  const paper = page.getByTestId("note-notebook-paper");
  await expect(paper).toHaveAttribute("data-row", "2");
  await expect(paper).toHaveAttribute("data-page", "2");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(paper).toHaveAttribute("data-page", "2");
  await page.screenshot({ path: "generated-artifacts/attached-notebook-landscape.png" });
  await page.getByTestId("note-play-button").click();
  await page.getByTestId("note-item-notebook-0").click();
  await expect(page.getByTestId("note-notebook-edit-media")).toHaveText("Add media");
  await page.getByTestId("note-notebook-detach").click();
  await expect(page.getByTestId("note-queue-item-0")).toContainText("Keep my Beat");
  await expect(page.getByTestId("note-item-notebook-0")).toHaveCount(0);
  expect(errors).toEqual([]);
});
