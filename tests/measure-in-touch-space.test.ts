import { Platform } from "react-native";
import { measureInTouchSpace } from "@/lib/measure-in-touch-space";

const original = Platform.OS;
afterEach(() => { Object.defineProperty(Platform, "OS", { configurable: true, value: original }); });

// The app draws behind the 34 dp status bar; only measureInWindow leaves it out.
const node = {
  measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(8, 687, 368, 88),
  measure: (cb: (x: number, y: number, w: number, h: number, px: number, py: number) => void) => cb(0, 0, 368, 88, 8, 721),
};

it.each([["android", 721], ["ios", 687]] as const)("gives touch coordinates on %s", (os, y) => {
  Object.defineProperty(Platform, "OS", { configurable: true, value: os });
  const callback = jest.fn();
  measureInTouchSpace(node, callback);
  expect(callback).toHaveBeenCalledWith(8, y, 368, 88);
});

it("does nothing for a view that is gone", () => {
  const callback = jest.fn();
  measureInTouchSpace(null, callback);
  expect(callback).not.toHaveBeenCalled();
});
