# PulFors 광고 · 평생 Premium 스토어 설정 가이드

## 1. 평생 Premium (iOS · Android 1회성 비소모성 결제)

- **상품 ID**: `pulfors_lifetime_premium` (Non-Consumable / 1회 결제)
- **권한(Entitlement) ID**: `lifetime_premium`
- **지원 범위**: iOS · Android 앱 전용이에요. 웹에서는 결제 UI와 앱 전용 권한 조회를 띄우지 않아요. 유료 3종 기능은 회색의 누를 수 없는 버튼으로 보여요.
- **포함 기능**:
  - 재생 중 배너 광고 제거
  - 오선 노트 (얼리 액세스)
  - 연습 촬영 (`ON AIR`: 타임랩스, 60초 다시보기, 연주 영상 촬영)
  - 실험실 전체 (`어시스턴트`, `다각형`, `드럼킷` 및 앞으로 실험실에 추가되는 기능)
  - 참고: 음성 카운트와 바 모드 TTS는 모든 플랫폼에서 무료로 유지돼요.

### 네이티브 연결 구조 (`react-native-purchases`)
1. `react-native-purchases`는 이미 설치되어 있으며, 앱 시작 시 `app/_layout.tsx`가 `lib/native-monetization-bootstrap.ts`를 비차단으로 한 번 호출해요.
2. 웹과 Expo Go에서는 네이티브 SDK를 불러오지 않고, 네이티브 모듈이 없거나 불러오다 실패해도 앱과 오디오 시작을 막지 않아요.
3. App Store Connect와 Google Play Console에 비소모성 상품 `pulfors_lifetime_premium`을 등록하고, RevenueCat 프로젝트에서 `lifetime_premium` entitlement와 기본 Offering(lifetime 패키지)을 연결하세요.
4. EAS 빌드 환경(또는 `.env`)에 플랫폼별 공개 API 키를 넣어 주세요:
   - `EXPO_PUBLIC_REVENUECAT_IOS_KEY`
   - `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`
5. 키가 설정되지 않은 빌드에서는 결제 버튼 대신 `"스토어 연결을 준비하고 있어요."` 안내를 보여 주며, 눌러도 반응 없는 버튼은 표시하지 않아요.
6. 실제 Apple·Google 결제 시트는 Expo Go에서 동작하지 않으므로 `eas build --profile development` 또는 `expo run:ios` / `expo run:android` 네이티브 빌드로 검증해 주세요.

### 권한 저장소 분리 원칙
- 스토어 구매 권한 캐시는 프로필 저장소(`lib/profile-storage.ts`)와 백업(`lib/backup/`)에서 분리된 기기 전역 키(`pulfors_store_entitlement_v1`)만 사용해요.
- 로컬 프로필 전환·초기화, 앱 데이터 초기화, 백업 복원, 연습실 이름 `Lab` 입력으로는 Premium이 부여되거나 회수되지 않아요.

---

## 2. 재생 중 배너 광고

### 배치 규칙
- 광고는 **메트로놈이나 노트 큐가 재생되는 동안에만** 나오고, 멈추면 사라져요.
- **앱 (iOS · Android)**: 상단 배너 1개
- **넓은 PC 웹 (`width >= 1180 && height >= 600`)**: 좌·우 배너 2개
- **좁은 PC 웹 · 모바일 웹**: 상단 배너 1개
- **공통 억제 조건**: 정지·준비·오디오 복구 중, 영상 재생/시킹, 연습 촬영 세션 중, 소리 미리듣기/신호 생성기/드럼킷/녹음기 활성 중, 키보드 표시 중, 모달 열림 중, 모드 레슨 중, 앱 Premium 구매 완료 시 모든 광고가 즉시 숨겨지며 빈 공간을 남기지 않아요.

