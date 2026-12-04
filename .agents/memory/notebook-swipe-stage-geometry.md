---
name: Notebook swipe stage geometry
description: Keep pointer motion, fixed pitch preview, and relocated stage controls independent without mismatching hit targets.
---

Keep the pitch mini-staff and status anchored independently of the pointer. When a subsequent stage must move inside the screen, its visible controls and hit targets must use the same geometry, and travel toward the relocated selected item must not activate dot, back, or stack.

**Why:** Finger-relative previews moved off-screen in the user's recording. Clamping visuals alone would leave the actual gesture targets outside the viewport or turn the repositioning movement into another command.

**How to apply:** Preserve a separate cancel area outside the bounded choice region. Test realistic continuous movement: stage transitions occur at the threshold-crossing event, not necessarily at the last point in a drag. Do not derive expected next-stage origins from that last point.
