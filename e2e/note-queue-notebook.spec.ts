import { expect, test, type Page } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

test.beforeEach(({ page }) => unlockPremium(page));

async function select(page: Page, ...labels: string[]) {
  await page.getByTestId("mode-cycle-label").click();
  const dial = page.getByTestId("mode-dial-touch-frame");
  for (const label of labels) {
    await page.keyboard.press("ArrowRight");
    await expect(dial).toHaveAttribute("aria-valuetext", new RegExp(label, "i"));
  }
  await page.keyboard.press("Enter");
  await expect(dial).toHaveCount(0);
}

test("adds a saved notebook through the attachment area, allows scaled counts, and follows across pages", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const probe = window as Window & { notebookAudioStarts?: number };
    probe.notebookAudioStarts = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      if (document.querySelector('[data-testid="note-notebook-playback"]')) probe.notebookAudioStarts!++;
      return start.apply(this, args);
    };
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    if (localStorage.getItem("notebook_queue_seed")) return;
    localStorage.setItem("notebook_queue_seed", "1");
    localStorage.setItem("practice_book", JSON.stringify([{
      id: "old-score-item", scoreId: "old-score", label: "Archived score", createdAt: 1, mode: "score", bpm: 120,
      beatsPerMeasure: 1, beatTypes: ["normal"], beatSubdivisions: {}, subdivisionPattern: [], barRepeats: {}, barLoopMode: "once",
    }]));
    const source = {
      id: "written-bar", label: "Written Bar", createdAt: 1, mode: "bar", bpm: 120,
      beatsPerMeasure: 2, beatTypes: ["strong", "normal"], beatSubdivisions: { "1": ["normal", "normal"] },
      subdivisionPattern: [], barRepeats: {}, barLoopMode: "loop",
      loopBlocks: [{ startBeat: 0, endBeat: 1, type: "count", value: 2 }],
    };
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
      id: "written", title: "Written sample", updatedAt: 1,
      settings: { bpm: 120, beatsPerMeasure: 2, notationMeter: { beats: 2, unit: 4 }, measuresPerRow: 2,
        lineUnit: "measure", follow: true, playbackZoom: 1, random: false, offsetX: 0, offsetY: 0, snap: true, showBarlines: true, source },
      pages: [{ id: "page", staffCount: 4, strokes: [], stamps: [{ id: "note1", glyph: "quarter", x: 180, y: 102, size: 22 }] },
        { id: "page2", staffCount: 2, strokes: [], stamps: [] }],
    }]));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  await select(page, "bar", "staff notebook");
  await expect(page.getByTestId("notebook-drawing")).toBeVisible();
  await expect(page.getByTestId("mode-cycle-label")).toHaveAccessibleName(/Staff notebook/);
  await select(page, "^Note$");
  await page.getByTestId("note-add-attachment").click();
  await page.getByTestId("note-attachment-notebook").click();
  await page.getByTestId("note-notebook-doc-written").click();
  await expect(page.getByTestId("note-notebook-measures-3")).toBeEnabled();
  await expect(page.getByTestId("note-notebook-fit-hint")).toContainText("scaling down");
  await page.getByTestId("note-notebook-rows-1").click();
  await page.getByTestId("note-notebook-measures-2").click();
  await page.getByTestId("note-notebook-apply").click();
  await page.getByTestId("note-item-notebook-0").click();
  await expect(page.getByTestId("note-notebook-rows-1")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("note-notebook-cancel").click();
  await page.getByTestId("save-note-mode").click();
  const savedId = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith("practice_book"))
    .flatMap((key) => JSON.parse(localStorage.getItem(key) ?? "[]"))
    .find((row) => row.mode === "note" && row.noteQueueEntries?.[0]?.queueNotebook?.measures === 2)?.id ?? null);
  await expect.poll(savedId).not.toBeNull();
  const id = await savedId();
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.endsWith("lab_staff_notebooks_v1")) localStorage.removeItem(key);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  await page.getByTestId("mode-cycle-label").click();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Archived score", { exact: true })).toHaveCount(0);
  const saved = page.getByTestId(`practice-grid-${id}`);
  if (!(await saved.isVisible())) await page.getByTestId("practice-view-toggle").click();
  await saved.click();
  await page.getByTestId("note-play-button").click();
  const paper = page.getByTestId("note-notebook-paper");
  await expect(paper).toHaveAttribute("data-row", "1");
  await expect(paper).toHaveAttribute("data-measures", "2");
  await expect(paper).toHaveAttribute("data-rows", "1");
  await expect.poll(() => page.evaluate(() => (window as Window & { notebookAudioStarts?: number }).notebookAudioStarts)).toBeGreaterThan(0);
  await expect(paper).toHaveAttribute("data-row", "2", { timeout: 8000 });
  await expect(paper).toHaveAttribute("data-page", "2", { timeout: 10000 });
  await page.getByTestId("note-play-button").click();
  await expect(paper).toHaveCount(0);
});
