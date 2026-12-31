import { useEffect, useRef } from "react";
import { Keyboard, Platform, useWindowDimensions, type KeyboardEvent, type View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { computeKeyboardLift } from "@/lib/keyboard-lift";
import { measureInTouchSpace } from "@/lib/measure-in-touch-space";

const GAP = 8;
/** The banner ad leaves when the keyboard opens, which moves the screen once more. */
const SETTLE_MS = 250;

/**
 * Raises a view above the keyboard. The app draws edge to edge, so Android no
 * longer shrinks the window for it. Put `ref` on an outer view that stays in
 * place and `liftStyle` on the one inside: the outer view is what is measured.
 */
export function useKeyboardLift() {
  const ref = useRef<View>(null);
  const lift = useSharedValue(0);
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardTop = useRef<number | null>(null);

  useEffect(() => {
    let settle: ReturnType<typeof setTimeout> | undefined;
    const apply = () => {
      measureInTouchSpace(ref.current, (_x, top, _width, height) => {
        if (keyboardTop.current === null || !Number.isFinite(top) || !height) return;
        lift.value = withTiming(computeKeyboardLift({
          top, height, keyboardTop: keyboardTop.current, minTop: insets.top + GAP, gap: GAP,
        }), { duration: 150 });
      });
    };
    const applyAndSettle = () => {
      apply();
      clearTimeout(settle);
      settle = setTimeout(apply, SETTLE_MS);
    };
    const show = (event: KeyboardEvent) => {
      const { screenY, height } = event.endCoordinates;
      keyboardTop.current = Math.min(screenY, windowHeight - height);
      applyAndSettle();
    };
    const hide = () => {
      keyboardTop.current = null;
      clearTimeout(settle);
      lift.value = withTiming(0, { duration: 150 });
    };
    if (keyboardTop.current !== null) applyAndSettle();
    const ios = Platform.OS === "ios";
    const subscriptions = [
      Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", show),
      Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", hide),
    ];
    return () => {
      clearTimeout(settle);
      for (const subscription of subscriptions) subscription.remove();
    };
  }, [insets.top, lift, windowHeight]);

  const liftStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.value }] }));
  return { ref, liftStyle };
}
