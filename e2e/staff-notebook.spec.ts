import { test, expect, type Page } from "@playwright/test";
import type { StaffNotebook } from "../lib/staff-notebook";
import { DEFAULT_NOTEBOOK_SETTINGS } from "../lib/staff-notebook";
import { SWIPE } from "../lib/notebook-swipe-entry";
import { readStored } from "./helpers/app";
import { unlockPremium } from "./helpers/premium";
if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });
}

test.beforeEach(({ page }) => unlockPremium(page));

for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`top page arrows navigate between tempo and shuffle at ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page);
    const previous = page.getByTestId("notebook-page-previous");
    const next = page.getByTestId("notebook-page-next");
    await expect(previous).toBeDisabled();
    await expect(next).toBeDisabled();
    await openSettings(page);
    await page.getByRole("button", { name: /(Add page|페이지 추가)$/ }).click();
    await page.getByTestId("notebook-panel-close").click();
    await expect(previous).toBeEnabled();
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(previous).toBeDisabled();
    await expect(next).toBeEnabled();
    await next.click();
    await expect(previous).toBeEnabled();
    await expect(next).toBeDisabled();
    const bpm = (await page.getByTestId("notebook-bpm").boundingBox())!;
    const p = (await previous.boundingBox())!, n = (await next.boundingBox())!;
    const shuffle = (await page.getByTestId("notebook-playback-random").boundingBox())!;
    expect(bpm.x + bpm.width).toBeLessThanOrEqual(p.x);
    expect(p.x + p.width).toBeLessThanOrEqual(n.x);
    expect(n.x + n.width).toBeLessThanOrEqual(shuffle.x);
    await expect(page.getByTestId("notebook-play")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `generated-artifacts/notebook-page-arrows-${viewport.width}.png` });
  });
}

test("instrument marks add an editable text box that saves and reopens", async ({ page }) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page); await chooseMode(page, "notes");
  await page.getByTestId("notebook-category-marks").click();
  await page.getByTestId("notebook-symbol-text-box").click();
  await expect(page.getByTestId("notebook-text-input")).toBeVisible();
  await page.getByTestId("notebook-text-input").fill("스네어\nPlay softly");
  await page.getByTestId("notebook-text-apply").click();
  await expect(page.getByTestId("notebook-text-box")).toContainText("스네어");
  await page.getByRole("button", { name: /Close editor|편집기 닫기/ }).click();
  await page.screenshot({ path: "generated-artifacts/notebook-custom-text.png" });
  await openSettings(page);
  await page.getByRole("tab", { name: /Practice|연습장/ }).click();
  await saveNotebook(page);
  await closeNotice(page);
  const saved = await latestSavedNotebook(page);
  expect(saved.pages.flatMap((p) => p.stamps ?? []).find((s) => s.glyph === "text")?.text).toBe("스네어\nPlay softly");
  await openSaved(page, saved.title);
  await page.getByTestId("notebook-panel-close").click();
  await expect(page.getByTestId("notebook-text-box")).toContainText("Play softly");
});

test("overlapping notebook notes merge without a question and briefly highlight both notes", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.addInitScript((defaults) => localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
    id: "merge-notes", title: "Merge notes", updatedAt: 1,
    settings: { ...defaults, autoSpacing: false, snap: false, rowsPerPage: 4 },
    pages: [{ id: "merge-page", staffCount: 4, strokes: [], stamps: [
      { id: "merge-a", glyph: "quarter", x: 200, y: 102, size: 26 },
      { id: "merge-b", glyph: "quarter", x: 300, y: 90, size: 26 },
    ] }],
  }])), DEFAULT_NOTEBOOK_SETTINGS);
  await openNotebook(page);
  await openSettings(page);
  await openSaved(page, "Merge notes");
  await page.getByTestId("notebook-panel-close").click();
  await chooseMode(page, "select");
  await paperDrag(page, { x: 300, y: 90 }, { x: 200, y: 90 });
  await page.getByTestId("notebook-drop-move").click();
  await expect(page.getByTestId("web-alert")).toHaveCount(0);
  await expect(page.getByTestId("notebook-note-merge-feedback")).toHaveCount(2);
  await expect(page.getByTestId("notebook-note-merge-feedback")).toHaveCount(0);
  await openSettings(page);
  await saveNotebook(page);
  await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
  const saved = await latestSavedNotebook(page);
  const a = saved.pages[0].stamps!.find((s) => s.id === "merge-a")!;
  const b = saved.pages[0].stamps!.find((s) => s.id === "merge-b")!;
  expect(a.chordId).toBeTruthy();
  expect(b.chordId).toBe(a.chordId);
  expect(b.x).toBe(a.x);
});

test("notebook keyboard writes once, moves across displayed rows, and uses the notebook clipboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page);
  const paper = page.getByTestId("notebook-drawing");
  const stamps = paper.locator('[data-testid^="notebook-stamp-"]');
  await page.keyboard.press("Backquote");
  await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Eraser|지우개/);
  await page.keyboard.press("Backquote");
  await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Pan|화면 이동/);
  await page.keyboard.press("Backquote");
  await expect(page.getByTestId("notebook-tool-select")).toBeVisible();
  await page.keyboard.press("Backquote");
  await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Pen|펜/);
  await page.keyboard.press("s");
  await page.keyboard.down("Digit3");
  await page.keyboard.down("Digit3");
  await page.keyboard.up("Digit3");
  await expect(stamps).toHaveCount(1);
  await expect(stamps.first().getByTestId("notebook-strong-mark")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  const cursor = paper.getByTestId("notebook-writing-cursor");
  await expect(cursor).toBeVisible();
  const cursorY = Number(await cursor.getAttribute("y"));
  await page.keyboard.press("m");
  await page.keyboard.press("Shift+4");
  await expect(stamps).toHaveCount(2);
  await expect(stamps.last().getByTestId("notebook-selection-highlight")).toHaveAttribute("y", String(cursorY - 16));
  await page.keyboard.press("Shift+9");
  await page.keyboard.press("n");
  await page.keyboard.press("5");
  await page.keyboard.press("5");
  await page.keyboard.press("Shift+0");
  await expect(page.getByTestId("notebook-tuplet-cancel")).toHaveCount(0);
  await expect(stamps).toHaveCount(4);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  await expect(stamps.first().getByTestId("notebook-selected-note-highlight")).toBeVisible();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Backspace");
  await expect(stamps).toHaveCount(3);
  await page.keyboard.press("Control+v");
  await expect(page.getByTestId("notebook-drop-actions")).toBeVisible();
  await page.getByTestId("notebook-drop-move").focus();
  await page.keyboard.press("Enter");
  await expect(stamps).toHaveCount(4);
  await page.keyboard.press("Meta+z");
  await expect(stamps).toHaveCount(3);
  await page.keyboard.press("Meta+Shift+z");
  await expect(stamps).toHaveCount(4);
  await page.keyboard.press("Control+s");
  await expect(page.getByText(/Notebook saved|저장했습니다/).last()).toBeVisible();
  await page.keyboard.press("Escape");
  const saved = await latestSavedNotebook(page);
  expect(saved.pages.flatMap((p) => p.stamps ?? []).some((s) => s.glyph === "rest-eighth" && s.dotted)).toBe(true);
});

test("notebook keyboard preserves modal, symbol-list, text input and focused-button ownership", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openNotebook(page);
  const stamps = page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]');
  const label = page.getByTestId("mode-cycle-label");
  await label.click();
  await expect(page.getByTestId("mode-dial-touch-frame")).toBeVisible();
  await page.keyboard.press("3");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("mode-dial-touch-frame")).toHaveCount(0);
  await expect(stamps).toHaveCount(0);
  await page.keyboard.press("q");
  await page.keyboard.press("Semicolon");
  const drawer = page.getByTestId("notebook-symbol-drawer");
  await expect(drawer.getByTestId("notebook-symbol-clef-treble")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(drawer.getByTestId("notebook-symbol-clef-bass")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("notebook-clef-bass").first()).toBeVisible();
  await expect(stamps).toHaveCount(1);
  await page.keyboard.press("w");
  await page.keyboard.press("Semicolon");
  await expect(drawer.getByTestId("notebook-symbol-meter-picker")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("notebook-meter-preview")).toBeVisible();
  await page.keyboard.press("3");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("notebook-meter-preview")).toHaveCount(0);
  await expect(stamps).toHaveCount(1);
  await openSettings(page);
  await settingsTab(page, "practice");
  const title = titleInput(page);
  await title.scrollIntoViewIfNeeded();
  await title.fill("연습 노트");
  await page.keyboard.insertText(" 한글");
  await title.press("End");
  await title.press("3");
  await title.press("Backspace");
  await expect(title).toHaveValue("연습 노트 한글");
  await title.evaluate((input) => input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "Digit3", key: "3", isComposing: true })));
  await title.press("Control+s");
  await expect(stamps).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("notebook-panel-close")).toHaveCount(0);
  await expect(page.getByTestId("notebook-workspace")).toBeVisible();
  // Closing the panel hands focus back one frame later; wait, or it takes the focus set below.
  await expect(page.getByTestId("notebook-right-toggle")).toBeFocused();
  const toggle = page.getByTestId("notebook-playback-collapse");
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAccessibleName(/Expand playback controls|재생바 펼치기/);
  await expect(page.getByTestId("notebook-bpm")).toHaveCount(0);
  await expect(page.getByTestId("notebook-play")).toHaveAccessibleName(/Play|재생/);
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("notebook-playback-random")).toBeFocused();
  await toggle.click();
  await toggle.blur();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("notebook-play").first()).toHaveAccessibleName(/Stop|정지/);
  await page.keyboard.press("3");
  await expect(page.getByTestId("notebook-play").first()).toHaveAccessibleName(/Play|재생/);
  await expect(stamps).toHaveCount(1);
  await page.keyboard.press("3");
  await expect(stamps).toHaveCount(2);
});

test("notebook shortcuts can be rebound without global conflicts and restored across reloads", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openNotebook(page);
  await page.keyboard.press("Shift+Slash");
  const dialog = page.getByTestId("notebook-keyboard-dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await openSettings(page);
  await settingsTab(page, "keyboard");
  await page.getByTestId("notebook-keyboard-edit").click();
  const tool = page.getByTestId("notebook-rebind-tool");
  await tool.click();
  await page.keyboard.press("s");
  await expect(page.getByTestId("notebook-keyboard-message")).toBeVisible();
  await page.keyboard.press("p"); // Practice Book owns P elsewhere, not here.
  await expect(tool).toContainText("P");
  await tool.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId("notebook-keyboard-listening")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("notebook-keyboard-edit")).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await enterNotebook(page);
  await page.keyboard.press("p");
  await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Eraser|지우개/);
  await openSettings(page);
  await settingsTab(page, "keyboard");
  await page.getByTestId("notebook-keyboard-edit").click();
  await page.getByTestId("notebook-keyboard-reset").click();
  await expect(tool).toContainText("`");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backquote");
  await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Pan|화면 이동/);
});

test("notebook cancels note or M entry without placing a glyph and keeps compact history open", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page);
  await chooseMode(page, "notes");
  const count = page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]');
  await expect(page.getByTestId("notebook-rest-tile")).toHaveCount(0);
  await swipeNote(page, { role: 3, cancel: true });
  await expect(count).toHaveCount(0);
  await page.getByTestId("notebook-tools-handle").press("Home");
  const noteOrigin = (await page.getByTestId("notebook-note-tile").boundingBox())!;
  await page.mouse.move(noteOrigin.x + noteOrigin.width / 2, noteOrigin.y + noteOrigin.height / 2);
  await page.mouse.down();
  await expect(page.getByTestId("notebook-swipe-entry")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(count).toHaveCount(0);
  await page.keyboard.press("3");
  await page.keyboard.press("3");
  const more = page.getByTestId("notebook-note-more");
  const menu = page.getByTestId("notebook-note-more-menu");
  await more.click();
  for (const direction of ["undo", "undo", "redo", "redo"]) {
    await page.getByTestId(`notebook-note-${direction}`).click();
    await expect(menu).toBeVisible();
  }
  await expect(count).toHaveCount(2);
  await more.click();
  await expect(menu).toHaveCount(0);
  await more.click();
  await page.getByTestId("notebook-bpm").click();
  await expect(menu).toHaveCount(0);
});

test("ink vertical drag selects a tool and cumulative right swipe opens that tool's settings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page);
  const origin = (await page.getByTestId("notebook-ink-tool").boundingBox())!;
  await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(450);
  const erase = (await page.getByTestId("notebook-tool-erase").boundingBox())!;
  const x = erase.x + erase.width / 2, y = erase.y + erase.height / 2;
  await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.move(x + 70, y, { steps: 14 });
  await page.mouse.up();
  await expect(page.getByTestId("notebook-ink-options")).toBeVisible();
  await expect(page.getByTestId("notebook-eraser-partial")).toBeVisible();
  await page.getByTestId("notebook-eraser-partial").click();
  await page.getByTestId("notebook-ink-options-close").click();
  await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Eraser|지우개/);
  await page.screenshot({ path: "generated-artifacts/notebook-vertical-tool-gesture.png" });
});

test("portrait folds to one or two measures without changing wide layouts or losing notation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLegacyMeasureCount(page, 4);
  await expect(page.getByTestId("notebook-measures-per-row")).toHaveCount(0);
  await expect(page.getByTestId("notebook-line-unit-phrase")).toHaveCount(0);
  await settingsTab(page, "theme");
  await page.getByTestId("notebook-show-barlines").click();
  await page.getByTestId("notebook-panel-close").click();
  await expect(page.getByTestId("notebook-auto-barline")).toHaveCount(0);
  const paper = (await page.getByTestId("notebook-drawing").boundingBox())!;
  const staff = (await page.getByTestId("notebook-drawing").locator("line").first().boundingBox())!;
  expect(staff.x + staff.width).toBeLessThanOrEqual(paper.x + paper.width + 1);
  await page.mouse.move(paper.x + paper.width / 2, paper.y + 200);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 1000);
  await page.keyboard.up("Control");
  await expect(page.getByTestId("notebook-ink-zoom")).toHaveText("50%");
  for (let i = 0; i < 8; i++) await page.getByTestId("notebook-ink-zoom-out").click();
  await expect(page.getByTestId("notebook-ink-zoom")).toHaveText("50%");
  expect(await page.getByTestId("notebook-auto-barline").count()).toBeGreaterThan(0);
  await page.screenshot({ path: "generated-artifacts/notebook-portrait-two-measures.png" });
  await page.setViewportSize({ width: 844, height: 390 });
  await openSettings(page);
  await page.getByTestId("notebook-paper-zoom").fill("100");
  await page.getByTestId("notebook-paper-zoom").press("Enter");
  await page.getByTestId("notebook-panel-close").click();
  // Original four-bar geometry returns; display folding never overwrites settings.
  const bars = page.getByTestId("notebook-auto-barline");
  const firstY = await bars.first().getAttribute("y1");
  expect((await bars.evaluateAll((nodes, y) => nodes.filter((node) => node.getAttribute("y1") === y).length, firstY))).toBe(3);
  await page.setViewportSize({ width: 768, height: 1024 });
  const tabletY = await bars.first().getAttribute("y1");
  expect(await bars.evaluateAll((nodes, y) => nodes.filter((node) => node.getAttribute("y1") === y).length, tabletY)).toBe(3);
  await chooseMode(page, "notes");
  await chooseGlyph(page, "clef-treble");
  await chooseGlyph(page, "time-6-8");
  await expect(page.getByTestId("notebook-clef-treble").first()).toBeVisible();
  await expect(page.getByTestId("notebook-inherited-clef").first()).toBeVisible();
  await expect(page.locator('[data-testid^="notebook-stamp-"]').getByTestId("notebook-meter-glyph")).toHaveCount(1);
});

test("meter wheel swipes, previews, and saves changes at the first bar of the targeted row", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openNotebook(page);
  await chooseMode(page, "notes");
  const paper = page.getByTestId("notebook-drawing");
  const clickStaff = async (row: number) => {
    const rule = paper.locator('line[stroke="#141414"]').nth(row * 5 + 2);
    await rule.scrollIntoViewIfNeeded();
    const box = (await rule.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.28, box.y);
  };
  await clickStaff(1);
  await page.getByTestId("notebook-category-marks").click();
  await page.getByTestId("notebook-symbol-meter-picker").click();
  const wheel = (await page.getByTestId("notebook-meter-numerator").boundingBox())!;
  await page.mouse.move(wheel.x + wheel.width / 2, wheel.y + 87);
  await page.mouse.down();
  await page.mouse.move(wheel.x + wheel.width / 2, wheel.y - 9, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByTestId("notebook-meter-numerator-value")).toHaveText("7");
  await page.getByTestId("notebook-meter-denominator").press("ArrowUp");
  await expect(page.getByTestId("notebook-meter-preview")).toHaveAttribute("aria-label", "7/8");
  await expect(paper.getByTestId("notebook-meter-glyph")).toHaveCount(0);
  await page.getByTestId("notebook-meter-picker-apply").click();
  // One stored change; the rows below only repeat it in their header.
  const placedMeters = paper.locator('[data-testid^="notebook-stamp-"]').getByTestId("notebook-meter-glyph");
  await expect(placedMeters).toHaveCount(1);
  await clickStaff(2);
  await chooseGlyph(page, "time-3-4");
  await openSettings(page);
  await saveNotebook(page);
  await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
  await closeNotice(page);
  const [saved] = await storedNotes(page);
  expect(saved.pages[0].stamps?.map((s) => [s.glyph, s.y, s.sectionStart])).toEqual([
    ["time-7-8", 257, true], ["time-3-4", 412, true],
  ]);
  expect(saved.settings?.beatsPerMeasure).toBe(DEFAULT_NOTEBOOK_SETTINGS.beatsPerMeasure);
  await openSaved(page, saved.title);
  await page.getByTestId("notebook-panel-close").click();
  await expect(placedMeters).toHaveCount(2);
});

for (const folded of [true, false]) test(`tapping a section does not move it and dragging targets another measure (${folded ? "folded" : "wide"})`, async ({ page }) => {
  await page.setViewportSize(folded ? { width: 390, height: 960 } : { width: 1024, height: 768 });
  const reference: StaffNotebook = {
    id: "signature-hit", title: "Signature position", updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, autoSpacing: false, measuresPerRow: 3, rowsPerPage: 2 },
    pages: [{ id: "score", staffCount: 2, strokes: [], stamps: [
      { id: "first", glyph: "time-4-4", x: 80, y: 102, size: 26, measure: 0, sectionStart: true },
      { id: "second", glyph: "time-7-8", x: 38 + 824 / 3 + 42, y: 102, size: 26, measure: 1, sectionStart: true },
    ] }],
  };
  await page.addInitScript((n) => {
    if (!localStorage.getItem("lab_staff_notebooks_v1")) localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([n]));
  }, reference);
  await openNotebook(page);
  await openSettings(page);
  await openSaved(page, reference.title);
  await page.getByTestId("notebook-panel-close").click();
  await chooseMode(page, "notes");
  const second = page.getByTestId("notebook-stamp-second").getByTestId("notebook-meter-glyph");
  const first = page.getByTestId("notebook-stamp-first");
  const center = async () => {
    const box = (await second.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  await second.scrollIntoViewIfNeeded();
  const start = await center();
  await page.mouse.click(start.x + 3, start.y);
  await expect(first).toBeVisible();
  const selected = page.getByTestId("notebook-stamp-second").getByTestId("notebook-selection-highlight");
  await expect(selected).toBeVisible();
  expect((await center()).x).toBeCloseTo(start.x);
  expect((await center()).y).toBeCloseTo(start.y);
  const save = async () => {
    await openSettings(page);
    await saveNotebook(page);
    await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
    await closeNotice(page);
    await page.getByTestId("notebook-panel-close").click();
    return (await storedNotes(page))[0].pages[0].stamps;
  };
  expect(await save()).toEqual(reference.pages[0].stamps);
  const rule = page.getByTestId("notebook-drawing").locator('line[stroke="#141414"]').nth(folded ? 12 : 2);
  const box = (await rule.boundingBox())!;
  const origin = await center();
  await page.mouse.move(origin.x + 3, origin.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * (folded ? 0.35 : 0.83), box.y, { steps: 12 });
  await page.mouse.up();
  const moved = await save();
  expect(moved?.find((s) => s.id === "first")).toEqual(reference.pages[0].stamps![0]);
  expect(moved?.find((s) => s.id === "second")).toMatchObject({ measure: 2, glyph: "time-7-8", sectionStart: true });
});

