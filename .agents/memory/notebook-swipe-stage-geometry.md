---
name: Notebook swipe stage geometry
description: Keep pointer motion, fixed pitch preview, and relocated stage controls independent without mismatching hit targets.
---

Keep the pitch mini-staff and status anchored independently of the pointer. When a subsequent stage must move inside the screen, its visible controls and hit targets must use the same geometry, and travel toward the relocated selected item must not activate dot, back, or stack.

오선 미리보기는 **드로어 바로 위**에 고정한다. 화면 상단 고정으로 해석하지 않는다.

**Why:** Finger-relative previews moved off-screen in the user's recording. The user then rejected the screen-top position and explicitly chose “드로어 바로 위”. Clamping visuals alone would leave the actual gesture targets outside the viewport or turn the repositioning movement into another command.

**How to apply:** Preserve a separate cancel area outside the bounded choice region. Test realistic continuous movement: stage transitions occur at the threshold-crossing event, not necessarily at the last point in a drag. Do not derive expected next-stage origins from that last point.
