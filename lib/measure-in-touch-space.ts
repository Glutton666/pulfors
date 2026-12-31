import { Platform } from "react-native";

type Measured = (x: number, y: number, width: number, height: number) => void;
export interface MeasurableNode {
  measureInWindow?: (callback: Measured) => void;
  measure?: (callback: (x: number, y: number, width: number, height: number, pageX: number, pageY: number) => void) => void;
}

/**
 * Where a view sits, in the same coordinates as a touch's `pageX` and `pageY`.
 * On Android `measureInWindow` leaves out the status bar although the app draws
 * behind it, so its `y` is that much smaller than where the finger is.
 */
export function measureInTouchSpace(view: unknown, callback: Measured) {
  const node = view as MeasurableNode | null | undefined;
  if (Platform.OS === "android" && node?.measure) {
    node.measure((_x, _y, width, height, pageX, pageY) => callback(pageX, pageY, width, height));
  } else node?.measureInWindow?.(callback);
}
