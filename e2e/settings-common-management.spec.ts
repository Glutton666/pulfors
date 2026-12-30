import { expect, test, type Page } from "@playwright/test";

test.use({
  baseURL: process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : undefined,
});

async function openMenu(page: Page) {
  const viewport = page.viewportSize()!;
  await page.getByTestId("mode-cycle-label").click();
  await page.waitForTimeout(400);
  await page.mouse.click(viewport.width / 2 - 58, 86);
  await page.waitForTimeout(300);
  await page.mouse.click(viewport.width / 2, viewport.height * 0.7);
  await expect(page.getByTestId("menu-profile")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
  });
});

for (const viewport of [
  { width: 375, height: 667 },
  { width: 780, height: 390 },
  { width: 1024, height: 768 },
]) {
  test(`app management and the shared profile stay reachable at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60_000 });
    await openMenu(page);

    // Settings keeps what concerns the whole app.
    await page.getByRole("menuitem", { name: /설정|settings/i }).click();
    await expect(page.getByTestId("settings-close")).toBeVisible();
    await page.getByRole("button", { name: /^(앱 관리|App)$/ }).click();
    await expect(page.getByTestId("settings-restart")).toBeVisible();
    await expect(page.getByTestId("settings-username")).toHaveCount(0);
    await page.getByTestId("settings-reset-all").click();
    const warning = page.getByText(/이 기기의 모든 프로필|Delete ALL profiles/);
    await expect(warning).toBeVisible();
    await page.getByText(/^(취소|Cancel)$/).click();
    await expect(warning).toHaveCount(0);
    await page.getByTestId("settings-close").click();

    // Names, instruments and backups belong to the profile screen.
    await page.getByTestId("menu-profile").click();
    await expect(page.getByTestId("profile-screen")).toBeVisible();
    await page.getByTestId("profile-edit-legacy").click();
    await page.getByTestId("profile-name").fill("Shared profile");
    await page.getByTestId("profile-save").click();
    await expect(page.getByTestId("profile-screen").getByText("Shared profile", { exact: true })).toBeVisible();
    await page.screenshot({ path: `/tmp/settings-common-management-${viewport.width}.jpg` });

    if (viewport.width === 375) {
      const download = page.waitForEvent("download");
      await page.getByTestId("profile-export-legacy").click();
      expect((await download).suggestedFilename()).toMatch(/backup/i);
      await expect(page.getByText(/프로필 백업을 만들었어요|Profile backup created/)).toBeVisible();
    }

    await page.reload({ waitUntil: "domcontentloaded" });
    await openMenu(page);
    await page.getByTestId("menu-profile").click();
    await expect(page.getByTestId("profile-screen")).toBeVisible();
    await expect(page.getByTestId("profile-screen").getByText("Shared profile", { exact: true })).toBeVisible();
  });
}

test("mode-specific settings do not expose global profile management", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("open-beat-settings").first().click({ force: true });
  await expect(page.getByTestId("settings-close")).toBeVisible();
  await expect(page.getByRole("button", { name: /^(프로필|Profile)$/ })).toHaveCount(0);
  await expect(page.getByTestId("settings-backup-export")).toHaveCount(0);
});
