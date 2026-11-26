import { expect, test } from "@playwright/test";

for (const staffNotation of [true, false]) {
test(`Bar subdivision staff=${staffNotation} follows Bar's setting in portrait and landscape`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((staff) => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    localStorage.setItem("metronome_settings", JSON.stringify({
      bpm: 96,
      barStaffNotation: staff,
      modeSettings: {
        beat: { beatStaffNotation: false },
        bar: { barStaffNotation: staff },
      },
    }));
  }, staffNotation);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("mode-cycle-label").click({ timeout: 60000 });
  await expect(page.getByTestId("mode-dial-touch-frame")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("beat-indicator-bar-mode")).toBeVisible();
  await expect(page.getByTestId("subdivision-staff-notation")).toHaveCount(staffNotation ? 1 : 0);
  await expect(page.getByTestId("subdivision-cell-0")).toBeVisible();
  const source = await page.getByTestId("subdivision-cells").boundingBox();
  const target = await page.getByTestId("bar-mode-drop-area").boundingBox();
  if (!source || !target) throw new Error("Bar pattern drop geometry is missing");
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2, source.y - 30, { steps: 3 });
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await page.mouse.up();
  const row = page.getByTestId("bar-row-0");
  await expect(row).toBeVisible();
  if (staffNotation) {
    await expect(row).toHaveCSS("height", "72px");
    await expect(page.getByTestId("bar-staff-0")).toBeVisible();
  } else {
    await expect(row).toHaveCSS("height", "44px");
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId("subdivision-staff-notation")).toHaveCount(staffNotation ? 1 : 0);
  await expect(page.getByTestId("subdivision-cell-0")).toBeVisible();
  if (staffNotation) {
    await expect(page.getByTestId("subdivision-staff-notation")).toBeVisible();
    await page.screenshot({ path: "generated-artifacts/bar-subdivision-staff.png" });
  }
});
}
