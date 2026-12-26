---
name: Expo Audio foreground MediaSession controls
description: Android media card belongs to the metronome service, never to a silent Expo Audio helper.
---
The user approved a music-player style media card on 2026-12-26: play/pause and BPM −/+ in one card. The earlier card was removed because it changed with every playing beat and note and looked restless. Never update the card per beat, bar, or note.

`BackgroundPlaybackService` owns the framework `MediaSession` and turns its one mandatory notification into the card (`lib/media-card.ts`, `hooks/useMediaCard.ts`). It shows only while the notification-controls setting is on.

Do not activate Expo Audio lock-screen controls on silent helpers: that starts a second MediaSession for the silent player.

**Why:** Expo's session controls a player, so its Play/Pause would act on silence instead of the metronome's own start/stop path.

**How to apply:** Presses show at once on the native side; JS must publish the real state afterwards, including failed starts. BPM changes during playback restart the loop from the playing bar. Native changes need a new APK and a check on a phone.
