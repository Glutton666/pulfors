import { expect, test, type Page } from "@playwright/test";
import { skipFirstRun } from "./helpers/app";

/** Settings > beat screen > the display inside the beat ring. */
async function openHubSettings(page: Page) {
  await page.getByTestId("open-beat-settings").click({ timeout: 40_000 });
  await page.getByTestId("hub-motion-editor").scrollIntoViewIfNeeded();
}

test("hub display keeps its source and size, and reports a link it cannot load", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await skipFirstRun(page);
  await page.route("https://media.example/**", (route) => route.abort());
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await openHubSettings(page);

  await page.getByTestId("hub-source-motion").click();
  const size = page.getByTestId("hub-size-ratio-control");
  await expect(size).toContainText("75%");
  await page.getByTestId("hub-size-ratio-plus").click();
  await expect(size).toContainText("80%");
  const link = page.getByTestId("hub-motion-url-input");
  await link.fill("https://media.example/missing.mp4");
  await page.getByTestId("hub-motion-url-submit").click();
  await expect(page.getByText("Could not load video URL (CORS or invalid direct video link).")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("hub-motion-url-submit")).toBeEnabled();
  await page.screenshot({ path: "generated-artifacts/hub-media-settings-mobile.jpg", fullPage: true });

  await page.reload({ waitUntil: "domcontentloaded" });
  await openHubSettings(page);
  await expect(page.getByTestId("hub-motion-url-input")).toBeVisible();
  await expect(size).toContainText("80%");
  await page.getByTestId("hub-source-off").click();
  await expect(size).toHaveCount(0);
  await expect(page.getByTestId("hub-motion-url-input")).toHaveCount(0);
});
