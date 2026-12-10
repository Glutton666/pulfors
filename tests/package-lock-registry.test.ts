import { readFileSync } from "node:fs";

// Replit's npm proxy writes its own host into package-lock.json. That host only
// resolves inside Replit, so `npm ci` on EAS (iOS/Android builds), GitHub CI and
// other machines fails. Fix with:
//   sed -i 's#http://package-firewall.replit.internal/npm/#https://registry.npmjs.org/#g' package-lock.json
test("package-lock.json only uses public registry URLs", () => {
  const lock = readFileSync("package-lock.json", "utf8");
  const internal = lock.match(/"resolved": "[^"]*replit\.internal[^"]*"/g) ?? [];
  expect(internal).toEqual([]);
});
