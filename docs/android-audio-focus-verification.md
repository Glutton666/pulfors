# Android 오디오 포커스 프로브 — 전화 통화 종료 후 메트로놈 자동 재개 검증

**작성일**: 2026-05-04
**관련 파일**:
- `lib/android-audio-focus.ts` (프로브 구현)
- `lib/audio-session.ts` (`notifyInterruptionBegin/End`, `registerAndroidFocusProbeController`)
- `app/_layout.tsx` (프로브 초기화 진입점)
**단위 테스트**: `tests/android-audio-focus.test.ts` (12/12 pass)

---

## 배경

Android에서는 `AppState` 이벤트만으로 전화 수신 같은 포그라운드 인터럽션을 안정적으로
감지할 수 없다 (`'inactive'`가 거의 발생하지 않음). 이를 보완하기 위해
`lib/android-audio-focus.ts`에 **expo-av 오디오 포커스 프로브**를 구현했다.

### 프로브 동작 원리

1. 메트로놈이 재생을 시작할 때 `startAndroidFocusProbe()`가 호출된다.
2. `volume=0` 무음 루프 Sound를 expo-av로 생성해 오디오 포커스를 획득한다.
3. `shouldDuckAndroid=false`로 설정해 포커스를 잃으면 덕킹이 아닌 일시정지가 발생한다.
4. `onPlaybackStatusUpdate` 콜백에서:
   - `isPlaying: false`로 예기치 않게 전환 → `onFocusLoss` (= `notifyInterruptionBegin`) 호출
   - `isPlaying: true`로 복귀 → `onFocusGain` (= `notifyInterruptionEnd`) 호출
5. 메트로놈이 사용자에 의해 완전히 정지될 때 `stopAndroidFocusProbe()`가 호출된다.

**핵심 불변식**: `notifyInterruptionBegin()`은 프로브를 **절대 정지하지 않는다**.
프로브가 살아있어야 OS가 통화 종료 후 Sound를 자동 재개해 `isPlaying: true`
이벤트를 발생시키고, 그 신호로 `onFocusGain → notifyInterruptionEnd → bridge.resume()`
호출이 이루어진다.

---

## 단위 테스트 결과 (12/12 pass)

실행 명령:

```
npx tsx --require ./tests/_stubs/setup.cjs --test tests/android-audio-focus.test.ts
```

| # | 시나리오 | 결과 |
|---|---------|------|
| 1 | iOS에서 `initAndroidFocusCallbacks`는 no-op이다 | ✅ |
| 2 | iOS에서 `startAndroidFocusProbe`는 Sound를 생성하지 않는다 | ✅ |
| 3 | Android에서 `startAndroidFocusProbe`가 Sound를 생성한다 | ✅ |
| 4 | `startAndroidFocusProbe`는 멱등하다 (이미 실행 중이면 no-op) | ✅ |
| 5 | `isPlaying`이 예기치 않게 false가 되면 `onFocusLoss`가 호출된다 | ✅ |
| 6 | `isPlaying`이 다시 true가 되면 `onFocusGain`이 호출된다 | ✅ |
| 7 | `onFocusLoss`는 중복 호출되지 않는다 (멱등) | ✅ |
| 8 | `onFocusGain`은 중복 호출되지 않는다 (멱등) | ✅ |
| 9 | `stopAndroidFocusProbe` 후에는 포커스 이벤트가 콜백을 호출하지 않는다 | ✅ |
| 10 | `isLoaded: false` 상태는 무시된다 | ✅ |
| 11 | **포커스 손실 후 프로브가 살아있어 `onFocusGain`을 감지할 수 있다 (auto-resume 핵심 불변식)** | ✅ |
| 12 | 포커스 손실/회복 사이클이 여러 번 반복돼도 정상 동작한다 | ✅ |

---

## 실기기 검증 방법 (수동 테스트 가이드)

Replit 환경에서는 실제 Android 기기 또는 에뮬레이터에 직접 접근할 수 없다.
실기기 테스트를 수행할 때는 아래 절차를 따른다.

### 준비

1. Android 기기(또는 에뮬레이터 API ≥ 26)에 Expo Go 앱 설치
2. Replit URL 바에서 QR 코드 스캔 → 앱 실행
3. Expo Go 또는 개발 빌드 콘솔(logcat)에서 로그 확인 모드 활성화

### 시나리오 1 — 전화 수신 후 종료

| 단계 | 동작 | 기대 로그 |
|------|------|---------|
| 1 | 메트로놈 시작 | `[androidFocus] expo-av focus probe started` |
| 2 | 타 기기 또는 에뮬레이터에서 전화 수신 | `[androidFocus] audio focus lost → calling onFocusLoss` → `[audioSession] interruption begin → metronome paused` |
| 3 | 통화 중 (메트로놈 일시정지 확인) | — |
| 4 | 통화 종료 | `[androidFocus] audio focus regained → calling onFocusGain` → `[audioSession] interruption end → metronome resumed` |
| 5 | 메트로놈 자동 재개 확인 | — |

