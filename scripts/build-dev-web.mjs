// Builds the developer web version: every Premium feature open, locked with a
// password. See "개발자용 웹" in docs/release-strategy.md.
import { spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { lockWebBuild } from "./lock-web-build.mjs";

const OUTPUT = "dev-web-build";
const PASSWORD_FILE = ".dev-web-password"; // Ignored by git: the repository is public.

function run(args) {
  const result = spawnSync(process.execPath, args, {
    stdio: "inherit",
    env: { ...process.env, PULFORS_DEV_WEB: "1" },
  });
  if (result.status !== 0) throw new Error(`Failed: node ${args.join(" ")}`);
}

async function loadPassword() {
  const saved = (await readFile(PASSWORD_FILE, "utf8").catch(() => "")).trim();
  if (saved) return saved;
  const letters = "abcdefghjkmnpqrstuvwxyz23456789"; // No look-alikes, easy to type on a phone.
  const password = Array.from({ length: 4 }, () =>
    Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join("")).join("-");
  await writeFile(PASSWORD_FILE, `${password}\n`, { mode: 0o600 });
  return password;
}

const password = await loadPassword();
await rm(OUTPUT, { recursive: true, force: true });
try {
  run([path.join("node_modules", "expo", "bin", "cli"), "export", "--platform", "web", "--output-dir", OUTPUT]);
  run(["scripts/prepare-web-hosting.mjs", OUTPUT, "--dev-web"]);
  await lockWebBuild(OUTPUT, password);
} catch (error) {
  await rm(OUTPUT, { recursive: true, force: true }); // Never leave an unlocked build to deploy.
  throw error;
}
console.log(`Developer web build ready in ${OUTPUT}/. The password is in ${PASSWORD_FILE}.`);