test("every intermediate ledger remains visible above and below the staff, including chords and later rows", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const reference: StaffNotebook = {
    id: "intermediate-ledgers", title: "Intermediate ledgers", updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, autoSpacing: false, rowsPerPage: 3, measuresPerRow: 1 },
    pages: [{ id: "ledger-page", staffCount: 3, strokes: [], stamps: [
      { id: "two-high", glyph: "quarter", x: 150, y: 54, size: 26 },
      { id: "three-high", glyph: "quarter", x: 330, y: 42, size: 26 },
      { id: "two-low", glyph: "quarter", x: 510, y: 150, size: 26 },
      { id: "next-high", glyph: "quarter", x: 150, y: 209, size: 26 },
      { id: "ghost-high", glyph: "quarter", role: "ghost", x: 330, y: 197, size: 26 },
      { id: "chord-high", glyph: "quarter", x: 510, y: 209, size: 26, chordId: "high-chord" },
      { id: "chord-higher", glyph: "quarter", x: 510, y: 197, size: 26, chordId: "high-chord" },
    ] }],
  };
  await page.addInitScript((ref) => {
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([ref]));
  }, reference);
  await openNotebook(page); await openSettings(page);
  await page.getByRole("tab", { name: /^(Practice|연습장)$/ }).click();
  await openSaved(page, reference.title);
  await page.getByTestId("notebook-panel-close").click();
  const paper = page.getByTestId("notebook-drawing");
  const ledgers = paper.getByTestId("notebook-ledger-line");
  await expect(ledgers).toHaveCount(15);
  const actual = await ledgers.evaluateAll(nodes => nodes.map(node => ({
    x: (Number(node.getAttribute("x1")) + Number(node.getAttribute("x2"))) / 2,
    y: Number(node.getAttribute("y1")),
  })));
  await page.screenshot({ path: "generated-artifacts/notebook-intermediate-ledgers.png" });
  // The responsive paper can rescale x coordinates when the notebook opens.
  const columns = [...new Set(actual.map(line => line.x))].sort((a, b) => a - b);
  expect(columns).toHaveLength(3);
  const expected = [[54, 66, 209, 221], [42, 54, 66, 197, 209, 221], [138, 150, 197, 209, 221]];
  for (const [i, x] of columns.entries()) {
    expect(actual.filter(line => line.x === x).map(line => line.y).sort((a, b) => a - b)).toEqual(expected[i]);
  }
});

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`dragging below 32nd returns to role selection at ${viewport.width}`, async ({ page }) => {
    test.setTimeout(45000);
    await page.setViewportSize(viewport);
    await openNotebook(page); await chooseMode(page, "notes");
    const tile = (await page.getByTestId("notebook-note-origin").boundingBox())!;
    const x = tile.x + tile.width / 2, y = tile.y + tile.height / 2;
    const stage = page.getByTestId("notebook-swipe-entry");
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + SWIPE.enter + 2, y);
    await expect(stage).toHaveAttribute("data-stage", "role");
    if (await stage.getAttribute("data-settling") === "true")
      await moveToSwipeItem(page, "notebook-swipe-role-strong");
    const role = await moveToSwipeItem(page, "notebook-swipe-role-normal");
    await page.mouse.move(role.x, role.y - SWIPE.enter - 2);
    await expect(stage).toHaveAttribute("data-stage", "duration");
    await moveToSwipeItem(page, "notebook-swipe-duration-quarter");
    const shortest = await moveToSwipeItem(page, "notebook-swipe-duration-thirty_second");
    await expect(stage).toHaveAttribute("data-stage", "duration");
    await page.screenshot({ path: `generated-artifacts/notebook-duration-back-${viewport.width}.png` });
    const step = Number(await stage.getAttribute("data-duration-step"));
    await page.mouse.move(shortest.x, shortest.y + step / 2 + 4);
    await expect(stage).toHaveAttribute("data-stage", "role");
    await moveToSwipeItem(page, "notebook-swipe-role-normal");
    await page.mouse.move(role.x, role.y - SWIPE.enter - 2);
    await expect(stage).toHaveAttribute("data-stage", "duration");
    await moveToSwipeItem(page, "notebook-swipe-duration-thirty_second");
    await page.mouse.up();
    await expect(stage).toHaveCount(0);
    await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(1);
  });

  test(`vertical pitch drags ignore sideways drift until an intentional right turn at ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page); await chooseMode(page, "notes");
    const tile = (await page.getByTestId("notebook-note-origin").boundingBox())!;
    const start = { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 };
    const stage = page.getByTestId("notebook-swipe-entry");
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await expect(stage).toHaveAttribute("data-stage", "pitch");
    const preview = (await page.getByTestId("notebook-swipe-pitch").boundingBox())!;
    // Reproduce the reported mostly-upward path, not a perfectly straight drag.
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(start.x + 29 * i / 20, start.y - 160 * i / 20);
      await expect(stage).toHaveAttribute("data-stage", "pitch");
    }
    const moved = (await page.getByTestId("notebook-swipe-pitch").boundingBox())!;
    expect(moved.x).toBeCloseTo(preview.x);
    expect(moved.y).toBeCloseTo(preview.y);
    await page.mouse.move(start.x + 29, start.y - 190, { steps: 6 });
    await expect(stage).toHaveAttribute("data-stage", "pitch");
    await page.screenshot({ path: `generated-artifacts/notebook-vertical-drift-${viewport.width}.png` });
    await page.mouse.move(start.x + 61, start.y - 190, { steps: 8 });
    await expect(stage).toHaveAttribute("data-stage", "role");
    if (await stage.getAttribute("data-settling") === "true")
      await moveToSwipeItem(page, "notebook-swipe-role-strong");
    const role = await moveToSwipeItem(page, "notebook-swipe-role-normal");
    await expect(stage).toHaveAttribute("data-stage", "role");
    await page.mouse.move(role.x, role.y - SWIPE.enter - 2, { steps: 8 });
    await expect(stage).toHaveAttribute("data-stage", "duration");
    await moveToSwipeItem(page, "notebook-swipe-duration-quarter");
    await page.mouse.up();
    await expect(stage).toHaveCount(0);
    await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(1);
  });
}

test("one swipe places a raised strong dotted eighth exactly once at the chosen staff step", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page); await chooseMode(page, "notes");
  const paper = page.getByTestId("notebook-drawing");
  await swipeNote(page, { role: 1 });
  // pitch +2 steps, S, one step shorter than the remembered quarter, left push for the dot.
  await swipeNote(page, { pitch: 2, role: 0, duration: -1, dot: true });
  await expect(paper.locator('[data-testid^="notebook-stamp-"]')).toHaveCount(2);
  await expect(paper.getByTestId("notebook-strong-mark")).toHaveCount(1);
  await expect(paper.getByTestId("notebook-dot")).toHaveCount(1);
  await expect(page.getByTestId("notebook-swipe-entry")).toHaveCount(0);
  const [first, raised] = await noteHeads(page);
  expect(raised.x).toBeGreaterThan(first.x);
  expect(raised.y).toBeLessThan(first.y - 4);
  await page.screenshot({ path: "generated-artifacts/notebook-swipe-entry.png" });
});

test("swipe roles run S A N M; M writes a rest and stack does not apply to it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page); await chooseMode(page, "notes");
  await swipeNote(page, { role: 2, hold: async () => {
    await expect(page.getByTestId("notebook-swipe-summary")).toContainText(/Ghost|고스트/);
  } });
  await swipeNote(page, { role: 3, stack: true });
  await swipeNote(page, { role: 1 });
  const paper = page.getByTestId("notebook-drawing");
  await expect(paper.getByTestId("notebook-ghost-mark")).toHaveCount(1);
  await expect(paper.getByTestId("notebook-rest-outline")).toHaveCount(1);
  const [ghost, normal] = await noteHeads(page);
  const rest = (await paper.getByTestId("notebook-rest-outline").boundingBox())!;
  expect(ghost.x).toBeLessThan(rest.x);
  expect(rest.x + rest.width).toBeLessThan(normal.x);
});

test("stacked swipes still share one beat after left pitch drag becomes cancel", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page); await chooseMode(page, "notes");
  // Released in the stack zone: the next swipe joins the same beat.
  await swipeNote(page, { pitch: 2, role: 0, stack: true });
  await swipeNote(page, { pitch: -2, role: 1 });
  await swipeNote(page, { role: 1 });
  await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(3);
  const [stacked, joined, next] = await noteHeads(page);
  expect(Math.abs(joined.x - stacked.x)).toBeLessThan(1);
  expect(joined.y).toBeGreaterThan(stacked.y + 5);
  expect(next.x).toBeGreaterThan(joined.x + 5);
  await page.screenshot({ path: "generated-artifacts/notebook-swipe-chords.png" });
});

test("swipe entry cancels in its cancel area, on touch cancel, and with Escape without placing a glyph", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page); await chooseMode(page, "notes");
  const placed = page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]');
  await swipeNote(page, { role: 1, cancel: true });
  await expect(placed).toHaveCount(0);
  const tile = (await page.getByTestId("notebook-note-origin").boundingBox())!;
  const center = { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 };
  await page.mouse.move(center.x, center.y); await page.mouse.down();
  await expect(page.getByTestId("notebook-swipe-entry")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(placed).toHaveCount(0);
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [center] });
  await expect(page.getByTestId("notebook-swipe-entry")).toBeVisible();
  await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  await expect(page.getByTestId("notebook-swipe-entry")).toHaveCount(0);
  await expect(placed).toHaveCount(0);
  await expect(page.getByTestId("notebook-tuplet")).toHaveCSS("opacity", "1");
});

test("pitch left cancels and engraved role choices have back and cancel at their ends", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page); await chooseMode(page, "notes");
  const tile = (await page.getByTestId("notebook-note-origin").boundingBox())!;
  const x = tile.x + tile.width / 2, y = tile.y + tile.height / 2;
  const stage = page.getByTestId("notebook-swipe-entry");
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x, y - 60, { steps: 8 });
  await page.mouse.move(x - SWIPE.enter - 4, y - 60, { steps: 8 });
  await expect(page.getByTestId("notebook-swipe-cancel")).toHaveAttribute("data-hovered", "true");
  await page.mouse.up();
  await expect(stage).toHaveCount(0);
  await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(0);
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + SWIPE.enter + 2, y);
  await moveToSwipeItem(page, "notebook-swipe-role-strong");
  await expect(page.getByTestId("notebook-swipe-role-strong").getByTestId("notebook-strong-mark")).toHaveCount(1);
  await expect(page.getByTestId("notebook-swipe-role-ghost").getByTestId("notebook-ghost-mark")).toHaveCount(1);
  await expect(page.getByTestId("notebook-swipe-role-rest").getByTestId("notebook-rest-quarter")).toHaveCount(1);
  const back = (await page.getByTestId("notebook-swipe-back").boundingBox())!;
  const first = (await page.getByTestId("notebook-swipe-role-strong").boundingBox())!;
  const last = (await page.getByTestId("notebook-swipe-role-rest").boundingBox())!;
  const cancel = (await page.getByTestId("notebook-swipe-cancel").boundingBox())!;
  expect(back.x + back.width).toBeLessThan(first.x);
  expect(cancel.x).toBeGreaterThan(last.x + last.width);
  await page.screenshot({ path: "generated-artifacts/notebook-role-symbols.png" });
  await moveToSwipeItem(page, "notebook-swipe-back");
  await expect(stage).toHaveAttribute("data-stage", "pitch");
  await page.mouse.move(x, y - 40);
  await page.mouse.move(x + SWIPE.enter + 2, y - 40);
  await moveToSwipeItem(page, "notebook-swipe-role-strong");
  await moveToSwipeItem(page, "notebook-swipe-cancel");
  await expect(page.getByTestId("notebook-swipe-cancel")).toHaveAttribute("data-hovered", "true");
  await page.mouse.up();
  await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(0);
});

for (const viewport of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
  test(`swipe entry stages stay reachable and return from role to pitch at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page); await chooseMode(page, "notes");
    if (viewport.width > viewport.height) {
      const handle = (await page.getByTestId("notebook-tools-handle").boundingBox())!;
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2 - 55, handle.y + handle.height / 2 - 75, { steps: 12 }); await page.mouse.up();
    }
    const tile = (await page.getByTestId("notebook-note-origin").boundingBox())!;
    const x = tile.x + tile.width / 2, y = tile.y + tile.height / 2;
    const stage = page.getByTestId("notebook-swipe-entry");
    await page.mouse.move(x, y); await page.mouse.down();
    await expect(page.getByTestId("notebook-swipe-pitch")).toBeVisible();
    await page.mouse.move(x + SWIPE_E2E.enter + 2, y);
    await expect(stage).toHaveAttribute("data-stage", "role");
    for (const role of ["strong", "normal", "ghost", "rest"]) await expect(page.getByTestId(`notebook-swipe-role-${role}`)).toBeInViewport({ ratio: 1 });
    const fixedRoleBox = await page.getByTestId("notebook-swipe-role-strong").boundingBox();
    const firstRole = await moveToSwipeItem(page, "notebook-swipe-role-strong");
    const back = { x: firstRole.x - SWIPE.back - 20, y: firstRole.y };
    await page.mouse.move(back.x, back.y, { steps: 8 });
    await expect(stage).toHaveAttribute("data-stage", "pitch");
    // The return transition happens while crossing its threshold, not at the
    // end of this continuous left drag; travel back through that hysteresis.
    await page.mouse.move(firstRole.x + SWIPE.enter + 2, back.y, { steps: 12 });
    await expect(stage).toHaveAttribute("data-stage", "role");
    expect(await page.getByTestId("notebook-swipe-role-strong").boundingBox()).toEqual(fixedRoleBox);
    await moveToSwipeItem(page, "notebook-swipe-role-strong");
    const role = await moveToSwipeItem(page, "notebook-swipe-role-normal");
    await page.mouse.move(role.x, role.y - SWIPE.enter - 2, { steps: 8 });
    await expect(stage).toHaveAttribute("data-stage", "duration");
    await expect(page.getByTestId("notebook-swipe-duration-quarter")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("notebook-swipe-summary")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `generated-artifacts/notebook-swipe-${viewport.width}x${viewport.height}.png` });
    await page.mouse.up();
    await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(1);
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`fixed pitch preview and continuous edge input keep extremes and later stages usable at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page); await chooseMode(page, "notes");
    if (viewport.width > viewport.height) {
      const handle = page.getByTestId("notebook-tools-handle");
      for (let i = 0; i < 3; i++) await handle.press("ArrowUp");
    }
    await expect(page.getByTestId("notebook-rest-origin")).toHaveCount(0);
    const drawerHead = (await page.getByTestId("notebook-note-origin").getByTestId("notebook-note-head").boundingBox())!;
    expect(drawerHead.width).toBeGreaterThan(8);
    const paper = page.getByTestId("notebook-drawing");
    for (const limit of [SWIPE.maxPitch, SWIPE.minPitch]) {
      const origin = (await page.getByTestId("notebook-note-origin").boundingBox())!;
      const start = { x: origin.x + origin.width / 2, y: origin.y + origin.height / 2 };
      await page.mouse.move(start.x, start.y); await page.mouse.down();
      const stage = page.getByTestId("notebook-swipe-entry");
      const staff = page.getByTestId("notebook-swipe-pitch");
      const summary = page.getByTestId("notebook-swipe-summary");
      const before = await staff.boundingBox(), summaryBefore = await summary.boundingBox();
      const headBefore = await staff.getByTestId("notebook-swipe-note-head").boundingBox();
      const drawer = (await page.getByTestId("notebook-note-idle-tools").boundingBox())!;
      expect(before!.y + before!.height).toBeLessThanOrEqual(drawer.y);
      expect(summaryBefore!.y + summaryBefore!.height).toBeLessThanOrEqual(drawer.y);
      expect(drawer.y - summaryBefore!.y - summaryBefore!.height).toBeLessThan(35);
      const room = (await page.getByTestId("notebook-paper-stage").boundingBox())!;
      const edgeY = limit === SWIPE.maxPitch ? Math.min(viewport.height - 3, room.y + room.height - 3) : room.y + 3;
      await page.mouse.move(start.x, edgeY, { steps: 24 });
      await expect(stage).toHaveAttribute("data-pitch", String(limit), { timeout: 5000 });
      expect(await staff.boundingBox()).toEqual(before);
      expect(await summary.boundingBox()).toEqual(summaryBefore);
      await expect(staff).toBeInViewport({ ratio: 1 });
      const head = (await staff.getByTestId("notebook-swipe-note-head").boundingBox())!;
      expect(head).toEqual(headBefore);
      expect(Math.abs(head.x + head.width / 2 - (before!.x + before!.width / 2))).toBeLessThan(2);
      expect(Math.abs(head.y + head.height / 2 - (before!.y + before!.height / 2))).toBeLessThan(2);
      expect(head.y).toBeGreaterThanOrEqual(before!.y);
      expect(head.y + head.height).toBeLessThanOrEqual(before!.y + before!.height);
      await expect(staff.getByTestId("notebook-swipe-ledger")).toHaveCount(limit === SWIPE.maxPitch ? 2 : 3);
      await page.screenshot({ path: `generated-artifacts/notebook-fixed-pitch-${viewport.width}-${limit}.png` });
      await page.mouse.move(start.x + SWIPE.enter + 2, edgeY, { steps: 12 });
      await expect(stage).toHaveAttribute("data-stage", "role");
      if (await stage.getAttribute("data-settling") === "true") await moveToSwipeItem(page, "notebook-swipe-role-strong");
      for (const role of ["strong", "normal", "ghost", "rest"]) await expect(page.getByTestId(`notebook-swipe-role-${role}`)).toBeInViewport({ ratio: 1 });
      const role = await moveToSwipeItem(page, "notebook-swipe-role-normal");
      await page.mouse.move(role.x, role.y - SWIPE.enter - 2, { steps: 12 });
      await expect(stage).toHaveAttribute("data-stage", "duration");
      const selected = stage.locator('[data-testid^="notebook-swipe-duration-"][data-selected="true"]');
      await moveToSwipeItem(page, (await selected.getAttribute("data-testid"))!);
      for (const glyph of ["whole", "half", "quarter", "eighth", "sixteenth", "thirty_second"])
        await expect(page.getByTestId(`notebook-swipe-duration-${glyph}`)).toBeInViewport({ ratio: 1 });
      for (const name of ["dot", "stack", "cancel"]) await expect(page.getByTestId(`notebook-swipe-${name}`)).toBeInViewport({ ratio: 1 });
      await moveToSwipeItem(page, "notebook-swipe-duration-quarter");
      await page.mouse.up();
    }
    await expect(paper.getByTestId("notebook-note-head")).toHaveCount(2);
    await expect(paper.getByTestId("notebook-ledger-line")).toHaveCount(5);
    await noteAction(page, "notebook-note-undo");
    await expect(paper.getByTestId("notebook-ledger-line")).toHaveCount(2);
    await noteAction(page, "notebook-note-redo");
    await expect(paper.getByTestId("notebook-ledger-line")).toHaveCount(5);
    await openSettings(page);
    await page.getByRole("tab", { name: /^(Practice|연습장)$/ }).click();
    await saveNotebook(page);
    await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
    await closeNotice(page);
    const saved = await latestSavedNotebook(page);
    await openSaved(page, saved.title); await page.getByTestId("notebook-panel-close").click();
    await expect(paper.getByTestId("notebook-ledger-line")).toHaveCount(5);
  });
}

for (const automatic of [false, true]) test(`one undo restores a new input and its ${automatic ? "automatic" : "manual"} spacing`, async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openLegacyMeasureCount(page, 2);
  if (automatic) {
    await settingsTab(page, "theme");
    await page.getByTestId("notebook-auto-spacing").click();
  }
  await page.getByTestId("notebook-panel-close").click();
  await chooseMode(page, "notes");
  await chooseGlyph(page, "quarter");
  await chooseGlyph(page, "whole");
  if (!automatic) await noteAction(page, "notebook-auto-space");
  const paper = page.getByTestId("notebook-drawing");
  await expect(paper.getByTestId("notebook-tie")).toHaveCount(1);
  await noteAction(page, "notebook-note-undo");
  await expect(paper.locator('[data-testid^="notebook-stamp-"]')).toHaveCount(1);
  await expect(paper.getByTestId("notebook-tie")).toHaveCount(0);
  await noteAction(page, "notebook-note-redo");
  await expect(paper.getByTestId("notebook-tie")).toHaveCount(1);
  await openSettings(page);
  await saveNotebook(page);
  await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
  await closeNotice(page);
  const [saved] = await storedNotes(page);
  await openSaved(page, saved.title);
  await page.getByTestId("notebook-panel-close").click();
  await expect(paper.getByTestId("notebook-tie")).toHaveCount(1);
  await noteAction(page, "notebook-auto-space");
  await expect(paper.getByTestId("notebook-tie")).toHaveCount(1);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`every duration has a legible selected note during the full gesture at ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page); await chooseMode(page, "notes");
    for (const role of [1, 3] as const) {
      await swipeNote(page, { role, hold: async () => {
        for (const glyph of ["thirty_second", "sixteenth", "eighth", "quarter", "half", "whole"]) {
          const id = `notebook-swipe-duration-${glyph}`;
          await moveToSwipeItem(page, id);
          await expect(page.getByTestId(id)).toHaveAttribute("data-selected", "true");
          const preview = page.getByTestId("notebook-swipe-selected-preview");
          await expect(preview).toBeInViewport({ ratio: 1 });
          await expect(preview).toHaveCSS("background-color", "rgb(255, 255, 255)");
          const card = (await preview.boundingBox())!;
          expect(card.width).toBeGreaterThanOrEqual(56);
          expect(card.height).toBeGreaterThanOrEqual(56);
          if (role === 1) {
            const head = (await preview.getByTestId("notebook-note-head").boundingBox())!;
            expect(head.width).toBeGreaterThan(10);
          } else await expect(preview.getByTestId("notebook-rest-outline")).toBeVisible();
          const summary = (await page.getByTestId("notebook-swipe-summary").boundingBox())!;
          for (const choice of await page.getByTestId("notebook-swipe-entry").locator('[data-testid^="notebook-swipe-duration-"]:not([data-testid="notebook-swipe-duration-back"])').all()) {
            await expect(choice).toBeInViewport({ ratio: 1 });
            const box = (await choice.boundingBox())!;
            expect(box.y).toBeGreaterThan(summary.y + summary.height);
            if (viewport.width < viewport.height) {
              expect(box.height).toBeGreaterThanOrEqual(48);
              expect((await choice.getByTestId(role === 1 ? "notebook-note-head" : "notebook-rest-outline").boundingBox())!.width).toBeGreaterThan(7);
            }
          }
          if (role === 1) await page.screenshot({ path: `generated-artifacts/notebook-duration-readable-${viewport.width}-${glyph}.png` });
        }
      } });
    }
    await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(2);
  });
}

