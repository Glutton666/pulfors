// Encrypts the app file of a prepared developer web build with a password.
//
// A static host cannot ask who a visitor is, and this repository is public. So
// the published files themselves hold only ciphertext, and dev-web/unlock.html
// decrypts it in the browser. Sounds and images are the same as on the public
// site and stay as they are.
import { Buffer } from "node:buffer";
import { createCipheriv, pbkdf2Sync, randomBytes } from "node:crypto";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";

const ITERATIONS = 600_000;

export async function lockWebBuild(buildDir, password) {
  // Anyone can download the file and guess without limit, so length is the lock.
  if (password.length < 16) throw new Error("The developer web password needs at least 16 characters.");
  const index = await readFile(path.join(buildDir, "index.html"), "utf8");
  const scripts = [...index.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((match) => match[1]);
  if (scripts.length !== 1) throw new Error("Expected exactly one app JavaScript file.");

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", pbkdf2Sync(password, salt, ITERATIONS, 32, "sha256"), iv);
  const code = gzipSync(await readFile(path.join(buildDir, scripts[0])));
  // WebCrypto expects the authentication tag at the end of the data.
  const locked = Buffer.concat([cipher.update(code), cipher.final(), cipher.getAuthTag()]);
  const url = `/_expo/static/app-${iv.toString("hex")}.bin`;
  await writeFile(path.join(buildDir, url), locked);
  await rm(path.join(buildDir, scripts[0]));

  const app = { url, salt: salt.toString("base64"), iv: iv.toString("base64"), iterations: ITERATIONS };
  const page = (await readFile(new URL("../dev-web/unlock.html", import.meta.url), "utf8"))
    .replace("__APP__", () => JSON.stringify(app));
  for (const name of await readdir(buildDir)) {
    if (name.endsWith(".html")) await writeFile(path.join(buildDir, name), page);
  }
}
