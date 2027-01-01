type Loaded = { lib: typeof import("../lib/app-icon"); set: jest.Mock };

function load(os: string, current: string | null): Loaded {
  const set = jest.fn(async (name: string | null) => name);
  let lib!: Loaded["lib"];
  jest.isolateModules(() => {
    jest.doMock("react-native", () => ({ Platform: { OS: os } }));
    jest.doMock("expo-modules-core", () => ({
      requireOptionalNativeModule: () => ({ supportsAlternateIcons: true, getAppIconName: () => current, setAlternateAppIcon: set }),
    }));
    lib = require("../lib/app-icon");
  });
  return { lib, set };
}

test("Android changes the icon only when the app is left and only if it differs", async () => {
  const { lib, set } = load("android", null);
  await lib.applyAppIcon("left-app");
  expect(set).not.toHaveBeenCalled();
  lib.wantAppIcon("Blue");
  await lib.applyAppIcon("finished-choosing");
  expect(set).not.toHaveBeenCalled();
  await lib.applyAppIcon("left-app");
  expect(set).toHaveBeenCalledWith("Blue");

  const same = load("android", "Blue");
  same.lib.wantAppIcon("Blue");
  await same.lib.applyAppIcon("left-app");
  expect(same.set).not.toHaveBeenCalled();
});

test("iOS announces icon changes, so it only follows a color the user just chose", async () => {
  const { lib, set } = load("ios", null);
  lib.wantAppIcon("Gold");
  await lib.applyAppIcon("finished-choosing");
  expect(set).not.toHaveBeenCalled();
  lib.wantAppIcon("Blue");
  await lib.applyAppIcon("left-app");
  expect(set).not.toHaveBeenCalled();
  await lib.applyAppIcon("finished-choosing");
  expect(set).toHaveBeenCalledTimes(1);
});

test("the web has no home screen icon to change", () => {
  expect(load("web", null).lib.supportsThemedAppIcon).toBe(false);
});
