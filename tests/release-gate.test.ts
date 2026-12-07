import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

describe("pre-publish verification gate", () => {
  test(".replit deployment build runs unified release:web:check", () => {
    const replitToml = readFileSync(".replit", "utf8");
    expect(replitToml).toMatch(
      /\[deployment\][\s\S]*?build\s*=\s*\["sh",\s*"-c",\s*"npm run release:web:check"\]/,
    );
  });

  test("package.json release:web:check and release:native:check chain all required checks before build", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>;
    };
    const shared = pkg.scripts["release:shared:check"];
    const webCheck = pkg.scripts["release:web:check"];
    const nativeCheck = pkg.scripts["release:native:check"];

    expect(shared).toContain("npm run typecheck");
    expect(shared).toContain("npm run typecheck:server");
    expect(shared).toContain("scripts/check-i18n-keys.ts");
    expect(shared).toContain("npm test");

    expect(webCheck).toContain("npm run release:shared:check && npm run lint && npm run release:web:build && node scripts/verify-web-release.mjs");
    expect(nativeCheck).toContain("npm run release:shared:check && npm run lint && npm run release:native:config");
  });

  test("fail-fast && chain aborts before subsequent build command when a required check fails", () => {
    const result = spawnSync(
      "sh",
      ["-c", "node -e 'process.exit(1)' && echo SHOULD_NOT_RUN_BUILD"],
      { encoding: "utf8" },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain("SHOULD_NOT_RUN_BUILD");
  });
});