for (const viewport of [{ width: 320, height: 740 }, { width: 768, height: 1024 }, { width: 844, height: 390 }]) {
  test(`isolated notation pickers and visible selection actions at ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page); await chooseMode(page, "notes");
    const idle = page.getByTestId("notebook-note-idle-tools");
    if (await page.getByTestId("notebook-note-more").count()) {
      await page.getByTestId("notebook-note-more").click();
      await expect(page.getByTestId("notebook-note-more-menu")).toBeVisible();
    }
    const note = (await page.getByTestId("notebook-note-origin").boundingBox())!;
    await page.mouse.move(note.x + note.width / 2, note.y + note.height / 2); await page.mouse.down();
    await expect(page.getByTestId("notebook-note-tile")).toHaveCSS("opacity", "0");
    await expect(page.getByTestId("notebook-rest-tile")).toHaveCount(0);
    await expect(page.getByTestId("notebook-tuplet")).toHaveCSS("opacity", "0");
    await expect(page.getByTestId("notebook-note-more-menu")).toHaveCount(0);
    await expect(page.getByTestId("notebook-swipe-pitch")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("notebook-swipe-summary")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `generated-artifacts/notebook-isolated-pitch-${viewport.width}.png` });
    const nx =note.x + note.width / 2 + SWIPE_E2E.enter + 2, ny = note.y + note.height / 2;
    await page.mouse.move(nx, ny);
    await expect(page.getByTestId("notebook-swipe-role-normal")).toBeInViewport({ ratio: 1 });
    await moveToSwipeItem(page, "notebook-swipe-role-strong");
    const role = await moveToSwipeItem(page, "notebook-swipe-role-normal");
    await page.mouse.move(role.x, role.y - SWIPE.enter - 2, { steps: 8 });
    await expect(page.getByTestId("notebook-swipe-role-normal")).toHaveCount(0);
    await expect(page.getByTestId("notebook-note-tile")).toHaveCSS("opacity", "0");
    const pickerBoxes = async (column: import("@playwright/test").Locator) => {
      await expect(column).toHaveCount(6);
      const boxes = await column.evaluateAll((nodes) => nodes.map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      }));
      expect(Math.max(...boxes.map(box => box.x)) - Math.min(...boxes.map(box => box.x))).toBeLessThan(0.1);
      expect(boxes.slice(1).every((box, index) => Math.abs(box.y - boxes[index].y) >= box.height)).toBe(true);
      return boxes;
    };
    await pickerBoxes(page.getByTestId("notebook-swipe-entry").locator('[data-testid^="notebook-swipe-duration-"]:not([data-testid="notebook-swipe-duration-back"])'));
    await expect(page.getByTestId("notebook-swipe-duration-quarter")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `generated-artifacts/notebook-isolated-duration-${viewport.width}.png` });
    await page.mouse.up(); await expect(page.getByTestId("notebook-tuplet")).toHaveCSS("opacity", "1");
    await expect(page.getByTestId("notebook-note-tile")).toHaveCSS("opacity", "1");
    await swipeNote(page, { role: 3, hold: async () => {
      await expect(page.getByTestId("notebook-tuplet")).toHaveCSS("opacity", "0");
      await pickerBoxes(page.getByTestId("notebook-swipe-entry").locator('[data-testid^="notebook-swipe-duration-"]:not([data-testid="notebook-swipe-duration-back"])'));
    } });
    await expect(idle).toHaveCSS("opacity", "1");
    await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(2);
    await chooseMode(page, "select");
    await expect(page.getByTestId("notebook-edit-selection")).toHaveCount(0);
    for (const unit of ["object", "measure", "row"]) await expect(page.getByTestId(`notebook-select-${unit}`)).toBeInViewport({ ratio: 1 });
    await page.getByTestId("notebook-select-row").click();
    const paper = (await page.getByTestId("notebook-drawing").boundingBox())!;
    await page.mouse.click(paper.x + 45 * await paperRatio(page), paper.y + 100 * await paperRatio(page));
    for (const action of [
      page.getByTestId("notebook-edit-selection"), page.getByTestId("notebook-clipboard-save"),
      page.getByRole("button", { name: /^(선택 항목 삭제|Delete selection)$/ }),
      page.getByRole("button", { name: /^(선택 해제|Clear selection)$/ }),
    ]) {
      await expect(action).toBeInViewport({ ratio: 1 });
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("button", { name: /^(선택 크기 조절|Resize selection)$/ }).click();
    await expect(page.getByRole("button", { name: /^(선택 크기 줄이기|Shrink selection)$/ })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `generated-artifacts/notebook-selection-clear-${viewport.width}.png` });
    await page.getByRole("button", { name: /^(선택 해제|Clear selection)$/ }).click();
    await expect(page.getByTestId("notebook-edit-selection")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^(선택 크기 줄이기|Shrink selection)$/ })).toHaveCount(0);
  });
}

test.use({
  baseURL: process.env.NOTEBOOK_TEST_URL ?? (process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : undefined),
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  isMobile: false, hasTouch: false,
});
test.setTimeout(100000);
test.describe.configure({ mode: "parallel" });

for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 844, height: 390 }]) {
  test(`compact ink toolbar exposes all actions and long-press tool selection at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript((width) => localStorage.setItem("metronome_language", width === 320 || width === 768 ? "ko" : "en"), viewport.width);
    await openNotebook(page);
    const paper = page.getByTestId("notebook-drawing");
    const positions = [];
    for (const id of ["notebook-ink-tool", "notebook-ink-undo", "notebook-ink-redo", "notebook-ink-zoom-out", "notebook-ink-zoom", "notebook-ink-zoom-in"]) {
      const action = page.getByTestId(id);
      await expect(action).toBeInViewport({ ratio: 1 });
      const box = (await action.boundingBox())!;
      if (id !== "notebook-ink-zoom") expect(box.height).toBeGreaterThanOrEqual(44);
      positions.push(box.y + box.height / 2);
    }
    positions.forEach((y) => expect(Math.abs(y - positions[0])).toBeLessThan(2));
    const original = await paper.innerHTML();
    await openInkToolMenu(page);
    await expect(page.getByTestId("notebook-ink-tool-menu")).toBeInViewport({ ratio: 1 });
    for (const tool of ["pen", "erase", "move"]) await expect(page.getByTestId(`notebook-tool-${tool}`)).toBeInViewport({ ratio: 1 });
    expect(await paper.innerHTML()).toBe(original);
    await page.screenshot({ path: `generated-artifacts/notebook-ink-selector-${viewport.width}.png` });
    await page.getByTestId("notebook-tool-erase").click();
    await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Eraser|지우개/);
    await chooseInkTool(page, "move");
    await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Pan|화면 이동/);
    const dock = (await page.getByTestId("notebook-tools-dock").boundingBox())!;
    for (const id of ["notebook-ink-tool", "notebook-ink-undo", "notebook-ink-redo", "notebook-ink-zoom-out", "notebook-ink-zoom-in"]) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(dock.x);
      expect(box.x + box.width).toBeLessThanOrEqual(dock.x + dock.width);
    }
    await chooseInkTool(page, "pen");
    await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Pen|펜/);
    await paperDrag(page, { x: 100, y: 230 }, { x: 220, y: 230 });
    await expect(paper.locator('[data-testid^="notebook-ink-"]')).toHaveCount(1);
    await page.getByTestId("notebook-ink-undo").click();
    await expect(paper.locator('[data-testid^="notebook-ink-"]')).toHaveCount(0);
    await page.getByTestId("notebook-ink-redo").click();
    await expect(paper.locator('[data-testid^="notebook-ink-"]')).toHaveCount(1);
    await page.getByTestId("notebook-ink-zoom-in").click();
    await expect(page.getByTestId("notebook-ink-zoom")).toHaveText("110%");
    await page.getByTestId("notebook-ink-zoom-out").click();
    await expect(page.getByTestId("notebook-ink-zoom")).toHaveText("100%");
    const handle = (await page.getByTestId("notebook-tools-handle").boundingBox())!;
    const stage = (await page.getByTestId("notebook-paper-stage").boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, stage.y + 32, { steps: 12 });
    await page.mouse.up();
    await openInkToolMenu(page);
    await expect(page.getByTestId("notebook-ink-tool-menu")).toBeInViewport({ ratio: 1 });
  });
}

