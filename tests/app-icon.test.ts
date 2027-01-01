type Loaded = { lib: typeof import("../lib/app-icon"); set: jest.Mock };

function load(os: string, current: string | null, left = async () => true): Loaded {
  const set = jest.fn(async (name: string | null) => name);
  let lib!: Loaded["lib"];
  jest.isolateModules(() => {
    jest.doMock("react-native", () => ({ Platform: { OS: os } }));
    jest.doMock("expo-modules-core", () => ({
      requireOptionalNativeModule: () => ({ supportsAlternateIcons: true, getAppIconName: () => current, setAlternateAppIcon: set }),
    }));
    jest.doMock("../modules/app-left/src", () => ({ __esModule: true, default: { confirm: left } }));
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

test("Android keeps the icon while closing the screen would interrupt something", async () => {
  // A permission question, a picker, a locked screen or playing music.
  const asked = load("android", null, async () => false);
  asked.lib.wantAppIcon("Gold");
  await asked.lib.applyAppIcon("left-app");
  expect(asked.set).not.toHaveBeenCalled();

  const recording = load("android", null);
  recording.lib.wantAppIcon("Gold");
  recording.lib.setAppInUse(true);
  await recording.lib.applyAppIcon("left-app");
  expect(recording.set).not.toHaveBeenCalled();
  recording.lib.setAppInUse(false);
  await recording.lib.applyAppIcon("left-app");
  expect(recording.set).toHaveBeenCalledWith("Gold");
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
