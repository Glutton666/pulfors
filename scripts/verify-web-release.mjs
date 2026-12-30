import { spawn, spawnSync } from "node:child_process";
import { access, cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Buffer } from "node:buffer";
import process from "node:process";

const port = 5197;
const baseUrl = `http://127.0.0.1:${port}`;
const verifyBrowserRuntime = process.argv.includes("--browser");
const browserArg = process.argv.find((arg) => arg.startsWith("--browsers="));
const browserNames = (browserArg?.split("=")[1] ?? "chromium").split(",");
if (browserNames.some((name) => !["chromium", "firefox", "webkit"].includes(name))) {
  throw new Error("--browsers must be a comma-separated list of chromium,firefox,webkit.");
}

await access("static-build/index.html");
await access("dist/server/index.js");

const server = spawn(process.execPath, ["dist/server/index.js"], {
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
  },
  stdio: ["ignore", "pipe", "pipe"],
});

let output = "";
server.stdout.on("data", (chunk) => {
  output += chunk.toString();
});
server.stderr.on("data", (chunk) => {
  output += chunk.toString();
});

async function waitForServer() {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`Production server exited early (${server.exitCode}).\n${output}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/time`);
      if (response.ok) return;
    } catch {
      // The server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Production server did not listen on PORT=${port}.\n${output}`);
}

async function expectWebApp(pathname) {
  const response = await fetch(`${baseUrl}${pathname}`);
  const body = await response.text();
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
    throw new Error(`${pathname} did not return the web app (${response.status}).`);
  }
  if (!body.includes('id="root"')) {
    throw new Error(`${pathname} returned HTML without the Expo root element.`);
  }
  return body;
}

async function verifyMissingBuildFails() {
  const emptyDir = await mkdtemp(path.join(tmpdir(), "pulfors-missing-build-"));
  try {
    const child = spawn(process.execPath, [path.resolve("dist/server/index.js")], {
      cwd: emptyDir,
      env: { ...process.env, NODE_ENV: "production", PORT: String(port + 1) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("Production startup did not reject the missing web build."));
      }, 10_000);
      child.once("error", (error) => { clearTimeout(timer); reject(error); });
      child.once("exit", (code) => { clearTimeout(timer); resolve(code); });
    });
    if (result !== 1 || !stderr.includes("Web build missing or invalid")) {
      throw new Error(`Missing web build did not produce an explicit startup failure: ${stderr}`);
    }
  } finally {
    await rm(emptyDir, { recursive: true, force: true });
  }
}

