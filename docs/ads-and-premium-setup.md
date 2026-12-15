# PulFors 광고 · 평생 Premium 스토어 설정 가이드

## 1. 평생 Premium (iOS · Android 1회성 비소모성 결제)

- **상품 ID**: `pulfors_lifetime_premium` (Non-Consumable / 1회 결제)
- **권한(Entitlement) ID**: `lifetime_premium`
- **지원 범위**: iOS · Android 앱 전용 (웹에서는 결제 UI·권한 조회가 동작하지 않으며 유료 기능은 숨김 처리됩니다.)
- **포함 기능**:
  - 정지 화면 배너 광고 제거
  - 오선 노트 (얼리 액세스)
  - 연습 촬영 (`ON AIR`: 타임랩스, 60초 다시보기, 연주 영상 촬영)
  - 실험실 전체 (`어시스턴트`, `다각형`, `드럼킷` 및 향후 실험실 추가 기능)
  - 음성 카운트 · 바 모드 TTS는 무료 기능이에요 (Premium에 포함하지 않음)

### 네이티브 빌드 및 RevenueCat 연결 절차
1. App Store Connect 및 Google Play Console에 비소모성 상품 `pulfors_lifetime_premium`을 등록합니다.
2. RevenueCat 프로젝트에 iOS / Android 앱과 `lifetime_premium` entitlement, 기본 Offering(lifetime 패키지)을 연결합니다.
3. 네이티브 개발/프로덕션 빌드 환경에 아래 환경 변수를 설정하고 `react-native-purchases`를 설치합니다:
   - `EXPO_PUBLIC_REVENUECAT_IOS_KEY`
   - `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`
4. **주의**: Expo Go에서는 네이티브 스토어 결제와 실제 AdMob 광고 SDK가 동작하지 않으므로 `eas build --profile development` 또는 `expo run:ios` / `expo run:android`로 네이티브 개발 빌드를 만들어 실기기에서 샌드박스/내부 테스트 결제를 검증해야 합니다.

### 권한 저장소 분리 원칙
- 스토어 구매 권한 캐시는 프로필 저장소(`lib/profile-storage.ts`)와 백업(`lib/backup/`)에서 완전히 분리된 기기 전역 키(`pulfors_store_entitlement_v1`)만 사용합니다.
- 로컬 프로필 전환·초기화, 앱 데이터 초기화, 백업 복원, 연습실 이름 `Lab` 입력으로는 Premium이 부여되거나 회수되지 않습니다.

---

## 2. 정지 화면 배너 광고

### 배치 규칙
- **앱 (iOS · Android)**: 정지 상태 상단 배너 1개
- **넓은 PC 웹 (`width >= 1180 && height >= 600`)**: 정지 상태 좌·우 배너 2개
- **좁은 PC 웹 · 모바일 웹**: 정지 상태 상단 배너 1개
- **공통 억제 조건**: 메트로놈/노트 재생·준비·복구 중, 영상 재생/시킹, 연습 촬영 세션 중, 소리 미리듣기/신호 생성기/드럼킷/녹음기 활성 중, 키보드 표시 중, 모달 열림 중, 앱 Premium 구매 완료 시 모든 광고가 즉시 숨겨지며 빈 공간을 남기지 않습니다.

### AdMob (앱)
- 기본값으로 Google 공식 테스트 배너 ID를 사용합니다:
  - iOS: `ca-app-pub-3940256099942544/2934735716`
  - Android: `ca-app-pub-3940256099942544/6300978111`
- 출시 전 실제 광고 단위 ID는 아래 환경 변수로 교체하고 `react-native-google-mobile-ads` 플러그인을 네이티브 빌드에 추가합니다:
  - `EXPO_PUBLIC_ADMOB_BANNER_IOS`
  - `EXPO_PUBLIC_ADMOB_BANNER_ANDROID`

### AdSense (웹)
- Google AdSense 사이트 승인 후 `public/index.html`에 AdSense 스크립트와 지역별 동의(CMP)를 연결하고 아래 환경 변수를 설정합니다:
  - `EXPO_PUBLIC_ADSENSE_CLIENT`
  - `EXPO_PUBLIC_ADSENSE_SLOT_TOP`
  - `EXPO_PUBLIC_ADSENSE_SLOT_LEFT`
  - `EXPO_PUBLIC_ADSENSE_SLOT_RIGHT`
- 광고 차단기·미승인·미설정 상태에서는 슬롯이 0px로 접혀 빈 여백이나 터치 차단이 생기지 않습니다.

---

## 3. 자동 테스트 vs. 실기기 검증 경계
- **자동 테스트 (`tests/premium-and-ads.test.tsx`)**: 권한 상태 머신(오프라인 유지·명시적 환불 회수·비동기 세대 보호), 프로필/백업 분리, 플랫폼별 기능 접근 행렬, 혼합 큐 사전 분석, 반응형 광고 배치·억제 규칙, 통일 안내 창 문구·접이식 섹션·웹 미노출 검증.
- **실기기 별도 검증 필요**: App Store Sandbox / Google Play 내부 테스트 실제 결제·복원·환불, AdMob 실기기 테스트 광고 로드/회전/재생 전환, AdSense 승인 도메인 노출 및 동의 배너.
