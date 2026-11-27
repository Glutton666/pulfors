---
name: Hub media sync
description: Product rules for audio and video displayed in the central hub.
---

Keep hub photos available separately from one selected video or audio item. Media can be previewed independently; the user-controlled metronome-sync switch starts and pauses it with metronome playback only when enabled.

Local media references are profile-local and are not portable in backups. Do not export dangling file IDs unless the media bytes are also bundled and restored.

**Why:** The user asked to choose media from the hub and optionally have it play with the metronome, without forcing synchronized playback.

**How to apply:** Preserve the existing photo feature, keep sync opt-in, and keep local-file cleanup and backup behavior explicit.