for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 844, height: 390 }]) {
  test(`single-row notebook controls stay reachable at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page);
    const random = page.getByTestId("notebook-playback-random");
    const play = page.getByTestId("notebook-play");
    await expect(random).toBeInViewport({ ratio: 1 });
    await expect(play).toBeInViewport({ ratio: 1 });
    const shuffleBox = (await random.boundingBox())!, playBox = (await play.boundingBox())!;
    expect(shuffleBox.x + shuffleBox.width).toBeLessThanOrEqual(playBox.x);
    expect(Math.abs(shuffleBox.y + shuffleBox.height / 2 - playBox.y - playBox.height / 2)).toBeLessThan(2);
    await expect(random).toHaveAttribute("aria-checked", "false");
    await random.click(); await expect(random).toHaveAttribute("aria-checked", "true");
    await openSettings(page);
    await expect(page.getByTestId("notebook-random")).toBeChecked();
    await page.getByTestId("notebook-random").click();
    // Turning it off first offers to keep the shuffled order.
    await page.getByRole("button", { name: /^(Don't save|저장 안 함)$/ }).click();
    await expect(random).toHaveAttribute("aria-checked", "false");
    await page.getByTestId("notebook-panel-close").click();
    await page.getByTestId("notebook-playback-collapse").click();
    await expect(random).toBeInViewport({ ratio: 1 });
    await expect(play).toBeInViewport({ ratio: 1 });
    await page.getByTestId("notebook-playback-collapse").click();
    if (viewport.width >= 768) {
      const tools = (await page.getByTestId("notebook-tools-dock").boundingBox())!;
      const last = (await page.getByLabel(/^Zoom in$|^확대$/).boundingBox())!;
      expect(tools.x + tools.width - last.x - last.width).toBeLessThanOrEqual(15);
      await expect(page.getByLabel(/^Zoom in$|^확대$/)).toBeInViewport({ ratio: 1 });
    } else {
      await page.getByLabel(/^Zoom in$|^확대$/).scrollIntoViewIfNeeded();
      await expect(page.getByLabel(/^Zoom in$|^확대$/)).toBeInViewport({ ratio: 1 });
    }
    await chooseMode(page, "notes");
    const boxes = [];
    for (const id of ["notebook-note-origin", "notebook-tuplet", "notebook-category-marks"]) {
      const control = page.getByTestId(id);
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = (await control.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      boxes.push(box);
    }
    boxes.forEach((box) => expect(Math.abs(box.y - boxes[0].y)).toBeLessThan(2));
    await chooseGlyph(page, "quarter");
    const more = page.getByTestId("notebook-note-more");
    if (viewport.width < 500) {
      await expect(more).toBeInViewport({ ratio: 1 });
      await more.click();
      await expect(page.getByTestId("notebook-note-more-menu")).toBeInViewport({ ratio: 1 });
    } else await expect(more).toHaveCount(0);
    for (const id of ["notebook-auto-space", "notebook-note-undo", "notebook-note-redo"]) {
      await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
    }
    await page.screenshot({ path: `generated-artifacts/notebook-one-row-${viewport.width}.png` });
    await noteAction(page, "notebook-note-undo");
    await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(0);
    await noteAction(page, "notebook-note-redo");
    await expect(page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]')).toHaveCount(1);
    if (viewport.width < 500) {
      const handle = (await page.getByTestId("notebook-tools-handle").boundingBox())!;
      const stage = (await page.getByTestId("notebook-paper-stage").boundingBox())!;
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2, stage.y + 32, { steps: 12 });
      await page.mouse.up();
      await more.click();
      await expect(page.getByTestId("notebook-note-more-menu")).toBeInViewport({ ratio: 1 });
    }
  });
}

test("long-pressing Play lets the user choose a playback pass mode", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page);
  const play = page.getByTestId("notebook-play");
  await play.hover();
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  const menu = page.getByTestId("notebook-playback-mode-menu");
  await expect(menu).toBeVisible();
  for (const mode of ["once", "repeat", "reshuffle"])
    await expect(page.getByTestId(`notebook-play-mode-${mode}`)).toBeVisible();
  await page.getByTestId("notebook-play-mode-once").click();
  await expect(play).toHaveAttribute("aria-label", /정지|Stop/, { timeout: 30000 });
  await play.click();
  await expect(play).toHaveAttribute("aria-label", /재생|Play/);
  await openSettings(page);
  const groupSize = page.getByTestId("notebook-random-group-size");
  await groupSize.fill("3");
  await groupSize.press("Enter");
  await expect(groupSize).toHaveValue("3");
  const duplicates = page.getByTestId("notebook-random-duplicates");
  await duplicates.fill("2");
  await duplicates.press("Enter");
  await expect(duplicates).toHaveValue("2");
  await page.getByTestId("notebook-random-consecutive").click();
  await expect(page.getByTestId("notebook-random-consecutive")).toHaveAttribute("aria-checked", "true");
});

test("tuplet toggle bounds beams, including leading/middle/trailing rests and cancellation", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openNotebook(page);
  await chooseMode(page, "notes");
  const paper = page.getByTestId("notebook-drawing");
  for (let i = 0; i < 3; i++) await chooseGlyph(page, "eighth");
  await expect(paper.getByTestId("notebook-beam-group")).toHaveCount(0);
  await expect(paper.getByTestId("notebook-note-flag-0")).toHaveCount(3);
  await page.getByTestId("notebook-tuplet").click();
  for (const glyph of ["rest-eighth", "eighth", "rest-eighth", "eighth", "rest-eighth"]) await chooseGlyph(page, glyph);
  await expect(paper.getByTestId("notebook-beam-level-1")).toHaveCount(1);
  await expect(paper.getByTestId("notebook-note-stem")).toHaveCount(5); // Three ordinary plus two grouped notes; no rest stems.
  await page.getByTestId("notebook-tuplet").click();
  await expect(paper.getByTestId("notebook-tuplet-number")).toHaveText("5");
  await expect(paper.getByTestId("notebook-tuplet-left")).toHaveCount(1);
  await chooseGlyph(page, "eighth");
  await expect(paper.getByTestId("notebook-beam-group")).toHaveCount(1);
  await expect(paper.getByTestId("notebook-note-flag-0")).toHaveCount(4);
  await page.getByTestId("notebook-tuplet").click();
  await chooseGlyph(page, "sixteenth"); await chooseGlyph(page, "sixteenth");
  await expect(paper.getByTestId("notebook-beam-group")).toHaveCount(2);
  await page.getByTestId("notebook-tuplet-cancel").click();
  await expect(paper.getByTestId("notebook-beam-group")).toHaveCount(1);
  await expect(paper.getByTestId("notebook-note-flag-0")).toHaveCount(6);
  await page.getByTestId("notebook-note-undo").click();
  await expect(paper.locator('[data-testid^="notebook-stamp-"]')).toHaveCount(10);
  await page.getByTestId("notebook-note-redo").click();
  await expect(paper.locator('[data-testid^="notebook-stamp-"]')).toHaveCount(11);
  await openSettings(page); await saveNotebook(page); await closeNotice(page);
  const saved = await latestSavedNotebook(page);
  expect(saved.pages[0].tuplets).toHaveLength(1);
  expect(saved.pages[0].tuplets![0].stampIds).toEqual(saved.pages[0].stamps!.slice(3, 8).map((stamp) => stamp.id));
  await page.reload();
  await page.getByTestId("mode-cycle-label").waitFor();
  await enterNotebook(page); await openSettings(page); await openSaved(page, saved.title);
  await page.getByTestId("notebook-panel-close").click();
  await expect(paper.getByTestId("notebook-tuplet-number")).toHaveText("5");
  await expect(paper.getByTestId("notebook-beam-group")).toHaveCount(1);
  await expect(paper.getByTestId("notebook-note-flag-0")).toHaveCount(6);
  await page.screenshot({ path: "generated-artifacts/notebook-explicit-rest-beams.png" });
});

test("four quarter-note stems meet the tuplet rule without beaming the ordinary note", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const reference: StaffNotebook = {
    id: "quarter-joins", title: "Quarter-note tuplet", updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, measuresPerRow: 1 },
    pages: [{ id: "p", staffCount: 7, strokes: [], stamps: [120, 114, 108, 108, 108].map((y, i) =>
      ({ id: `q${i}`, glyph: "quarter", x: 64 + i * 135, y, size: 26 })),
      tuplets: [{ id: "four", stampIds: ["q0", "q1", "q2", "q3"] }] }],
  };
  await page.addInitScript((note) => localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([note])), reference);
  await openNotebook(page);
  await openSettings(page); await openSaved(page, reference.title);
  await page.getByTestId("notebook-panel-close").click();
  const paper = page.getByTestId("notebook-drawing");
  await expect(paper.getByTestId("notebook-tuplet-number")).toHaveText("4");
  await expect(paper.getByTestId("notebook-beam-level-1")).toHaveCount(0);
  const rule = await paper.getByTestId("notebook-tuplet-left").getAttribute("d");
  const ruleY = Number(rule!.match(/V([\d.]+) H/)![1]);
  for (const [i, stamp] of reference.pages[0].stamps!.slice(0, 4).entries()) {
    const stem = paper.getByTestId(`notebook-stamp-q${i}`).getByTestId("notebook-note-stem");
    await expect(stem).toHaveAttribute("d", `M 4.8 0 L 4.8 ${ruleY - stamp.y}`);
  }
  await expect(paper.getByTestId("notebook-stamp-q4").getByTestId("notebook-note-stem")).toHaveAttribute("d", "M 4.8 0 L 4.8 -42");
  await page.screenshot({ path: "generated-artifacts/notebook-quarter-tuplet-joins.png" });
});

test("whole-note engraved silhouette is shared by paper and the picker", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openNotebook(page);
  await chooseMode(page, "notes");
  await chooseGlyph(page, "whole");
  const paper = page.getByTestId("notebook-drawing");
  const head = paper.getByTestId("notebook-note-head");
  await expect(head).toHaveAttribute("fill-rule", "evenodd");
  await expect(head).toHaveAttribute("fill", "#111111");
  await expect(paper.getByTestId("notebook-note-stem")).toHaveCount(0);
  await expect(page.getByTestId("notebook-note-origin").getByTestId("notebook-note-head"))
    .toHaveAttribute("d", (await head.getAttribute("d"))!);
  await page.screenshot({ path: "generated-artifacts/notebook-whole-note.png" });
});

for (const viewport of [{ width: 320, height: 740 }, { width: 768, height: 1024 }]) {
  test(`floating bars move only by their handles and stay usable after resize at ${viewport.width}`, async ({ page, context }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page);
    const stage = page.getByTestId("notebook-paper-stage");
    const playback = page.getByTestId("notebook-playback-dock");
    const tools = page.getByTestId("notebook-tools-dock");
    const paper = page.getByTestId("notebook-drawing");
    await expect(playback).toBeInViewport({ ratio: 1 });
    await expect(tools).toBeInViewport({ ratio: 1 });
    const stageBox = (await stage.boundingBox())!;
    const top = (await playback.boundingBox())!, bottom = (await tools.boundingBox())!;
    expect(top.width).toBeLessThanOrEqual(424);
    expect(bottom.width).toBeLessThanOrEqual(680);
    expect(Math.abs(top.x + top.width / 2 - (stageBox.x + stageBox.width / 2))).toBeLessThan(1);
    expect(Math.abs(bottom.x + bottom.width / 2 - (stageBox.x + stageBox.width / 2))).toBeLessThan(1);
    const blank = await paper.innerHTML();
    const dragHandle = async (id: "playback" | "tools", dx: number, dy: number) => {
      const box = (await page.getByTestId(`notebook-${id}-handle`).boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 10 });
      await page.mouse.up();
    };
    await dragHandle("tools", 0, -120);
    expect((await tools.boundingBox())!.y).toBeCloseTo(bottom.y - 120, 0);
    expect((await playback.boundingBox())!.y).toBeCloseTo(top.y, 0);
    await dragHandle("playback", 20, 110);
    expect((await playback.boundingBox())!.y).toBeCloseTo(top.y + 110, 0);
    expect(await paper.innerHTML()).toBe(blank);
    const moved = (await playback.boundingBox())!;
    await page.getByTestId("notebook-bpm").fill("96");
    await page.getByTestId("notebook-bpm").press("Enter");
    await page.getByTestId("notebook-meter").click();
    await page.getByTestId("notebook-meter-3").click();
    expect((await playback.boundingBox())!.x).toBeCloseTo(moved.x, 0);
    expect((await playback.boundingBox())!.y).toBeCloseTo(moved.y, 0);
    await expect(page.getByTestId("notebook-bpm")).toHaveValue("96");
    await page.getByTestId("notebook-tools-handle").focus();
    const oldY = (await tools.boundingBox())!.y;
    await page.getByTestId("notebook-tools-handle").press("ArrowUp");
    expect((await tools.boundingBox())!.y).toBeCloseTo(oldY - 16, 0);
    if (viewport.width === 768) {
      const handle = (await page.getByTestId("notebook-tools-handle").boundingBox())!;
      const prior = (await tools.boundingBox())!;
      const cdp = await context.newCDPSession(page);
      const point = (dx: number, dy: number) => ({ id: 1, x: handle.x + handle.width / 2 + dx,
        y: handle.y + handle.height / 2 + dy, radiusX: 3, radiusY: 3, force: 1 });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0, 0)] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(24, -40)] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      expect((await tools.boundingBox())!.y).toBeCloseTo(prior.y - 40, 0);
      expect(await paper.innerHTML()).toBe(blank);
      await cdp.detach();
    }
    await chooseMode(page, "notes");
    await chooseGlyph(page, "quarter");
    await chooseGlyph(page, "rest-eighth");
    await expect(paper.locator('[data-testid^="notebook-stamp-"]')).toHaveCount(2);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(playback).toBeInViewport({ ratio: 1 });
    await expect(tools).toBeInViewport({ ratio: 1 });
    await page.getByTestId("notebook-category-marks").click();
    await page.getByTestId("notebook-symbol-sharp").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("notebook-symbol-sharp")).toBeInViewport({ ratio: 0.5 });
    await page.getByLabel(/^Close tools$|^도구 닫기$/).click();
    await dragHandle("playback", 0, 10000);
    await expect(playback).toBeInViewport({ ratio: 1 });
    await page.getByTestId("notebook-meter").click();
    await expect(page.getByTestId("notebook-meter-1")).toBeInViewport({ ratio: 1 });
    await page.getByTestId("notebook-meter-1").click();
    await page.screenshot({ path: `generated-artifacts/notebook-floating-resized-${viewport.width}.png` });
    await page.getByTestId("notebook-playback-handle").focus();
    await page.getByTestId("notebook-playback-handle").press("Home");
    expect((await playback.boundingBox())!.y).toBeCloseTo((await stage.boundingBox())!.y + 8, 0);
  });
}

for (const [width, height, language] of [
  [320, 740, "ko"], [390, 844, "en"], [768, 1024, "ko"], [844, 390, "en"],
] as const) {
  test(`even toolbar and manual row spacing at ${width}x${height} ${language}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const reference = {
      id: "spacing", title: "Equal spacing", updatedAt: 1,
      settings: { ...DEFAULT_NOTEBOOK_SETTINGS, rowsPerPage: 7 },
      pages: [{ id: "spacing-page", staffCount: 7, anchor: { x: 260, y: 114 },
        strokes: [{ id: "ink", width: 3, color: "#2468c4", points: [{ x: 80, y: 135 }, { x: 450, y: 135 }] }],
        stamps: [
          { id: "a", glyph: "eighth", x: 90, y: 114, size: 26, dotted: true },
          { id: "b", glyph: "rest-eighth", x: 125, y: 108, size: 26 },
          { id: "c", glyph: "sixteenth", x: 260, y: 114, size: 26 },
          { id: "sharp", glyph: "sharp", x: 70, y: 114, size: 26, attachTo: "a" },
          { id: "outside", glyph: "quarter", x: 100, y: 269, size: 26 },
        ], tuplets: [{ id: "t", stampIds: ["a", "b", "c"] }] }],
    };
    await page.addInitScript(({ reference, language }) => {
      localStorage.setItem("metronome_language", language);
      if (!localStorage.getItem("lab_staff_notebooks_v1")) localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([reference]));
    }, { reference, language });
    await openNotebook(page); await openSettings(page); await openSaved(page, reference.title);
    await page.getByTestId("notebook-panel-close").click();
    await chooseMode(page, "notes");
    const controls = ["notebook-note-tile", "notebook-tuplet", "notebook-category-marks"];
    const boxes = [];
    for (const control of controls) {
      await expect(page.getByTestId(control)).toBeInViewport({ ratio: 1 });
      const box = (await page.getByTestId(control).boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      boxes.push(box);
    }
    boxes.forEach((box) => {
      expect(Math.abs(box.width - boxes[0].width)).toBeLessThan(3);
      expect(Math.abs(box.height - boxes[0].height)).toBeLessThan(3);
      expect(Math.abs(box.y - boxes[0].y)).toBeLessThan(2);
    });
    const auto = page.getByTestId("notebook-auto-space");
    if (!await auto.isVisible()) await page.getByTestId("notebook-note-more").click();
    await expect(auto).toBeInViewport({ ratio: 1 });
    const paper = page.getByTestId("notebook-drawing");
    const content = () => paper.getByTestId("notebook-stamp-a").innerHTML();
    const before = await content();
    await noteAction(page, "notebook-auto-space");
    const corrected = await content();
    expect(corrected).not.toBe(before);
    await noteAction(page, "notebook-auto-space");
    expect(await content()).toBe(corrected);
    await noteAction(page, "notebook-note-undo");
    expect(await content()).toBe(before);
    await noteAction(page, "notebook-note-redo");
    expect(await content()).toBe(corrected);
    await expect(paper.getByTestId("notebook-tuplet-number")).toHaveText("3");
    await page.getByTestId("notebook-category-marks").click();
    await expect(page.getByTestId("notebook-symbol-drawer")).toBeInViewport({ ratio: 1 });
    await page.getByTestId("notebook-symbol-sharp").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("notebook-symbol-sharp")).toBeInViewport({ ratio: 0.5 });
    await page.screenshot({ path: `generated-artifacts/notebook-tools-marks-${width}.png` });
    await page.getByLabel(/^Close tools$|^도구 닫기$/).click();
    await page.screenshot({ path: `generated-artifacts/notebook-tools-spacing-${width}.png` });
    await openSettings(page); await saveNotebook(page); await closeNotice(page);
    const saved = (await storedNotes(page))[0];
    // Saving may reorder the marks, so compare them in the reference's order.
    const stamps = reference.pages[0].stamps.map(({ id }) => saved.pages[0].stamps!.find((s) => s.id === id)!);
    // The room after each mark follows its length: dotted eighth, then eighth rest.
    expect(stamps[2].x - stamps[1].x).toBeGreaterThan(0);
    expect(stamps[1].x - stamps[0].x).toBeGreaterThan(stamps[2].x - stamps[1].x);
    expect(stamps[3].x - stamps[0].x).toBe(-20);
    expect(stamps.map((s: { y: number }) => s.y)).toEqual(reference.pages[0].stamps.map((s) => s.y));
    expect(saved.pages[0].strokes).toEqual(reference.pages[0].strokes);
    expect(saved.pages[0].tuplets).toEqual(reference.pages[0].tuplets);
    // Spacing covers the whole notebook, but a note stays in its own row.
    const { x: spacedX, ...outside } = stamps[4], { x: _x, ...original } = reference.pages[0].stamps[4];
    expect(outside).toMatchObject(original);
    expect(spacedX).toBeGreaterThan(38);
    await page.reload();
    await page.getByTestId("mode-cycle-label").waitFor();
    await enterNotebook(page); await openSettings(page); await openSaved(page, reference.title);
    await page.getByTestId("notebook-panel-close").click();
    expect(await content()).toBe(corrected);
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 844, height: 390 }]) {
  test(`only explicit tuplet notes beam and notation meter persists at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      if (localStorage.getItem("lab_staff_notebooks_v1")) return;
      const row = (glyphs: string[], index: number, prefix: string) => glyphs.map((glyph, i) => ({
        id: `${prefix}${i}`, glyph, x: 90 + i * 50, y: 114 + index * 155, size: 26,
      }));
      const dotted = row(["eighth", "sixteenth", "eighth"], 2, "d");
      const stamps = [
        ...row(Array(8).fill("eighth"), 0, "a"),
        ...row(Array(4).fill("sixteenth"), 1, "s"),
        ...dotted.map((stamp, i) => ({ ...stamp, dotted: i === 0, role: i === 1 ? "strong" : "normal" })),
        ...row(["sixteenth", "thirty_second", "eighth"], 3, "t"),
        ...row(["eighth", "rest-eighth", "eighth", "eighth"], 4, "r"),
      ];
      localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
        id: "auto-beams", title: "Explicit tuplet beams", updatedAt: 1,
        settings: { follow: false, lineUnit: "measure", playbackZoom: 1, bpm: 84,
          random: false, offsetX: 0, offsetY: 0, snap: true, beatsPerMeasure: 4 },
        pages: [{ id: "p", strokes: [], staffCount: 7, stamps,
          tuplets: [{ id: "triplet", stampIds: ["t0", "t1", "t2"] }] }],
      }]));
    });
    await openNotebook(page);
    await openSettings(page); await openSaved(page, "Explicit tuplet beams");
    await page.getByTestId("notebook-panel-close").click();
    const paper = page.getByTestId("notebook-drawing");
    const firstRowBeams = () => paper.getByTestId("notebook-beam-level-1").evaluateAll((elements) =>
      elements.filter((element) => Number(element.getAttribute("points")!.split(/[ ,]/)[1]) < 155).length);
    await expect.poll(firstRowBeams).toBe(0);
    await expect(paper.getByTestId("notebook-beam-level-1")).toHaveCount(1);
    await expect(paper.getByTestId("notebook-tuplet-number")).toHaveText("3");
    await expect(paper.getByTestId("notebook-tuplet-left")).toHaveCount(0);
    await expect(paper.getByTestId("notebook-beam-level-2")).not.toHaveCount(0);
    await expect(paper.getByTestId("notebook-beam-hook")).not.toHaveCount(0);
    await expect(paper.getByTestId("notebook-stamp-a0").getByTestId("notebook-note-flag-0")).toHaveCount(1);
    await expect(paper.getByTestId("notebook-stamp-r0").getByTestId("notebook-note-flag-0")).toHaveCount(1);
    await expect(paper.getByTestId("notebook-stamp-t0").getByTestId("notebook-note-flag-0")).toHaveCount(0);
    await page.screenshot({ path: `generated-artifacts/explicit-beams-${viewport.width}.png` });

    await openSettings(page);
    // Changing the denominator by clicking away must preserve an unsubmitted numerator.
    await page.getByTestId("notebook-notation-beats").fill("6");
    await page.getByTestId("notebook-notation-unit-8").click();
    await expect(page.getByTestId("notebook-notation-beats")).toHaveValue("6");
    await page.getByTestId("notebook-panel-close").click();
    await expect.poll(firstRowBeams).toBe(0);
    await openSettings(page);
    await saveNotebook(page); await closeNotice(page);
    const saved = await latestSavedNotebook(page);
    expect(saved.settings?.notationMeter).toEqual({ beats: 6, unit: 8 });
    expect(saved.settings?.beatsPerMeasure).toBe(4);
    expect(saved.settings?.bpm).toBe(84);
    await page.reload();
    await page.getByTestId("mode-cycle-label").waitFor();
    await enterNotebook(page); await openSettings(page); await openSaved(page, "Explicit tuplet beams");
    await settingsTab(page, "theme");
    await expect(page.getByTestId("notebook-notation-beats")).toHaveValue("6");
    await page.getByTestId("notebook-panel-close").click();
    await expect.poll(firstRowBeams).toBe(0);
  });
}

test("writing that was not saved is offered again after a reload", async ({ page }) => {
  await openNotebook(page);
  const marks = page.locator('[data-testid^="notebook-stamp-"]');
  await chooseMode(page, "notes"); await chooseGlyph(page, "quarter");
  await expect(marks).toHaveCount(1);
  await waitForUnsavedCopy(page);
  await page.reload();
  await page.getByTestId("mode-cycle-label").waitFor();
  await enterNotebook(page);
  await expect(page.getByTestId("web-alert")).toBeVisible();
  await page.getByTestId("web-alert-action-1").click();
  await expect(marks).toHaveCount(1);
  expect(await storedNotes(page)).toHaveLength(0);
});

async function waitForUnsavedCopy(page: Page) {
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.endsWith("setup_draft_v1:staff-notebook")))).toBe(true);
}
async function openNotebook(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_lab_unlocked", "true");
    localStorage.setItem("practice_book", JSON.stringify([{
      id: "notebook-test-pattern", label: "Notebook 4/4 reference", createdAt: 1, mode: "beat",
      bpm: 60, beatsPerMeasure: 4, beatTypes: ["accent", "normal", "mute", "normal"],
      beatSubdivisions: { "1": ["normal", "normal"] }, barRepeats: {}, barLoopMode: "loop", subdivisionPattern: [],
    }]));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("mode-cycle-label").waitFor({ timeout: 60000 });
  const skip = page.getByText(/건너뛰기|Skip/i).first();
  if (await skip.isVisible()) await skip.click();
  await enterNotebook(page);
}

async function leaveNotebookViaModeDial(page: Page) {
  await page.getByTestId("mode-cycle-label").click();
  const dial = page.getByTestId("mode-dial-touch-frame");
  await expect(dial).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(dial).toHaveAttribute("aria-valuetext", /^(Bar|바)$/i);
  await page.keyboard.press("Enter");
}

test("notebook mode dial opens in place and is the only header mode-navigation control", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page);
  const trigger = page.getByTestId("mode-cycle-label");
  const dial = page.getByTestId("mode-dial-touch-frame");
  const paper = page.getByTestId("notebook-drawing");

  await expect(trigger).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(trigger).toHaveCSS("border-top-width", "0px");
  await expect(trigger).toHaveCSS("min-height", "44px");
  await expect(trigger).toHaveCSS("padding-left", "16px");
  await expect(page.getByTestId("notebook-close")).toHaveCount(0);
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect(dial).toBeVisible();
  await expect(paper).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dial).toHaveCount(0);
  await expect(paper).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");

  await leaveNotebookViaModeDial(page);
  await expect(paper).toHaveCount(0);
  await expect(page.getByTestId("mode-cycle-label")).toContainText(/Bar|바/);
});

test("notebook menu opens a notebook-only library with protected load, save, new, and delete", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const saved: StaffNotebook = {
    id: "dedicated-library-note",
    title: "Saved staff notebook",
    updatedAt: 1,
    pages: [{ id: "dedicated-library-page", staffCount: 7, strokes: [], stamps: [] }],
  };
  await page.addInitScript((notebook) => {
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([notebook]));
    localStorage.setItem("metronome_language", "ko");
  }, saved);
  await openNotebook(page);

  const openLibrary = async () => {
    await page.getByTestId("notebook-right-toggle").click();
    await page.getByTestId("notebook-mode-library").click();
    await expect(page.getByTestId("notebook-library-panel")).toBeVisible();
  };
  await openLibrary();
  await expect(page.getByTestId("notebook-saved-row-dedicated-library-note")).toBeVisible();
  await expect(page.getByTestId("notebook-library-content")).not.toContainText("Notebook 4/4 reference");

  const title = page.getByTestId("notebook-title-input");
  await title.fill("Unsaved notebook draft");
  await page.getByTestId("notebook-open-dedicated-library-note").click();
  await expect(page.getByText(/저장하지 않은 변경/)).toBeVisible();
  await page.getByTestId("web-alert-action-0").click();
  await expect(title).toHaveValue("Unsaved notebook draft");

  await page.getByTestId("notebook-open-dedicated-library-note").click();
  await page.getByTestId("web-alert-action-1").click();
  await expect(page.getByTestId("notebook-library-panel")).toHaveCount(0);
  await expect(page.getByTestId("notebook-drawing")).toBeVisible();

  await openLibrary();
  await page.getByTestId("notebook-delete-dedicated-library-note").click();
  await expect(page.getByText("이 노트를 삭제할까요?")).toBeVisible();
  await page.getByTestId("web-alert-action-1").click();
  await expect(page.getByTestId("notebook-saved-row-dedicated-library-note")).toHaveCount(0);
  await expect(page.getByText("아직 저장된 노트가 없어요.")).toBeVisible();

  await page.getByTestId("notebook-new").click();
  await expect(page.getByTestId("notebook-library-panel")).toHaveCount(0);
  await openLibrary();
  await title.fill("Created from notebook library");
  await page.getByTestId("notebook-save").click();
  await expect(page.getByTestId("web-alert")).toBeVisible();
  await closeNotice(page);
  await expect(page.getByTestId("notebook-library-content")).toContainText("Created from notebook library");
  await page.getByTestId(/^notebook-open-/).first().click();
  await expect(page.getByTestId("notebook-library-panel")).toHaveCount(0);
  await expect(page.getByTestId("notebook-drawing")).toBeVisible();

  await page.setViewportSize({ width: 768, height: 1024 });
  await openLibrary();
  await expect(page.getByTestId("notebook-title-input")).toBeVisible();
  await page.getByTestId("notebook-library-close").click();
  await expect(page.getByTestId("notebook-library-panel")).toHaveCount(0);
});

test("manual boundary editing refreshes effective measures without moving notes when automatic spacing is off", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const reference: StaffNotebook = {
    id: "boundary-ownership", title: "Boundary ownership", updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, autoSpacing: false, measuresPerRow: 4, rowsPerPage: 7 },
    pages: [{ id: "boundary-page", staffCount: 7, strokes: [], stamps: [
      { id: "a", glyph: "quarter", x: 150, y: 257, size: 26, measure: 0 },
      { id: "b", glyph: "quarter", x: 330, y: 257, size: 26, measure: 1 },
      { id: "bar", glyph: "barline", x: 244, y: 257, size: 26, measure: 1 },
    ] }],
  };
  await page.addInitScript((ref) => {
    if (!localStorage.getItem("lab_staff_notebooks_v1")) localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([ref]));
    localStorage.setItem("metronome_language", "ko");
  }, reference);
  await openNotebook(page); await openSettings(page); await openSaved(page, reference.title);
  await page.getByTestId("notebook-panel-close").click();
  await chooseMode(page, "notes");
  const paper = (await page.getByTestId("notebook-drawing").boundingBox())!, ratio = await paperRatio(page);
  await page.mouse.click(paper.x + 244 * ratio, paper.y + 257 * ratio);
  await paperDrag(page, { x: 244, y: 257 }, { x: 500, y: 257 });
  await expect(page.getByText("마디선 위치를 변경해요", { exact: true })).toBeVisible();
  await page.getByText("계속", { exact: true }).last().click();
  await openSettings(page); await saveNotebook(page); await closeNotice(page);
  const readSaved = async () => (await storedNotes(page)).find((n) => n.id === reference.id);
  await expect.poll(async () => (await readSaved())?.pages[0].stamps?.find((s) => s.id === "b")?.measure).toBe(0);
  const saved = (await readSaved())!;
  const savedStamps = saved.pages[0].stamps!;
  expect(savedStamps.find((s) => s.id === "a")).toEqual(reference.pages[0].stamps![0]);
  expect(savedStamps.find((s) => s.id === "b")).toEqual({ ...reference.pages[0].stamps![1], measure: 0 });
  expect(Math.abs(savedStamps.find((s) => s.id === "bar")!.x - 500)).toBeLessThan(1 / ratio);
  expect(savedStamps.find((s) => s.id === "bar")!.measure).toBe(1);
});

test("notebook measure actions: held automatic and manual barlines delete one chosen side and undo", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const reference: StaffNotebook = {
    id: "bar-actions", title: "Adjacent measures", updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, autoSpacing: false, measuresPerRow: 4, showBarlines: true },
    pages: [{ id: "p", staffCount: 7, strokes: [{ id: "memo", width: 3, points: [{ x: 405, y: 134 }, { x: 520, y: 138 }] }],
      stamps: [150, 330, 530, 730].map((x, i) => ({ id: String.fromCharCode(97 + i), glyph: "quarter", x, y: 102, size: 26 })) }],
  };
  await page.addInitScript((ref) => localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([ref])), reference);
  await openNotebook(page); await openSettings(page); await openSaved(page, reference.title);
  await expect(page.getByText(/Open rhythm capture|리듬 기록으로/)).toHaveCount(0);
  await page.getByTestId("notebook-panel-close").click();
  await chooseMode(page, "notes");
  const box = (await page.getByTestId("notebook-drawing").boundingBox())!;
  const ratio = await paperRatio(page);
  const point = (x: number) => ({ x: box.x + x * ratio, y: box.y + 102 * ratio });
  const hold = async (x: number) => {
    const p = point(x);
    await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.waitForTimeout(550); await page.mouse.up();
    await expect(page.getByText(/Which measure should be deleted|어느 마디를 지울까요/)).toBeVisible();
  };
  await hold(450);
  await page.getByRole("button", { name: /Delete preceding measure|앞 마디 삭제/ }).click();
  await expect(page.getByText(/Handwriting crosses this barline|마디선을 가로지르는 필기가 있습니다/)).toBeVisible();
  await page.getByTestId("notebook-layout-cancel").click();
  await expect(page.getByTestId("notebook-stamp-b")).toBeVisible();
  await hold(450);
  await page.getByRole("button", { name: /Delete following measure|뒤 마디 삭제/ }).click();
  await page.getByRole("button", { name: /Delete this measure|이 마디 삭제/ }).click();
  await expect(page.getByTestId("notebook-stamp-c")).toHaveCount(0);
  for (const id of ["a", "b", "d"]) await expect(page.getByTestId(`notebook-stamp-${id}`)).toBeVisible();
  await noteAction(page, "notebook-note-undo");
  await expect(page.getByTestId("notebook-stamp-c")).toBeVisible();
  const p = point(490);
  await page.mouse.click(p.x, p.y);
  await chooseGlyph(page, "barline");
  await expect(page.getByText(/This splits only the current measure|현재 마디만 둘로 나눕니다/)).toContainText(/crossing the barline|마디선을 가로지르는 필기/);
  await page.getByRole("button", { name: /^Place barline$|^마디선 놓기$/ }).click();
  await hold(490);
  await page.getByRole("button", { name: /Delete following measure|뒤 마디 삭제/ }).click();
  await page.getByRole("button", { name: /Delete this measure|이 마디 삭제/ }).click();
  await expect(page.getByTestId("notebook-stamp-c")).toHaveCount(0);
  await expect(page.getByTestId("notebook-stamp-d")).toBeVisible();
});

test("notebook measure actions: zoom warns before splitting handwriting and leaves the saved stroke intact", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const stroke = { id: "memo", width: 3, points: [{ x: 625, y: 130 }, { x: 680, y: 132 }] };
  const reference: StaffNotebook = {
    id: "bar-zoom", title: "Long handwriting", updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, measuresPerRow: 4 },
    pages: [{ id: "p", staffCount: 7, strokes: [stroke] }],
  };
  await page.addInitScript((ref) => localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([ref])), reference);
  await openNotebook(page); await openSettings(page); await openSaved(page, reference.title);
  await settingsTab(page, "theme");
  const zoom = page.getByTestId("notebook-paper-zoom");
  await zoom.fill("110"); await zoom.press("Enter");
  await expect(page.getByText(/At this zoom the handwriting|배율을 바꾸면 필기가/)).toBeVisible();
  await page.getByTestId("notebook-layout-cancel").click();
  await expect(zoom).toHaveValue("100");
  await zoom.fill("110"); await zoom.press("Enter");
  await page.getByRole("button", { name: /^Change zoom$|^배율 변경$/ }).click();
  await expect(zoom).toHaveValue("110");
  await saveNotebook(page); await closeNotice(page);
  await expect.poll(async () => (await latestSavedNotebook(page)).updatedAt).toBeGreaterThan(1);
  expect((await latestSavedNotebook(page)).pages[0].strokes).toEqual([stroke]);
});

for (const width of [390, 768, 844]) test(`musical-layout settings, group edit and random copy at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : width === 844 ? 390 : 1024 });
  const reference: StaffNotebook = {
    id: `layout-journey-${width}`, title: `Layout verification ${width}`, updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, autoSpacing: false, autoScale: true, notationMeter: { beats: 4, unit: 4 }, measuresPerRow: 2, rowsPerPage: 3 },
    pages: [{ id: "reference-page", staffCount: 3,
      stamps: Array.from({ length: 16 }, (_, i) => ({ id: `layout-${i}`, glyph: "sixteenth", x: 50 + i * 30, y: 102, size: 26, role: i === 0 ? "strong" : "normal" })),
      strokes: [{ id: "reference-ink", width: 2, points: [{ x: 100, y: 115 }, { x: 150, y: 115 }] }],
      tuplets: [{ id: "reference-tuplet", stampIds: ["layout-0", "layout-1", "layout-2"], ratio: { actual: 3, normal: 2 } }],
      anchor: { x: 500, y: 102 },
    }],
  };
  await page.addInitScript((ref) => {
    if (!localStorage.getItem("lab_staff_notebooks_v1")) localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([ref]));
    localStorage.setItem("metronome_language", "ko");
  }, reference);
  await openNotebook(page);
  await openSettings(page);
  await openSaved(page, reference.title);
  await settingsTab(page, "theme");
  for (const id of ["notebook-auto-spacing", "notebook-auto-scale", "notebook-show-barlines", "notebook-paper-zoom", "notebook-random-unit-measure", "notebook-random-unit-row", "notebook-random-signs"]) {
    await page.getByTestId(id).scrollIntoViewIfNeeded();
    await expect(page.getByTestId(id)).toBeVisible();
  }
  await page.getByTestId("notebook-auto-spacing").click();
  await expect(page.getByTestId("notebook-layout-choice")).toBeVisible();
  await page.getByRole("button", { name: /Move overflow to next row|넘치는 부분 다음 줄로/ }).click();
  await expect(page.getByTestId("notebook-layout-choice")).not.toBeVisible();
  await page.getByTestId("notebook-show-barlines").click();
  await saveNotebook(page);
  await closeNotice(page);
  const read = () => storedNotes(page);
  await expect.poll(async () => (await read()).find((n: StaffNotebook) => n.id === reference.id)?.settings?.autoSpacing).toBe(true);
  const arranged = (await read()).find((n: StaffNotebook) => n.id === reference.id) as StaffNotebook;
  expect(arranged.settings!.measuresPerRow).toBe(2);
  expect(arranged.settings!.autoSpacing).toBe(true);
  expect(arranged.pages[0].measureCounts![0]).toBe(1);
  expect(arranged.pages.flatMap((p) => p.stamps ?? []).filter((s) => !s.generated)).toHaveLength(16);
  expect(arranged.pages.flatMap((p) => p.tuplets ?? [])[0].ratio).toEqual({ actual: 3, normal: 2 });
  await settingsTab(page, "theme");
  await page.getByTestId("notebook-auto-spacing").click();
  await saveNotebook(page);
  await closeNotice(page);
  await expect.poll(async () => (await read()).find((n: StaffNotebook) => n.id === reference.id)?.settings?.autoSpacing).toBe(false);
  const disabled = (await read()).find((n: StaffNotebook) => n.id === reference.id) as StaffNotebook;
  expect(disabled.pages).toEqual(arranged.pages);
  await page.getByTestId("notebook-panel-close").click();
  await chooseMode(page, "select");
  await page.getByTestId("notebook-select-row").click();
  const paper = (await page.getByTestId("notebook-drawing").boundingBox())!;
  // The draggable control docks cover the middle on short landscape screens.
  // Select the same row at its unobstructed left edge.
  await page.mouse.click(paper.x + 45 * await paperRatio(page), paper.y + 100 * await paperRatio(page));
  await expect(page.getByTestId("notebook-edit-selection")).toBeEnabled();
  await page.getByTestId("notebook-edit-selection").click();
  await expect(page.getByTestId("notebook-object-editor")).toBeVisible();
  await page.getByTestId("notebook-ratio-normal").fill("1");
  await page.getByTestId("notebook-ratio-apply").click();
  await page.getByRole("button", { name: "편집기 닫기", exact: true }).click();
  await openSettings(page);
  await saveNotebook(page);
  await closeNotice(page);
  const edited = (await read()).find((n: StaffNotebook) => n.id === reference.id) as StaffNotebook;
  expect(edited.pages.flatMap((p) => p.tuplets ?? [])[0].ratio).toEqual({ actual: 3, normal: 1 });
  await page.getByTestId("notebook-panel-close").click();
  await page.getByTestId("notebook-playback-random").click();
  await openSettings(page);
  await page.getByTestId("notebook-reshuffle").click();
  await page.getByTestId("notebook-panel-close").click();
  await page.getByTestId("notebook-playback-random").click();
  await expect(page.getByText("현재 순서를 저장할까요?", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^저장$/ }).click();
  await expect.poll(async () => (await read()).length).toBe(2);
  const saved = await read() as StaffNotebook[];
  expect(saved.find((n) => n.id === reference.id)!.pages).toEqual(edited.pages);
  expect(saved.find((n) => n.id !== reference.id)!.settings!.random).toBe(false);
  await page.screenshot({ path: `generated-artifacts/notebook-layout-${width}.png` });
});

