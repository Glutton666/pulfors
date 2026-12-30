// Runs the counting-voice audio soak against a development web server.
// COUNT_SOAK_SECONDS sets each long run (default 120); arguments go to Playwright.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const { status } = spawnSync(process.execPath, [cli, "test", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, E2E_SOAK: "1" },
});
process.exit(status ?? 1);
