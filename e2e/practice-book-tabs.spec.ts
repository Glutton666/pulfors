import { expect, test, type Page } from "@playwright/test";

const preset = (id: string, mode: "beat" | "bar" | "note" | "rhythm") => ({
  id, label: `Saved ${mode}`, mode, createdAt: 1,
  bpm: 96, beatsPerMeasure: 4, beatTypes: ["strong", "normal", "normal", "normal"],
  beatSubdivisions: {}, barRepeats: {}, barLoopMode: "loop", subdivisionPattern: [],
});
const notebook = {
  id: "book-staff", title: "My saved staff", updatedAt: 2,
  pages: [{ id: "p", staffCount: 7, strokes: [],
    stamps: [{ id: "saved-note", glyph: "quarter", x: 150, y: 102, size: 26 }] }],
};

async function openBook(page: Page, populated = false) {
  await page.addInitScript(({ entries, note }) => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("practice_book", JSON.stringify(entries));
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify(note ? [note] : []));
  }, {
    entries: populated ? ["beat", "bar", "note", "rhythm"].map((mode) => preset(mode, mode as "beat" | "bar" | "note" | "rhythm")) : [],
    note: populated ? notebook : null,
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("mode-cycle-label").click({ timeout: 60_000 });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("practice-book-screen")).toBeVisible();
}

test("empty practice book retains every mode tab, compact header, dial, save and import", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBook(page);
  for (const mode of ["all", "beat", "bar", "notebook", "note"]) {
    await page.getByTestId(`practice-tab-${mode}`).click();
    await expect(page.getByTestId(`practice-tab-${mode}`)).toHaveAttribute("aria-selected", "true");
  }
  await expect(page.getByTestId("practice-book-back")).toHaveCount(0);
  await expect(page.getByTestId("practice-save-current")).toBeVisible();
  await expect(page.getByTestId("practice-import")).toBeVisible();
  const header = await page.getByTestId("practice-book-mode-dial").boundingBox();
  expect(header!.y).toBeLessThan(30);
  await page.getByTestId("practice-book-mode-dial").click();
  await expect(page.getByTestId("mode-dial-fan")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("practice-book-screen")).toBeVisible();
  await page.screenshot({ path: "generated-artifacts/practice-book-empty-tabs.png" });
  for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(viewport);
    for (const mode of ["all", "beat", "bar", "notebook", "note"]) {
      await expect(page.getByTestId(`practice-tab-${mode}`)).toBeInViewport();
    }
    await expect(page.getByTestId("practice-save-current")).toBeInViewport();
    await expect(page.getByTestId("practice-import")).toBeInViewport();
  }
});

test("tabs filter presets, All retains rhythms, and Staff opens the original saved notebook", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBook(page, true);
  await expect(page.getByText("Saved rhythm", { exact: true })).toBeVisible();
  await expect(page.getByTestId("practice-notebook-book-staff")).toBeVisible();
  for (const mode of ["beat", "bar", "note"]) {
    await page.getByTestId(`practice-tab-${mode}`).click();
    await expect(page.getByText(`Saved ${mode}`, { exact: true })).toBeVisible();
    await expect(page.getByText("Saved rhythm", { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("practice-notebook-book-staff")).toHaveCount(0);
  }
  await page.getByTestId("practice-tab-notebook").click();
  await expect(page.getByTestId("practice-notebook-book-staff")).toBeVisible();
  await expect(page.getByText("Saved beat", { exact: true })).toHaveCount(0);
  await page.getByTestId("practice-view-toggle").click();
  await expect(page.getByTestId("practice-notebook-book-staff")).toBeVisible();
  await page.screenshot({ path: "generated-artifacts/practice-book-staff-tab.png" });
  await page.getByTestId("practice-notebook-book-staff").click();
  await expect(page.getByTestId("practice-book-screen")).toHaveCount(0);
  await expect(page.getByTestId("notebook-drawing")).toBeVisible();
  await expect(page.getByTestId("notebook-stamp-saved-note")).toBeVisible();
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-library").click();
  await expect(page.getByTestId("notebook-title-input")).toHaveValue("My saved staff");
  const stored = await page.evaluate(() => {
    const keys = Object.keys(localStorage);
    const key = keys.find((key) => key.endsWith("lab_staff_notebooks_v1"))!;
    return JSON.parse(localStorage.getItem(key)!);
  });
  expect(stored).toHaveLength(1);
  expect(stored[0].id).toBe("book-staff");
});

test("saving settings and importing a preset still work after switching tabs", async ({ page }) => {
  await openBook(page);
  await page.getByTestId("practice-tab-beat").click();
  await page.getByTestId("practice-save-current").click();
  await page.getByPlaceholder(/Enter a name/).fill("New beat preset");
  await page.getByText("Save", { exact: true }).click();
  await expect(page.getByText("New beat preset", { exact: true })).toBeVisible();
  await page.getByTestId("practice-tab-all").click();
  const fileChooser = page.waitForEvent("filechooser");
  await page.getByTestId("practice-import").click();
  await (await fileChooser).setFiles({
    name: "preset.metronome-practice.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      _meta: { app: "metronome", type: "practice_entry", createdAt: new Date().toISOString() },
      entry: { ...preset("imported", "bar"), label: "Imported bar preset" },
    })),
  });
  await expect(page.getByText("Practice preset imported", { exact: true })).toBeVisible();
  await page.getByText("OK", { exact: true }).click();
  await page.getByTestId("practice-tab-bar").click();
  await expect(page.getByText("Imported bar preset", { exact: true })).toBeVisible();
});
