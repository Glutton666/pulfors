interface DisposablePlayer {
  pause?: () => unknown;
  remove?: () => unknown;
  release?: () => unknown;
}

/**
 * Fully frees an expo-audio player.
 *
 * On Android `remove()` only takes the player off the module's list: a looping
 * player keeps running and holding an AudioTrack until garbage collection.
 * `release()` frees the native player but leaves it on that list, and nothing
 * can be called after it. Both are needed, in this order.
 */
export function disposeAudioPlayer(player: DisposablePlayer | null | undefined): void {
  if (!player) return;
  try { player.pause?.(); } catch {}
  try { player.remove?.(); } catch {}
  try { player.release?.(); } catch {}
}
