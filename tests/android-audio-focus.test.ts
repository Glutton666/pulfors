/**
 * android-audio-focus 모듈 단위 테스트.
 *
 * 새 API:
 * - initAndroidFocusCallbacks(onLoss, onGain) — 콜백만 등록, 사운드 없음
 * - startAndroidFocusProbe()                  — 프로브 시작 (메트로놈 재생 시)
 * - stopAndroidFocusProbe()                   — 프로브 정지 (메트로놈 정지 시)
 *
 * expo-audio 스텁의 MockPlayer._emit() 으로 playing 상태 변화를 시뮬레이션한다.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Platform } from "react-native";
import {
  initAndroidFocusCallbacks,
  startAndroidFocusProbe,
  stopAndroidFocusProbe,
  _resetAndroidFocusForTests,
  PROBE_PROGRESS_UPDATE_INTERVAL_MS,
  FOCUS_STABILITY_SAMPLE_COUNT,
} from "../lib/android-audio-focus";
import { _resetAudioModeCacheForTests } from "../lib/audio-mode-cache";

// ── MockPlayer 타입 (expo-audio 스텁과 일치) ──────────────────────────────
interface MockPlayer {
  _emit(patch: Record<string, unknown>): void;
  addListener(event: string, cb: (s: Record<string, unknown>) => void): { remove: () => void };
  loop: boolean;
  volume: number;
  play(): void;
  remove(): void;
}

// expo-audio 스텁의 createAudioPlayer 를 패치해 마지막 생성된 player 와 interval 을 캡처한다.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const expoAudioStub = require("expo-audio") as Record<string, unknown>;

// 기본값 null = 모듈이 없는 예전 빌드. 섹션 B 에서만 설치한다.
jest.mock("@/modules/audio-interruptions/src", () => ({ __esModule: true, default: null }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const interruptionsModule = require("@/modules/audio-interruptions/src") as { default: unknown };

let lastPlayer: MockPlayer | null = null;
let lastCreateOptions: Record<string, unknown> | null = null;
let lastAudioMode: Record<string, unknown> | null = null;

const origCreateAudioPlayer = expoAudioStub.createAudioPlayer as (
  src: unknown,
  options?: Record<string, unknown>,
) => MockPlayer;

expoAudioStub.createAudioPlayer = (src: unknown, options?: Record<string, unknown>) => {
  const player = origCreateAudioPlayer(src, options);
  lastPlayer = player;
  lastCreateOptions = options ?? null;
  return player;
};
expoAudioStub.setAudioModeAsync = async (mode: Record<string, unknown>) => {
  lastAudioMode = mode;
};

/**
 * 각 테스트 전에 모듈 상태와 로컬 추적 변수를 초기화한다.
 */
function resetAll(os: "android" | "ios") {
  (Platform as unknown as Record<string, unknown>).OS = os;
  lastPlayer = null;
  lastCreateOptions = null;
  lastAudioMode = null;
  interruptionsModule.default = null;
  _resetAndroidFocusForTests();
  _resetAudioModeCacheForTests();
}

function emitStablePlaying(player: MockPlayer, playing: boolean): void {
  for (let index = 0; index < FOCUS_STABILITY_SAMPLE_COUNT; index += 1) {
    player._emit({ isLoaded: true, playing });
  }
}

// ── 테스트 ──────────────────────────────────────────────────────────────────

test("iOS 에서 initAndroidFocusCallbacks 는 no-op 이다", () => {
  resetAll("ios");
  let called = false;
  initAndroidFocusCallbacks(() => { called = true; }, () => {});
  assert.equal(called, false, "iOS 에서 콜백을 즉시 호출하지 않아야 한다");
});

test("iOS 에서 startAndroidFocusProbe 는 player 를 생성하지 않는다", async () => {
  resetAll("ios");
  initAndroidFocusCallbacks(() => {}, () => {});
  await startAndroidFocusProbe();
  assert.equal(lastPlayer, null, "iOS 에서 player 를 생성하면 안 된다");
  await stopAndroidFocusProbe(); // no-op
});

