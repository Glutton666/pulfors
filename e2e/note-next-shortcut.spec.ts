import { expect, test } from "@playwright/test";

test("Enter reserves a measure end, double Enter skips exactly one queue entry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    const entry = (label: string, i: number) => ({
      id: `shortcut-${i}`, label, createdAt: i, mode: "beat", bpm: 60,
      beatsPerMeasure: 4, beatTypes: ["strong", "normal", "normal", "normal"],
      beatSubdivisions: {}, subdivisionPattern: [], barRepeats: {}, barLoopMode: "loop",
    });
    localStorage.setItem("practice_book", JSON.stringify([{
      ...entry("Shortcut queue", 0), id: "shortcut-queue", mode: "note", notePlayMode: "once",
      noteQueueEntries: ["Shortcut one", "Shortcut two", "Shortcut three", "Shortcut four"].map(entry),
    }]));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("mode-cycle-label").click({ timeout: 60000 });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  const saved = page.getByTestId("practice-grid-shortcut-queue");
  await expect(page.getByTestId("practice-view-toggle")).toBeVisible();
  if (!await saved.isVisible()) await page.getByTestId("practice-view-toggle").click();
  await saved.click();
  await page.getByTestId("note-play-button").click();
  await expect(page.getByTestId("note-playing-title")).toHaveText("Shortcut one");
  await page.getByTestId("note-play-button").evaluate((element) => (element as HTMLElement).blur());
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("note-playing-title")).toHaveText("Shortcut two");
  await expect(page.getByTestId("note-next-pending")).toHaveCount(0);
  await page.waitForTimeout(350);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("note-next-pending")).toHaveText("Next at measure end");
  await expect(page.getByTestId("note-playing-title")).toHaveText("Shortcut two");
  await page.screenshot({ path: "generated-artifacts/note-next-pending.png" });
  await expect(page.getByTestId("note-playing-title")).toHaveText("Shortcut three", { timeout: 7000 });
  await expect(page.getByTestId("note-next-pending")).toHaveCount(0);
  await page.getByTestId("note-play-button").click();
});
