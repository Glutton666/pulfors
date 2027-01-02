import { expect, test } from "@playwright/test";
import { selectMode, skipFirstRun } from "./helpers/app";
import { unlockPremium } from "./helpers/premium";

const KINDS: Record<string, string> = {
  "4,7": "major", "3,7": "minor", "3,6": "diminished", "4,8": "augmented", "4,7,10": "dominant7",
};

test("the notebook title word opens the chord quiz, which scores by ear and returns to the notebook", async ({ page }) => {
  await unlockPremium(page);
  await skipFirstRun(page);
  await page.addInitScript(() => {
    const probe = window as unknown as { started: { hz: number; gain: number }[] };
    probe.started = [];
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => AudioNode;
    const gains = new WeakMap<AudioNode, GainNode>();
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      if (this instanceof OscillatorNode && args[0] instanceof GainNode) gains.set(this, args[0]);
      return connect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
    const ramp = AudioParam.prototype.linearRampToValueAtTime;
    const peaks = new WeakMap<AudioParam, number>();
    AudioParam.prototype.linearRampToValueAtTime = function (value, time) {
      peaks.set(this, Math.max(value, peaks.get(this) ?? 0));
      return ramp.call(this, value, time);
    };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      const gain = gains.get(this);
      probe.started.push({ hz: this.frequency.value, gain: gain ? peaks.get(gain.gain) ?? 0 : 0 });
      return start.call(this, when);
    };
  });
  const started = (from: number) => page.evaluate((index) =>
    (window as unknown as { started: { hz: number; gain: number }[] }).started.slice(index), from);

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await selectMode(page, "notebook");
  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-library").click();
  const title = page.getByTestId("notebook-title-input");
  const before = await title.inputValue();
  await title.click();
  await title.press("ControlOrMeta+a");
  await title.pressSequentially("choooooord");

  const quiz = page.getByTestId("pitch-quiz-screen");
  await expect(quiz).toBeVisible();
  let heard = 0;
  for (const right of [true, false, true]) {
    await expect.poll(async () => (await started(heard)).length).toBeGreaterThanOrEqual(3);
    const notes = await started(heard);
    heard += notes.length;
    expect(notes.reduce((sum, note) => sum + note.gain, 0)).toBeLessThanOrEqual(0.9001);
    const midi = notes.map(({ hz }) => Math.round(69 + 12 * Math.log2(hz / 440)));
    const kind = KINDS[midi.slice(1).map((note) => note - midi[0]).join()];
    const answer = right ? kind : kind === "major" ? "minor" : "major";
    await page.getByTestId(`pitch-quiz-answer-chord-${answer}`).click();
    await expect(quiz).toContainText(right ? "Correct!" : "Answer");
  }
  await page.getByTestId("pitch-quiz-close").click();
  await expect(quiz).toContainText("2 / 3");
  await page.getByTestId("pitch-quiz-results-close").click();
  await expect(quiz).toHaveCount(0);

  await page.getByTestId("notebook-right-toggle").click();
  await page.getByTestId("notebook-mode-library").click();
  await expect(title).toHaveValue(before);
});
