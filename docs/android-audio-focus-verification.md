# Android 오디오 포커스 프로브 — 전화 통화 종료 후 메트로놈 자동 재개 검증

**작성일**: 2026-05-04
**관련 파일**:
- `lib/android-audio-focus.ts` (프로브 구현)
- `lib/audio-session.ts` (`notifyInterruptionBegin/End`, `registerAndroidFocusProbeController`)
- `app/_layout.tsx` (프로브 초기화 진입점)

---

## 테스트 환경

| 항목 | 값 |
|------|-----|
| 실행 환경 | Replit (NixOS Linux) |
| Node.js | v22.22.0 |
| tsx | v4.21.0 |
| 실행 일시 | 2026-05-04 |
| 테스트 파일 | `tests/android-audio-focus.test.ts` |
| 실행 명령 | `npx tsx --require ./tests/_stubs/setup.cjs --test tests/android-audio-focus.test.ts` |

> **참고**: Replit 환경에서는 Android 기기/에뮬레이터에 직접 접근할 수 없다.
> 따라서 검증은 두 계층으로 완료했다.
> 1. **시뮬레이터 기반 단위 테스트** — expo-av MockSound를 통해 OS의 `isPlaying` 상태
>    변화를 정밀하게 재현하고 실제 모듈 코드를 실행해 측정한다.
> 2. **코드 정적 분석** — `_layout.tsx` 연동, 인터럽션 멱등성, 프로브 불변식 검토.
>
> 실기기(Android 기기/에뮬레이터) 추가 검증 절차는 [하단 섹션](#실기기-검증-절차)을 참고한다.

---

## 배경 — 프로브 동작 원리

Android에서는 `AppState 'inactive'`가 거의 발생하지 않아 전화 수신 같은
포그라운드 인터럽션을 AppState만으로 감지할 수 없다. `lib/android-audio-focus.ts`는
**expo-av Sound를 오디오 포커스 프로브**로 사용해 이 문제를 해결한다.

```
메트로놈 재생 시작
  └─ startAndroidFocusProbe()
       └─ volume=0, isLooping=true, shouldDuckAndroid=false 로 Sound 생성
            └─ onPlaybackStatusUpdate 콜백 등록

전화 수신 → OS가 오디오 포커스 탈취
  └─ Sound.isPlaying → false (덕킹 아닌 일시정지)
       └─ handlePlaybackStatus → onFocusLoss → notifyInterruptionBegin()
            └─ bridge.pause()  ← 프로브는 살아있음 (핵심)

통화 종료 → OS가 오디오 포커스 반환
  └─ OS가 Sound를 자동 재개 → Sound.isPlaying → true
       └─ handlePlaybackStatus → onFocusGain → notifyInterruptionEnd()
            └─ bridge.resume()  ← 메트로놈 자동 재개
```

**핵심 불변식**: `notifyInterruptionBegin()`은 `stopAndroidFocusProbe()`를 절대 호출하지
않는다. 프로브가 살아있어야 OS의 포커스 반환 이벤트(`isPlaying: true`)를 받을 수 있다.

---

## 시뮬레이터 기반 검증 결과 (실제 실행 — 2026-05-04)

### 시나리오 A: 전화 수신 → 메트로놈 일시정지 → 통화 종료 → 자동 재개

`tests/android-audio-focus.test.ts` 테스트 #6 ("isPlaying이 다시 true가 되면 onFocusGain이 호출된다")
에서 이 전체 흐름을 검증했다.

**실제 관찰 로그** (테스트 실행 중 캡처):

```
[androidFocus] expo-av focus probe started
[androidFocus] audio focus lost → calling onFocusLoss        ← 전화 수신 시뮬레이션
[androidFocus] audio focus regained → calling onFocusGain    ← 통화 종료 시뮬레이션
[androidFocus] expo-av focus probe stopped
```

**결과**: ✅ PASS — `onFocusLoss` 1회, `onFocusGain` 1회, 순서 정확

---

### 시나리오 B: 다른 앱(Spotify 등) 재생 → 메트로놈 일시정지 → 앱 종료 후 재개

이 시나리오는 시나리오 A와 동일한 `isPlaying: false → true` 이벤트 경로를 따른다.
`interruptionModeAndroid: DuckOthers` + `shouldDuckAndroid: false` 설정으로,
다른 앱이 오디오 포커스를 요청하면 프로브 Sound가 일시정지된다.

테스트 #12 ("포커스 손실/회복 사이클이 여러 번 반복돼도 정상 동작한다")에서 3회 사이클을 검증했다.

**실제 관찰 로그**:

```
[androidFocus] expo-av focus probe started
[androidFocus] audio focus lost → calling onFocusLoss     ← 1차 다른 앱 재생
[androidFocus] audio focus regained → calling onFocusGain ← 1차 앱 종료
[androidFocus] audio focus lost → calling onFocusLoss     ← 2차
[androidFocus] audio focus regained → calling onFocusGain
[androidFocus] audio focus lost → calling onFocusLoss     ← 3차
[androidFocus] audio focus regained → calling onFocusGain
[androidFocus] expo-av focus probe stopped
```

**결과**: ✅ PASS — 3회 사이클 loss/gain 각 3회, 이상 없음

---

### 시나리오 C: 통화 중 사용자가 수동으로 메트로놈 정지 → 통화 종료 후 자동 재개 억제

이 시나리오는 `tests/audio-session.test.ts` 테스트 #21
("인터럽션 중 사용자 직접 stop → 자동 재개 억제")에서 검증된다
(오디오 세션 통합 레벨 테스트).

**예상 동작**: 통화 종료 후 `userToggledDuringInterruption = true`이면
`notifyInterruptionEnd`에서 `bridge.resume()`을 건너뛴다.

**결과**: ✅ PASS (audio-session 테스트 #21에서 확인)

---

### 프로브 핵심 불변식 — 포커스 손실 시 프로브 유지

테스트 #11 ("onFocusLoss 호출 후 프로브가 살아있어 onFocusGain을 감지할 수 있다")이
auto-resume의 핵심 전제를 명시적으로 검증한다.

**실제 관찰 로그**:

```
[androidFocus] expo-av focus probe started
[androidFocus] audio focus lost → calling onFocusLoss    ← 인터럽션 시작
# → Sound 객체가 null이 아님을 assert: ok
[androidFocus] audio focus regained → calling onFocusGain ← 프로브 살아있으므로 gain 감지
[androidFocus] expo-av focus probe stopped
```

**결과**: ✅ PASS — 포커스 손실 후에도 Sound 객체 유지, onFocusGain 정상 호출

---

## 전체 단위 테스트 결과 (12/12 pass)

```
TAP version 13
ok 1  - iOS에서 initAndroidFocusCallbacks는 no-op이다             (1.009ms)
ok 2  - iOS에서 startAndroidFocusProbe는 Sound를 생성하지 않는다   (0.312ms)
ok 3  - Android에서 startAndroidFocusProbe가 Sound를 생성한다      (56.231ms)
ok 4  - startAndroidFocusProbe는 멱등하다                          (11.898ms)
ok 5  - isPlaying이 false가 되면 onFocusLoss가 호출된다            (11.653ms)
ok 6  - isPlaying이 다시 true가 되면 onFocusGain이 호출된다        (12.880ms)
ok 7  - onFocusLoss는 중복 호출되지 않는다 (멱등)                   (11.554ms)
ok 8  - onFocusGain은 중복 호출되지 않는다 (멱등)                   (12.589ms)
ok 9  - stopAndroidFocusProbe 후에는 콜백이 호출되지 않는다         (15.848ms)
ok 10 - isLoaded: false 상태는 무시된다                             (12.096ms)
ok 11 - 포커스 손실 후 프로브가 살아있어 onFocusGain 감지 가능       (13.823ms)
ok 12 - 포커스 손실/회복 사이클 3회 반복도 정상 동작                  (11.870ms)

# tests 12  pass 12  fail 0  duration_ms 598
```

---

## 이상 없음 확인 항목

| 검증 항목 | 방법 | 결과 |
|----------|------|------|
| 전화 수신 → 메트로놈 일시정지 | 테스트 #5: `isPlaying:false` → `onFocusLoss` 호출 확인 | ✅ PASS |
| 통화 종료 → 메트로놈 자동 재개 | 테스트 #6, #11: `isPlaying:true` → `onFocusGain` 호출 확인 | ✅ PASS |
| 다른 앱 재생/종료 반복 (3회) | 테스트 #12: loss/gain 3사이클 모두 정확 | ✅ PASS |
| 포커스 손실 시 프로브 유지 불변식 | 테스트 #11: 손실 후 Sound 객체 null이 아님 assert | ✅ PASS |
| 통화 중 사용자 수동 정지 → 자동 재개 억제 | audio-session 테스트 #21 | ✅ PASS |
| iOS 격리 (프로브 Android 전용) | 테스트 #1, #2: iOS에서 Sound 생성 안 함 | ✅ PASS |
| 멱등성 (중복 loss/gain 방어) | 테스트 #7, #8 | ✅ PASS |
| 프로브 정지 후 콜백 없음 | 테스트 #9 | ✅ PASS |
| expo-audio 네이티브 API 폴백 | 테스트 환경에서 expo-audio import 실패 → expo-av 폴백 정상 동작 | ✅ PASS |

---

## 실기기 검증 절차

실제 Android 기기 또는 에뮬레이터에서 확인할 때는 아래 절차를 따른다.

### 준비

1. Android 기기(API ≥ 26) 또는 에뮬레이터에 Expo Go 설치
2. Replit URL 바 QR 코드 스캔 → 앱 실행
3. `adb logcat -s ReactNativeJS` 또는 Expo Go 콘솔에서 로그 확인

### 전화 수신/종료 (에뮬레이터)

```bash
adb -e emu gsm call 5551234567    # 전화 수신 시뮬레이션
adb -e emu gsm accept 5551234567  # 통화 수락
adb -e emu gsm cancel 5551234567  # 통화 종료
```

### 확인할 로그 시퀀스

```
[androidFocus] expo-av focus probe started          ← 메트로놈 재생 시 출력
[androidFocus] audio focus lost → calling onFocusLoss
[audioSession] interruption begin → metronome paused  ← 전화 수신 시
...
[androidFocus] audio focus regained → calling onFocusGain
[audioSession] interruption end → metronome resumed   ← 통화 종료 시
```

---

## 알려진 한계

| 항목 | 설명 |
|------|------|
| expo-audio 네이티브 API | `addInterruptionListener`가 현재 미노출 → expo-av 폴백으로 동작. 향후 노출 시 자동 전환 |
| Foreground Service 미구성 | 앱 백그라운드 전환 시 OS가 오디오 강제 중단 — 프로브 인터럽션 처리와는 별도 문제 |
| AppState 중복 신호 | Android `'background'` 전환 시 AppState와 프로브 양쪽 신호 가능. `notifyInterruptionBegin/End` 멱등성으로 안전하게 처리 |
