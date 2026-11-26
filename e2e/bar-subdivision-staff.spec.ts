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
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId("subdivision-staff-notation")).toHaveCount(staffNotation ? 1 : 0);
  await expect(page.getByTestId("subdivision-cell-0")).toBeVisible();
  if (staffNotation) {
    await expect(page.getByTestId("subdivision-staff-notation")).toBeVisible();
    await page.screenshot({ path: "generated-artifacts/bar-subdivision-staff.png" });
  }
});
}
