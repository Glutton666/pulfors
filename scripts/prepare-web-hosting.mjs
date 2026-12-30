// Makes static-build/ work on a plain static host (Expo Hosting).
//
// The app is a single-page export: only index.html exists. The Express server
// used to answer every other page address with it. A static host looks for a
// file instead, so opening or reloading /practice?d=... directly would fail.
// Each route gets its own copy of the page, and +not-found.html covers the rest.
import { copyFile, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const buildDir = path.resolve(process.argv[2] ?? "static-build");
const indexPath = path.join(buildDir, "index.html");

const html = await readFile(indexPath, "utf8").catch(() => "");
if (!html.includes('id="root"') || !html.includes("/_expo/static/js/")) {
  throw new Error(`${indexPath} is missing or is not the exported web app. Run npm run expo:static:build first.`);
}

// Top-level files in app/ are the routes; "+" and "_" files are not pages.
const routes = (await readdir("app"))
  .filter((name) => /^[a-z][\w-]*\.tsx$/i.test(name) && name !== "index.tsx")
  .map((name) => name.replace(/\.tsx$/, ""));

const pages = [...routes, "+not-found"].map((route) => `${route}.html`);
for (const page of pages) await copyFile(indexPath, path.join(buildDir, page));
console.log(`Web hosting pages ready: ${pages.join(", ")}`);
