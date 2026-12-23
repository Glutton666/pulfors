import { useMemo } from "react";
import type { PracticeEntry } from "@/lib/storage";

/** Fields to merge into a saved beat/bar entry so it is later shown the same way. */
export function staffNotationFields(shown: boolean, denominator: 2 | 4 | 8): Pick<PracticeEntry, "staffNotation"> {
  return shown ? { staffNotation: { denominator } } : {};
}

export function useSavableConfig<T extends object>(config: T, shown: boolean, denominator: 2 | 4 | 8) {
  return useMemo(() => ({ ...config, ...staffNotationFields(shown, denominator) }), [config, shown, denominator]);
}
