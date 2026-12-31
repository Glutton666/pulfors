import type { Page } from "@playwright/test";

/**
 * Opens Premium features (staff notebook, Lab) for this page, as on a phone
 * that bought them. Needs the server that playwright.config.ts starts, or one
 * started by hand with PULFORS_E2E=1.
 */
export async function unlockPremium(page: Page) {
  await page.addInitScript(() => localStorage.setItem("pulfors_e2e_premium", "1"));
}