async function enterNotebook(page: Page) {
  await test.step("Open the notebook directly from the mode dial", async () => {
    await page.getByTestId("mode-cycle-label").click();
    const dial = page.getByTestId("mode-dial-touch-frame");
    await expect(dial).toBeVisible();
    // Pick by the public accessibility value, not animation timing or pixels.
    const name = /^(Staff notebook|오선 노트)$/i;
    for (let step = 0; step < 6 && !name.test(await dial.getAttribute("aria-valuetext") ?? ""); step += 1) {
      await page.keyboard.press("ArrowRight");
    }
    await expect(dial).toHaveAttribute("aria-valuetext", name);
    await page.keyboard.press("Enter");
    await expect(dial).toHaveCount(0);
    await expect(page.getByTestId("notebook-drawing")).toBeVisible();
  });
}
async function closeNotice(page: Page) {
  const ok = page.getByText(/^OK$|^확인$/).last();
  if (await ok.isVisible()) await ok.click();
}
async function latestSavedNotebook(page: Page): Promise<StaffNotebook> {
  const [saved] = await storedNotes(page);
  if (!saved) throw new Error("No notebook was saved in the active profile");
  return saved;
}
const SWIPE_E2E = { pitchStep: SWIPE.pitchStep, enter: SWIPE.enter, roleSlot: SWIPE.roleSlot, durationStep: SWIPE.durationStep, dot: SWIPE.dot, stack: SWIPE.stack, pin: SWIPE.pin };
type SwipeNote = {
  /** Staff steps above the followed note (negative is lower). */
  pitch?: number;
  /** 0 S, 1 A, 2 N, 3 M. Omit to release in the pitch stage. */
  role?: 0 | 1 | 2 | 3;
  /** Steps from the remembered length: positive is longer. */
  duration?: number;
  dot?: boolean;
  stack?: boolean;
  cancel?: boolean;
  /** Runs while the finger is still down, just before release. */
  hold?: () => Promise<void>;
};
async function moveToSwipeItem(page: Page, id: string) {
  const box = (await page.getByTestId(id).boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(point.x, point.y, { steps: 8 });
  return point;
}
/** Follow visible items (including any safe-area relocation), not assumed pointer origins. */
async function swipeNote(page: Page, s: SwipeNote = {}) {
  const tile = (await page.getByTestId("notebook-note-origin").boundingBox())!;
  const x = tile.x + tile.width / 2, y0 = tile.y + tile.height / 2;
  await page.mouse.move(x, y0); await page.mouse.down();
  await expect(page.getByTestId("notebook-swipe-entry")).toBeVisible();
  const y = y0 - (s.pitch ?? 0) * SWIPE_E2E.pitchStep;
  await page.mouse.move(x, y, { steps: 4 });
  if (s.role !== undefined) {
    const enterX = x + SWIPE_E2E.enter + 2;
    await page.mouse.move(enterX, y);
    await expect(page.getByTestId("notebook-swipe-entry")).toHaveAttribute("data-stage", "role");
    if (await page.getByTestId("notebook-swipe-entry").getAttribute("data-settling") === "true")
      await moveToSwipeItem(page, "notebook-swipe-role-strong");
    const rolePoint = await moveToSwipeItem(page, `notebook-swipe-role-${["strong", "normal", "ghost", "rest"][s.role]}`);
    await page.mouse.move(rolePoint.x, rolePoint.y - SWIPE_E2E.enter - 2, { steps: 8 });
    await expect(page.getByTestId("notebook-swipe-entry")).toHaveAttribute("data-stage", "duration");
    const selected = page.getByTestId("notebook-swipe-entry").locator('[data-testid^="notebook-swipe-duration-"][data-selected="true"]');
    const selectedId = (await selected.getAttribute("data-testid"))!;
    const durationPoint = await moveToSwipeItem(page, selectedId);
    const step = Number(await page.getByTestId("notebook-swipe-entry").getAttribute("data-duration-step"));
    const durationY = durationPoint.y - (s.duration ?? 0) * step;
    await page.mouse.move(durationPoint.x, durationY, { steps: 8 });
    if (s.dot) {
      await page.mouse.move(durationPoint.x - SWIPE_E2E.dot - 6, durationY, { steps: 6 });
      await page.mouse.move(durationPoint.x, durationY, { steps: 6 });
    }
    if (s.stack) await page.mouse.move(durationPoint.x + SWIPE_E2E.stack + 6, durationY, { steps: 6 });
    if (s.cancel) {
      await moveToSwipeItem(page, "notebook-swipe-cancel");
      await expect(page.getByTestId("notebook-swipe-cancel")).toHaveAttribute("data-hovered", "true");
    }
  }
  if (s.hold) await s.hold();
  await page.mouse.up();
  await expect(page.getByTestId("notebook-swipe-entry")).toHaveCount(0);
}
/** Note-head centers on the paper in document order. */
async function noteHeads(page: Page) {
  return page.getByTestId("notebook-drawing").getByTestId("notebook-note-head").evaluateAll((nodes) => nodes.map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  }));
}
async function chooseMode(page: Page, mode: "ink" | "notes" | "select" | "settings") {
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId(`notebook-mode-${mode}`).click();
}
async function openSettings(page: Page) {
  await chooseMode(page, "settings");
  await settingsTab(page, "theme");
  await expect(page.getByTestId("notebook-settings-paper-heading")).toBeAttached();
}
async function settingsTab(page: Page, tab: "theme" | "sound" | "practice" | "keyboard") {
  await page.getByTestId(`notebook-settings-tab-${tab}`).click();
}
/** The library, title and save button are on the Practice tab of the open settings panel. */
async function saveNotebook(page: Page) {
  await settingsTab(page, "practice");
  await page.getByTestId("notebook-save").click();
  // Storage is written before the result is announced.
  await expect(page.getByTestId("web-alert")).toBeVisible();
}
async function openLegacyMeasureCount(page: Page, count: number) {
  const ref: StaffNotebook = { id: `legacy-layout-${count}`, title: `Legacy ${count}-measure layout`, updatedAt: 1,
    pages: [{ id: "legacy-page", staffCount: 7, strokes: [] }],
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, measuresPerRow: count } };
  await page.addInitScript((notebook) => {
    if (!localStorage.getItem("lab_staff_notebooks_v1")) localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([notebook]));
  }, ref);
  await openNotebook(page);
  await openSettings(page);
  await openSaved(page, ref.title);
}
async function noteAction(page: Page, id: string) {
  const action = page.getByTestId(id);
  if (!await action.isVisible()) await page.getByTestId("notebook-note-more").click();
  await action.click();
}
async function chooseGlyph(page: Page, glyph: string) {
  const category = glyph.startsWith("rest-") ? "rest" : ["whole", "half", "quarter", "eighth", "sixteenth", "thirty_second"].includes(glyph) ? "note" : "marks";
  if (category === "note") {
    await page.waitForTimeout(260);
    await page.getByTestId("notebook-note-origin").focus();
    await page.getByTestId("notebook-note-origin").press("Enter");
    await page.getByTestId("notebook-note-role-normal").click();
    await page.getByTestId("notebook-note-plain").click();
    await page.getByTestId(`notebook-note-duration-${glyph}`).click();
  } else if (category === "rest") {
    await page.waitForTimeout(260);
    await page.getByTestId("notebook-note-origin").focus();
    await page.getByTestId("notebook-note-origin").press("Enter");
    await page.getByTestId("notebook-note-role-rest").click();
    await page.getByTestId("notebook-note-plain").click();
    await page.getByTestId(`notebook-note-duration-${glyph.slice(5)}`).click();
  } else {
    await page.getByTestId(`notebook-category-${category}`).click();
    if (!glyph.startsWith("time-")) await page.getByTestId(`notebook-symbol-${glyph}`).click();
    else {
      await page.getByTestId("notebook-symbol-meter-picker").click();
      const [, numerator, denominator] = glyph.split("-");
      for (const [type, allowed, target] of [
        ["numerator", Array.from({ length: 12 }, (_, i) => i + 1), Number(numerator)],
        ["denominator", [2, 4, 8, 16], Number(denominator)],
      ] as const) {
        const wheel = page.getByTestId(`notebook-meter-${type}`);
        const initial = Number(await page.getByTestId(`notebook-meter-${type}-value`).textContent());
        const delta = allowed.indexOf(target) - allowed.indexOf(initial);
        for (let i = 0; i < Math.abs(delta); i++) await wheel.press(delta > 0 ? "ArrowUp" : "ArrowDown");
      }
      await expect(page.getByTestId("notebook-meter-preview")).toHaveAttribute("aria-label", `${numerator}/${denominator}`);
      await page.getByTestId("notebook-meter-picker-apply").click();
    }
  }
}
async function rowsTo(page: Page, value: number) {
  await page.getByTestId("notebook-rows").fill(String(value));
  await page.getByTestId("notebook-rows").press("Enter");
}
/** Screen pixels per paper unit; portrait phones draw fewer measures per row, so larger. */
const paperRatio = (page: Page) => page.getByTestId("notebook-drawing").locator("svg > g").first()
  .evaluate((group) => (group as SVGGElement).getScreenCTM()!.a);
async function paperDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const box = (await page.getByTestId("notebook-drawing").boundingBox())!;
  const ratio = await paperRatio(page);
  await page.mouse.move(box.x + from.x * ratio, box.y + from.y * ratio);
  await page.mouse.down();
  await page.mouse.move(box.x + to.x * ratio, box.y + to.y * ratio, { steps: 12 });
  await page.mouse.up();
}

