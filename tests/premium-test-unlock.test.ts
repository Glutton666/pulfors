import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getFeatureAccess } from "@/lib/premium-entitlement";

const FLAG = "EXPO_PUBLIC_PREMIUM_TEST_UNLOCK";

describe("test-apk premium unlock", () => {
  const original = process.env.EXPO_PUBLIC_PREMIUM_TEST_UNLOCK;
  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_PREMIUM_TEST_UNLOCK;
    else process.env.EXPO_PUBLIC_PREMIUM_TEST_UNLOCK = original;
  });

  it("opens features on native only when the flag is exactly 1", () => {
    delete process.env.EXPO_PUBLIC_PREMIUM_TEST_UNLOCK;
    expect(getFeatureAccess("practiceCamera", "android", false)).toBe("locked");
    process.env.EXPO_PUBLIC_PREMIUM_TEST_UNLOCK = "0";
    expect(getFeatureAccess("lab", "android", false)).toBe("locked");
    process.env.EXPO_PUBLIC_PREMIUM_TEST_UNLOCK = "1";
    expect(getFeatureAccess("staffNotebook", "android", false)).toBe("allowed");
    expect(getFeatureAccess("staffNotebook", "web", false)).toBe("unavailable");
  });

  it("is set by the test-apk profile and no release profile", () => {
    const { build } = JSON.parse(readFileSync(join(__dirname, "../eas.json"), "utf8"));
    const withFlag = Object.keys(build).filter((name) => build[name].env?.[FLAG] !== undefined);
    expect(withFlag).toEqual(["test-apk"]);
    const extending = Object.keys(build).filter((name) => build[name].extends === "test-apk");
    expect(extending).toEqual([]);
  });
});