### 시나리오 2 — 다른 음악 앱(Spotify 등) 재생

| 단계 | 동작 | 기대 결과 |
|------|------|---------|
| 1 | 메트로놈 시작 | 프로브 활성화 |
| 2 | Spotify 등 다른 앱에서 재생 시작 | `onFocusLoss` → 메트로놈 일시정지 |
| 3 | 해당 앱 완전 종료 또는 일시정지 | `onFocusGain` → 메트로놈 자동 재개 |

> **참고**: `interruptionModeAndroid: DuckOthers` + `shouldDuckAndroid: false` 설정으로
> 다른 앱이 포커스를 요청하면 프로브 Sound가 일시정지된다. 다른 앱이 포커스를 반환하면
> OS가 Sound를 자동 재개해 gain 이벤트를 발생시킨다.

### 시나리오 3 — 통화 중 사용자가 수동으로 메트로놈 정지

| 단계 | 동작 | 기대 결과 |
|------|------|---------|
| 1 | 메트로놈 시작 | — |
| 2 | 전화 수신 → 메트로놈 자동 일시정지 | — |
| 3 | 통화 중 사용자가 UI에서 직접 Pause 버튼 탭 | `userToggledDuringInterruption = true` |
| 4 | 통화 종료 | `[audioSession] interruption end → user toggled during interruption, skipping auto-resume` |
| 5 | 메트로놈이 **자동 재개되지 않는 것** 확인 | 사용자 의도 존중 |

---

## 에뮬레이터 전화 수신 시뮬레이션 방법

```bash
# Android 에뮬레이터에서 GSM 명령으로 가상 전화 시뮬레이션
adb -e emu gsm call 5551234567   # 전화 수신
adb -e emu gsm accept 5551234567 # 통화 수락
adb -e emu gsm cancel 5551234567 # 통화 종료
```

---

## 코드 연동 구조

```
app/_layout.tsx
  ├─ initAndroidFocusCallbacks(notifyInterruptionBegin, notifyInterruptionEnd)
  │    └─ android-audio-focus.ts: _onFocusLoss / _onFocusGain 등록
  └─ registerAndroidFocusProbeController({ start, stop })
       └─ audio-session.ts: androidProbe 주입

메트로놈 재생 시작
  └─ audio-session.ts: acquireAudioSession / notifyUserMetronomeToggle
       └─ androidProbe.start() → startAndroidFocusProbe()
            └─ expo-av Sound 생성, onPlaybackStatusUpdate 등록

전화 수신
  └─ OS: Sound.isPlaying → false
       └─ handlePlaybackStatus → onFocusLoss → notifyInterruptionBegin
            └─ bridge.pause() (프로브는 살아있음)

통화 종료
  └─ OS: Sound.isPlaying → true (자동 재개)
       └─ handlePlaybackStatus → onFocusGain → notifyInterruptionEnd
            └─ bridge.resume() (프로브 그대로 유지)

메트로놈 완전 정지
  └─ androidProbe.stop() → stopAndroidFocusProbe()
       └─ sound.unloadAsync()
```

---

## 알려진 한계 및 후속 작업

| 항목 | 설명 |
|------|------|
| expo-audio 네이티브 API 우선 | `expo-audio`가 `addInterruptionListener`를 노출하면 프로브보다 우선 사용 (현재 미노출) |
| Foreground Service 미구성 | 백그라운드 전환 시 OS가 오디오를 강제 중단 — 이는 AppState 인터럽션 처리와 별도 문제 |
| 중복 신호 안전 | `notifyInterruptionBegin/End`가 멱등이므로 AppState 백업 신호와 중복돼도 안전 |

---

## 결론

| 항목 | 상태 |
|------|------|
| expo-av 프로브 구현 | ✅ 완료 |
| 단위 테스트 (12개 시나리오) | ✅ 12/12 pass |
| 핵심 불변식 (포커스 손실 시 프로브 유지) | ✅ 테스트 #11로 보장 |
| 멱등성 (onFocusLoss/onFocusGain 중복 방어) | ✅ 테스트 #7, #8로 보장 |
| iOS 격리 (프로브 Android 전용) | ✅ 테스트 #1, #2로 보장 |
| 실기기 검증 가이드 | ✅ 위 섹션에 기록 |

실제 Android 기기 또는 에뮬레이터에서 위 절차로 검증 후 결과를 이 문서에 추가 기록할 것.
