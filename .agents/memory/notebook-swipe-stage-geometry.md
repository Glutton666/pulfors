---
name: Notebook swipe stage geometry
description: Keep pointer motion, fixed pitch preview, and relocated stage controls independent without mismatching hit targets.
---

Keep the pitch mini-staff and status anchored independently of the pointer. When a subsequent stage must move inside the screen, its visible controls and hit targets must use the same geometry, and travel toward the relocated selected item must not activate dot, back, or stack.

세기 선택 줄과 음가 선택 열은 화면 크기에 따른 고정 위치를 사용한다. 음높이 조절 중 손가락 위치, 이전 단계로 돌아간 위치, 기억한 음가에 따라 각 선택지의 표시 위치가 달라지면 안 된다.

**Why:** 사용자가 영상으로 단계 위치가 계속 달라지는 문제를 지적하고, 같은 위치에서 편하게 동작할 수 있어야 한다고 요청했다.

**How to apply:** 다음 단계 위치를 진입 순간의 포인터로 결정하지 않는다. 기존 스와이프 순서와 방향은 유지하고, 고정 선택지로 이동하는 동안 점·쌓기·뒤로 동작을 억제한다.

오선 미리보기는 **드로어 바로 위**에 고정한다. 화면 상단 고정으로 해석하지 않는다.

높이 선택 미리보기는 가로로 넓게 표시하고 음표를 중앙에 고정한 채 오선·덧줄을 움직인다. 높이 단계의 왼쪽 드래그는 화음 고정이 아니라 취소다. 다음 세기 선택은 S·A·N·M 철자 대신 실제 기보 모양을 쓰고, 왼쪽 끝은 이전·오른쪽 끝은 취소다.

**Why:** 사용자가 드로어 위 가로 오선 그림을 제시하며 이 동작과 표시를 명시했다.

**How to apply:** 높이 변경 전후 음표 중심 좌표를 비교하고, 실제 기보 렌더러로 세기·쉼표를 보여준다. 기존 쌓기 기능과 방향 전환 판정은 유지한다.

**Why:** Finger-relative previews moved off-screen in the user's recording. The user then rejected the screen-top position and explicitly chose “드로어 바로 위”. Clamping visuals alone would leave the actual gesture targets outside the viewport or turn the repositioning movement into another command.

**How to apply:** Preserve a separate cancel area outside the bounded choice region. Test realistic continuous movement: stage transitions occur at the threshold-crossing event, not necessarily at the last point in a drag. Do not derive expected next-stage origins from that last point.

음표 크기는 드로어뿐 아니라 N분음표를 고르는 단계까지 확인한다.

**Why:** The user repeated that duration-stage notes remained too small after drawer sizing was reported as fixed. Checking only entry controls and stage reachability missed the actual complaint.

**How to apply:** Review rendered glyph size and contrast while selecting every duration in portrait and compact landscape, not just the surrounding frame dimensions.

단계 전환은 명확한 방향 전환으로 구분한다. 음높이 조절 중 가로 흔들림이나 세기 선택 중 세로 흔들림이 누적됐다는 이유만으로 다음 단계로 넘어가면 안 된다.

**Why:** The user's recording exposed a mostly vertical pitch drag advancing through role and duration without an intentional right turn. The user approved changing this behavior.

**How to apply:** Keep direction intent separate from fixed preview/hit geometry. Verify both diagonal drift rejection and a deliberate right turn after a long vertical drag; rejecting the entire swipe's diagonal angle would also block that valid turn.
