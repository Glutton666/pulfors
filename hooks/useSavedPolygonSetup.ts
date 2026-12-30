import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { logger } from "@/lib/logger";
import { loadPolygonSetup, savePolygonSetup, type SavedPolygonSetup } from "@/lib/polygon-layer-storage";

/** Restores the last polygon setup once, then keeps it saved as it is edited. */
export function useSavedPolygonSetup(
  layers: SavedPolygonSetup["layers"],
  playbackRate: SavedPolygonSetup["playbackRate"],
  restore: (setup: SavedPolygonSetup) => void,
): void {
  const latest = useRef({ layers, playbackRate, restore });
  latest.current = { layers, playbackRate, restore };
  // What storage holds or, until it is read, the untouched starting setup.
  const saved = useRef({ layers, playbackRate });
  const loaded = useRef(false);

  const flush = useRef(() => {
    const { layers: nextLayers, playbackRate: nextRate } = latest.current;
    if (!loaded.current || (saved.current.layers === nextLayers && saved.current.playbackRate === nextRate)) return;
    const previous = saved.current;
    saved.current = { layers: nextLayers, playbackRate: nextRate };
    void savePolygonSetup(saved.current).catch((error) => {
      saved.current = previous;
      logger.warn("Failed to save polygon layers:", error);
    });
  }).current;

  useEffect(() => {
    let alive = true;
    void loadPolygonSetup().catch((error) => {
      logger.warn("Failed to load polygon layers:", error);
      return null;
    }).then((setup) => {
      if (!alive) return;
      const untouched = saved.current.layers === latest.current.layers && saved.current.playbackRate === latest.current.playbackRate;
      if (setup && untouched) {
        saved.current = setup;
        latest.current.restore(setup);
      }
      loaded.current = true;
      if (!untouched) flush();
    });
    const sub = AppState.addEventListener("change", (state) => { if (state !== "active") flush(); });
    return () => { alive = false; sub.remove(); flush(); };
  }, [flush]);

  useEffect(() => {
    // One drag changes the layers many times.
    const timer = setTimeout(flush, 200);
    return () => clearTimeout(timer);
  }, [flush, layers, playbackRate]);
}
