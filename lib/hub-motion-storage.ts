import AsyncStorage from "@react-native-async-storage/async-storage";
import type {
  HubDisplaySource,
  HubMotionSet,
  HubMotionSetMap,
} from "@/lib/hub-motion";

/** Local-only storage keys — intentionally excluded from full app backups. */
const HUB_MOTION_SETS_KEY = "metronome_hub_motion_sets_local_v1";
const HUB_DISPLAY_SOURCE_KEY = "metronome_hub_display_source_local_v1";

export function sanitizeHubDisplaySource(value: unknown): HubDisplaySource {
  return value === "motion" || value === "off" ? value : "photos";
}

function isValidSet(value: unknown): value is HubMotionSet {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.beatCount === "number" &&
    Number.isInteger(v.beatCount) &&
    v.beatCount >= 1 &&
    typeof v.durationMs === "number" &&
    v.durationMs > 0 &&
    Array.isArray(v.frames) &&
    v.frames.length > 0 &&
    typeof v.markers === "object" &&
    v.markers !== null
  );
}

export async function loadLocalHubMotionState(): Promise<{
  sets: HubMotionSetMap;
  displaySource: HubDisplaySource;
}> {
  try {
    const [rawSets, rawSource] = await Promise.all([
      AsyncStorage.getItem(HUB_MOTION_SETS_KEY),
      AsyncStorage.getItem(HUB_DISPLAY_SOURCE_KEY),
    ]);
    const sets: Record<string, HubMotionSet> = {};
    if (rawSets) {
      const parsed = JSON.parse(rawSets) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        for (const [key, item] of Object.entries(parsed)) {
          if (isValidSet(item)) {
            sets[key] = item;
          }
        }
      }
    }
    return {
      sets,
      displaySource: sanitizeHubDisplaySource(rawSource),
    };
  } catch {
    return { sets: {}, displaySource: "photos" };
  }
}

export async function saveLocalHubMotionSets(sets: HubMotionSetMap): Promise<void> {
  try {
    await AsyncStorage.setItem(HUB_MOTION_SETS_KEY, JSON.stringify(sets));
  } catch {
    // Ignore local quota errors gracefully
  }
}

export async function saveLocalHubDisplaySource(source: HubDisplaySource): Promise<void> {
  try {
    await AsyncStorage.setItem(HUB_DISPLAY_SOURCE_KEY, source);
  } catch {
    // Ignore local storage errors
  }
}
