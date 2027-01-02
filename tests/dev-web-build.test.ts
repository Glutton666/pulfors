/** @jest-environment node */
import { spawnSync } from "node:child_process";
import { createDecipheriv, pbkdf2Sync } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const MARKER = "pulfors-dev-web-unlocked";
const SCRIPT = "/_expo/static/js/web/entry-abc-packed.js";
const PASSWORD = "abcde-fghjk-mnpqr-stuvw";
const CODE = `console.log("${MARKER}")`;
let dir: string;

function build(code: string) {
  mkdirSync(path.join(dir, path.dirname(SCRIPT)), { recursive: true });
  writeFileSync(path.join(dir, SCRIPT), code);
  writeFileSync(path.join(dir, "index.html"), `<div id="root"></div><script src="${SCRIPT}" defer></script>`);
}
const prepare = (...args: string[]) =>
  spawnSync(process.execPath, ["scripts/prepare-web-hosting.mjs", dir, ...args], { encoding: "utf8" });
const lock = (password: string) =>
  spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { lockWebBuild } from "./scripts/lock-web-build.mjs"; await lockWebBuild(${JSON.stringify(dir)}, ${JSON.stringify(password)});`],
  { encoding: "utf8" });

beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "pulfors-dev-web-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("a build with Premium open cannot be prepared for the public address", () => {
  build(CODE);
  const result = prepare();
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("must not reach the public address");
  expect(prepare("--dev-web").status).toBe(0);
});

test("the marker the public check looks for is the one the unlocked build carries", () => {
  expect(readFileSync("dev-web/premium-entitlement.ts", "utf8")).toContain(`"${MARKER}"`);
  expect(readFileSync(".gitignore", "utf8")).toContain(".dev-web-password");
  expect(readFileSync(".easignore", "utf8")).toContain(".dev-web-password");
});

test("locking leaves only ciphertext that the password opens", () => {
  build(CODE);
  expect(prepare("--dev-web").status).toBe(0);
  expect(lock("too-short").status).not.toBe(0);
  expect(lock(PASSWORD)).toMatchObject({ status: 0 });

  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((file) => file.isFile());
  for (const file of files) {
    const text = readFileSync(path.join(file.parentPath, file.name), "latin1");
    expect(text).not.toContain(MARKER);
    expect(text).not.toContain(PASSWORD);
  }
  const page = readFileSync(path.join(dir, "index.html"), "utf8");
  expect(readFileSync(path.join(dir, "practice.html"), "utf8")).toBe(page);

  const app = JSON.parse(page.match(/const APP = (\{.*?\});/)![1]);
  const data = readFileSync(path.join(dir, app.url));
  const key = pbkdf2Sync(PASSWORD, Buffer.from(app.salt, "base64"), app.iterations, 32, "sha256");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(app.iv, "base64"));
  decipher.setAuthTag(data.subarray(-16));
  expect(gunzipSync(Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()])).toString()).toBe(CODE);
});
