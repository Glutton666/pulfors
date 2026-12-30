import { createContext } from "react";
import type { ScaleValues } from "@/lib/scale";

/** Controls drawn inside grow by this ratio; the screen geometry they read stays the same. */
export const ScaleZoomContext = createContext(1);

export function zoomScale(S: ScaleValues, zoom: number): ScaleValues {
  if (zoom === 1) return S;
  return { ...S, ms: (size, factor) => S.ms(size, factor) * zoom, zoom };
}
