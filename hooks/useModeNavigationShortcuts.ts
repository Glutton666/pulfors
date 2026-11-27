import { useCallback, useEffect, useRef } from "react";
import { Platform, TextInput } from "react-native";
import { getWebAlert } from "@/lib/alert";
import { nativeKeyImpliesShift, nativeKeyToCode, type NormalizedKeyEvent } from "@/lib/keyboard-bindings";
import { modeNavigationKey } from "@/lib/mode-navigation-shortcuts";
import type { ModeSlot } from "@/lib/mode-dial-logic";

type NativeKey = { key: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean };

/** One owner for common keys, independent of the active editor's key map. */
export function useModeNavigationShortcuts(options: {
  blocked: boolean;
  openDial: () => void;
  selectMode: (mode: ModeSlot) => void | Promise<void>;
}) {
  const latest = useRef(options);
  latest.current = options;
  const handle = useCallback((event: NormalizedKeyEvent) => {
    if (latest.current.blocked || getWebAlert()) return false;
    const action = modeNavigationKey(event);
    if (!action) return false;
    event.preventDefault();
    if (action === "dial") latest.current.openDial();
    else void latest.current.selectMode(action);
    return true;
  }, []);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.getModifierState?.("AltGraph") ||
          document.querySelector('[data-navigation-blocked="true"]')) return;
      if (handle(event)) event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [handle]);
  return useCallback((event: NativeKey) => {
    if (TextInput.State.currentlyFocusedInput()) return false;
    return handle({
      ...event, code: nativeKeyToCode(event.key),
      shiftKey: event.shiftKey ?? nativeKeyImpliesShift(event.key),
      ctrlKey: event.ctrlKey ?? false, metaKey: event.metaKey ?? false,
      altKey: event.altKey ?? false, preventDefault() {},
    });
  }, [handle]);
}
