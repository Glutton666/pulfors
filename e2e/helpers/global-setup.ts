/**
 * Has the dev server build the app once before any test starts. Otherwise the
 * first test pays for it (49 s to over 90 s on a Windows runner) and can time
 * out before the app has loaded at all.
 */
export default async function globalSetup() {
  const base = "http://localhost:8081";
  const html = await (await fetch(base)).text();
  for (const [, src] of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
    const response = await fetch(new URL(src.replaceAll("&amp;", "&"), base));
    if (!response.ok) throw new Error(`The app bundle failed to build (${response.status}): ${await response.text()}`);
    await response.arrayBuffer();
  }
}
