# 출시 판단 체크리스트 (연습·무대 신뢰성 보강)

**작성일**: 2026-12-08  
**대상**: 웹 배포 및 네이티브(iOS/Android) 출시 전 최종 점검

> 이 문서는 **웹 자동화 결과**, **실기기 확인 결과**, **아직 확인하지 못한 항목**을 엄격하게 구분한다.  
> 실제 휴대폰·태블릿에서 실행하지 않은 항목이나 DSN이 연결되지 않은 원격 수집은 완료로 표시하지 않는다.

---

## 1. 웹 자동화 검증 결과

| 항목 | 실행 명령 | 결과 | 비고 |
| --- | --- | --- | --- |
| 앱 TypeScript 검사 | `npm run typecheck` | **통과** | 에러 0건 |
| 서버 TypeScript 검사 | `npm run typecheck:server` | **통과** | 에러 0건 |
| 다국어 키 정적 검사 | `npx tsx scripts/check-i18n-keys.ts` | **통과** | 한/영 누락 키 0건 |
| ESLint | `npm run lint` | **통과** | 에러 0건 |
| 전체 단위·통합 테스트 | `npm test -- --runInBand` | **통과** | 323개 스위트 통과 (`stage-setlist-storage`, `operational-error-reporting`, `release-gate`, `metronome-screen-size-budget` 포함) |
| 웹 프로덕션 빌드·검증 | `npm run release:web:build && npm run release:web:verify` | **통과** | `.replit` `[deployment].build`를 `npm run release:web:check`로 통일 |
| 반응형 화면 시각 점검 | 앱 프리뷰 스크린샷 (`390x844` 세로, `844x390` 가로, `1024x768` 태블릿) | **통과** | 3개 뷰포트 정상 로드 및 `[error-tracking] No DSN — console-only mode` 확인 |

---

## 2. 실제 기기(iOS / Android) 확인 결과

| 항목 | 상태 | 사유 |
| --- | --- | --- |
| 실기기 첫 오디오 시작 및 UI 동기화 | **미확인 (실기기 필요)** | Linux 컨테이너 환경에서 물리 iOS/Android 기기 접근 불가 (`docs/audio-startup-device-verification.md` 참조) |
| 전화·알람·Siri 인터럽션·화면 잠금·블루투스 오디오 | **미확인 (실기기 필요)** | 물리 OS 오디오 세션·하드웨어 필요 (`docs/interruption-verification.md` 참조) |
| 네이티브 크래시 수집 (`@sentry/react-native`) | **비활성 유지 (`enableNative: false`)** | 아래 조사 결과 참조 |

---

## 3. `@sentry/react-native` 네이티브 크래시 수집 비활성(`enableNative: false`) 조사 결과

- `package.json`의 `expo.install.exclude`에 `@sentry/react-native`가 포함되어 있으며, `app.json`의 `plugins`에 `@sentry/react-native/expo` 네이티브 플러그인 및 소스맵 업로드 설정이 구성되어 있지 않다.
- 현재 앱은 `newArchEnabled: true`이며 Expo Go 호환성을 유지하고 있다.
- **결정**: 검증 없이 `enableNative: true`로 전환하지 않는다. 프로덕션 `EXPO_PUBLIC_SENTRY_DSN` 연결 시 JS 레벨 오류(재생·복구·백업·저장소 실패, ErrorBoundary)는 PII·로컬 경로 제거 및 중복 제한을 거쳐 안전하게 보고되며, 네이티브 크래시 수집은 별도 EAS 개발/프로덕션 빌드 + 실기기 크래시 테스트 후 활성화한다.
- **주의**: 현재 환경에 `EXPO_PUBLIC_SENTRY_DSN`이 설정되어 있지 않으면 원격 수집은 비활성(콘솔 전용) 상태이며, 개발 환경(`__DEV__ === true`)에서는 DSN이 있어도 원격 전송하지 않는다.

---

## 4. 남은 출시 전 필수 작업 (기존 연계 과제)

- [ ] **실제 휴대폰 오디오·인터럽션 검증**: `docs/audio-startup-device-verification.md`, `docs/interruption-verification.md` 절차에 따라 iPhone/Android 실기기 확인
- [ ] **프로덕션 Sentry DSN 연결 및 확인**: Replit Secrets(production)에 `EXPO_PUBLIC_SENTRY_DSN` 등록 후 프로덕션 빌드에서 JS 오류 수신 확인 (네이티브 크래시 수집은 `@sentry/react-native/expo` 플러그인 및 EAS 빌드 검증 후 별도 활성화)
- [ ] **태블릿·가로 모달 전체 적합성 마무리**: Task #301 (*Finish remaining tablet and landscape modal fit checks*)
