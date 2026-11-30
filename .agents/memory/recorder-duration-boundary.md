---
name: Recorder duration boundary
description: Codec-tail tolerance and Expo web recorder timer ownership at automatic recording limits.
---

녹음 종료 한계와 불러온 파일의 길이 제한을 구분한다. 자동 종료는 타이머 지연과 코덱 패딩으로 한계를 조금 넘길 수 있으므로, 제한된 여유 안의 녹음은 전부 버리지 말고 PCM을 약속한 최대 길이로 잘라 전달한다. 불러온 파일에는 같은 여유를 적용하지 않는다.

**Why:** 2분 자동 종료 직후의 녹음을 엄격한 파일 입력 검사로 처리하면 완료된 녹음 전체를 잃을 수 있다.

**How to apply:** 메타데이터와 디코딩 후 길이 검사 모두 입력 출처를 구분하고, 자동 종료 경계 회귀검사에서 실제로 상한 길이의 PCM이 전달되는지 확인한다. 네이티브 녹음기 자체의 종료 기능과 JS 보조 타이머가 겹쳐도 정지를 중복 호출하지 않는다.

현재 설치된 Expo Audio 웹 구현의 `forDuration`은 별도 JS 타이머로 `stop()`을 호출하며, 수동 정지 이후 타이머가 남아 있으면 이미 정리된 MediaRecorder를 다시 정지하려 할 수 있다. 웹에서는 소유권이 명확한 단일 종료 타이머를 사용한다. 이는 SDK 코드 확인에 따른 제약이지 실기기 청취 검증이 아니다. SDK를 바꿀 때 해당 구현을 다시 확인한다.
