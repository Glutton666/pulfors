---
name: 광고·평생 Premium 정책 범위
description: 웹 유료 기능 비활성 표시 정책, 실험실 밖 연계 기능 포함 범위, 프로필·백업과의 분리 원칙
---
- iOS·Android 앱의 1회 평생 Premium은 광고 제거, 오선 노트, 연습 촬영(`ON AIR`), 실험실(어시스턴트·다각형·드럼킷 및 향후 추가 기능)만 포함한다. 음성 카운트와 바 모드 TTS는 모든 플랫폼(웹 포함)에서 무료이며 Premium이나 Lab 해제로 잠그지 않는다.
- 웹에서는 결제 UI와 앱 전용 권한 조회를 노출하지 않으며, 유료 3종은 회색 비활성 버튼으로 표시하고 배너 광고만 제공한다.
- 배너 광고는 재생 중에만 나오고 정지 상태에서는 숨긴다(사용자 확정, 2026-12-26).
- 스토어 구매 권한은 로컬 프로필·백업·연습실 이름 `Lab` 입력과 완전히 분리한다.

**Why:** 사용자가 웹 숨김 정책을 확정했고, 2026-12-16에 음성 카운트·바 TTS는 무료로 두기로 결정했으며, 무대 모드는 이미 삭제되어 제외되었다.
**How to apply:** 새 실험실 기능, 백업/프로필 초기화, 웹 기능 분기를 추가할 때 이 권한 경계를 유지한다.

The top banner owns a strip under the status bar. `adOffset` in `MetronomeScreenUI` moves everything that is positioned from the top of the screen (mode header with the settings button, body, toasts, drawer) below it; add it to anything new placed there. Phones held sideways show no banner, because the controls use the full height.
