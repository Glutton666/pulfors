import { expect, test } from "@playwright/test";
import { selectMode } from "./helpers/app";
import { unlockPremium } from "./helpers/premium";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test.setTimeout(150000); // The first page load waits for the bundle.

test("drum pads sound with a mouse and with a finger, and a long press opens the sound picker", async ({ page }) => {
  await unlockPremium(page);
  await page.addInitScript(() => {
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    const counter = window as unknown as { padPlays: number };
    counter.padPlays = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { counter.padPlays += 1; return play.call(this); };
  });
  await page.goto("/");
  await selectMode(page, "menu");
  await page.getByTestId("menu-lab").click();
  await page.getByTestId("menu-drum-kit").click();
  await expect(page.getByTestId("drum-sound-library")).toBeEnabled();
  const pad = (await page.getByTestId("drum-pad-5").boundingBox())!;
  const x = pad.x + pad.width / 2, y = pad.y + pad.height / 2;
  const plays = () => page.evaluate(() => (window as unknown as { padPlays: number }).padPlays);

  await page.mouse.click(x, y);
  await expect.poll(plays).toBe(1);
  await page.touchscreen.tap(x, y);
  await expect.poll(plays).toBe(2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(page.getByTestId("drum-pad-assignment-wizard")).toBeVisible();
  await page.mouse.up();
});
