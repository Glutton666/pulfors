type PlaybackFailureT = (ns: "main", key: "audioRecoveryFailed" | "audioPatternTooLarge" | "barsNeededToPlay") => string;

// Size/length limits of the Android sparse player. The user can fix these by
// simplifying the pattern, so they get a plain message instead of the raw reason.
const PATTERN_TOO_LARGE =
  /one-hour|30-minute|-event limit|MiB|period is outside|clip segments/i;

export const NO_BARS_REASON = "no-bars";

/**
 * Text for the "playback did not start" toast. Unknown reasons keep a short
 * tag so field builds without remote error reporting can still be diagnosed.
 */
export function playbackFailureText(t: PlaybackFailureT, reason?: string): string {
  if (!reason) return t("main", "audioRecoveryFailed");
  if (reason === NO_BARS_REASON) return t("main", "barsNeededToPlay");
  if (PATTERN_TOO_LARGE.test(reason)) return t("main", "audioPatternTooLarge");
  return `${t("main", "audioRecoveryFailed")}\n[${reason.slice(0, 90)}]`;
}
