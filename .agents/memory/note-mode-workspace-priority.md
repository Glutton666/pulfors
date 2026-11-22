---
name: Note mode workspace priorities
description: User's reason for rearranging Note mode instead of only restyling its buttons.
---

Note mode should use its vertical space as a coherent workspace, not leave widely separated controls and oversized empty sections. A whitespace complaint calls for reconsidering the layout, not just changing button appearance.

**Why:** The user said Note mode had too much blank space above and below and explicitly requested UI rearrangement after the settings-button styling change.

**How to apply:** Keep the upper mode dial available, give real queue/source content usable space, and keep import and playback actions easy to reach in empty and populated states. Do not restore equal-height empty queue/source regions merely to fill the viewport.

During queue playback, hide the upper title/dial until playback exits. A paused video is still in playback. Reclaim the space for the media, preserving device safe areas and access to the transport.

**Why:** The user specifically wanted the circled top area removed so the media could be larger. In short landscape, a scrolling video with a fixed minimum height can instead push the stop button below the fold.

**How to apply:** Let the video fill the bounded space left by the controls. Check the actual transport visibility with the video paused on a short landscape viewport as well as on portrait.
