import { expect, test } from "@playwright/test";

test("a cancelled timer swipe restores the drawer's last open or closed position", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Uses Chromium touch injection to cancel an active swipe.");
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const handle = page.getByTestId("panel-toggle");
  await expect(handle).toBeVisible();
  const bounds = async () => (await handle.boundingBox())!;
  const x = async () => (await bounds()).x;
  const expectClosed = () => expect.poll(async () => Math.abs(await x())).toBeLessThan(2);
  const expectOpen = () => expect.poll(async () => {
    const panel = await page.getByTestId("stopwatch-timer-panel").boundingBox();
    return Math.abs(panel?.x ?? Infinity);
  }).toBeLessThan(2);
  await expectClosed();

  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", point?: { x: number; y: number }) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
  const drag = async (from: number, y: number, direction: 1 | -1) => {
    await touch("touchStart", { x: from, y });
    for (const distance of [14, 28, 56, 92]) {
      await touch("touchMove", { x: from + direction * distance, y });
    }
  };
  // Rest before lifting: an instant swipe leaves a fling running, and Chromium drops the tap that stops it.
  const lift = async (x: number, y: number) => {
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(50);
      await touch("touchMove", { x, y });
    }
    await touch("touchEnd");
  };
  const closed = await bounds();
  const handleY = Math.round(closed.y + closed.height / 2);
  const edgeY = Math.round(closed.y + closed.height + 16);

  // The handle and the empty edge below it each own a swipe responder.
  for (const y of [handleY, edgeY]) {
    await drag(12, y, 1);
    await expect.poll(x).toBeGreaterThan(25);
    await touch("touchCancel");
    await expectClosed();
  }

  await drag(12, edgeY, 1);
  await lift(12 + 92, edgeY);
  await expectOpen();
  await expect(page.getByTestId("tab-timer")).toBeInViewport();
  const openX = (await bounds()).x;

  await drag(Math.round(openX + 12), handleY, -1);
  await expect.poll(x).toBeLessThan(openX - 25);
  await touch("touchCancel");
  await expect.poll(async () => Math.abs(await x() - openX)).toBeLessThan(2);

  await drag(Math.round(openX + 12), handleY, -1);
  await lift(Math.round(openX + 12) - 92, handleY);
  await expectClosed();
  await handle.tap();
  await expectOpen();
  await handle.tap();
  await expectClosed();
});
