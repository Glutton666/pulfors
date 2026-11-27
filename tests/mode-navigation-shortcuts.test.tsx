/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { Platform } from "react-native";
import { useModeNavigationShortcuts } from "@/hooks/useModeNavigationShortcuts";

test("Home and all six Alt digits navigate, while inputs, dialogs, repeat and composing stay protected", () => {
  const original = Platform.OS;
  Platform.OS = "web";
  const openDial = jest.fn(), selectMode = jest.fn();
  const options = { blocked: false, openDial, selectMode };
  const { rerender, unmount } = renderHook(() => useModeNavigationShortcuts(options));
  const press = (code: string, init: KeyboardEventInit = {}, target: EventTarget = window) => {
    const event = new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true, ...init });
    act(() => target.dispatchEvent(event));
    return event;
  };
  expect(press("Home").defaultPrevented).toBe(true);
  expect(openDial).toHaveBeenCalledTimes(1);
  for (let i = 1; i <= 6; i++) press(`Digit${i}`, { altKey: true });
  expect(selectMode.mock.calls.flat()).toEqual(["beat", "bar", "notebook", "note", "practice", "menu"]);
  const input = document.createElement("input");
  document.body.appendChild(input);
  press("Home", {}, input);
  press("Digit1", { ctrlKey: true });
  press("Home", { repeat: true });
  press("Home", { isComposing: true });
  options.blocked = true;
  rerender();
  press("Home");
  options.blocked = false;
  rerender();
  const dialog = document.createElement("div");
  dialog.dataset.navigationBlocked = "true";
  document.body.appendChild(dialog);
  press("Home");
  expect(openDial).toHaveBeenCalledTimes(1);
  input.remove(); dialog.remove();
  unmount();
  Platform.OS = original;
});
