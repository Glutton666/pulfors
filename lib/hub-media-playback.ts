import type { VideoDriver } from "./note-video";

export function followHubMediaPlayback(syncWithMetronome: boolean, isPlaying: boolean, driver: VideoDriver | null) {
  if (!syncWithMetronome || !driver) return;
  if (isPlaying) driver.play();
  else driver.pause();
}

export function toggleHubMediaWithMetronome(syncWithMetronome: boolean, isPlaying: boolean, driver: VideoDriver | null) {
  if (!syncWithMetronome || !driver) return;
  if (isPlaying) driver.pause();
  else driver.play();
}
