import Storage from "./profile-storage";
import { clampPolygonOffset } from "@/lib/polygon-offset";
import { MAX_SIDE_PIECES } from "@/lib/polygon-vertices";
import type { PolygonLayer, VertexBeatType } from "@/components/polygon-mode/PolygonTypes";

export const POLYGON_LAYERS_KEY = "polygon_layers_v1";
const MAX_LAYERS = 64;
const MAX_VERTICES = 16 * MAX_SIDE_PIECES;

export type SavedPolygonSetup = { layers: PolygonLayer[]; playbackRate: 0.5 | 1 | 2 };

function readLayer(value: unknown): PolygonLayer {
  const layer = value as Partial<PolygonLayer> | null;
  if (!layer || typeof layer !== "object"
    || typeof layer.id !== "string" || !layer.id || layer.id.length > 100
    || !Number.isInteger(layer.sides) || layer.sides! < 1 || layer.sides! > 16
    || typeof layer.color !== "string" || !/^#[0-9a-f]{6}$/i.test(layer.color)
    || typeof layer.soundSet !== "string" || !layer.soundSet || layer.soundSet.length > 200
    || !["high", "low", "strong"].includes(layer.role as string)
    || !Number.isFinite(layer.volume)
    || !Array.isArray(layer.offsets) || layer.offsets.length > MAX_VERTICES || !layer.offsets.every((offset) => offset === null || Number.isFinite(offset))
    || !Array.isArray(layer.beatTypes) || layer.beatTypes.length > MAX_VERTICES
    || !layer.beatTypes.every((type) => type === null || ["strong", "accent", "normal", "mute"].includes(type))
    || (layer.splits !== undefined && (!Array.isArray(layer.splits) || layer.splits.length > 16
      || !layer.splits.every((pieces) => Number.isInteger(pieces) && pieces >= 1 && pieces <= MAX_SIDE_PIECES)))
  ) throw new Error("Invalid polygon layer");
  return {
    id: layer.id, sides: layer.sides!, ...(layer.splits ? { splits: [...layer.splits] } : {}), color: layer.color,
    // A sound recorded for one layer lives only in memory, so it is gone by now.
    soundSet: layer.soundSet.startsWith("custom-") ? "classic" : layer.soundSet,
    role: layer.role!,
    volume: Math.max(0, Math.min(1, layer.volume!)),
    // Unset vertices are holes in the array, which JSON writes as null.
    offsets: layer.offsets.map((offset) => clampPolygonOffset(offset ?? 0)),
    beatTypes: layer.beatTypes.map((type) => type ?? undefined) as VertexBeatType[],
  };
}

export function readPolygonSetup(value: unknown): SavedPolygonSetup {
  const saved = value as { version?: unknown; layers?: unknown; playbackRate?: unknown } | null;
  if (!saved || typeof saved !== "object" || saved.version !== 1 || !Array.isArray(saved.layers)
    || saved.layers.length > MAX_LAYERS || ![0.5, 1, 2].includes(saved.playbackRate as number)) throw new Error("Invalid polygon setup");
  const layers = saved.layers.map(readLayer);
  if (new Set(layers.map((layer) => layer.id)).size !== layers.length) throw new Error("Duplicate polygon layer");
  return { layers, playbackRate: saved.playbackRate as SavedPolygonSetup["playbackRate"] };
}

export async function loadPolygonSetup(): Promise<SavedPolygonSetup | null> {
  const raw = await Storage.getItem(POLYGON_LAYERS_KEY);
  return raw === null ? null : readPolygonSetup(JSON.parse(raw));
}

let writes: Promise<unknown> = Promise.resolve();
export function savePolygonSetup(setup: SavedPolygonSetup): Promise<void> {
  const serialized = JSON.stringify({ version: 1, ...setup });
  const result = writes.then(() => Storage.setItem(POLYGON_LAYERS_KEY, serialized));
  writes = result.catch(() => undefined);
  return result;
}