test("Android 에서 startAndroidFocusProbe 가 player 를 생성한다", async () => {
  resetAll("android");
  initAndroidFocusCallbacks(() => {}, () => {});
  await startAndroidFocusProbe();
  assert.ok(lastPlayer !== null, "player 가 생성돼야 한다");
  assert.equal(
    lastAudioMode?.["interruptionMode"],
    "mixWithOthers",
    "외부 음악과 동시에 재생할 수 있도록 오디오 포커스를 공유해야 한다",
  );
  assert.equal(
    lastAudioMode?.["shouldPlayInBackground"],
    true,
    "홈 화면에서도 프로브와 메트로놈 재생이 유지돼야 한다",
  );
  await stopAndroidFocusProbe();
});

test("expo-audio 프로브는 300ms 미만 인터럽트를 놓치지 않도록 촘촘한 폴링 간격을 사용한다", async () => {
  resetAll("android");
  initAndroidFocusCallbacks(() => {}, () => {});
  await startAndroidFocusProbe();
  assert.ok(lastCreateOptions !== null, "createAudioPlayer 가 options 와 함께 호출돼야 한다");
  assert.equal(
    lastCreateOptions!["updateInterval"],
    PROBE_PROGRESS_UPDATE_INTERVAL_MS,
    "options.updateInterval 은 PROBE_PROGRESS_UPDATE_INTERVAL_MS 상수를 사용해야 한다",
  );
  assert.ok(
    PROBE_PROGRESS_UPDATE_INTERVAL_MS < 300,
    "폴링 간격은 기존 300ms 보다 짧아야 짧은 인터럽트를 놓치지 않는다",
  );
  await stopAndroidFocusProbe();
});

test("startAndroidFocusProbe 는 멱등하다 (이미 실행 중이면 no-op)", async () => {
  resetAll("android");
  initAndroidFocusCallbacks(() => {}, () => {});
  await startAndroidFocusProbe();
  const firstPlayer = lastPlayer;
  lastPlayer = null; // 리셋해서 두 번째 createAudioPlayer 호출 여부 확인

  await startAndroidFocusProbe(); // 두 번째 호출 → no-op
  assert.equal(lastPlayer, null, "이미 실행 중이면 player 를 다시 생성하지 않아야 한다");

  lastPlayer = firstPlayer; // 정리용으로 복원
  await stopAndroidFocusProbe();
});

test("playing 이 예기치 않게 false 가 되면 onFocusLoss 가 호출된다", async () => {
  resetAll("android");
  let lossCount = 0;
  let gainCount = 0;
  initAndroidFocusCallbacks(() => lossCount++, () => gainCount++);
  await startAndroidFocusProbe();
  assert.ok(lastPlayer, "player 있어야 함");

  // 시스템이 오디오 포커스를 가져가 playing 이 false 로 전환.
  emitStablePlaying(lastPlayer!, false);
  assert.equal(lossCount, 1, "onFocusLoss 가 1회 호출돼야 한다");
  assert.equal(gainCount, 0);

  await stopAndroidFocusProbe();
});

test("playing 이 다시 true 가 되면 onFocusGain 이 호출된다", async () => {
  resetAll("android");
  let lossCount = 0;
  let gainCount = 0;
  initAndroidFocusCallbacks(() => lossCount++, () => gainCount++);
  await startAndroidFocusProbe();

  emitStablePlaying(lastPlayer!, false);
  assert.equal(lossCount, 1);

  emitStablePlaying(lastPlayer!, true);
  assert.equal(gainCount, 1, "onFocusGain 이 1회 호출돼야 한다");

  await stopAndroidFocusProbe();
});

test("onFocusLoss 는 중복 호출되지 않는다 (멱등)", async () => {
  resetAll("android");
  let lossCount = 0;
  initAndroidFocusCallbacks(() => lossCount++, () => {});
  await startAndroidFocusProbe();

  emitStablePlaying(lastPlayer!, false);
  lastPlayer!._emit({ isLoaded: true, playing: false }); // 재전송
  assert.equal(lossCount, 1, "첫 번째 손실 이벤트만 lossCount 를 증가시켜야 한다");

  await stopAndroidFocusProbe();
});