### AdMob + UMP 동의 (앱)
- `react-native-google-mobile-ads`는 `16.3.4`로 고정해요. RN 0.81의 Kotlin 2.1이 읽을 수 있는 Google 광고 SDK(25.0.0)를 쓰는 버전이에요. 16.5.0은 SDK 25.4.0이 Kotlin 2.3으로 만들어져 빌드가 실패하고(빌드 90), 17.0.0도 컴파일이 실패하며(빌드 89), 17.1.0부터는 RN 0.86 이상이 필요해요. RN을 올리기 전에는 올리지 마세요.
- `react-native-google-mobile-ads` 플러그인이 `app.json`에 설정되어 있으며, 실제 앱 ID가 정해지기 전까지는 Google 공식 테스트 앱 ID를 사용해요:
  - `androidAppId`: `ca-app-pub-3940256099942544~3347511713`
  - `iosAppId`: `ca-app-pub-3940256099942544~1458002511`
  - `delayAppMeasurementInit`: `true`
- iOS 추적 권한 문구(`NSUserTrackingUsageDescription`)는 플러그인 옵션이 아니라 `app.json`의 `ios.infoPlist`(영문)와 `locales/ko.json`, `locales/en.json`의 `ios` 항목 안에서 관리해요. `ios` 밖에 두면 Android 출시 빌드가 lint 오류로 실패해요(빌드 91).
- 앱 시작 시 `lib/native-monetization-bootstrap.ts`가 광고를 불러오기 전에 `AdsConsent.gatherConsent()`(Google UMP SDK)로 유럽(EEA·영국·스위스 등) 사용자 동의를 먼저 확인해요. `canRequestAds`가 `true`일 때만 `mobileAds().initialize()`와 배너 등록을 진행해요.
- 배너 단위 ID는 기본값으로 Google 공식 테스트 배너 ID를 쓰며, 출시 전 아래 환경 변수로 교체해 주세요:
  - `EXPO_PUBLIC_ADMOB_BANNER_IOS` (기본 테스트 ID: `ca-app-pub-3940256099942544/2934735716`)
  - `EXPO_PUBLIC_ADMOB_BANNER_ANDROID` (기본 테스트 ID: `ca-app-pub-3940256099942544/6300978111`)

### AdSense (웹)
- Google AdSense 사이트 승인 후 `public/index.html`에 AdSense 스크립트와 지역별 동의(CMP)를 연결하고 아래 환경 변수를 설정해 주세요:
  - `EXPO_PUBLIC_ADSENSE_CLIENT`
  - `EXPO_PUBLIC_ADSENSE_SLOT_TOP`
  - `EXPO_PUBLIC_ADSENSE_SLOT_LEFT`
  - `EXPO_PUBLIC_ADSENSE_SLOT_RIGHT`
- 광고 차단기·미승인·미설정 상태에서는 슬롯이 0px로 접혀 빈 여백이나 터치 차단이 생기지 않아요.

---

## 3. 자동 테스트 vs. 실기기 검증 경계
- **자동 테스트 (`tests/premium-and-ads.test.tsx`, `tests/native-monetization-bootstrap.test.tsx`)**: 앱 시작 시 네이티브 모듈 1회 등록(웹/Expo Go 제외), UMP 동의 선행, 모듈 부재/오류 안전성, 키 미설정 시 준비 중 안내, 권한 상태 머신, 반응형 광고 배치·억제 규칙을 검증해요.
- **실기기 별도 검증 필요**: App Store Sandbox / Google Play 내부 테스트 실제 결제·복원·환불, AdMob 실기기 테스트 광고와 EEA UMP 동의 폼 표시, AdSense 승인 도메인 노출.

---

## 테스트 전용 빌드 (`test-apk`)
- `eas build --platform android --profile test-apk`로 만들면 결제 없이 오선 노트·연습 촬영·실험실이 열려요. 광고와 구매 상태는 무료 사용자와 똑같이 동작해요.
- `EXPO_PUBLIC_PREMIUM_TEST_UNLOCK`은 이 프로필에만 두세요. 출시용 프로필이나 EAS 환경 변수에는 넣지 마세요.
- 이 APK는 본인 테스트용이에요. 배포하거나 스토어에 올리지 마세요.
