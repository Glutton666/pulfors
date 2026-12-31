import { expect, test, type Page } from "@playwright/test";
import { unlockPremium } from "./helpers/premium";

test.use({
  baseURL: process.env.SETTINGS_TEST_URL ?? "http://localhost:8081",
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
});
test.setTimeout(120000);

async function switchMode(page: Page, label: string) {
  if (await page.getByTestId("practice-book-mode-dial").isVisible()) {
    await page.getByTestId("practice-book-mode-dial").click();
  } else if (await page.getByTestId("menu-profile").isVisible()) {
    await page.getByRole("button", { name: "모드 전환 다이얼 열기", exact: true }).click();
  } else {
    await page.getByTestId("mode-cycle-label").click();
  }
  const dial = page.getByTestId("mode-dial-touch-frame");
  for (let i = 0; i < 6 && (await dial.getAttribute("aria-valuetext")) !== label; i++) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(dial).toHaveAttribute("aria-valuetext", label);
  await page.keyboard.press("Enter");
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    if (!localStorage.getItem("metronome_language")) localStorage.setItem("metronome_language", "ko");
  });
});

test("Korean mode screens and notebook settings use original Korean labels", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await unlockPremium(page);
  const response = await page.goto("/", { waitUntil: "domcontentloaded" });
  expect(await response!.text()).toContain('translate="no"');
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  await expect(page.locator("html")).toHaveAttribute("translate", "no");
  for (const label of ["바", "노트", "연습장", "메뉴", "비트", "오선 노트"]) {
    await switchMode(page, label);
    if (label === "연습장") {
      await expect(page.getByTestId("practice-book-screen")).toBeVisible();
    } else if (label === "메뉴") {
      await expect(page.getByTestId("menu-profile")).toBeVisible();
    } else {
      await expect(page.getByTestId("mode-cycle-label")).toContainText(label);
    }
  }
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-settings").click();
  for (const [tab, headings] of [
    ["keyboard", { shortcuts: "단축키" }],
    ["sound", { source: "연습 소스" }],
    ["practice", { library: "보관함" }],
    ["theme", { notation: "기보 박자·간격", noteheads: "위치별 음표머리", paper: "페이지·줄 수·배율", playback: "재생·진행", random: "랜덤 재생" }],
  ] as const) {
    await page.getByTestId(`notebook-settings-tab-${tab}`).click();
    for (const [id, text] of Object.entries(headings)) {
      await expect(page.getByTestId(`notebook-settings-${id}-heading`)).toContainText(text);
    }
    if (tab === "practice") await expect(page.getByTestId("notebook-settings-library-heading")).toContainText("제목 없는 노트");
  }
  await expect(page.getByTestId("notebook-settings-notation")).not.toHaveAttribute("aria-expanded");
  await expect(page.getByLabel("기보 박자 분자 (1–12)", { exact: true })).toBeAttached();
  await expect(page.getByTestId("notebook-settings-notation-toggle")).toHaveCount(0);
  await page.screenshot({ path: "generated-artifacts/korean-notebook-settings.png" });
  expect(errors).toEqual([]);
});

test("in-app language changes update document locale and survive reload", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  await switchMode(page, "메뉴");
  await page.getByRole("menuitem", { name: "설정", exact: true }).click();
  await page.getByText("English", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByText("한국어", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("metronome_language"))).toBe("ko");
  await page.reload();
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
});