test("onFocusGain 은 중복 호출되지 않는다 (멱등)", async () => {
  resetAll("android");
  let gainCount = 0;
  initAndroidFocusCallbacks(() => {}, () => gainCount++);
  await startAndroidFocusProbe();

  emitStablePlaying(lastPlayer!, false);
  emitStablePlaying(lastPlayer!, true);
  lastPlayer!._emit({ isLoaded: true, playing: true }); // 중복
  assert.equal(gainCount, 1, "중복 gain 신호는 무시돼야 한다");

  await stopAndroidFocusProbe();
});

test("stopAndroidFocusProbe 후에는 포커스 이벤트가 콜백을 호출하지 않는다", async () => {
  resetAll("android");
  let lossCount = 0;
  initAndroidFocusCallbacks(() => lossCount++, () => {});
  await startAndroidFocusProbe();
  const playerRef = lastPlayer;

  await stopAndroidFocusProbe();

  // 정지 이후 playing 변화는 무시되어야 한다.
  if (playerRef) {
    playerRef._emit({ isLoaded: true, playing: false });
  }
  assert.equal(lossCount, 0, "프로브 정지 후 콜백이 호출되면 안 된다");
});

test("isLoaded: false 상태는 무시된다", async () => {
  resetAll("android");
  let lossCount = 0;
  initAndroidFocusCallbacks(() => lossCount++, () => {});
  await startAndroidFocusProbe();

  lastPlayer!._emit({ isLoaded: false, playing: false });
  assert.equal(lossCount, 0, "isLoaded: false 이면 상태 변화를 무시해야 한다");

  await stopAndroidFocusProbe();
});

test("onFocusLoss 호출 후 프로브가 살아있어 onFocusGain 을 감지할 수 있다 (auto-resume 핵심 불변식)", async () => {
  // 이 테스트가 지키는 불변식:
  // notifyInterruptionBegin 이 stopAndroidFocusProbe 를 호출하면 안 된다.
  // 프로브를 멈추면 OS 가 포커스를 돌려줘도 onFocusGain 이 호출되지 않아
  // 메트로놈 auto-resume 이 불가능해진다.
  resetAll("android");
  let lossCount = 0;
  let gainCount = 0;
  // onFocusLoss 콜백이 stopAndroidFocusProbe 를 호출하는 상황을 시뮬레이션한다
  // (잘못된 audio-session 구현에서 발생할 수 있는 케이스).
  // 올바른 구현에서는 stopAndroidFocusProbe 호출이 없으므로 probe 가 살아있다.
  initAndroidFocusCallbacks(
    () => { lossCount++; /* 여기서 stopAndroidFocusProbe() 를 호출하면 안 된다 */ },
    () => { gainCount++; },
  );
  await startAndroidFocusProbe();

  // 포커스 손실 → onFocusLoss 호출
  emitStablePlaying(lastPlayer!, false);
  assert.equal(lossCount, 1, "onFocusLoss 가 호출돼야 한다");

  // 프로브가 살아있어야 한다 (probe player 가 아직 있어야 함)
  assert.ok(lastPlayer, "포커스 손실 후에도 probe player 가 남아있어야 한다 (auto-resume 필수)");

  // OS 가 포커스를 돌려줌 → probe player 자동 재개 → onFocusGain 호출
  emitStablePlaying(lastPlayer!, true);
  assert.equal(gainCount, 1, "probe 가 살아있으므로 onFocusGain 이 호출돼야 한다");

  await stopAndroidFocusProbe();
});

test("포커스 손실/회복 사이클이 여러 번 반복돼도 정상 동작한다", async () => {
  resetAll("android");
  let lossCount = 0;
  let gainCount = 0;
  initAndroidFocusCallbacks(() => lossCount++, () => gainCount++);
  await startAndroidFocusProbe();

  for (let i = 0; i < 3; i++) {
    emitStablePlaying(lastPlayer!, false);
    emitStablePlaying(lastPlayer!, true);
  }
  assert.equal(lossCount, 3, "3 사이클 loss");
  assert.equal(gainCount, 3, "3 사이클 gain");

  await stopAndroidFocusProbe();
  // 테스트 종료 후 Platform.OS 복구 (다른 테스트에 영향 없도록).
  (Platform as unknown as Record<string, unknown>).OS = "ios";
});

