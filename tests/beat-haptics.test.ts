const mockImpact = jest.fn();
jest.mock("expo-haptics", () => ({
  impactAsync: (style: string) => mockImpact(style),
  ImpactFeedbackStyle: { Heavy: "heavy", Light: "light", Soft: "soft" },
}));

function load(native: object | null) {
  jest.resetModules();
  mockImpact.mockReset();
  jest.doMock("expo-modules-core", () => ({ requireOptionalNativeModule: () => native }));
  return require("@/lib/beat-haptics").fireBeatHaptic as (strength: string) => void;
}

test("a phone with short effects uses them for every strength and asks only once", () => {
  const vibrateBeat = jest.fn(() => Promise.resolve());
  const supportsBeatVibration = jest.fn(() => true);
  const fire = load({ vibrateBeat, supportsBeatVibration });
  ["strong", "normal", "light"].forEach(fire);
  expect(vibrateBeat.mock.calls.flat()).toEqual(["strong", "normal", "light"]);
  expect(supportsBeatVibration).toHaveBeenCalledTimes(1);
  expect(mockImpact).not.toHaveBeenCalled();
});

test.each([
  ["no native module (iOS)", null],
  ["an app built before the effects", {}],
  ["a phone without the effects", { vibrateBeat: jest.fn(), supportsBeatVibration: () => false }],
  ["a failing check", { vibrateBeat: jest.fn(), supportsBeatVibration: () => { throw new Error("gone"); } }],
])("%s keeps the previous vibration", (_name, native) => {
  const fire = load(native);
  ["strong", "normal", "light"].forEach(fire);
  expect(mockImpact.mock.calls.flat()).toEqual(["heavy", "light", "soft"]);
});
