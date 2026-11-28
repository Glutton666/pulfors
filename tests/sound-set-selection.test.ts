import { BUILTIN_SOUND_SETS, SELECTABLE_SOUND_SETS } from "@/lib/storage";
import { SOUND_SET_OPTIONS } from "@/components/bar-mode/BarModeTypes";
import { soundSets } from "@/lib/metronome-engine";

test("new sound selections exclude the four retired sets without invalidating legacy identifiers", () => {
  expect(SELECTABLE_SOUND_SETS).toEqual(["classic", "digital", "jamblock", "sine", "blip", "clave", "cajon", "tempo",
    "clearClick", "brightTick", "sparkTap", "crispSnap", "roundTap", "resonantTap", "deepKnock", "drySnap"]);
  expect(new Set(SOUND_SET_OPTIONS.map((option) => option.key))).toEqual(new Set(SELECTABLE_SOUND_SETS));
  for (const set of SELECTABLE_SOUND_SETS) {
    expect(soundSets).toHaveProperty(set);
  }
  for (const retired of ["marimba", "woodblock", "cowbell", "stick"]) {
    expect(BUILTIN_SOUND_SETS).toContain(retired);
    expect(SELECTABLE_SOUND_SETS).not.toContain(retired);
  }
});
