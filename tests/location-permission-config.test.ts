import { readFileSync } from "node:fs";
import { IOSConfig } from "expo/config-plugins";
import { getResolvedLocalesAsync } from "@expo/config-plugins/build/utils/locales";

const config = JSON.parse(readFileSync("app.json", "utf8")).expo;
const options = config.plugins.find(
  (plugin: unknown) => Array.isArray(plugin) && plugin[0] === "expo-location",
)[1];

describe("foreground-only practice room location", () => {
  it("explicitly disables both Always permission descriptions, including plugin defaults", () => {
    expect(options.locationAlwaysPermission).toBe(false);
    expect(options.locationAlwaysAndWhenInUsePermission).toBe(false);
    const plist = IOSConfig.Permissions.applyPermissions(
      {
        NSLocationAlwaysUsageDescription: "Default Always",
        NSLocationAlwaysAndWhenInUseUsageDescription: "Default Always and When In Use",
        NSLocationWhenInUseUsageDescription: "Default When In Use",
      },
      {
        NSLocationAlwaysUsageDescription: options.locationAlwaysPermission,
        NSLocationAlwaysAndWhenInUseUsageDescription: options.locationAlwaysAndWhenInUsePermission,
        NSLocationWhenInUseUsageDescription: options.locationWhenInUsePermission,
      },
      { ...config.ios.infoPlist },
    );
    expect(plist).not.toHaveProperty("NSLocationAlwaysUsageDescription");
    expect(plist).not.toHaveProperty("NSLocationAlwaysAndWhenInUseUsageDescription");
    // The text lives once in ios.infoPlist (plus locales/*.json); the plugin must not override it.
    expect(options.locationWhenInUsePermission).toBeUndefined();
    expect(plist.NSLocationWhenInUseUsageDescription).toBe(config.ios.infoPlist.NSLocationWhenInUseUsageDescription);
  });

  it("every iOS permission text has Korean and English versions and no plugin overrides it", async () => {
    const usageKeys = Object.keys(config.ios.infoPlist).filter((key) => key.endsWith("UsageDescription"));
    expect(usageKeys.length).toBeGreaterThanOrEqual(5);
    const ios = await getResolvedLocalesAsync(process.cwd(), config.locales, "ios");
    for (const lang of ["ko", "en"]) {
      for (const key of usageKeys) expect(ios[lang][key]).toEqual(expect.any(String));
    }
    const textProps = /Permission$/;
    for (const plugin of config.plugins) {
      if (!Array.isArray(plugin)) continue;
      for (const [key, value] of Object.entries(plugin[1] ?? {})) {
        if (textProps.test(key)) expect([plugin[0], key, typeof value]).toEqual([plugin[0], key, "boolean"]);
      }
    }
  });

  it("keeps iOS permission texts out of Android resources", async () => {
    // Android lint (ExtraTranslation) fails the release build on strings without a default value.
    const android = await getResolvedLocalesAsync(process.cwd(), config.locales, "android");
    expect(android).toEqual({ ko: {}, en: {} });
  });

  it("keeps foreground permissions without background location or location service", () => {
    expect(options.isIosBackgroundLocationEnabled).toBe(false);
    expect(options.isAndroidBackgroundLocationEnabled).toBe(false);
    expect(options.isAndroidForegroundServiceEnabled).toBe(false);
    expect(config.ios.infoPlist.UIBackgroundModes).not.toContain("location");
    expect(config.android.permissions).toEqual(expect.arrayContaining([
      "android.permission.ACCESS_COARSE_LOCATION",
      "android.permission.ACCESS_FINE_LOCATION",
    ]));
    expect(config.android.permissions).not.toContain("android.permission.ACCESS_BACKGROUND_LOCATION");
    expect(config.android.permissions).not.toContain("android.permission.FOREGROUND_SERVICE_LOCATION");
    expect(config.ios.infoPlist.UIBackgroundModes).toContain("audio");
  });
});
