// Makes static-build/ work on a plain static host (Expo Hosting).
//
// The app is a single-page export: only index.html exists. The Express server
// used to answer every other page address with it. A static host looks for a
// file instead, so opening or reloading /practice?d=... directly would fail.
// Each route gets its own copy of the page, and +not-found.html covers the rest.
//
// The host's free plan also counts every file, cached or not, so what each visit
// needs at startup (fonts and the default click) is packed into the JavaScript
// file. That also keeps the app from waiting on a font the host refused to send.
import { createHash } from "node:crypto";
import { copyFile, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const buildDir = path.resolve(process.argv[2] ?? "static-build");
const devWeb = process.argv.includes("--dev-web"); // Only scripts/build-dev-web.mjs passes this.
const indexPath = path.join(buildDir, "index.html");

let html = await readFile(indexPath, "utf8").catch(() => "");
if (!html.includes('id="root"') || !html.includes("/_expo/static/js/")) {
  throw new Error(`${indexPath} is missing or is not the exported web app. Run npm run expo:static:build first.`);
}

const STARTUP_ASSETS = [
  ...["400Regular", "500Medium", "600SemiBold", "700Bold"].map((weight) => `SpaceGrotesk_${weight}`),
  "Ionicons", "Feather", "MaterialCommunityIcons",
  "click-strong", "click-high", "click-low",
];
const MIME = { ttf: "font/ttf", wav: "audio/wav" };

async function packStartupAssets() {
  const [entryUrl, ...others] = new Set(html.match(/\/_expo\/static\/js\/web\/entry-[\w-]+\.js/g));
  if (!entryUrl || others.length) throw new Error("Expected exactly one app JavaScript file.");
  let code = await readFile(path.join(buildDir, entryUrl), "utf8");
  // dev-web/premium-entitlement.ts puts this text in a build with Premium open.
  if (code.includes("pulfors-dev-web-unlocked") !== devWeb) {
    throw new Error(devWeb
      ? "This build does not have Premium open. Run npm run dev-web:build."
      : "This build has Premium open and must not reach the public address. Run npm run expo:static:build again.");
  }
  if (entryUrl.endsWith("-packed.js")) return; // Already done for this export.
  for (const name of STARTUP_ASSETS) {
    // Metro exports a font or sound as the plain address of its file.
    const found = [...code.matchAll(new RegExp(`"(/assets/[^"]*/${name}\\.[0-9a-f]{32}\\.(ttf|wav))"`, "g"))];
    if (found.length !== 1) throw new Error(`${name} was found ${found.length} times in the web build; expected once.`);
    const [quoted, url, type] = found[0];
    const data = await readFile(path.join(buildDir, url), "base64");
    code = code.replace(quoted, () => `"data:${MIME[type]};base64,${data}"`);
  }
  // A new name, so that no browser keeps using the file it cached before.
  const hash = createHash("sha256").update(code).digest("hex").slice(0, 32);
  const packedUrl = `/_expo/static/js/web/entry-${hash}-packed.js`;
  await writeFile(path.join(buildDir, packedUrl), code);
  await rm(path.join(buildDir, entryUrl));
  html = html.replaceAll(entryUrl, packedUrl);
  await writeFile(indexPath, html);
}
await packStartupAssets();

// Top-level files in app/ are the routes; "+" and "_" files are not pages.
const routes = (await readdir("app"))
  .filter((name) => /^[a-z][\w-]*\.tsx$/i.test(name) && name !== "index.tsx")
  .map((name) => name.replace(/\.tsx$/, ""));

const pages = [...routes, "+not-found"].map((route) => `${route}.html`);
for (const page of pages) await copyFile(indexPath, path.join(buildDir, page));
console.log(`Web hosting pages ready: ${pages.join(", ")}`);
