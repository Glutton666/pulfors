import { expect, test } from "@playwright/test";

test.use({
  baseURL: process.env.SETTINGS_TEST_URL,
  launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  viewport: { width: 390, height: 844 },
});
test.setTimeout(90000);

test("attaches an actual video to a queue item, saves, reloads and syncs playback", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const audioProbe = window as Window & { noteClickTimes?: number[] };
    audioProbe.noteClickTimes = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      const playback = document.querySelector<HTMLVideoElement>('[data-testid="note-video-stage"] video');
      if (playback) audioProbe.noteClickTimes?.push(playback.paused ? -1 : playback.currentTime);
      return start.apply(this, args);
    };
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    if (localStorage.getItem("note_video_seeded")) return;
    localStorage.setItem("note_video_seeded", "1");
    localStorage.setItem("practice_book", JSON.stringify([{
      id: "video-beat", label: "Video Beat", createdAt: 1, mode: "beat", bpm: 120,
      beatsPerMeasure: 2, beatTypes: ["strong", "normal"], beatSubdivisions: {},
      subdivisionPattern: ["accent"], barRepeats: {}, barLoopMode: "once",
    }, {
      id: "plain-beat", label: "Plain Beat", createdAt: 1, mode: "beat", bpm: 240,
      beatsPerMeasure: 2, beatTypes: ["strong", "normal"], beatSubdivisions: {},
      subdivisionPattern: ["accent"], barRepeats: {}, barLoopMode: "once",
    }]));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 80;
    canvas.height = 60;
    const ctx = canvas.getContext("2d")!;
    const stream = canvas.captureStream(12);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    return new Promise<number[]>((resolve) => {
      const chunks: BlobPart[] = [];
      let frame = 0;
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const draw = setInterval(() => {
        ctx.fillStyle = frame++ % 2 ? "navy" : "darkgreen";
        ctx.fillRect(0, 0, 80, 60);
      }, 83);
      recorder.onstop = async () => {
        clearInterval(draw);
        stream.getTracks().forEach((t) => t.stop());
        resolve(Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())));
      };
      recorder.start();
      setTimeout(() => recorder.stop(), 5200);
    });
  });

  const selectMode = async (dir: "ArrowLeft" | "ArrowRight") => {
    await page.getByTestId("mode-cycle-label").click();
    await page.keyboard.press(dir);
    await page.keyboard.press(dir);
    if (dir === "ArrowRight") await page.keyboard.press(dir);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("mode-dial-touch-frame")).toHaveCount(0);
  };
  await selectMode("ArrowRight");
  await page.getByTestId("load-note-practice-sources").click();
  await page.getByRole("checkbox", { name: /Video Beat/ }).click();
  await page.getByRole("checkbox", { name: /Plain Beat/ }).click();
  await page.getByRole("button", { name: "Load selected" }).click();
  const source = page.getByTestId("note-queue-source");
  await source.getByText("Video Beat", { exact: true }).click();
  await source.getByText("Plain Beat", { exact: true }).click();
  await page.getByTestId("note-item-video-0").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("note-video-pick").click();
  await (await chooser).setFiles({ name: "practice.webm", mimeType: "video/webm", buffer: Buffer.from(bytes) });
  await expect(page.getByText("practice.webm")).toBeVisible();
  await page.getByTestId("note-video-start").fill("0:00.4");
  await page.getByTestId("note-video-first-beat").fill("0:02");
  await page.getByTestId("note-media-setup-next").click();
  await page.getByTestId("note-media-rate-percent").fill("75");
  await expect(page.getByTestId("note-metronome-rate-percent")).toHaveValue("75");
  await expect(page.getByTestId("note-metronome-effective-bpm")).toHaveText("90.0 BPM");
  await expect(page.getByTestId("note-video-count-input")).toHaveCount(0);
  await expect(page.getByText("Count-in before media", { exact: true })).toHaveCount(0);
  await page.getByTestId("note-media-setup-next").click();
  await page.getByTestId("note-media-setup-complete").click();
  await page.getByTestId("save-note-mode").click();
  const findSaved = () => page.evaluate(() => Object.keys(localStorage)
    .filter((key) => key.endsWith("practice_book"))
    .flatMap((key) => JSON.parse(localStorage.getItem(key) ?? "[]"))
    .find((row) => row.mode === "note" && row.noteQueueEntries?.[0]?.noteVideo?.startSeconds === 0.4)?.id ?? null);
  await expect.poll(findSaved).not.toBeNull();
  const id = await findSaved();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  await selectMode("ArrowLeft");
  const card = page.getByTestId(`practice-grid-${id}`);
  if (!(await card.isVisible())) await page.getByTestId("practice-view-toggle").click();
  await card.click();
  await expect(page.getByTestId("note-item-video-0")).toHaveAttribute("aria-label", "Edit attached video");
  await page.setViewportSize({ width: 844, height: 390 });
  const header = page.getByTestId("main-mode-header");
  await expect(header).toBeVisible();
  const headerBounds = (await header.boundingBox())!;
  await page.getByTestId("note-play-button").click();
  const stage = page.getByTestId("note-video-stage");
  const video = stage.locator("video");
  await expect.poll(() => video.evaluate(v => (v as HTMLVideoElement).playbackRate)).toBe(0.75);
  const metronome = page.getByTestId("note-metronome-bar");
  const beat = metronome.getByTestId("note-current-beat");
  await expect(stage.getByText(/Count-in/)).toHaveCount(0);
  await expect(header).toHaveCount(0);
  const playerBounds = (await stage.getByTestId("note-video-player").boundingBox())!;
  // The metronome line takes the hidden header's place; the video starts right below it.
  const metronomeBounds = (await metronome.boundingBox())!;
  expect(metronomeBounds.y).toBeLessThan(headerBounds.y + headerBounds.height - 24);
  expect(playerBounds.y - metronomeBounds.y - metronomeBounds.height).toBeLessThan(12);
  expect(playerBounds.height).toBeGreaterThan(225);
  await expect(page.getByTestId("note-video-close")).toBeInViewport({ ratio: 1 });
  await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).paused)).toBe(false);
  await expect(beat).toHaveText("—");
  await expect(beat).toHaveText(/[12]/, { timeout: 7000 });
  const clickTimes = await page.evaluate(() => (window as Window & { noteClickTimes?: number[] }).noteClickTimes ?? []);
  expect(clickTimes.filter((time) => time === -1)).toHaveLength(0);
  expect(clickTimes.find((time) => time >= 0)).toBeGreaterThan(1.92);
  await page.getByTestId("note-play-button").click();
  await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).paused)).toBe(true);
  await expect(header).toHaveCount(0);
  const pausedBounds = (await stage.getByTestId("note-video-player").boundingBox())!;
  expect(pausedBounds.height).toBeGreaterThan(225);
  await expect(page.getByTestId("note-video-close")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("video-landscape-paused.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(header).toHaveCount(0);
  await expect(page.getByTestId("note-video-close")).toBeInViewport({ ratio: 1 });
  await page.getByTestId("note-play-button").click();
  await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).paused)).toBe(false);
  await page.getByTestId("note-next-entry").click({ delay: 650 });
  await expect(stage).toHaveCount(0);
  await expect(page.getByTestId("note-current-entry")).toContainText("Plain Beat");
  await expect(header).toHaveCount(0);
  await page.getByTestId("note-play-button").click();
  await expect(header).toBeVisible();
  await expect(page.getByTestId("note-item-video-0")).toBeVisible();
});