test("짧은 false/true 상태 진동은 중단·복구 콜백을 발생시키지 않는다", async () => {
  resetAll("android");
  let lossCount = 0;
  let gainCount = 0;
  initAndroidFocusCallbacks(() => lossCount++, () => gainCount++);
  await startAndroidFocusProbe();

  for (let index = 0; index < 50; index += 1) {
    lastPlayer!._emit({ isLoaded: true, playing: false });
    lastPlayer!._emit({ isLoaded: true, playing: true });
  }

  assert.equal(lossCount, 0, "불안정한 false 샘플로 포커스 손실을 선언하면 안 된다");
  assert.equal(gainCount, 0, "손실이 확정되지 않았는데 복구를 선언하면 안 된다");

  await stopAndroidFocusProbe();
});

// ── 섹션 B: 전화·알람을 직접 알려 주는 네이티브 모듈이 있는 빌드 ─────────────

function installNativeInterruptions() {
  const listeners = new Set<(event: { type: string }) => void>();
  const calls: string[] = [];
  interruptionsModule.default = {
    start: () => { calls.push("start"); },
    stop: () => { calls.push("stop"); },
    addListener: (_event: string, listener: (event: { type: string }) => void) => {
      listeners.add(listener);
      return { remove: () => { listeners.delete(listener); } };
    },
  };
  return { emit: (type: string) => listeners.forEach((listener) => listener({ type })), calls, listeners };
}

test("전화가 오면 멈추고 끊으면 이어지며, 다른 음악과 섞이는 설정은 그대로다", async () => {
  resetAll("android");
  const native = installNativeInterruptions();
  const events: string[] = [];
  initAndroidFocusCallbacks(() => events.push("pause"), () => events.push("resume"));
  await startAndroidFocusProbe();

  native.emit("began");
  native.emit("ended");

  assert.deepEqual(events, ["pause", "resume"]);
  assert.equal(lastPlayer, null, "무음 플레이어를 함께 돌리지 않는다");
  assert.equal(lastAudioMode!.interruptionMode, "mixWithOthers");
  await stopAndroidFocusProbe();
});

test("메트로놈을 정지하면 감지도 멈추고, 다시 재생하면 다시 감지한다", async () => {
  resetAll("android");
  const native = installNativeInterruptions();
  let paused = 0;
  initAndroidFocusCallbacks(() => paused++, () => {});

  await startAndroidFocusProbe();
  await startAndroidFocusProbe();
  await stopAndroidFocusProbe();
  native.emit("began");
  assert.equal(paused, 0);
  assert.equal(native.listeners.size, 0);

  await startAndroidFocusProbe();
  native.emit("began");
  assert.equal(paused, 1);
  await stopAndroidFocusProbe();
  assert.deepEqual(native.calls, ["start", "stop", "start", "stop"]);
});

test("재생·정지를 반복해도 무음 프로브 플레이어가 남지 않는다", async () => {
  resetAll("android");
  const created: { player: MockPlayer; calls: string[] }[] = [];
  const patched = expoAudioStub.createAudioPlayer;
  expoAudioStub.createAudioPlayer = () => {
    const player = origCreateAudioPlayer(null) as MockPlayer & { pause(): void; release(): void };
    const calls: string[] = [];
    player.pause = () => { calls.push("pause"); };
    player.remove = () => { calls.push("remove"); };
    player.release = () => { calls.push("release"); };
    created.push({ player, calls });
    return player;
  };
  try {
    for (let i = 0; i < 5; i += 1) {
      await startAndroidFocusProbe();
      await stopAndroidFocusProbe();
    }
    assert.equal(created.length, 5);
    for (const { calls } of created) assert.deepEqual(calls, ["pause", "remove", "release"]);
  } finally {
    expoAudioStub.createAudioPlayer = patched;
  }
});

test("시작 준비 중에 정지하면 프로브를 만들지 않는다", async () => {
  resetAll("android");
  const starting = startAndroidFocusProbe();
  await stopAndroidFocusProbe();
  await starting;
  assert.equal(lastPlayer, null);
});
