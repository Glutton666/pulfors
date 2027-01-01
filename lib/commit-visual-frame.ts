import { unstable_batchedUpdates } from "react-native";
import { isScreenHidden } from "@/lib/screen-hidden";

/** What was pending stays pending (only its latest state) and is shown with the first beat after return. */
export function commitVisualFrame(commit: () => void) {
  if (isScreenHidden()) return;
  unstable_batchedUpdates(commit);
}
