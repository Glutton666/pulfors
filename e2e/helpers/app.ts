import { expect, type Frame, type Page } from "@playwright/test";

/**
 * Starts with the first-run setup already done. That setup covers the whole
 * app, so a test about anything else has to call this before page.goto().
 */
export async function skipFirstRun(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
  });
}

const MODE_NAMES = {
  beat: /^(Beat|비트)$/i,
  bar: /^(Bar|바)$/i,
  note: /^(Note|노트)$/i,
  notebook: /^(Staff notebook|오선 노트)$/i,
  practice: /^(Practice|연습장)$/i,
  menu: /^(Menu|메뉴)$/i,
} as const;

/** Picks a mode with the dial's own keys, wherever its icons are drawn. */
export async function selectMode(page: Page, mode: keyof typeof MODE_NAMES, app: Page | Frame = page) {
  await app.getByTestId("mode-cycle-label").click();
  const dial = app.getByTestId("mode-dial-touch-frame");
  await expect(dial).toBeVisible();
  const slots = Number(await dial.getAttribute("aria-valuemax"));
  for (let step = 0; step < slots && !MODE_NAMES[mode].test(await dial.getAttribute("aria-valuetext") ?? ""); step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(dial).toHaveAttribute("aria-valuetext", MODE_NAMES[mode]);
  await page.keyboard.press("Enter");
  await expect(dial).toHaveCount(0);
}

/** Settings > beat screen: choose how beats are drawn, then return. */
export async function chooseBeatDisplay(page: Page, display: "ring" | "staff") {
  await page.getByTestId("open-beat-settings").click();
  const choice = page.getByTestId(`onboarding-beat-style-${display}`);
  await choice.click();
  await expect(choice).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("settings-close").click();
  await expect(page.getByTestId("settings-close")).toHaveCount(0);
}

/** One notch around the beat ring: 1 adds a beat, -1 removes one. */
export async function swipeRing(page: Page, direction: number) {
  const bounds = await page.getByTestId("circular-subdivision-dial").boundingBox();
  if (!bounds) throw new Error("Missing circular beat indicator");
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  // Begin between the hub and dots, avoiding the subdivision long-press gesture.
  const radius = bounds.width * 0.36;
  await page.mouse.move(cx + radius, cy);
  await page.mouse.down();
  for (let step = 1; step <= 15; step++) {
    const angle = direction * step * Math.PI / 24;
    await page.mouse.move(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
  }
  await page.mouse.up();
}

/**
 * What the app has saved under a key. The app moves the plain keys a test seeds
 * into the active profile when it starts, and from then on saves only there.
 */
export async function readStored(page: Page | Frame, key: string) {
  return page.evaluate((plain) => {
    const own = Object.keys(localStorage).find((name) => name.startsWith("local_profile:") && name.endsWith(`:${plain}`));
    return JSON.parse(localStorage.getItem(own ?? plain) ?? "null");
  }, key);
}
