import * as Crypto from "expo-crypto";
import { Alert } from "@/lib/alert";
import { loadGoals, saveGoals, type Goal } from "@/lib/activity-log";
import type { PracticeEntry } from "@/lib/storage";

export async function upsertPracticeNoteGoal(
  entry: PracticeEntry,
  targetMinutes: number,
  t: (ns: any, key: any) => string,
): Promise<void> {
  const goals = await loadGoals();
  const existing = goals.find(
    (g) => g.type === "session_goal" && g.practiceNoteId === entry.id,
  );
  if (existing) {
    const updated = goals.map((g) =>
      g.id === existing.id
        ? { ...g, target: targetMinutes, label: `♫ ${entry.label}` }
        : g,
    );
    await saveGoals(updated);
    Alert.alert(t("main", "goalEdited"), `"${entry.label}" ${t("main", "goalEditedMsg")}`);
    return;
  }
  const newGoal: Goal = {
    id: Crypto.randomUUID(),
    type: "session_goal",
    target: targetMinutes,
    label: `♫ ${entry.label}`,
    practiceNoteId: entry.id,
    practiceNoteLabel: entry.label,
  };
  await saveGoals([...goals, newGoal]);
  Alert.alert(
    t("main", "goalSet"),
    `"${entry.label}" ${t("main", "goalSetMsg")} (${targetMinutes}${t("duration", "m")})`,
  );
}