async function holdInkTool(page: Page, tool: "pen" | "erase") {
  await openInkToolMenu(page);
  await page.getByTestId(`notebook-ink-options-${tool}`).click();
  await expect(page.getByTestId("notebook-ink-options")).toBeVisible();
}
async function openInkToolMenu(page: Page) {
  const box = (await page.getByTestId("notebook-ink-tool").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.waitForTimeout(600); await page.mouse.up();
  await expect(page.getByTestId("notebook-ink-tool-menu")).toBeVisible();
}
async function chooseInkTool(page: Page, tool: "pen" | "erase" | "move") {
  await openInkToolMenu(page);
  await page.getByTestId(`notebook-tool-${tool}`).click();
  await expect(page.getByTestId("notebook-ink-tool-menu")).toHaveCount(0);
}
for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 844, height: 390 }]) {
  test(`ink options and partial cuts persist without leaking input at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page);
    const paper = page.getByTestId("notebook-drawing");
    await chooseInkTool(page, "move");
    await holdInkTool(page, "pen");
    await expect(page.getByTestId("notebook-ink-options")).toBeInViewport({ ratio: 1 });
    // Opening a tool's options also picks that tool.
    await expect(page.getByTestId("notebook-ink-tool")).toHaveAccessibleName(/Pen|펜/);
    await page.getByTestId("notebook-ink-color-2").click();
    await page.getByTestId("notebook-ink-width-6").click();
    const bounds = (await paper.boundingBox())!;
    await page.mouse.click(bounds.x + 10, bounds.y + 10);
    await expect(paper.locator('[data-testid^="notebook-ink-"]')).toHaveCount(0);
    // Backdrop click may close the modal.
    if (await page.getByTestId("notebook-ink-options-close").isVisible()) await page.getByTestId("notebook-ink-options-close").click();
    await chooseInkTool(page, "pen");
    await paperDrag(page, { x: 140, y: 110 }, { x: 360, y: 110 });
    await expect(paper.locator('path[stroke="#2468c4"][stroke-width="6"]')).toHaveCount(1);
    await holdInkTool(page, "erase");
    await expect(page.getByTestId("notebook-ink-options")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `generated-artifacts/notebook-eraser-popup-${viewport.width}.png` });
    await page.getByTestId("notebook-eraser-partial").click();
    await page.getByTestId("notebook-ink-options-close").click();
    await chooseInkTool(page, "erase");
    await paperDrag(page, { x: 250, y: 80 }, { x: 250, y: 140 });
    await expect(paper.locator("mask")).toHaveCount(1);
    await page.getByLabel(/^Undo$|^실행 취소$/).click();
    await expect(paper.locator("mask")).toHaveCount(0);
    await page.getByLabel(/^Redo$|^다시 실행$/).click();
    await expect(paper.locator("mask")).toHaveCount(1);
    await page.screenshot({ path: `generated-artifacts/notebook-partial-ink-${viewport.width}.png` });
    await openSettings(page); await saveNotebook(page); await closeNotice(page);
    const saved = (await storedNotes(page))[0];
    expect(saved.pages[0].strokes).toHaveLength(1);
    expect(saved.pages[0].strokes[0]).toMatchObject({ color: "#2468c4", width: 6 });
    expect(saved.pages[0].strokes[0].erasures).toHaveLength(1);
    await openSaved(page, saved.title); await page.getByTestId("notebook-panel-close").click();
    await expect(paper.locator("mask")).toHaveCount(1);
    await expect(paper.locator('path[stroke="#2468c4"][stroke-width="6"]')).toHaveCount(1);
  });
}

test("second-finger takeover cancels ink, erasing and note/selection movement without undo residue", async ({ page, context }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openNotebook(page);
  await paperDrag(page, { x: 100, y: 110 }, { x: 300, y: 110 });
  await chooseMode(page, "notes"); await chooseGlyph(page, "quarter");
  const paper = page.getByTestId("notebook-drawing");
  const cdp = await context.newCDPSession(page);
  for (const mode of ["pen", "erase", "notes", "select"] as const) {
    if (mode === "pen" || mode === "erase") { await chooseMode(page, "ink"); await chooseInkTool(page, mode); }
    else await chooseMode(page, mode);
    const objectState = () => paper.locator('[data-testid^="notebook-ink-"], [data-testid^="notebook-stamp-"]').evaluateAll((nodes) =>
      nodes.map((node) => ({ id: node.getAttribute("data-testid"), paths: [...node.querySelectorAll("path")].map((p) => p.getAttribute("d")),
        glyphs: [...node.querySelectorAll("g[transform]")].map((p) => p.getAttribute("transform")) })));
    const before = await objectState();
    const scroll = page.getByTestId("notebook-vertical-scroll");
    await scroll.evaluate((node) => { node.scrollTop = 20; });
    const box = (await paper.boundingBox())!;
    const x = box.x + 180, y = box.y + 100;
    const point = (id: number, dx: number, dy: number) => ({ id, x: x + dx, y: y + dy, radiusX: 3, radiusY: 3, force: 1 });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(1, 0, 0)] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(1, 10, 8)] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(1, 10, 8), point(2, 80, 8)] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(1, 40, 28), point(2, 110, 28)] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [point(2, 110, 28)] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(objectState).toEqual(before);
    await expect(paper.getByTestId("notebook-live-ink")).toHaveCount(0);
    await expect(page.getByTestId("notebook-drop-actions")).toHaveCount(0);
    // Both fingers moved 20 px down, and the paper followed them.
    await expect.poll(() => scroll.evaluate((node) => node.scrollTop)).toBeLessThan(5);
  }
  await openSettings(page); await saveNotebook(page);
  await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
  await closeNotice(page);
  const saved = await latestSavedNotebook(page);
  expect(saved.pages[0].strokes).toHaveLength(1);
  expect(saved.pages[0].stamps).toHaveLength(1);
});

test("vector partial erasing keeps visible stems, tuplets and beams across undo and reopen", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.addInitScript(() => localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
    id: "vector-cuts", title: "Vector cuts", updatedAt: 1,
    settings: { follow: false, lineUnit: "measure", playbackZoom: 1, bpm: 84, random: false, offsetX: 0, offsetY: 0, snap: true, beatsPerMeasure: 4 },
    pages: [{ id: "p", staffCount: 7, strokes: [],
      stamps: [0, 1, 2].map((i) => ({ id: `v${i}`, glyph: "eighth", x: 200 + i * 100, y: 114, size: 26 })),
      tuplets: [{ id: "t", stampIds: ["v0", "v1", "v2"] }] }],
  }])));
  await openNotebook(page); await openSettings(page); await openSaved(page, "Vector cuts");
  await page.getByTestId("notebook-panel-close").click();
  const paper = page.getByTestId("notebook-drawing");
  const beamPoints = await paper.getByTestId("notebook-beam-level-1").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("points")));
  await holdInkTool(page, "erase"); await page.getByTestId("notebook-eraser-partial").click();
  await page.getByTestId("notebook-ink-options-close").click(); await chooseInkTool(page, "erase");
  await paperDrag(page, { x: 200, y: 112 }, { x: 200, y: 118 });
  await expect(paper.getByTestId("notebook-stamp-v0").locator("g[mask]")).toHaveCount(1);
  await expect(paper.getByTestId("notebook-note-stem")).toHaveCount(3);
  await expect(paper.getByTestId("notebook-tuplet-number")).toHaveText("3");
  expect(await paper.getByTestId("notebook-beam-level-1").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("points")))).toEqual(beamPoints);
  await page.screenshot({ path: "generated-artifacts/notebook-vector-partial.png" });
  await page.getByLabel(/^Undo$|^실행 취소$/).click();
  await expect(paper.locator("mask")).toHaveCount(0);
  await page.getByLabel(/^Redo$|^다시 실행$/).click();
  await expect(paper.getByTestId("notebook-stamp-v0").locator("g[mask]")).toHaveCount(1);
  await openSettings(page); await saveNotebook(page); await closeNotice(page);
  const saved = (await storedNotes(page))[0];
  expect(saved.pages[0].stamps).toHaveLength(3);
  expect(saved.pages[0].tuplets[0].stampIds).toEqual(["v0", "v1", "v2"]);
  expect(saved.pages[0].stamps[0].erasures).toHaveLength(1);
  await openSaved(page, "Vector cuts"); await page.getByTestId("notebook-panel-close").click();
  await expect(paper.getByTestId("notebook-stamp-v0").locator("g[mask]")).toHaveCount(1);
  await holdInkTool(page, "erase"); await page.getByTestId("notebook-eraser-object").click();
  await page.getByTestId("notebook-ink-options-close").click();
  await paperDrag(page, { x: 200, y: 80 }, { x: 200, y: 90 });
  await expect(paper.getByTestId("notebook-stamp-v0")).toHaveCount(0);
  await page.getByLabel(/^Undo$|^실행 취소$/).click();
  await expect(paper.getByTestId("notebook-stamp-v0").locator("g[mask]")).toHaveCount(1);
});

test("automatic placement moves a grabbed note relatively and snaps live only vertically", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openNotebook(page); await chooseMode(page, "notes");
  await chooseGlyph(page, "quarter");
  const paper = page.getByTestId("notebook-drawing");
  const position = async () => {
    const transform = await paper.locator('g:has(> [data-testid="notebook-note-head"])').first().getAttribute("transform");
    const match = /translate\(([-.\d]+)[ ,]+([-.\d]+)\)/.exec(transform!)!;
    return { x: Number(match[1]), y: Number(match[2]) };
  };
  expect(await position()).toEqual({ x: 55, y: 102 });
  await expect(page.getByTestId("notebook-stamp-confirm")).toHaveCount(0);
  const box = (await paper.boundingBox())!, ratio = await paperRatio(page);
  // Grabbed off centre, the note must not jump to the finger.
  await page.mouse.move(box.x + 57 * ratio, box.y + 104 * ratio);
  await page.mouse.down();
  expect(await position()).toEqual({ x: 55, y: 102 });
  await page.mouse.move(box.x + 117 * ratio, box.y + 132 * ratio, { steps: 8 });
  await expect.poll(async () => (await position()).y).toBe(132);
  const live = await position();
  expect(Math.abs(live.x - 115)).toBeLessThan(1 / ratio);
  await page.mouse.up();
  expect(await position()).toEqual(live);
  await expect(page.getByTestId("notebook-drop-actions")).toHaveCount(0);
  await openSettings(page); await page.getByTestId("notebook-snap").click();
  await page.getByTestId("notebook-panel-close").click();
  await paperDrag(page, live, { x: live.x + 17, y: live.y + 9 });
  const free = await position();
  expect(Math.abs(free.y - live.y - 9)).toBeLessThan(1 / ratio);
  expect(free.y % 6).not.toBe(0);
  await chooseGlyph(page, "eighth");
  const transforms = await paper.locator('g:has(> [data-testid="notebook-note-head"])').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("transform")));
  const next = /translate\(([-.\d]+)[ ,]+([-.\d]+)\)/.exec(transforms[1]!)!;
  expect(Number(next[2])).toBe(free.y);
  // Right after the moved note, clear of its ink.
  expect(Number(next[1]) - free.x).toBeGreaterThanOrEqual(22);
  expect(Number(next[1]) - free.x).toBeLessThan(70);
  await openSettings(page); await saveNotebook(page);
  const saved = (await storedNotes(page))[0];
  expect(saved.pages[0].stamps[0]).toMatchObject(free);
  expect(saved.pages[0].stamps).toHaveLength(2);
  expect(saved.settings.snap).toBe(false);
});

test("relative note movement converts zoom and scroll before snapping", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const reference = {
    ...originalNote, id: "zoom-reference", title: "Zoom reference",
    pages: [{ id: "zoom-page", staffCount: 12, strokes: [], stamps: [{ id: "zoom-note", glyph: "quarter", x: 200, y: 257, size: 26 }] }],
  };
  await page.addInitScript((note) => localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([note])), reference);
  await openNotebook(page); await openSettings(page);
  await openSaved(page, reference.title); await page.getByTestId("notebook-panel-close").click();
  await chooseMode(page, "ink");
  for (let i = 0; i < 5; i++) await page.getByLabel(/^Zoom in$|^확대$/).click();
  await chooseMode(page, "notes");
  await page.getByTestId("notebook-horizontal-scroll").evaluate((node) => { node.scrollLeft = 90; });
  await page.getByTestId("notebook-vertical-scroll").evaluate((node) => { node.scrollTop = 150; });
  const paper = page.getByTestId("notebook-drawing"), bounds = (await paper.boundingBox())!;
  expect(bounds.width).toBeGreaterThan(1100);
  const ratio = await paperRatio(page);
  await page.mouse.click(bounds.x + 200 * ratio, bounds.y + 257 * ratio);
  await paperDrag(page, { x: 203, y: 259 }, { x: 243, y: 279 });
  await expect(page.getByTestId("notebook-drop-actions")).toHaveCount(0);
  await openSettings(page); await saveNotebook(page);
  const saved = (await storedNotes(page))[0];
  expect(saved.pages[0].stamps[0].y).toBe(275);
  expect(Math.abs(saved.pages[0].stamps[0].x - 240)).toBeLessThan(1 / ratio);
});

for (const viewport of [{ width: 768, height: 1024 }, { width: 844, height: 390 }]) {
  test(`swipe entry stays on screen and cancels on mode change at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page); await chooseMode(page, "notes");
    const origin = (await page.getByTestId("notebook-note-origin").boundingBox())!;
    const x = origin.x + origin.width / 2, y = origin.y + origin.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(page.getByTestId("notebook-swipe-pitch")).toBeVisible();
    await expect(page.getByTestId("notebook-rest-tile")).toHaveCount(0);
    await page.mouse.move(x + SWIPE_E2E.enter + 2, y);
    await moveToSwipeItem(page, "notebook-swipe-role-strong");
    const role = await moveToSwipeItem(page, "notebook-swipe-role-strong");
    await page.mouse.move(role.x, role.y - SWIPE.enter - 2, { steps: 8 });
    await expect(page.getByTestId("notebook-swipe-duration-quarter")).toBeVisible();
    for (const duration of ["whole", "half", "quarter", "eighth", "sixteenth", "thirty_second"])
      await expect(page.getByTestId(`notebook-swipe-duration-${duration}`)).toBeInViewport({ ratio: 1 });
    const quarter = (await page.getByTestId("notebook-swipe-duration-quarter").boundingBox())!;
    const dot = (await page.getByTestId("notebook-swipe-dot").boundingBox())!;
    const stack = (await page.getByTestId("notebook-swipe-stack").boundingBox())!;
    // Only their borders may touch.
    expect(dot.x + dot.width).toBeLessThanOrEqual(quarter.x + 2);
    expect(stack.x).toBeGreaterThanOrEqual(quarter.x + quarter.width - 1);
    await page.screenshot({ path: `generated-artifacts/note-picker-${viewport.width}x${viewport.height}.png` });
    await page.getByTestId("notebook-right-toggle").focus();
    await page.getByTestId("notebook-right-toggle").press("Enter");
    await page.getByTestId("notebook-mode-ink").focus();
    await page.getByTestId("notebook-mode-ink").press("Enter");
    await page.mouse.up();
    await expect(page.getByTestId("notebook-drawing").getByTestId("notebook-note-head")).toHaveCount(0);
    await chooseMode(page, "notes"); await chooseGlyph(page, "whole");
    await expect(page.getByTestId("notebook-drawing").getByTestId("notebook-note-head")).toHaveCount(1);
    await expect(page.getByTestId("notebook-stamp-confirm")).toHaveCount(0);
  });
}

test("notebook paper shows all six engraved rest shapes with their standard staff anchors", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const names = ["whole", "half", "quarter", "eighth", "sixteenth", "thirty_second"];
  const reference: StaffNotebook = {
    id: "engraved-rests", title: "Engraved rests", updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, measuresPerRow: 1 },
    pages: [{ id: "p", staffCount: 7, strokes: [], stamps: names.map((name, i) => ({
      id: name, glyph: `rest-${name}`, x: 140 + i * 118, y: 102, size: 26, dotted: i === 5,
    })) }],
  };
  await page.addInitScript((note) => localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([note])), reference);
  await openNotebook(page);
  await openSettings(page); await openSaved(page, reference.title);
  await page.getByTestId("notebook-panel-close").click();
  const paper = page.getByTestId("notebook-drawing");
  await expect(paper.getByTestId("notebook-rest-outline")).toHaveCount(6);
  const rest = (name: string) => paper.getByTestId(`notebook-rest-${name}`).getByTestId("notebook-rest-outline");
  await expect(rest("whole")).toHaveAttribute("transform", /^translate\(\S+ 90\)/);
  await expect(rest("half")).toHaveAttribute("transform", /^translate\(\S+ 102\)/);
  const outlines = await paper.getByTestId("notebook-rest-outline").evaluateAll((paths) => paths.map((path) => path.getAttribute("d")));
  expect(new Set(outlines).size).toBe(6);
  await expect(paper.getByTestId("notebook-rest-dot")).toHaveCount(1);
  await page.screenshot({ path: "generated-artifacts/notebook-engraved-rests.png" });
});