test("previews a real audio attachment and restores its independent volume for queue playback", async ({ page }, testInfo) => {
  const wav = Buffer.alloc(44 + 8000 * 8 * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < 8000 * 8; i++) wav.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / 8000) * 2000), 44 + i * 2);
  await page.addInitScript(() => {
    const probe = window as Window & { clickTimes?: number[] };
    probe.clickTimes = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      const media = document.querySelector<HTMLAudioElement>('[data-testid="note-video-stage"] audio');
      if (media) probe.clickTimes?.push(media.currentTime);
      return start.apply(this, args);
    };
    localStorage.setItem("metronome_onboarding_done", "1");
    localStorage.setItem("metronome_onboarding_lang_done", "1");
    localStorage.setItem("metronome_language", "en");
    if (!localStorage.getItem("note_audio_seed")) {
      localStorage.setItem("note_audio_seed", "1");
      localStorage.setItem("practice_book", JSON.stringify([{
        id: "audio-beat", label: "Audio Beat", createdAt: 1, mode: "beat", bpm: 120,
        beatsPerMeasure: 2, beatTypes: ["strong", "normal"], beatSubdivisions: {},
        subdivisionPattern: ["accent"], barRepeats: {}, barLoopMode: "once",
      }]));
    }
  });
  const selectMode = async (dir: "ArrowLeft" | "ArrowRight") => {
    await page.getByTestId("mode-cycle-label").click();
    await page.keyboard.press(dir);
    await page.keyboard.press(dir);
    if (dir === "ArrowRight") await page.keyboard.press(dir);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("mode-dial-touch-frame")).toHaveCount(0);
  };
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  await selectMode("ArrowRight");
  await page.getByTestId("load-note-practice-sources").click();
  await page.getByRole("checkbox", { name: /Audio Beat/ }).click();
  await page.getByRole("button", { name: "Load selected" }).click();
  await page.getByTestId("note-queue-source").getByText("Audio Beat", { exact: true }).click();
  const attachment = page.getByTestId("note-item-video-0");
  await attachment.click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("note-audio-pick").click();
  await (await chooser).setFiles({ name: "audio-practice.wav", mimeType: "audio/wav", buffer: wav });
  const preview = page.getByTestId("note-media-preview");
  const gain = page.getByTestId("note-media-volume");
  const editingAudio = page.getByTestId("note-video-player").locator("audio");
  await expect(preview).toBeEnabled();
  await preview.click();
  await expect.poll(() => editingAudio.evaluate((a) => (a as HTMLAudioElement).currentTime)).toBeGreaterThan(0.1);
  await preview.click();
  await page.getByTestId("note-video-start").fill("0:00.4");
  await page.getByTestId("note-video-first-beat").fill("0:01.2");
  await page.getByTestId("note-media-setup-next").click();
  await expect(gain).toHaveValue("100");
  const mixed = page.getByTestId("note-media-mixed-preview");
  await mixed.click();
  await expect.poll(() => editingAudio.evaluate((a) => (a as HTMLAudioElement).paused)).toBe(false);
  await gain.fill("0");
  await expect.poll(() => editingAudio.evaluate((a) => (a as HTMLAudioElement).muted)).toBe(true);
  await gain.fill("35");
  await expect.poll(() => editingAudio.evaluate((a) => (a as HTMLAudioElement).volume)).toBe(0.35);
  const louder = page.getByRole("button", { name: "Increase attachment volume" });
  await expect(louder).toBeInViewport({ ratio: 1 });
  await louder.click();
  await expect(gain).toHaveValue("45");
  await page.getByRole("button", { name: "Decrease attachment volume" }).click();
  await expect(gain).toHaveValue("35");
  await page.getByTestId("note-metronome-volume").fill("25");
  await expect(mixed).toHaveText("Stop preview");
  await mixed.click();
  await expect.poll(() => editingAudio.evaluate((a) => (a as HTMLAudioElement).paused)).toBe(true);
  await page.getByTestId("note-media-rate-percent").fill("80");
  await expect(page.getByTestId("note-metronome-rate-percent")).toHaveValue("80");
  await page.getByTestId("note-metronome-rate-percent").fill("99.5");
  await expect(page.getByTestId("note-media-rate-percent")).toHaveValue("99.5");
  await expect(page.getByTestId("note-metronome-effective-bpm")).toHaveText("119.4 BPM");
  await page.getByTestId("note-metronome-rate-step-1").click();
  await expect(page.getByTestId("note-metronome-rate-percent")).toHaveValue("100.5");
  await expect(page.getByTestId("note-media-rate-percent")).toHaveValue("100.5");
  await page.getByTestId("note-metronome-rate-step--1").click();
  await expect(page.getByTestId("note-metronome-rate-percent")).toHaveValue("99.5");
  await page.getByTestId("note-media-speed-sync").click();
  await page.getByTestId("note-media-rate-percent").fill("80");
  await page.getByTestId("note-metronome-rate-percent").fill("90.4");
  await page.getByTestId("note-metronome-rate-step-0.1").click();
  await expect(page.getByTestId("note-metronome-rate-percent")).toHaveValue("90.5");
  await expect(page.getByTestId("note-media-rate-percent")).toHaveValue("80");
  await expect(page.getByTestId("note-metronome-effective-bpm")).toHaveText("108.6 BPM");
  await expect.poll(() => editingAudio.evaluate(a => (a as HTMLAudioElement).playbackRate)).toBe(0.8);
  await page.screenshot({ path: testInfo.outputPath("note-audio-preview.png") });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId("note-media-setup-next")).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("note-media-setup-back")).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 450 });
  await expect(page.getByTestId("note-media-setup-next")).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  // Close/reopen keeps draft fields without applying an attachment yet.
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(attachment).not.toHaveAttribute("aria-label", "Edit attached audio");
  await attachment.click();
  await expect(gain).toHaveValue("35");
  await expect(page.getByTestId("note-metronome-volume")).toHaveValue("25");
  await expect(page.getByTestId("note-media-rate-percent")).toHaveValue("80");
  await expect(page.getByTestId("note-metronome-rate-percent")).toHaveValue("90.5");
  await expect(page.getByTestId("note-media-speed-sync")).toHaveText("Speed sync disabled");
  await page.getByTestId("note-media-setup-next").click();
  await page.getByTestId("note-media-setup-review-positions").click();
  await expect(page.getByTestId("note-video-first-beat")).toHaveValue("0:01.2");
  await page.getByTestId("note-media-setup-next").click();
  await page.getByTestId("note-media-setup-next").click();
  await page.getByTestId("note-media-setup-complete").click();
  await expect(editingAudio).toHaveCount(0);
  await expect(attachment).toHaveAttribute("aria-label", "Edit attached audio");
  await page.getByTestId("save-note-mode").click();
  const findSaved = () => page.evaluate(() => Object.keys(localStorage)
    .filter((key) => key.endsWith("practice_book"))
    .flatMap((key) => JSON.parse(localStorage.getItem(key) ?? "[]"))
    .find((row) => row.mode === "note" && row.noteQueueEntries?.[0]?.noteVideo?.volume === 0.35)?.id ?? null);
  await expect.poll(findSaved).not.toBeNull();
  const id = await findSaved();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mode-cycle-label")).toBeVisible({ timeout: 60000 });
  await selectMode("ArrowLeft");
  const saved = page.getByTestId(`practice-grid-${id}`);
  const speedSnapshot = await page.evaluate((savedId) => {
    const entries = Object.keys(localStorage).filter(key => key.endsWith("practice_book"))
      .flatMap(key => JSON.parse(localStorage.getItem(key) ?? "[]"));
    return { attachment: entries.find(row => row.id === savedId)?.noteQueueEntries?.[0]?.noteVideo,
      original: entries.find(row => row.id === "audio-beat")?.bpm };
  }, id);
  expect(speedSnapshot.attachment).toMatchObject({ mediaRate: 0.8, metronomeRate: 0.905, syncRates: false, countInMeasures: 0 });
  expect(speedSnapshot.original).toBe(120);
  if (!(await saved.isVisible())) await page.getByTestId("practice-view-toggle").click();
  await saved.click();
  await expect(attachment).toHaveAttribute("aria-label", "Edit attached audio");
  await page.getByTestId("note-play-button").click();
  const stage = page.getByTestId("note-video-stage");
  const playback = stage.locator("audio");
  await expect(stage.getByTestId("note-audio-card")).toContainText("audio-practice.wav");
  await expect.poll(() => playback.evaluate((a) => (a as HTMLAudioElement).paused)).toBe(false);
  expect(await playback.evaluate((a) => (a as HTMLAudioElement).volume)).toBe(0.35);
  expect(await playback.evaluate(a => (a as HTMLAudioElement).playbackRate)).toBe(0.8);
  await expect(page.getByTestId("note-metronome-bar")).toContainText("108.6 BPM");
  const clickTimes = () => page.evaluate(() => (window as Window & { clickTimes?: number[] }).clickTimes ?? []);
  await expect.poll(async () => (await clickTimes()).length).toBeGreaterThan(0);
  expect((await clickTimes())[0]).toBeGreaterThan(1.12);
  await expect.poll(async () => (await clickTimes()).length).toBeGreaterThanOrEqual(4);
  const measured = (await clickTimes()).slice(0, 4);
  const averageMediaInterval = (measured[3] - measured[0]) / 3;
  expect(Math.abs(averageMediaInterval - 0.5 * 0.8 / 0.905)).toBeLessThan(0.05);
  await page.getByTestId("note-video-close").click();
  await expect(stage).toHaveCount(0);
});