// The public site is a plain static host: every route needs its own page file.
async function verifyHostingPages() {
  const dir = await mkdtemp(path.join(tmpdir(), "pulfors-hosting-"));
  try {
    await cp("static-build", dir, { recursive: true });
    const run = spawnSync(process.execPath, ["scripts/prepare-web-hosting.mjs", dir], { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`Hosting pages were not prepared: ${run.stderr}`);
    const index = await readFile(path.join(dir, "index.html"), "utf8");
    // The host counts every file, so startup fonts and clicks travel inside the app file.
    const packed = index.match(/\/_expo\/static\/js\/web\/entry-[\w-]+-packed\.js/)?.[0];
    const code = packed ? await readFile(path.join(dir, packed), "utf8") : "";
    if ((code.match(/"data:(?:font\/ttf|audio\/wav);base64,/g) ?? []).length < 10) throw new Error("Startup files were not packed for hosting.");
    for (const page of ["practice.html", "+not-found.html"]) {
      if (await readFile(path.join(dir, page), "utf8") !== index) throw new Error(`${page} is not the web app.`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function verifyReferencedFiles(html) {
  const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((match) => new URL(match[1], baseUrl))
    .filter((url) => url.origin === baseUrl && path.extname(url.pathname));
  if (!urls.some((url) => url.pathname.startsWith("/_expo/static/js/"))) {
    throw new Error("Web export has no Expo JavaScript bundle reference.");
  }
  for (const url of urls) {
    const response = await fetch(url);
    if (!response.ok || response.headers.get("content-type")?.includes("text/html")) {
      throw new Error(`Web export asset unavailable: ${url.pathname} (${response.status}).`);
    }
  }
  for (const pathname of ["/_expo/static/js/missing.js", "/assets/missing.png", "/audio-worklets/missing.js"]) {
    const response = await fetch(`${baseUrl}${pathname}`);
    if (response.status !== 404) {
      throw new Error(`Missing asset ${pathname} must return 404, not SPA HTML.`);
    }
  }
}

async function verifyBuiltAppInBrowser(browserName) {
  const engines = await import("playwright");
  // Optional Nix runtime paths apply to browser validation/children, never Node servers.
  const originalLibraryPath = process.env.LD_LIBRARY_PATH;
  if (process.env.PLAYWRIGHT_LD_LIBRARY_PATH) {
    process.env.LD_LIBRARY_PATH = process.env.PLAYWRIGHT_LD_LIBRARY_PATH;
  }
  let browser;
  try {
    browser = await engines[browserName].launch({ headless: true });
  } finally {
    if (originalLibraryPath === undefined) delete process.env.LD_LIBRARY_PATH;
    else process.env.LD_LIBRARY_PATH = originalLibraryPath;
  }
  console.log(`Browser verification: ${browserName} ${browser.version()}`);
  // Pin the locale: the app follows the browser language and the checks match English text.
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "en-US" });
  // App data lives under `local_profile:<id>:<key>` since local profiles landed.
  // `__pk(key)` resolves the stored key for the active profile (or the bare legacy key).
  await page.addInitScript(() => {
    window.__pk = (name) => {
      let registry = null;
      try { registry = JSON.parse(localStorage.getItem("local_profiles_v1") ?? "null"); } catch {}
      const active = registry?.profiles?.find((p) => p.id === registry.activeId);
      if (!active || active.storage === "legacy") return name;
      return `local_profile:${active.id}:${name}`;
    };
  });
  const consoleErrors = [];
  const loadedScripts = [];
  if (process.argv.includes("--web-parity")) {
    await page.addInitScript(() => {
      window.__filePickerGestures = [];
      const click = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function (...args) {
        if (this.type === "file") {
          window.__filePickerGestures.push({
            activationSupported: !!navigator.userActivation,
            active: navigator.userActivation?.isActive,
          });
        }
        return click.apply(this, args);
      };
    });
  }
  if (process.argv.includes("--audio-sync")) {
    await page.addInitScript(() => {
      const probe = { starts: 0, presentationReads: 0, fallbackReads: 0,
        timestampSupported: typeof window.AudioContext?.prototype.getOutputTimestamp === "function" };
      window.__audioSyncProbe = probe;
      const source = window.AudioBufferSourceNode?.prototype;
      if (source) {
        const start = source.start;
        source.start = function (...args) {
          probe.starts += 1;
          return start.apply(this, args);
        };
      }
      const context = window.AudioContext?.prototype;
      if (context?.getOutputTimestamp) {
        const timestamp = context.getOutputTimestamp;
        context.getOutputTimestamp = function (...args) {
          probe.presentationReads += 1;
          return timestamp.apply(this, args);
        };
      }
      for (const property of ["baseLatency", "outputLatency"]) {
        const descriptor = context && Object.getOwnPropertyDescriptor(context, property);
        if (descriptor?.get && descriptor.configurable) {
          Object.defineProperty(context, property, {
            ...descriptor,
            get() { probe.fallbackReads += 1; return descriptor.get.call(this); },
          });
        }
      }
    });
  }

  const backupWarnings = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
    if (message.text().includes("[Backup]")) backupWarnings.push(message.text().slice(0, 400));
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("response", (response) => {
    if (response.url().includes("/_expo/static/js/")) {
      loadedScripts.push({ status: response.status(), url: response.url() });
    }
  });

  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(
      () => document.querySelector("#root")?.childElementCount,
      undefined,
      { timeout: 15_000 },
    );
    if (!loadedScripts.some((script) => script.status >= 200 && script.status < 300)) {
      throw new Error("The built web app did not load an Expo JavaScript bundle.");
    }
    // The first-run onboarding hides the mode button, so wait for whichever
    // appears first, dismiss onboarding, and only then require the mode button.
    const modeLabel = page.locator('[data-testid="mode-cycle-label"]');
    const skip = page.getByText(/건너뛰기|Skip/i);
    await modeLabel.or(skip.first()).first().waitFor({ timeout: 20_000 });
    // The beat lesson offers itself next; skipping it leaves one closing card.
    const lessonClose = page.locator('[data-testid="lesson-close"]');
    for (let i = 0; i < 8; i += 1) {
      if ((await lessonClose.count()) > 0) { await lessonClose.click(); break; }
      if ((await skip.count()) === 0) break;
      await skip.first().click();
      await page.waitForTimeout(300);
    }
    await modeLabel.waitFor({ timeout: 20_000 });
    if (process.argv.includes("--screenshot")) {
      await page.screenshot({ path: path.join(tmpdir(), `pulfors-built-web-${browserName}.jpg`) });
    }
    if (process.argv.includes("--audio-sync")) {
      await page.locator('[data-testid="play-button"]').click();
      await page.waitForFunction(() =>
        window.__audioSyncProbe.starts >= 4 &&
        (window.__audioSyncProbe.timestampSupported
          ? window.__audioSyncProbe.presentationReads >= 10
          : window.__audioSyncProbe.fallbackReads >= 10),
      undefined, { timeout: 10_000 });
      await page.locator('[data-testid="play-button"]').click();
      await page.waitForTimeout(200);
      const stoppedStarts = await page.evaluate(() => window.__audioSyncProbe.starts);
      await page.waitForTimeout(350);
      if (await page.evaluate(() => window.__audioSyncProbe.starts) !== stoppedStarts) {
        throw new Error("Web audio continued scheduling clicks after stop.");
      }
      console.log("Web audio sync passed (API only; not physical output latency):",
        await page.evaluate(() => window.__audioSyncProbe));
    }
    if (process.argv.includes("--web-parity")) {
      const { verifyWebDialogs, verifyPracticeAndActivity, seedBackupAudio } = await import("./web-parity-browser.mjs");
      await verifyWebDialogs(page);
      await verifyPracticeAndActivity(page, baseUrl);
      await seedBackupAudio(page);
    }
    // Global settings retain Profile; mode-specific settings intentionally don't.
    await page.locator('[data-testid="mode-cycle-label"]').click();
    await page.waitForTimeout(400);
    await page.mouse.click(page.viewportSize().width / 2 - 58, 86);
    await page.waitForTimeout(300);
    await page.mouse.click(page.viewportSize().width / 2, page.viewportSize().height * 0.75);
    await page.locator('[data-testid="menu-profile"]').click();
    await page.locator('[data-testid="profile-add"]').waitFor();
    // Profile manager (since 2026-11-17): rename via Edit, back up per profile,
    // and import a backup as a NEW profile instead of overwriting the current one.
    const registry = () => page.evaluate(() => JSON.parse(localStorage.getItem("local_profiles_v1")));
    const originalId = (await registry()).activeId;
    await page.locator(`[data-testid="profile-edit-${originalId}"]`).click();
    await page.locator('[data-testid="profile-name"]').fill("web-release-backup-check");
    await page.locator('[data-testid="profile-save"]').click();
    await page.locator(`[data-testid="profile-row-${originalId}"]`)
      .filter({ hasText: "web-release-backup-check" }).waitFor();
    page.on("dialog", (dialog) => dialog.accept());
    const downloadPromise = page.waitForEvent("download");
    await page.locator(`[data-testid="profile-export-${originalId}"]`).click();
    const download = await downloadPromise;
    const backupJson = await readFile(await download.path(), "utf8");
    const backup = JSON.parse(backupJson);
    if (process.argv.includes("--web-parity") && Object.keys(backup.audioFiles ?? {}).length !== 2) {
      throw new Error("Web backup dropped audio assets.");
    }
    if (process.argv.includes("--web-parity")) {
      const expected = await page.evaluate(() => window.__expectedBackupAudio);
      if (expected.some((bytes) => !Object.values(backup.audioFiles).includes(bytes))) {
        throw new Error("Blob/data audio bytes changed during backup.");
      }
    }
    if (!backup.data?.metronome_settings || !backupJson.includes("web-release-backup-check")) {
      throw new Error("Backup download did not include the locally saved profile.");
    }
    const pickerPromise = page.waitForEvent("filechooser");
    pickerPromise.catch(() => {});
    await page.locator('[data-testid="profile-import"]').click();
    const picker = await pickerPromise;
    if (process.argv.includes("--web-parity")) {
      const gestures = await page.evaluate(() => window.__filePickerGestures);
      if (!gestures.length || gestures.some((gesture) => gesture.activationSupported && !gesture.active)) {
        throw new Error(`Backup file picker lost the user gesture: ${JSON.stringify(gestures)}`);
      }
      console.log("Backup file picker opened from a user gesture:", gestures);
    }
    await picker.setFiles({
      name: "release-check.metronome.json",
      mimeType: "application/json",
      buffer: Buffer.from(backupJson),
    });
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem("local_profiles_v1")).profiles.length === 2, undefined, { timeout: 20_000 })
      .catch(async (error) => {
        const shown = await page.locator('[data-testid="profile-error"]').allInnerTexts();
        throw new Error(`Backup import did not add a profile. ${shown.join(" ")}\n${backupWarnings.join("\n")}\n${error.message}`);
      });
    const afterImport = await registry();
    if (afterImport.activeId !== originalId) throw new Error("Importing a backup switched the active profile.");
    const restoredId = afterImport.profiles.find((p) => p.id !== originalId).id;
    // Switching profiles reloads the runtime; the restored data must survive that reload.
    const reloadPromise = page.waitForEvent("framenavigated", {
      predicate: (frame) => frame === page.mainFrame(),
    });
    await page.locator(`[data-testid="profile-select-${restoredId}"]`).click();
    await reloadPromise;
    await page.locator('[data-testid="mode-cycle-label"]').waitFor({ timeout: 20_000 });
    if ((await registry()).activeId !== restoredId) throw new Error("Restored profile could not be selected.");
    if (process.argv.includes("--web-parity")) {
      const { verifyRestoredAudio } = await import("./web-parity-browser.mjs");
      await verifyRestoredAudio(page);
    }
    if (consoleErrors.length > 0) {
      throw new Error(`Built web app reported browser errors:\n${consoleErrors.join("\n")}`);
    }
  } finally {
    await browser.close();
  }
}

try {
  await verifyMissingBuildFails();
  await verifyHostingPages();
  await waitForServer();
  await verifyReferencedFiles(await expectWebApp("/"));
  await expectWebApp("/index.html");
  await expectWebApp("/score");

  const apiResponse = await fetch(`${baseUrl}/api/time`);
  if (!apiResponse.ok || typeof (await apiResponse.json()).now !== "number") {
    throw new Error("/api/time did not return the expected JSON response.");
  }

  const missingApiResponse = await fetch(`${baseUrl}/api/release-check-missing`);
  if (
    missingApiResponse.status !== 404
    || missingApiResponse.headers.get("content-type")?.includes("text/html")
  ) {
    throw new Error("Unknown API routes must stay inside the JSON API boundary.");
  }

  if (verifyBrowserRuntime) {
    for (const browserName of browserNames) await verifyBuiltAppInBrowser(browserName);
  }

  console.log(
    `Web release check passed: missing-build guard, PORT, root, assets, SPA fallback, API boundary${verifyBrowserRuntime ? ", browser runtime, and backup round-trip" : ""}.`,
  );
} finally {
  server.kill("SIGTERM");
  await new Promise((resolve) => {
    if (server.exitCode !== null) {
      resolve();
      return;
    }
    server.once("exit", resolve);
    setTimeout(resolve, 2_000);
  });
}