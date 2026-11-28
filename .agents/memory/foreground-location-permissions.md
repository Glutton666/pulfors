---
name: Foreground location permissions
description: Practice-room location must stay foreground-only; Expo permission defaults need explicit opt-outs.
---

Practice-room GPS uses foreground permission only. Do not introduce background location access for this feature.

**Why:** The user approved removing unnecessary Always-location declarations because they do not match the feature's purpose.

**How to apply:** Keep both Always-location permission options explicitly `false` in the Expo location plugin. Omitting them is insufficient: the installed plugin supplies default iOS Always descriptions. Check resolved native configuration rather than only the source JSON, and preserve background audio independently.

Do not treat a failed browser position lookup as proof that location permission was denied.

**Why:** Registration previously used a short position lookup as its permission check, so timeouts and unavailable GPS were reported as permission errors and successful registration requested location twice.

**How to apply:** Obtain one position for registration and reuse it. Distinguish denied permission, timeout, unavailable location, and unsupported browser. For an actual denial, explain site/app permission settings; do not bypass location permissions or invent coordinates.