for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 844, height: 390 }]) {
  test(`rest gestures place once, preserve dots and form conventional tuplets at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openNotebook(page); await chooseMode(page, "notes");
    await page.getByTestId("notebook-tuplet").click();
    await swipeNote(page, { role: 3 });
    const paper = page.getByTestId("notebook-drawing");
    await expect(paper.locator('[data-testid^="notebook-stamp-"]')).toHaveCount(1);
    const origin = page.getByTestId("notebook-note-origin");
    await swipeNote(page, { role: 3, duration: -3, dot: true, hold: async () => {
      await expect(page.getByTestId("notebook-note-tile")).toHaveAttribute("aria-hidden", "true");
      await expect(page.getByTestId("notebook-swipe-duration-thirty_second")).toHaveAttribute("data-selected", "true");
      await expect(page.getByTestId("notebook-swipe-dot")).toHaveAttribute("data-dotted", "true");
      await page.screenshot({ path: `generated-artifacts/rest-picker-${viewport.width}.png` });
    } });
    await expect(paper.locator('[data-testid^="notebook-stamp-"]')).toHaveCount(2);
    await expect(paper.getByTestId("notebook-rest-dot")).toHaveCount(1);
    await chooseGlyph(page, "quarter");
    await page.getByTestId("notebook-tuplet").click();
    await expect(paper.getByTestId("notebook-tuplet-number")).toHaveText("3");
    await expect(paper.getByTestId("notebook-tuplet-left")).toHaveCount(1);
    await expect(paper.getByTestId("notebook-tuplet-right")).toHaveCount(1);
    await expect(paper.locator('rect[fill="#fff"]')).toHaveCount(0);
    await openSettings(page);
    await page.getByRole("tab", { name: /^(Practice|연습장)$/ }).click();
    await saveNotebook(page);
    await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
    const saved = await latestSavedNotebook(page);
    expect(saved.pages[0].stamps).toHaveLength(3);
    expect(saved.pages[0].stamps?.[0]).toMatchObject({ glyph: "rest-quarter", dotted: false, x: 55, y: 102 });
    expect(saved.pages[0].stamps?.[1]).toMatchObject({ glyph: "rest-thirty_second", dotted: true });
    expect(saved.pages[0].tuplets?.[0].stampIds).toHaveLength(3);
    await closeNotice(page); await openSaved(page, saved.title);
    await page.getByTestId("notebook-panel-close").click();
    await expect(paper.getByTestId("notebook-rest-dot")).toHaveCount(1);
    await expect(paper.getByTestId("notebook-tuplet-number")).toHaveText("3");
    if (viewport.width === 844) {
      const cancelBox = (await origin.boundingBox())!;
      await page.mouse.move(cancelBox.x + cancelBox.width / 2, cancelBox.y + cancelBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(cancelBox.x + cancelBox.width / 2, cancelBox.y - 80, { steps: 8 });
      await page.getByTestId("notebook-right-toggle").focus();
      await page.getByTestId("notebook-right-toggle").press("Enter");
      await page.getByTestId("notebook-mode-ink").focus();
      await page.getByTestId("notebook-mode-ink").press("Enter");
      await page.mouse.up();
      await expect(paper.locator('[data-testid^="notebook-stamp-"]')).toHaveCount(3);
    }
    await page.screenshot({ path: `generated-artifacts/tuplet-notation-${viewport.width}.png` });
  });
}

async function holdPlacedNote(page: Page) {
  const head = (await page.getByTestId("notebook-drawing").getByTestId("notebook-note-head").first().boundingBox())!;
  await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
  await page.mouse.down();
  await expect(page.getByTestId("notebook-note-hold-overlay")).toBeVisible();
  const preview = (await page.getByTestId("notebook-note-hold-target-preview").boundingBox())!;
  // At viewport edges the chooser is brought inside the screen. Move to its
  // central note first; left/right categories never swap meaning.
  await page.mouse.move(preview.x + preview.width / 2, preview.y + preview.height / 2, { steps: 5 });
}
async function dragToHoldChoice(page: Page, id: string) {
  const box = (await page.getByTestId(id).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`holding a placed note changes tremolo strokes and restores them after saving at ${viewport.width}`, async ({ page }) => {
    test.setTimeout(50000);
    await page.setViewportSize(viewport);
    await openNotebook(page); await chooseMode(page, "notes");
    await page.keyboard.press("3");
    const paper = page.getByTestId("notebook-drawing");
    for (const count of [1, 2, 3, 0, 2]) {
      await holdPlacedNote(page);
      await dragToHoldChoice(page, "notebook-note-hold-category-tremolo");
      await dragToHoldChoice(page, `notebook-note-hold-tremolo-${count}`);
      await page.mouse.up();
      await expect(page.getByTestId("notebook-note-hold-overlay")).toHaveCount(0);
      await expect(paper.getByTestId("notebook-tremolo-stroke")).toHaveCount(count);
    }
    await page.screenshot({ path: `generated-artifacts/notebook-tremolo-${viewport.width}.png` });
    await openSettings(page);
    await page.getByRole("tab", { name: /Practice|연습장/ }).click();
    await saveNotebook(page);
    await closeNotice(page);
    const saved = await latestSavedNotebook(page);
    expect(saved.pages.flatMap((p) => p.stamps ?? []).find((s) => s.tremolo)?.tremolo).toBe(2);
    await openSaved(page, saved.title);
    await page.getByTestId("notebook-panel-close").click();
    await expect(paper.getByTestId("notebook-tremolo-stroke")).toHaveCount(2);
  });
}

test("percussion: grace drag locks count, saves once, cancels safely, and retains detailed editing", async ({ page }) => {
  test.setTimeout(50000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page);
  await chooseMode(page, "notes");
  await page.keyboard.press("3");
  const main = page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-stamp-"]').first();
  await expect(main).toBeVisible();
  const id = (await main.getAttribute("data-testid"))!.replace("notebook-stamp-", "");
  const grace = page.getByTestId(`notebook-flam-${id}`);
  const graceX = async () => (await grace.getByTestId("notebook-note-head").first().boundingBox())?.x ?? 0;
  const head = async () => {
    const { x, y, width, height } = (await main.getByTestId("notebook-note-head").first().boundingBox())!;
    return { x: x + width / 2, y: y + height / 2 };
  };
  const at = await head();
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 32, at.y, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId("notebook-flam-tools")).toHaveCount(0);
  await expect(grace).toHaveCount(0);
  const moved = await head();
  expect(moved.x - at.x).toBeGreaterThan(20);
  await holdPlacedNote(page);
  await dragToHoldChoice(page, "notebook-note-hold-category-grace");
  await dragToHoldChoice(page, "notebook-note-hold-grace-3");
  await page.mouse.up();
  // Releasing while choosing a count must not write anything.
  await expect(grace).toHaveCount(0);
  const addGrace = async () => {
    await holdPlacedNote(page);
    await dragToHoldChoice(page, "notebook-note-hold-category-grace");
    await dragToHoldChoice(page, "notebook-note-hold-grace-3");
    const choice = (await page.getByTestId("notebook-note-hold-grace-3").boundingBox())!;
    await page.mouse.move(choice.x + choice.width / 2 + 24, choice.y + choice.height / 2, { steps: 6 });
    await expect(page.getByTestId("notebook-note-hold-apply")).toBeVisible();
    return { x: choice.x + choice.width / 2 + 24, y: choice.y + choice.height / 2 };
  };
  await addGrace();
  await page.screenshot({ path: "generated-artifacts/notebook-grace-spacing.png" });
  await page.mouse.up();
  await expect(grace.getByTestId("notebook-grace-head")).toHaveCount(3);
  await page.keyboard.press("Control+z");
  await expect(grace).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(grace.getByTestId("notebook-grace-head")).toHaveCount(3);
  const initial = await graceX();
  await addGrace();
  await dragToHoldChoice(page, "notebook-note-hold-cancel");
  await page.mouse.up();
  expect(await graceX()).toBe(initial);
  // Original grace-head long press still exposes the precise position editor.
  const graceHead = (await grace.getByTestId("notebook-note-head").first().boundingBox())!;
  await page.mouse.move(graceHead.x + graceHead.width / 2, graceHead.y + graceHead.height / 2);
  await page.mouse.down();
  await expect(page.getByTestId("notebook-flam-tools")).toBeVisible();
  await page.mouse.up();
  await page.getByTestId("notebook-flam-right").click();
  await page.getByTestId("notebook-flam-apply").click();
  await expect.poll(graceX).toBeGreaterThan((await head()).x);
  await holdPlacedNote(page);
  await dragToHoldChoice(page, "notebook-note-hold-category-grace");
  await dragToHoldChoice(page, "notebook-note-hold-grace-0");
  await page.mouse.up();
  await expect(grace).toHaveCount(0);
  await expect(main).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(grace).toBeVisible();
  await page.keyboard.press("Control+Shift+z");
  await expect(grace).toHaveCount(0);
});

test("percussion: enter and edit both lines on tuplet and flam notes, then reopen them", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    if (localStorage.getItem("percussion-fixture-seeded")) return;
    localStorage.setItem("percussion-fixture-seeded", "yes");
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
      id: "percussion", title: "Percussion", updatedAt: 1, pages: [{ id: "p", staffCount: 4, strokes: [],
        stamps: [
          { id: "a", glyph: "eighth", x: 140, y: 102, size: 26 },
          { id: "r", glyph: "rest-eighth", x: 212, y: 102, size: 26 },
          { id: "b", glyph: "eighth", x: 300, y: 102, size: 26, flam: { offset: -28 } },
          { id: "c", glyph: "quarter", x: 400, y: 102, size: 26 },
        ], tuplets: [{ id: "t", stampIds: ["a", "r", "b"] }] }],
    }]));
  });
  const load = async () => {
    await openNotebook(page); await openSettings(page); await openSaved(page, "Percussion");
    await page.getByTestId("notebook-panel-close").click();
    await chooseMode(page, "notes");
  };
  await load();
  const openSticking = async () => {
    await page.getByTestId("notebook-category-marks").click();
    await page.getByTestId("notebook-symbol-percussion-sticking").click();
    await expect(page.getByTestId("notebook-sticking-tools")).toBeVisible();
  };
  await openSticking();
  const key = (key: string) => page.getByTestId(`notebook-sticking-${key}`);
  const position = key("position");
  await expect(position).toContainText("1/4");
  await key("R").click();
  await expect(position).toContainText(/2\/4 · (Grace|꾸밈음)/);
  await key("L").click();
  await expect(position).toContainText(/3\/4 · (Note|본음)/);
  await key("K").click();
  await expect(position).toContainText("4/4");
  await key("skip").click();
  await expect(position).toContainText(/End|입력 끝/);
  await key("previous").click();
  await key("previous").click();
  await key("line-2").click();
  await key("custom").click();
  await key("custom-input").fill("손");
  await key("custom-apply").click();
  await expect(key("b-note-1")).toHaveText("K");
  await expect(key("b-note-2")).toHaveText("손");
  await key("previous").click();
  await key("size-up").click();
  await expect(key("b-note-2")).toHaveCSS("font-size", "16px");
  await key("clear").click();
  await expect(key("b-note-2")).toHaveCount(0);
  await expect(key("b-note-1")).toHaveText("K");
  await key("undo").click();
  await expect(key("b-note-2")).toHaveText("손");
  await key("redo").click();
  await expect(key("b-note-2")).toHaveCount(0);
  await key("undo").click();
  await key("close").click();
  await page.keyboard.press("Minus");
  await expect(key("b-flam-1")).toHaveText("L");
  await expect(key("b-note-2")).toHaveText("손");
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
  await page.reload();
  await load();
  await expect(key("b-flam-1")).toHaveText("L");
  await expect(key("b-note-1")).toHaveText("K");
  await expect(key("b-note-2")).toHaveText("손");
  await expect(key("b-note-2")).toHaveCSS("font-size", "16px");
  await expect(key("r-note-1")).toHaveCount(0);
  await expect(key("c-note-1")).toHaveCount(0);
  const main = page.getByTestId("notebook-stamp-b").getByTestId("notebook-note-head").first();
  const { x, y, width, height } = (await main.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  await openSticking();
  await expect(position).toContainText(/3\/4 · (Note|본음)/);
});

test("note hold touch drag applies once while multitouch, rotation and Escape cancel", async ({ page }) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page); await chooseMode(page, "notes"); await page.keyboard.press("3");
  const paper = page.getByTestId("notebook-drawing");
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  const centerOf = async (id: string) => {
    const r = (await page.getByTestId(id).boundingBox())!;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };
  const beginTouch = async () => {
    const head = (await paper.getByTestId("notebook-note-head").first().boundingBox())!;
    const p = { x: head.x + head.width / 2, y: head.y + head.height / 2 };
    await touch("touchStart", [p]);
    await expect(page.getByTestId("notebook-note-hold-overlay")).toBeVisible();
    await touch("touchMove", [await centerOf("notebook-note-hold-target-preview")]);
  };
  await beginTouch();
  await touch("touchMove", [await centerOf("notebook-note-hold-category-tremolo")]);
  await touch("touchMove", [await centerOf("notebook-note-hold-tremolo-2")]);
  await touch("touchEnd", []);
  await expect(paper.getByTestId("notebook-tremolo-stroke")).toHaveCount(2);
  await beginTouch();
  const p = await centerOf("notebook-note-hold-category-tremolo");
  await touch("touchMove", [p]);
  await touch("touchStart", [p, { x: p.x - 40, y: p.y }]);
  await touch("touchEnd", []);
  await expect(page.getByTestId("notebook-note-hold-overlay")).toHaveCount(0);
  await expect(paper.getByTestId("notebook-tremolo-stroke")).toHaveCount(2);
  await holdPlacedNote(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.mouse.up();
  await expect(page.getByTestId("notebook-note-hold-overlay")).toHaveCount(0);
  await expect(paper.getByTestId("notebook-tremolo-stroke")).toHaveCount(2);
  await holdPlacedNote(page);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.getByTestId("notebook-note-hold-overlay")).toHaveCount(0);
  // A regular tap still selects. The explicit editor supplies a non-drag route.
  await chooseMode(page, "select");
  const head = (await paper.getByTestId("notebook-note-head").first().boundingBox())!;
  await page.mouse.click(head.x + head.width / 2, head.y + head.height / 2);
  await page.getByTestId("notebook-edit-selection").click();
  const count = page.getByTestId("notebook-edit-grace-2");
  await count.focus(); await count.press("Enter");
  await page.getByRole("button", { name: /Close editor|편집기 닫기/ }).click();
  await expect(paper.getByTestId("notebook-grace-head")).toHaveCount(2);
  await page.keyboard.press("Equal"); await page.keyboard.press("Equal");
  await holdPlacedNote(page);
  await dragToHoldChoice(page, "notebook-note-hold-category-tremolo");
  await dragToHoldChoice(page, "notebook-note-hold-tremolo-3");
  await page.mouse.up();
  await expect(paper.getByTestId("notebook-tremolo-stroke")).toHaveCount(3);
  await expect(paper.getByTestId("notebook-grace-head")).toHaveCount(2);
  await holdPlacedNote(page);
  await chooseMode(page, "ink");
  await page.mouse.up();
  await expect(page.getByTestId("notebook-note-hold-overlay")).toHaveCount(0);
  await expect(paper.getByTestId("notebook-tremolo-stroke")).toHaveCount(3);
});

test("mixed selection previews, cancels, copies and pastes an independent clipboard bundle", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.addInitScript(() => localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
    id: "mixed", title: "Mixed selection", updatedAt: 1,
    settings: { follow: false, followSymbols: false, lineUnit: "measure", playbackZoom: 1, bpm: 120, random: false, offsetX: 0, offsetY: 0, snap: true, rowsPerPage: 4 },
    pages: [{ id: "p", staffCount: 4, strokes: [{ id: "ink", width: 3, points: [{ x: 100, y: 110 }, { x: 140, y: 115 }] }],
      stamps: [{ id: "a", glyph: "quarter", x: 200, y: 102, size: 26 }, { id: "b", glyph: "eighth", x: 260, y: 102, size: 26 }, { id: "sharp", glyph: "sharp", x: 180, y: 102, size: 26, attachTo: "a" }],
      tuplets: [{ id: "t", stampIds: ["a", "b"] }] }],
  }])));
  await openNotebook(page); await openSettings(page); await openSaved(page, "Mixed selection");
  await page.getByTestId("notebook-panel-close").click();
  await chooseMode(page, "select");
  await paperDrag(page, { x: 70, y: 50 }, { x: 310, y: 145 });
  await expect(page.getByTestId("notebook-drawing").getByTestId(/^notebook-select(ed-note|ion)-highlight$/)).toHaveCount(3);
  const includeInk = async () => {
    const button = page.getByRole("button", { name: /Include handwriting|같이 포함/ });
    await expect(button).toBeVisible();
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("web-alert")).toHaveCount(0);
  };
  await page.keyboard.press("Control+c");
  await includeInk();
  await paperDrag(page, { x: 200, y: 102 }, { x: 440, y: 257 });
  await expect(page.getByTestId("notebook-drop-copy")).toBeVisible();
  await page.getByTestId("notebook-drop-cancel").click();
  await expect(page.getByTestId("notebook-drop-actions")).toHaveCount(0);
  await paperDrag(page, { x: 200, y: 102 }, { x: 440, y: 257 });
  await page.getByTestId("notebook-drop-copy").click();
  await includeInk();
  await page.getByLabel(/^Clear selection$|^선택 지우기$/).click();
  const originalBox = (await page.getByTestId("notebook-drawing").boundingBox())!;
  await page.mouse.click(originalBox.x + 200 * await paperRatio(page), originalBox.y + 102 * await paperRatio(page));
  await expect(page.getByTestId("notebook-drawing").getByTestId(/^notebook-select(ed-note|ion)-highlight$/)).toHaveCount(3);
  await paperDrag(page, { x: 70, y: 50 }, { x: 310, y: 145 });
  await paperDrag(page, { x: 200, y: 102 }, { x: 300, y: 257 });
  await page.getByTestId("notebook-drop-move").click();
  await includeInk();
  await page.keyboard.press("Control+v");
  const box = (await page.getByTestId("notebook-drawing").boundingBox())!;
  await page.mouse.click(box.x + 200 * await paperRatio(page), box.y + 420 * await paperRatio(page));
  await page.getByTestId("notebook-drop-move").click();
  await includeInk();
  await openSettings(page); await saveNotebook(page);
  await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
  const saved = await latestSavedNotebook(page);
  expect(saved.pages[0].strokes).toHaveLength(3);
  expect(saved.pages[0].stamps).toHaveLength(9);
  expect(saved.pages[0].tuplets).toHaveLength(3);
  expect(new Set(saved.pages[0].stamps.map((s: { id: string }) => s.id)).size).toBe(9);
  expect(Math.abs(saved.pages[0].stamps.find((s: { id: string }) => s.id === "a").x - 300)).toBeLessThan(900 / originalBox.width);
  expect(saved.pages[0].stamps.find((s: { id: string }) => s.id === "a").y).toBeCloseTo(257, 0);
  expect(Math.abs(saved.pages[0].stamps.find((s: { id: string }) => s.id === "b").x - 360)).toBeLessThan(900 / originalBox.width);
  for (const group of saved.pages[0].tuplets) {
    const [a, b] = group.stampIds.map((id: string) => saved.pages[0].stamps.find((s: { id: string }) => s.id === id));
    expect(b.x - a.x).toBeCloseTo(60);
    expect(b.y).toBe(a.y);
  }
});

test("swipe note entry preserves strong and dotted choices; tuplets count notes and rests equally", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page); await chooseMode(page, "notes");
  await expect(page.getByTestId("notebook-play")).toBeInViewport({ ratio: 1 });
  await page.getByTestId("notebook-tuplet").click();
  await swipeNote(page, { role: 0, dot: true });
  await expect(page.getByTestId("notebook-stamp-confirm")).toHaveCount(0);
  await chooseGlyph(page, "whole");
  await chooseGlyph(page, "rest-eighth");
  await page.getByTestId("notebook-tuplet").click();
  await expect(page.getByTestId("notebook-drawing").locator("text").filter({ hasText: /^3$/ })).toHaveCount(1);
  await chooseGlyph(page, "sharp");
  await openSettings(page); await saveNotebook(page);
  await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
  const saved = await latestSavedNotebook(page);
  const stamps = saved.pages[0].stamps ?? [];
  expect(stamps[0]).toMatchObject({ glyph: "quarter", role: "strong", dotted: true });
  expect(stamps[1]).toMatchObject({ glyph: "whole", role: "normal", dotted: false });
  expect(saved.pages[0].tuplets?.[0].stampIds).toHaveLength(3);
  expect(stamps[3].attachTo).toBe(stamps[1].id);
  await closeNotice(page); await openSaved(page, saved.title);
  await page.getByTestId("notebook-panel-close").click();
  await expect(page.getByTestId("notebook-drawing").locator("text").filter({ hasText: /^3$/ })).toHaveCount(1);
  await page.screenshot({ path: "generated-artifacts/notebook-notes-phone.png" });
});

test("landscape playback bar keeps meter, tempo and Stop when collapsed; rows survive rotation", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openNotebook(page); await openSettings(page); await rowsTo(page, 2);
  await page.getByTestId("notebook-panel-close").click();
  await page.getByTestId("notebook-meter").click(); await page.getByTestId("notebook-meter-4").click();
  await page.getByTestId("notebook-bpm").fill("200"); await page.getByTestId("notebook-bpm").press("Enter");
  await page.getByTestId("notebook-play").click();
  await expect(page.getByTestId("notebook-play")).toHaveAttribute("aria-label", /Stop|정지/, { timeout: 30000 });
  await page.getByTestId("notebook-playback-collapse").click();
  await expect(page.getByTestId("notebook-bpm")).toHaveCount(0);
  await expect(page.getByTestId("notebook-play")).toHaveAttribute("aria-label", /Stop|정지/);
  await page.getByTestId("notebook-playback-collapse").click();
  await expect(page.getByTestId("notebook-meter")).toContainText("4/4");
  await expect(page.getByTestId("notebook-bpm")).toHaveValue("200");
  await page.getByTestId("notebook-play").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("notebook-drawing").locator('line[stroke="#141414"]')).toHaveCount(10);
  await page.screenshot({ path: "generated-artifacts/notebook-portrait-rows.png" });
});

test("paper fills tablet, dial does not exit, stamps preview and persist with ink", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openNotebook(page);
  const paper = page.getByTestId("notebook-drawing");
  const before = await paper.boundingBox();
  expect(before!.width).toBeGreaterThan(760);
  await page.getByTestId("mode-cycle-label").click();
  await page.waitForTimeout(400);
  await page.mouse.click(384, 900);
  await expect(page.getByTestId("mode-dial-fan")).toHaveCount(0);
  await expect(paper).toBeVisible();
  await expect(page.getByTestId("mode-cycle-label")).toContainText(/오선|Staff/);
  const box = (await paper.boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 90);
  await page.mouse.down();
  await page.mouse.move(box.x + 240, box.y + 100, { steps: 8 });
  await page.mouse.up();
  await chooseMode(page, "notes");
  await page.getByTestId("notebook-note-origin").focus();
  await page.getByTestId("notebook-note-origin").press("Enter");
  for (const glyph of ["whole", "half", "quarter", "eighth", "sixteenth", "thirty_second"]) {
    await expect(page.getByTestId(`notebook-note-duration-${glyph}`).locator("svg")).toHaveCount(1);
  }
  await page.screenshot({ path: "/tmp/notebook-standard-palette-verified.png" });
  await page.getByTestId("notebook-note-duration-quarter").click();
  await expect(page.getByTestId("notebook-stamp-confirm")).toHaveCount(0);
  await openSettings(page);
  await page.getByTestId("notebook-follow").click();
  await saveNotebook(page);
  await expect.poll(async () => (await storedNotes(page))[0]?.pages[0]?.stamps?.length).toBe(1);
  const [saved] = await storedNotes(page);
  expect(saved.pages[0].strokes).toHaveLength(1);
  expect(saved.pages[0].stamps[0].x).toBeGreaterThan(240);
  expect(saved.settings.lineUnit).toBe(DEFAULT_NOTEBOOK_SETTINGS.lineUnit);
  expect(saved.settings.follow).toBe(true);
  await closeNotice(page);
  await page.getByTestId("notebook-panel-close").click();
  await page.screenshot({ path: "/tmp/notebook-tablet-verified.png" });
  expect(errors).toEqual([]);
});

test("phone imports real pattern, starts audio, stops on settings edits, and places symbols immediately", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page);
  await chooseMode(page, "notes");
  await chooseGlyph(page, "sharp");
  await expect(page.getByTestId("notebook-stamp-cancel")).toHaveCount(0);
  await openSettings(page);
  await settingsTab(page, "sound");
  await page.getByText(/^패턴 불러오기$|^Load pattern$/).click();
  await page.getByText("Notebook 4/4 reference").click();
  await page.getByTestId("notebook-panel-close").click();
  await page.getByTestId("notebook-play").click();
  await expect(page.getByTestId("notebook-play")).toHaveAttribute("aria-label", /정지|Stop/, { timeout: 30000 });
  await openSettings(page);
  await page.getByTestId("notebook-show-barlines").click();
  await expect(page.getByTestId("notebook-play")).toHaveAttribute("aria-label", /재생|Play/);
  await saveNotebook(page);
  await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
  await expect.poll(async () => (await storedNotes(page))[0]?.settings?.source?.id).toBe("notebook-test-pattern");
  const [saved] = await storedNotes(page);
  expect(saved.pages[0].stamps).toHaveLength(1);
  expect(saved.pages[0].stamps?.[0].glyph).toBe("sharp");
  await closeNotice(page);
  await page.getByTestId("notebook-panel-close").click();
  await page.screenshot({ path: "/tmp/notebook-phone-verified.png" });
});

test("random playback follows the rendered sheet and leaves the saved original unchanged", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.addInitScript(() => {
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
      id: "follow-reference", title: "Follow reference", updatedAt: 10,
      pages: [
        { id: "a", staffCount: 2, strokes: [{ id: "ink", width: 3, points: [{ x: 70, y: 102 }, { x: 110, y: 112 }] }], stamps: [{ id: "mark", glyph: "sharp", x: 140, y: 102, size: 26 }] },
        { id: "b", staffCount: 1, strokes: [{ id: "other", width: 2, points: [{ x: 180, y: 102 }, { x: 220, y: 112 }] }] },
      ],
      settings: { follow: true, lineUnit: "measure", playbackZoom: 1.5, random: true, bpm: 120, offsetX: 0, offsetY: 0, snap: true,
        source: { id: "four", label: "Follow 4/4", createdAt: 1, mode: "beat", bpm: 120, beatsPerMeasure: 4, beatTypes: ["accent", "normal", "normal", "normal"], beatSubdivisions: {}, barRepeats: {}, barLoopMode: "loop", subdivisionPattern: [] } },
    }]));
  });
  await openNotebook(page);
  await openSettings(page);
  await openSaved(page, "Follow reference");
  // Saving first makes viewport padding explicit; playback must not reorder this document.
  await saveNotebook(page);
  await closeNotice(page);
  const original = (await storedNotes(page))[0].pages;
  await page.getByTestId("notebook-panel-close").click();
  await page.getByTestId("notebook-play").click();
  await expect(page.getByTestId("notebook-play")).toHaveAttribute("aria-label", /정지|Stop/, { timeout: 30000 });
  await expect.poll(() => page.getByTestId("notebook-horizontal-scroll").evaluate((node) => node.scrollLeft)).toBe(0);
  await expect.poll(() => page.getByTestId("notebook-vertical-scroll").evaluate((node) => node.scrollTop)).toBeGreaterThan(50);
  await page.screenshot({ path: "/tmp/notebook-follow-verified.png" });
  await page.getByTestId("notebook-play").click();
  await expect(page.getByTestId("notebook-play")).toHaveAttribute("aria-label", /재생|Play/);
  await openSettings(page);
  await saveNotebook(page);
  const saved = (await storedNotes(page))[0];
  // Loading older pages supplies an empty stamp collection; ink, marks,
  // staff counts and page order must otherwise be identical.
  expect(saved.pages).toEqual(original.map((p: typeof saved.pages[number]) => ({ ...p, stamps: p.stamps ?? [] })));
});

test("simple metronome continues beyond the last row until Stop or notebook exit", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const scope = window as typeof window & { __notebookSources: { loop: boolean; ended: boolean }[] };
    scope.__notebookSources = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const info = { loop: this.loop, ended: false };
      scope.__notebookSources.push(info);
      this.addEventListener("ended", () => { info.ended = true; });
      return start.apply(this, args);
    };
    localStorage.setItem("lab_staff_notebooks_v1", JSON.stringify([{
      id: "continuous-click", title: "Continuous reference", updatedAt: 1,
      pages: [{ id: "one", staffCount: 1, strokes: [] }],
      settings: { follow: true, lineUnit: "measure", playbackZoom: 1, random: false, bpm: 300, offsetX: 0, offsetY: 0, snap: true },
    }]));
  });
  await openNotebook(page);
  await openSettings(page);
  await openSaved(page, "Continuous reference");
  await page.getByTestId("notebook-panel-close").click();
  await page.getByTestId("notebook-play").click();
  await expect(page.getByTestId("notebook-play")).toHaveAttribute("aria-label", /정지|Stop/, { timeout: 30000 });
  // Viewport-filling rows extend this phone sheet to <4 seconds at BPM300.
  // The click must continue even after the complete padded sheet.
  await page.waitForTimeout(4000);
  await expect(page.getByTestId("notebook-play")).toHaveAttribute("aria-label", /정지|Stop/);
  expect(await page.evaluate(() => (window as typeof window & { __notebookSources: { loop: boolean; ended: boolean }[] })
    .__notebookSources.some((source) => source.loop && !source.ended))).toBe(true);
  await page.getByTestId("notebook-play").click();
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __notebookSources: { loop: boolean; ended: boolean }[] })
    .__notebookSources.filter((source) => source.loop && !source.ended).length)).toBe(0);
  await page.getByTestId("notebook-play").click();
  await expect(page.getByTestId("notebook-play")).toHaveAttribute("aria-label", /정지|Stop/);
  await leaveNotebookViaModeDial(page);
  await expect(page.getByTestId("notebook-drawing")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __notebookSources: { loop: boolean; ended: boolean }[] })
    .__notebookSources.filter((source) => source.loop && !source.ended).length)).toBe(0);
});

test("phone lower visible rows accept symbol-only edits and preserve their saved positions", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page);
  await openSettings(page);
  await rowsTo(page, 12);
  await page.getByTestId("notebook-panel-close").click();
  await chooseMode(page, "notes");
  await chooseGlyph(page, "quarter");
  const targetY = 9 * 155 + 102;
  const ratio = await paperRatio(page);
  for (let row = 0; row < 9; row += 3) {
    // Bring the note near the top, then drag it three rows down.
    await page.getByTestId("notebook-vertical-scroll").evaluate((node, top) => { node.scrollTop = top; }, (row * 155 + 102) * ratio - 150);
    const [head] = await noteHeads(page);
    await page.mouse.move(head.x, head.y);
    await page.mouse.down();
    await page.mouse.move(head.x, head.y + 3 * 155 * ratio, { steps: 12 });
    await page.mouse.up();
  }
  await openSettings(page);
  await saveNotebook(page);
  await expect.poll(() => storedNotes(page).then((notes) => notes[0]?.pages[0]?.stamps?.length)).toBe(1);
  const saved = (await storedNotes(page))[0];
  expect(saved.pages[0].staffCount).toBeGreaterThanOrEqual(10);
  expect(saved.pages[0].strokes).toHaveLength(0);
  expect(saved.pages[0].stamps[0].y).toBeCloseTo(targetY, 0);
  await closeNotice(page);
  await openSaved(page, saved.title);
  await saveNotebook(page);
  const reopened = (await storedNotes(page))[0];
  expect(reopened.pages[0]).toEqual(saved.pages[0]);
});

// Use real browser storage, drawing gestures and dialogs. Only the failing
// write is injected; no workspace state or save handler is mocked.
const notebookKey = "lab_staff_notebooks_v1";
const originalNote: StaffNotebook = {
  id: "guard-original", title: "Guard original", updatedAt: 10,
  pages: [{
    id: "guard-page", staffCount: 12,
    strokes: [{ id: "original-ink", width: 2.5, points: [{ x: 80, y: 100 }, { x: 120, y: 110 }] }],
    stamps: [{ id: "original-mark", glyph: "sharp", x: 160, y: 102, size: 26 }],
  }],
  settings: {
    follow: false, lineUnit: "measure", playbackZoom: 1, bpm: 84,
    random: false, offsetX: 0, offsetY: 0, snap: true,
  },
};
const otherNote: StaffNotebook = {
  ...originalNote, id: "guard-other", title: "Guard other", updatedAt: 5,
  pages: [{ id: "other-page", staffCount: 14, strokes: [], stamps: [] }],
  settings: { ...originalNote.settings!, bpm: 96 },
};
const editedTitle = "Guard edited";
const titleInput = (page: Page) => page.getByPlaceholder(/^Notebook title$|^노트 제목$/);
const expectTitle = async (page: Page, title: string) => {
  await settingsTab(page, "practice");
  await expect(titleInput(page)).toHaveValue(title);
};
const openSaved = async (page: Page, title: string) => {
  await settingsTab(page, "practice");
  await page.getByLabel(new RegExp(`^Open ${title}$|^${title} 열기$`)).click();
};
const storedRaw = (page: Page) => readStored(page, notebookKey).then((notes) => JSON.stringify(notes ?? []));
const storedNotes = async (page: Page): Promise<StaffNotebook[]> => JSON.parse(await storedRaw(page));
const paperContents = (page: Page) => page.getByTestId("notebook-drawing").locator("svg").evaluate((svg) => {
  const document = svg.cloneNode(true) as SVGElement;
  // Selection is editor state, not saved ink. Loading correctly clears it.
  document.querySelectorAll('path[stroke="#a36f36"], rect[stroke="#a36f36"]').forEach((outline) => outline.remove());
  return document.innerHTML;
});

async function openGuardReference(page: Page) {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.addInitScript(({ key, notes }) => localStorage.setItem(key, JSON.stringify(notes)),
    { key: notebookKey, notes: [originalNote, otherNote] });
  await openNotebook(page);
  await openSettings(page);
  await openSaved(page, originalNote.title);
  await expectTitle(page, originalNote.title);
  return { raw: await storedRaw(page), paper: await paperContents(page) };
}

async function editGuardReference(page: Page) {
  await page.getByTestId("notebook-panel-close").click();
  const box = (await page.getByTestId("notebook-drawing").boundingBox())!;
  await page.mouse.move(box.x + 210, box.y + 110);
  await page.mouse.down();
  await page.mouse.move(box.x + 260, box.y + 125, { steps: 6 });
  await page.mouse.up();
  await chooseMode(page, "notes");
  await chooseGlyph(page, "quarter");
  await openSettings(page);
  await rowsTo(page, 13);
  await page.getByTestId("notebook-panel-close").click();
  await expect(page.getByTestId("notebook-drawing").locator('line[stroke="#141414"]:not([data-testid="notebook-ledger-line"])')).toHaveCount(13 * 5);
  await openSettings(page);
  await settingsTab(page, "practice");
  await titleInput(page).fill(editedTitle);
  await settingsTab(page, "theme");
  await page.getByTestId("notebook-bpm").fill("113");
  await page.getByTestId("notebook-bpm").press("Enter");
  await page.getByTestId("notebook-follow").click();
  await page.getByTestId("notebook-random").click();
  await page.getByLabel(/^Decrease playback zoom$|^재생 확대 축소$/).click();
  return paperContents(page);
}

type GuardPath = "exit" | "new" | "open";
async function requestGuardAction(page: Page, path: GuardPath) {
  if (path === "exit") {
    await page.getByTestId("notebook-panel-close").click();
    await leaveNotebookViaModeDial(page);
  } else if (path === "new") {
    await settingsTab(page, "practice");
    await page.getByText(/^New notebook$|^새 노트$/).click();
  } else {
    await openSaved(page, otherNote.title);
  }
  await expect(page.getByTestId("web-alert")).toContainText(/Discard unsaved|저장하지 않은 변경/);
}

async function assertDraftIntact(page: Page, paper: string, path: GuardPath) {
  await expect.poll(() => paperContents(page)).toBe(paper);
  if (path === "exit") await openSettings(page);
  await expectTitle(page, editedTitle);
  await expect(page.getByTestId("notebook-bpm")).toHaveValue("113");
}

async function assertDestination(page: Page, path: GuardPath) {
  await expect(page.getByTestId("web-alert")).toHaveCount(0);
  if (path === "exit") {
    await expect(page.getByTestId("notebook-drawing")).toHaveCount(0);
    // Exit returns to Bar. Re-enter from the dial without reloading storage.
    await enterNotebook(page);
    await openSettings(page);
  } else {
    await expectTitle(page, path === "new" ? "Untitled notebook" : otherNote.title);
    await expect(page.getByTestId("notebook-drawing").locator("path")).toHaveCount(0);
    await expect(page.getByTestId("notebook-drawing").locator("text")).toHaveCount(0);
  }
}

async function assertSavedEdits(page: Page) {
  const saved = (await storedNotes(page)).find((note) => note.id === originalNote.id)!;
  expect(saved.title).toBe(editedTitle);
  expect(saved.pages).toHaveLength(1);
  expect(saved.pages[0].staffCount).toBe(13);
  expect(saved.pages[0].strokes).toHaveLength(2);
  expect(saved.pages[0].strokes[0]).toEqual(originalNote.pages[0].strokes[0]);
  expect(saved.pages[0].strokes[1].points.length).toBeGreaterThan(1);
  expect(saved.pages[0].stamps).toHaveLength(2);
  expect(saved.pages[0].stamps![0]).toMatchObject(originalNote.pages[0].stamps![0]);
  expect(saved.pages[0].stamps![1]).toMatchObject({ glyph: "quarter", size: 26 });
  expect(saved.settings).toEqual({
    ...DEFAULT_NOTEBOOK_SETTINGS, ...originalNote.settings, bpm: 113, follow: true, random: true, playbackZoom: 0.75, rowsPerPage: 13,
  });
  expect((await storedNotes(page)).find((note) => note.id === otherNote.id)).toEqual(otherNote);
  return saved;
}

for (const path of ["exit", "new", "open"] as const) {
  for (const choice of ["cancel", "discard", "save", "save failure"] as const) {
    test(`unsaved notebook ${path}: ${choice} protects ink, marks, rows and settings`, async ({ page }) => {
      const original = await openGuardReference(page);
      const editedPaper = await editGuardReference(page);
      if (choice === "save failure") {
        await waitForUnsavedCopy(page);
        await page.evaluate((key) => {
          const registry = JSON.parse(localStorage.getItem("local_profiles_v1")!);
          const profile = registry.profiles.find((entry: { id: string }) => entry.id === registry.activeId);
          const storageKey = profile.storage === "legacy" ? key : `local_profile:${profile.id}:${key}`;
          const setItem = Storage.prototype.setItem;
          const scope = window as typeof window & { restoreNotebookWrite?: () => void; failedNotebookWrites?: number };
          scope.failedNotebookWrites = 0;
          scope.restoreNotebookWrite = () => { Storage.prototype.setItem = setItem; };
          Storage.prototype.setItem = function (name, value) {
            if (name === storageKey) {
              scope.failedNotebookWrites!++;
              throw new DOMException("Injected notebook write failure", "QuotaExceededError");
            }
            return setItem.call(this, name, value);
          };
        }, notebookKey);
      }
      await requestGuardAction(page, path);
      const index = choice === "cancel" ? 0 : choice === "discard" ? 1 : 2;
      await page.getByTestId(`web-alert-action-${index}`).click();
      if (choice === "cancel" || choice === "save failure") {
        if (choice === "save failure") {
          // A failed save drops the unsaved copy to free its space, then tries once more.
          await expect.poll(() => page.evaluate(() => (window as typeof window & { failedNotebookWrites: number }).failedNotebookWrites)).toBe(2);
          await page.evaluate(() => (window as typeof window & { restoreNotebookWrite: () => void }).restoreNotebookWrite());
        }
        await expect(page.getByTestId("web-alert")).toHaveCount(0);
        expect(await storedRaw(page)).toBe(original.raw);
        await assertDraftIntact(page, editedPaper, path);
        if (choice === "save failure") {
          await waitForUnsavedCopy(page); // The copy is back once both tries failed.
          await expect(page.getByText("Injected notebook write failure", { exact: true })).toBeVisible();
        }
        // Retry the same action, proving the failed/cancelled draft remains dirty.
        await requestGuardAction(page, path);
        await page.getByTestId("web-alert-action-2").click();
        await assertDestination(page, path);
        await assertSavedEdits(page);
      } else if (choice === "discard") {
        await assertDestination(page, path);
        expect(await storedRaw(page)).toBe(original.raw);
        await openSaved(page, originalNote.title);
        await expectTitle(page, originalNote.title);
        await expect(page.getByTestId("notebook-bpm")).toHaveValue("84");
        expect(await paperContents(page)).toBe(original.paper);
      } else {
        await assertDestination(page, path);
        const saved = await assertSavedEdits(page);
        await openSaved(page, editedTitle);
        await expectTitle(page, editedTitle);
        expect(await paperContents(page)).toBe(editedPaper);
        // Round-trip through the actual load/save controls, not just localStorage.
        await saveNotebook(page);
        await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
        const reopened = (await storedNotes(page)).find((note) => note.id === originalNote.id)!;
        expect(reopened.pages).toEqual(saved.pages);
        expect(reopened.settings).toEqual(saved.settings);
      }
    });
  }
}

test("opening and dismissing the dial keeps an unsaved notebook intact without a save prompt", async ({ page }) => {
  const original = await openGuardReference(page);
  const editedPaper = await editGuardReference(page);
  await page.getByTestId("notebook-panel-close").click();
  await page.getByTestId("mode-cycle-label").click();
  await expect(page.getByTestId("mode-dial-fan")).toBeVisible();
  await expect(page.getByTestId("web-alert")).toHaveCount(0);
  await expect(page.getByTestId("notebook-drawing")).toBeVisible();
  await page.mouse.click(384, 900);
  await expect(page.getByTestId("mode-dial-fan")).toHaveCount(0);
  await expect(page.getByTestId("web-alert")).toHaveCount(0);
  expect(await paperContents(page)).toBe(editedPaper);
  expect(await storedRaw(page)).toBe(original.raw);
  await openSettings(page);
  await expectTitle(page, editedTitle);
  await requestGuardAction(page, "new");
  await page.getByTestId("web-alert-action-2").click();
  await assertDestination(page, "new");
  await assertSavedEdits(page);
});

for (const change of ["ink", "mark", "rows", "settings"] as const) {
  test(`${change}-only changes are protected on every notebook departure path`, async ({ page }) => {
    const original = await openGuardReference(page);
    if (change === "settings") {
      await settingsTab(page, "theme");
      await page.getByTestId("notebook-follow").click();
    } else {
      await page.getByTestId("notebook-panel-close").click();
      if (change === "ink") {
        const box = (await page.getByTestId("notebook-drawing").boundingBox())!;
        await page.mouse.move(box.x + 210, box.y + 110);
        await page.mouse.down();
        await page.mouse.move(box.x + 260, box.y + 125, { steps: 6 });
        await page.mouse.up();
      } else {
        if (change === "mark") {
          await chooseMode(page, "notes");
          await chooseGlyph(page, "quarter");
        } else {
          await openSettings(page);
          await rowsTo(page, 13);
          await page.getByTestId("notebook-panel-close").click();
        }
        if (change === "mark") {
          // The stamp action closes the drawer.
          await expect(page.getByTestId("notebook-panel-close")).toHaveCount(0);
        }
      }
      await openSettings(page);
    }
    const draft = await paperContents(page);
    for (const path of ["new", "open", "exit"] as const) {
      await requestGuardAction(page, path);
      await page.getByTestId("web-alert-action-0").click();
      if (path === "exit") await openSettings(page);
      await expectTitle(page, originalNote.title);
      expect(await paperContents(page)).toBe(draft);
      expect(await storedRaw(page)).toBe(original.raw);
    }
    // Persist after the cancellations to verify the individual edit survived.
    await saveNotebook(page);
    await expect(page.getByTestId("web-alert")).toContainText(/Notebook saved|저장했습니다/);
    const saved = (await storedNotes(page)).find((note) => note.id === originalNote.id)!;
    if (change === "ink") expect(saved.pages[0].strokes).toHaveLength(2);
    if (change === "mark") expect(saved.pages[0].stamps).toHaveLength(2);
    if (change === "rows") expect(saved.pages[0].staffCount).toBe(13);
    if (change === "settings") expect(saved.settings).toEqual({ ...DEFAULT_NOTEBOOK_SETTINGS, ...originalNote.settings, follow: true });
  });
}

test("handwriting mode writes on its own layer and shaking the eraser settings button clears it, then the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openNotebook(page);
  const ink = page.getByTestId("notebook-drawing").locator('[data-testid^="notebook-ink-"]');
  const shake = async (turns: number) => {
    await openInkToolMenu(page);
    const box = (await page.getByTestId("notebook-ink-options-erase").boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 0; i <= turns; i++) await page.mouse.move(x + (i % 2 ? -20 : 20), y, { steps: 4 });
    await page.mouse.up();
  };
  await paperDrag(page, { x: 80, y: 100 }, { x: 220, y: 100 });
  await expect(ink).toHaveCount(1);
  await holdInkTool(page, "pen");
  await page.getByTestId("notebook-handwriting-toggle").click();
  await expect(page.getByTestId("notebook-handwriting-toggle")).toHaveAttribute("aria-checked", "true");
  await page.screenshot({ path: "generated-artifacts/notebook-handwriting-options.png" });
  await page.getByTestId("notebook-ink-options-close").click();
  await expect(page.getByTestId("notebook-handwriting-badge")).toBeVisible();
  await paperDrag(page, { x: 80, y: 130 }, { x: 220, y: 130 });
  await expect(ink).toHaveCount(2);
  await page.screenshot({ path: "generated-artifacts/notebook-handwriting.png" });

  await shake(2); // unfinished: neither clears nor opens the settings
  await expect(ink).toHaveCount(2);
  await expect(page.getByTestId("notebook-ink-options")).toHaveCount(0);
  await page.getByTestId("notebook-ink-tool").click();

  await shake(4);
  await expect(ink).toHaveCount(1);
  await expect(page.getByTestId("notebook-feedback")).toBeVisible();
  await page.screenshot({ path: "generated-artifacts/notebook-handwriting-cleared.png" });
  await page.getByTestId("notebook-ink-undo").click();
  await expect(ink).toHaveCount(2);

  await holdInkTool(page, "erase");
  await page.screenshot({ path: "generated-artifacts/notebook-handwriting-eraser.png" });
  await page.getByTestId("notebook-handwriting-toggle").click();
  await page.getByTestId("notebook-ink-options-close").click();
  await shake(4);
  await expect(ink).toHaveCount(0);
});
