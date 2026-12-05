---
name: Hub media sync
description: 중앙 허브 미디어를 사용하지 않는 현재 범위와 기존 자료 보존.
---

중앙 허브에서는 영상·음원·영상 링크를 사용하지 않는다. 사진과 사진/통계 전환은 유지한다. 노트 모드의 영상·음원 첨부는 별개로 유지한다.

Local media references are profile-local and are not portable in backups. Do not export dangling file IDs unless the media bytes are also bundled and restored.

**Why:** 사용자가 화면별 수정사항을 정리하며 이전 허브 미디어 요청을 바꾸어 “중앙 허브 영상 음원 미사용”으로 지정했다.

**How to apply:** 예전 설정값이 남아 있어도 허브에서 재생하지 않는다. 기능 숨김을 저장된 파일의 일괄 삭제로 해석하지 않는다.

가로 화면의 별도 사진 영역은 예외로 사진·로컬 영상·검증한 유튜브 링크를 허용한다. 중앙 원형 허브와 노트 큐 첨부로 확대 적용하지 않는다.

**Why:** 사용자가 가로 사진 영역에 한정한 미디어 확장을 승인했으며 중앙 허브 전체 복구는 제외했다.

**How to apply:** 이 영역의 영상은 메트로놈과 독립적으로 조작하고, 기존 재생 중 설정 편집 제한을 임의로 풀지 않는다.
