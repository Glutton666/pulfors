/**
 * android-audio-focus 모듈 단위 테스트.
 *
 * react-native 스텁의 Platform 객체 참조를 직접 변경하여 Android/iOS 를
 * 제어한다. expo-av 스텁의 MockSound._emit() 으로 isPlaying 상태 변화를
 * 시뮬레이션한다.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Platform } from "react-native";
import { Audio } from "expo-av";
import { startAndroidAudioFocusMonitor } from "../lib/android-audio-focus";

// ── MockSound 타입 (expo-av 스텁과 일치) ──────────────────────────────────
interface MockSound {
  _statusCallback: ((s: Record<string, unknown>) => void) | null;
  _status: Record<string, unknown>;
  _emit(patch: Record<string, unknown>): void;
  unloadAsync(): Promise<void>;
}

// expo-av 스텁의 createAsync 를 패치해 마지막 생성된 Sound 를 캡처한다.
let lastSound: MockSound | null = null;
const origCreateAsync = (Audio.Sound as any).createAsync as (
  src: unknown,
  opts: Record<string, unknown>,
  cb: (s: Record<string, unknown>) => void,
) => Promise<{ sound: MockSound; status: Record<string, unknown> }>;

(Audio.Sound as any).createAsync = async (
  src: unknown,
  opts: Record<string, unknown>,
  cb: (s: Record<string, unknown>) => void,
) => {
  const result = await origCreateAsync(src, opts, cb);
  lastSound = result.sound;
  return result;
};

// 각 테스트 전에 Platform.OS 를 안전한 기본값으로 초기화한다.
// 테스트 격리를 위해 lastSound 도 초기화한다.
function resetState(os: "android" | "ios") {
  (Platform as any).OS = os;
  lastSound = null;
}

// ── 테스트 ──────────────────────────────────────────────────────────────────

test("iOS 에서는 no-op cleanup 을 즉시 반환한다", async () => {
  resetState("ios");
  const lossEvents: number[] = [];
  const gainEvents: number[] = [];
  const cleanup = await startAndroidAudioFocusMonitor(
    () => lossEvents.push(1),
    () => gainEvents.push(1),
  );
  assert.equal(typeof cleanup, "function", "cleanup 함수 반환");
  assert.equal(lastSound, null, "iOS 에서 Sound 를 생성하지 않아야 한다");
  cleanup();
  assert.equal(lossEvents.length, 0);
  assert.equal(gainEvents.length, 0);
});

test("Android 에서 프로브 Sound 가 생성된다", async () => {
  resetState("android");
  const cleanup = await startAndroidAudioFocusMonitor(() => {}, () => {});
  assert.ok(lastSound !== null, "Sound 가 생성돼야 한다");
  await cleanup();
});

test("isPlaying 이 예기치 않게 false 가 되면 onFocusLoss 가 호출된다", async () => {
  resetState("android");
  let lossCount = 0;
  let gainCount = 0;
  const cleanup = await startAndroidAudioFocusMonitor(
    () => lossCount++,
    () => gainCount++,
  );
  assert.ok(lastSound, "Sound 있어야 함");

  // 시스템이 오디오 포커스를 가져가 isPlaying 이 false 로 전환.
  lastSound!._emit({ isLoaded: true, isPlaying: false });
  assert.equal(lossCount, 1, "onFocusLoss 가 1회 호출돼야 한다");
  assert.equal(gainCount, 0);

  await cleanup();
});

test("isPlaying 이 다시 true 가 되면 onFocusGain 이 호출된다", async () => {
  resetState("android");
  let lossCount = 0;
  let gainCount = 0;
  const cleanup = await startAndroidAudioFocusMonitor(
    () => lossCount++,
    () => gainCount++,
  );

  // 포커스 손실.
  lastSound!._emit({ isLoaded: true, isPlaying: false });
  assert.equal(lossCount, 1);

  // 포커스 회복.
  lastSound!._emit({ isLoaded: true, isPlaying: true });
  assert.equal(gainCount, 1, "onFocusGain 이 1회 호출돼야 한다");

  await cleanup();
});

test("onFocusLoss 는 중복 호출되지 않는다 (멱등)", async () => {
  resetState("android");
  let lossCount = 0;
  const cleanup = await startAndroidAudioFocusMonitor(() => lossCount++, () => {});

  lastSound!._emit({ isLoaded: true, isPlaying: false });
  lastSound!._emit({ isLoaded: true, isPlaying: false }); // 재전송
  assert.equal(lossCount, 1, "첫 번째 손실 이벤트만 lossCount 를 증가시켜야 한다");

  await cleanup();
});

test("onFocusGain 은 중복 호출되지 않는다 (멱등)", async () => {
  resetState("android");
  let gainCount = 0;
  const cleanup = await startAndroidAudioFocusMonitor(() => {}, () => gainCount++);

  // 포커스 손실 → 회복 → 재차 회복 신호 (중복).
  lastSound!._emit({ isLoaded: true, isPlaying: false });
  lastSound!._emit({ isLoaded: true, isPlaying: true });
  lastSound!._emit({ isLoaded: true, isPlaying: true }); // 중복
  assert.equal(gainCount, 1, "중복 gain 신호는 무시돼야 한다");

  await cleanup();
});

test("cleanup 후에는 포커스 이벤트가 콜백을 호출하지 않는다", async () => {
  resetState("android");
  let lossCount = 0;
  const cleanup = await startAndroidAudioFocusMonitor(() => lossCount++, () => {});
  const soundRef = lastSound;

  await cleanup();

  // cleanup 이후 isPlaying 변화는 무시되어야 한다.
  if (soundRef) {
    soundRef._emit({ isLoaded: true, isPlaying: false });
  }
  assert.equal(lossCount, 0, "cleanup 후 콜백이 호출되면 안 된다");
});

test("isLoaded: false 상태는 무시된다", async () => {
  resetState("android");
  let lossCount = 0;
  const cleanup = await startAndroidAudioFocusMonitor(() => lossCount++, () => {});

  lastSound!._emit({ isLoaded: false, isPlaying: false });
  assert.equal(lossCount, 0, "isLoaded: false 이면 상태 변화를 무시해야 한다");

  await cleanup();
});

test("포커스 손실/회복 사이클이 여러 번 반복돼도 정상 동작한다", async () => {
  resetState("android");
  let lossCount = 0;
  let gainCount = 0;
  const cleanup = await startAndroidAudioFocusMonitor(
    () => lossCount++,
    () => gainCount++,
  );

  for (let i = 0; i < 3; i++) {
    lastSound!._emit({ isLoaded: true, isPlaying: false });
    lastSound!._emit({ isLoaded: true, isPlaying: true });
  }
  assert.equal(lossCount, 3, "3 사이클 loss");
  assert.equal(gainCount, 3, "3 사이클 gain");

  await cleanup();

  // 테스트 종료 후 Platform.OS 복구 (다른 테스트에 영향 없도록).
  (Platform as any).OS = "ios";
});
