import { expect, test } from "@playwright/test";

if (process.env.SETTINGS_TEST_URL) test.use({ baseURL: process.env.SETTINGS_TEST_URL });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

test("first launch offers silent style previews, saves Flow, and allows switching back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const marker = window as Window & { audioStarts?: number };
    marker.audioStarts = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { marker.audioStarts!++; return play.call(this); };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      marker.audioStarts!++;
      return start.apply(this, args);
    };
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("onboarding-next").click({ timeout: 40_000 });
  await page.getByTestId("onboarding-next").click();
  await expect(page.getByTestId("onboarding-beat-style-ring")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("onboarding-beat-style-flow")).toBeInViewport();
  await page.getByTestId("onboarding-beat-style-flow").click();
  await expect(page.getByTestId("onboarding-beat-style-flow")).toHaveAttribute("aria-checked", "true");
  await page.screenshot({ path: "generated-artifacts/beat-style-onboarding.png" });
  expect(await page.evaluate(() => (window as Window & { audioStarts?: number }).audioStarts)).toBe(0);
  await page.getByTestId("onboarding-next").click();
  const dial = page.getByTestId("circular-subdivision-dial");
  await expect(dial).toHaveAttribute("data-beat-style", "flow");
  const stored = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith("metronome_settings"))
    .map((key) => JSON.parse(localStorage.getItem(key) || "{}").beatIndicatorStyle));
  await expect.poll(stored).toContain("flow");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(dial).toHaveAttribute("data-beat-style", "flow");
  await expect(page.getByTestId("onboarding-skip")).toHaveCount(0);
  await page.getByTestId("open-beat-settings").click();
  await expect(page.getByTestId("settings-beat-style-flow")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("settings-beat-style-ring").click();
  await page.getByTestId("settings-close").click();
  await expect(dial).toHaveAttribute("data-beat-style", "ring");
  await expect.poll(stored).toContain("ring");
});

test("keeps editing in Flow and advances the correct subdivision on the existing click clock", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    if (localStorage.getItem("flow_test_init")) return;
    localStorage.setItem("flow_test_init", "1");
    localStorage.setItem("metronome_settings", JSON.stringify({
      bpm: 42, beatsPerMeasure: 4, beatTypes: ["strong", "normal", "normal", "normal"],
      subdivisions: 1, beatSubdivisions: { "0": ["strong", "normal"] }, beatIndicatorStyle: "flow",
    }));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const dial = page.getByTestId("circular-subdivision-dial");
  await expect(dial).toHaveAttribute("data-beat-style", "flow", { timeout: 40_000 });
  const edit = page.getByTestId("dial-beat-2");
  const beforeEdit = await edit.innerHTML();
  await edit.click();
  await expect.poll(() => edit.innerHTML()).not.toBe(beforeEdit);
  const anchor = await edit.boundingBox();
  if (!anchor) throw new Error("Flow beat is not measurable");
  await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2);
  await page.mouse.down();
  await expect(page.getByTestId("circular-subdivision-draft")).toBeVisible();
  await page.mouse.up();
  await expect(page.getByTestId("circular-subdivision-draft")).toHaveCount(0);
  await expect(page.getByTestId("dial-beat-4")).toBeVisible();
  for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(size);
    await expect.poll(async () => {
      return dial.evaluate((element) => {
        const guide = element.querySelector("svg circle");
        const points = [...element.querySelectorAll("[data-circular-beat]")];
        if (!guide || points.length !== 5) return false;
        const rect = guide.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2, centerY = rect.top + rect.height / 2;
        const marks = points.map((point) => point.getBoundingClientRect());
        return Math.abs(rect.width - rect.height) < 1 &&
          marks[0].width > marks[1].width && marks.slice(1).every((mark) => mark.bottom < centerY) &&
          marks.every((mark) => Math.abs(Math.hypot(mark.left + mark.width / 2 - centerX, mark.top + mark.height / 2 - centerY) - rect.width / 2) < 2);
      });
    }).toBe(true);
  }
  await page.evaluate(() => {
    const stats = { rightOnTrack: 0, leftOnTrack: 0 };
    (window as Window & { flowMotion?: typeof stats }).flowMotion = stats;
    const sample = () => {
      const guide = document.querySelector('[data-playing="true"] [data-testid="flow-beat-track"] circle');
      const rect = guide?.getBoundingClientRect();
      if (rect) {
        const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2, r = rect.width / 2;
        const record = (testId: string, direction: number) => {
          const dot = document.querySelector(`[data-testid="${testId}"]`)?.getBoundingClientRect();
          if (!dot) return 0;
          const x = dot.left + dot.width / 2 - cx, y = dot.top + dot.height / 2 - cy;
          return x * direction > r * 0.35 && Math.abs(y) < r * 0.52 && Math.abs(Math.hypot(x, y) - r) < 2 ? 1 : 0;
        };
        stats.leftOnTrack += record("flow-beat-incoming", -1);
        stats.rightOnTrack += record("flow-beat-returning", 1);
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.getByTestId("play-button").click();
  const flow = page.getByTestId("flow-beat-display");
  await expect(flow).toHaveAttribute("data-current", "0");
  await expect(page.getByTestId("flow-subdivision-0")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("flow-beat-incoming")).toBeVisible();
  await page.screenshot({ path: "generated-artifacts/beat-style-playing.png" });
  await expect(page.getByTestId("flow-subdivision-1")).toHaveAttribute("data-active", "true");
  await expect(flow).toHaveAttribute("data-current", "1");
  await expect(page.getByTestId("flow-subdivisions")).toHaveCount(0);
  await expect(page.getByTestId("flow-beat-1")).toBeInViewport();
  await expect.poll(() => page.evaluate(() => {
    const stats = (window as Window & { flowMotion?: { leftOnTrack: number; rightOnTrack: number } }).flowMotion;
    return !!stats && stats.leftOnTrack > 0 && stats.rightOnTrack > 0;
  })).toBe(true);
  await page.getByTestId("play-button").click();
  await expect(edit).toBeVisible();
});

test("a profile without a style keeps Ring and is not asked to repeat onboarding", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("circular-subdivision-dial")).toHaveAttribute("data-beat-style", "ring", { timeout: 40_000 });
  await expect(page.getByTestId("onboarding-skip")).toHaveCount(0);
});
