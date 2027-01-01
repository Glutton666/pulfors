import { Platform } from "react-native";
import { logger } from "@/lib/logger";
import { applyAudioModeIfChanged, _resetAudioModeCacheForTests } from "@/lib/audio-mode-cache";
import {
  getAudioLifecycleSnapshot,
  markAudioInterrupted,
  markAudioRecovering,
  markAudioRecoveryFailed,
  markAudioRecoverySucceeded,
  markAudioStopped,
  _resetAudioLifecycleForTests,
} from "@/lib/audio-lifecycle";

/**
 * Caller ID 컨벤션 (충돌 방지용 레지스트리)
 *
 * 각 모달/기능은 고유한 callerId 문자열을 사용해야 한다. 같은 ID로 중복 acquire
 * 하면 Map이 덮어써져 release 카운팅이 어긋날 수 있다. 새 caller를 추가할 때
 * 아래 표에 기재할 것.
 *
 * - "noteRecorderModal"     : NoteRecorderModal 녹음
 * - "signalGenMicMobile"    : SignalGeneratorModal iOS 네이티브 마이크 분석
 * - "signalGenMicAndroid"   : SignalGeneratorModal Android WebView 마이크
 * - "settingsSampleRec"     : SettingsModal 사용자 샘플 녹음
 * - "drumKitRec"            : DrumKitModal 패드 녹음
 */
export type SessionMode = "playback" | "recording" | "mic";

export interface MetronomeBridge {
  isRunning: () => boolean;
  pause: () => boolean | void | Promise<boolean | void>;
  /** "skipped": what was paused is no longer there to continue, which is not a failure. */
  resume: () => ResumeResult | Promise<ResumeResult>;
}

type ResumeResult = boolean | void | "skipped";

/** Android 오디오 포커스 프로브의 start/stop 진입점. */
export interface AndroidFocusProbeController {
  // Promise 를 반환한다 — notifyUserMetronomeToggle 이 이를 호출자에게
  // 그대로 전달해, 메트로놈 엔진을 시작하기 전에 오디오 모드 적용(및 그에
  // 딸린 네이티브 setSpeakerphoneOn 라우팅 변경)이 완료되길 기다릴 수 있게
  // 한다. AudioTrack 생성 경합(2026-08-02 확인) 방지가 목적이다.
  start: () => Promise<void>;
  stop: () => void;
}

export interface SupplementalPlaybackInterruptionHandler {
  isRunning: () => boolean;
  pauseForInterruption: () => void;
  /** "skipped" when this player does not start again. */
  finishInterruption: (shouldResume: boolean) => void | "skipped";
}

const activeCallers: Map<string, SessionMode> = new Map();
let bridge: MetronomeBridge | null = null;
let pausedByUs = false;
// 사용자가 모달을 연 동안 메트로놈을 직접 토글했는지 추적. true이면 release
// 시점에 자동 resume을 건너뛰어 사용자의 의도(끄거나 켠 채 두기)를 존중한다.
let userToggledDuringSession = false;
// audio-session이 bridge.pause/resume를 호출하는 동안에는 그 호출 경로에서
// notifyUserMetronomeToggle이 들어와도 무시한다 (사용자 액션이 아니므로).
let suppressUserToggle = 0;
// Counts the user's own play/pause actions, so an automatic resume can tell
// that the user took over while it was still starting.
let userToggleCount = 0;

// 외부 OS 인터럽션 (전화/Siri/알람/다른 앱의 미디어 재생 등) 동안 메트로놈을
// 우리가 일시정지했는지 추적. 모달 caller 경로(`pausedByUs`)와 독립적으로
// 동작하므로, 인터럽션과 모달이 겹쳐도 양쪽이 모두 종료된 뒤에만 자동 재개한다.
let pausedByInterruption = false;
// The globally registered bridge can be idle while supplemental Score playback
// is active. Track bridge ownership separately so a Score-only interruption
// never starts the main metronome.
let metronomeWasInterrupted = false;
// 인터럽션 도중 사용자가 직접 메트로놈을 토글했는지. 인터럽션이 끝났을 때
// 사용자의 의도를 존중해 자동 재개를 건너뛰는 데 사용한다.
let userToggledDuringInterruption = false;

// Android: 오디오 포커스 프로브 컨트롤러.
// app/_layout.tsx 에서 initAndroidFocusCallbacks / startAndroidFocusProbe /
// stopAndroidFocusProbe 를 registerAndroidFocusProbeController 로 주입한다.
// 메트로놈이 실제로 재생될 때만 프로브를 실행해 오디오 포커스를 점유한다.
let androidProbe: AndroidFocusProbeController | null = null;
const supplementalPlaybackHandlers = new Set<SupplementalPlaybackInterruptionHandler>();
let supplementalPlaybackWasInterrupted = false;
let deferredSupplementalInterruptionEnd = false;
let backgroundPlayEnabled = true;

// 인터럽션(전화/Siri/알람 등)이 끝났을 때 메트로놈을 자동으로 재개할지 여부.
// 기본값 true (기존 동작 유지). false로 설정하면 notifyInterruptionEnd에서
// bridge.resume() 호출을 건너뛴다.
let autoResumeAfterInterruption = true;

function settleAutomaticResume(
  result: ResumeResult | Promise<ResumeResult>,
  reason: "session" | "interruption",
): void {
  const togglesAtStart = userToggleCount;
  Promise.resolve(result)
    .then((didStart) => {
      if (togglesAtStart !== userToggleCount) {
        // The user cancelled or restarted it: not a failure, and any playback
        // started since reports its own state.
        if (getAudioLifecycleSnapshot().phase === "recovering" && !bridge?.isRunning()) {
          markAudioStopped();
        }
      } else if (didStart === "skipped") {
        markAudioStopped();
      } else if (didStart === false) {
        markAudioRecoveryFailed(reason);
      } else {
        markAudioRecoverySucceeded();
      }
    })
    .catch(() => markAudioRecoveryFailed(reason));
}

/**
 * 인터럽션 후 자동 재개 여부를 설정한다.
 * app/index.tsx에서 사용자 설정 변경 시 호출한다.
 */
export function setAutoResumeAfterInterruption(value: boolean): void {
  autoResumeAfterInterruption = value;
}

/**
 * Android 오디오 포커스 프로브 컨트롤러를 주입한다.
 * null 을 전달하면 해제(앱 언마운트 시 사용).
 * 순환 임포트를 피하기 위해 의존성 주입 패턴을 사용한다.
 */
export function registerAndroidFocusProbeController(
  ctrl: AndroidFocusProbeController | null,
): void {
  androidProbe = ctrl;
}

export function registerMetronomeBridge(b: MetronomeBridge | null) {
  bridge = b;
}

export function registerSupplementalPlaybackInterruptionHandler(
  handler: SupplementalPlaybackInterruptionHandler,
): () => void {
  supplementalPlaybackHandlers.add(handler);
  return () => supplementalPlaybackHandlers.delete(handler);
}

function pauseSupplementalPlayback(): boolean {
  let pausedAny = false;
  for (const handler of supplementalPlaybackHandlers) {
    if (!handler.isRunning()) continue;
    handler.pauseForInterruption();
    pausedAny = true;
  }
  supplementalPlaybackWasInterrupted = pausedAny;
  return pausedAny;
}

/** Returns whether anything plays again. */
function finishSupplementalInterruption(shouldResume: boolean): boolean {
  if (!supplementalPlaybackWasInterrupted) return false;
  supplementalPlaybackWasInterrupted = false;
  let resumed = false;
  for (const handler of supplementalPlaybackHandlers) {
    if (handler.finishInterruption(shouldResume) !== "skipped") resumed = true;
  }
  return resumed && shouldResume;
}

function needsRecordingCategory(): boolean {
  for (const m of activeCallers.values()) {
    if (m === "recording" || m === "mic") return true;
  }
  return false;
}

async function applyMode(allowsRecording: boolean, isBaseline: boolean): Promise<void> {
  if (Platform.OS === "web") return;
  await applyAudioModeIfChanged({
    allowsRecording,
    playsInSilentMode: true,
    interruptionMode: "mixWithOthers",
    shouldPlayInBackground: isBaseline && backgroundPlayEnabled,
  });
}

export function setAudioSessionBackgroundPlay(enabled: boolean): void {
  backgroundPlayEnabled = enabled;
  if (activeCallers.size === 0) {
    void applyMode(false, true).catch((e) => {
      logger.warn("[audioSession] background play mode update failed:", e);
    });
  }
}

export function isBackgroundPlaybackEnabled(): boolean {
  return backgroundPlayEnabled;
}

export async function ensureBackgroundPlaybackAudioMode(): Promise<void> {
  if (!backgroundPlayEnabled) return;
  await applyMode(false, true);
}

export async function acquireAudioSession(callerId: string, mode: SessionMode): Promise<void> {
  // 새 세션이 시작될 때 (이전에 활성 caller가 없었다면) 사용자 토글 추적 리셋.
  if (activeCallers.size === 0) userToggledDuringSession = false;
  activeCallers.set(callerId, mode);
  // 녹음·마이크도 mixWithOthers + allowsRecording 세션으로 전환해 현재 메트로놈
  // 출력을 유지한다. 입력을 시작했다는 이유만으로 bridge.pause()를 호출하지 않는다.
  // 기기 스피커로 재생 중이면 녹음 파일에 메트로놈 소리가 들어갈 수 있으며,
  // 이는 중단 없는 모니터링을 선택한 결과다.
  await applyMode(needsRecordingCategory(), false);
}

export async function releaseAudioSession(callerId: string): Promise<void> {
  if (!activeCallers.has(callerId)) {
    // 이미 해제된 caller라도 baseline 복귀 보장.
    if (activeCallers.size === 0 && pausedByUs) {
      pausedByUs = false;
      try {
        if (metronomeWasInterrupted && bridge) {
          metronomeWasInterrupted = false;
          settleAutomaticResume(bridge.resume(), "session");
          androidProbe?.start();
        }
    } catch (e) {
      markAudioRecoveryFailed("session");
      logger.warn("[audioSession] resume failed:", e);
      }
    }
    return;
  }
  activeCallers.delete(callerId);
  const remaining = activeCallers.size;
  await applyMode(needsRecordingCategory(), remaining === 0);
  if (remaining === 0 && pausedByUs) {
    const wasUserToggled = userToggledDuringSession;
    const resumesMetronome = metronomeWasInterrupted;
    pausedByUs = false;
    metronomeWasInterrupted = false;
    userToggledDuringSession = false;
    // 모달 안에서 사용자가 직접 메트로놈을 토글했다면 (켰다가 다시 끔, 또는
    // 켠 채 둠) 그 의도를 존중하여 자동 resume을 건너뛴다. 사용자가 손대지
    // 않았고 우리가 멈춘 그대로일 때만 baseline으로 복귀한다.
    // 외부 인터럽션이 아직 진행 중이면(전화 통화 중에 모달을 닫는 경우 등)
    // 재개하지 않는다 — 인터럽션이 끝나는 시점에 notifyInterruptionEnd가
    // 일관되게 처리한다.
    try {
      if (
        resumesMetronome &&
        !wasUserToggled &&
        !pausedByInterruption &&
        bridge &&
        !bridge.isRunning()
      ) {
        markAudioRecovering("session");
        suppressUserToggle++;
        try {
          settleAutomaticResume(bridge.resume(), "session");
          androidProbe?.start();
        } finally {
          suppressUserToggle--;
        }
      }
      if (deferredSupplementalInterruptionEnd && !pausedByInterruption) {
        deferredSupplementalInterruptionEnd = false;
        if (!wasUserToggled && autoResumeAfterInterruption) {
          markAudioRecovering("interruption");
        }
        const resumed = finishSupplementalInterruption(!wasUserToggled && autoResumeAfterInterruption);
        if (!wasUserToggled && autoResumeAfterInterruption && !resumesMetronome) {
          if (resumed) markAudioRecoverySucceeded();
          else markAudioStopped();
        }
      }
    } catch (e) {
      logger.warn("[audioSession] metronome resume failed:", e);
    }
  }
}

/** 사용자가 직접 메트로놈을 토글했음을 알린다 (Play/Pause 버튼, 음성 명령 등). */
/**
 * 반환된 Promise 는 프로브를 "시작"하는 경우에만 의미가 있다 (오디오 모드
 * 적용까지 기다리고 싶은 호출자를 위함). 정지하는 경우/프로브가 없는 경우는
 * undefined 를 반환하며, 이때 await 은 즉시 완료되는 no-op 이다.
 */
export function notifyUserMetronomeToggle(): Promise<void> | undefined {
  if (suppressUserToggle > 0) return;
  userToggleCount += 1;
  if (activeCallers.size > 0) {
    userToggledDuringSession = true;
  }
  if (pausedByInterruption) {
    userToggledDuringInterruption = true;
  }
  // Android: 토글이 일어나기 직전에 bridge.isRunning() 으로 현재 상태를 읽어
  // 토글 후 상태를 추론해 프로브를 시작/정지한다.
  // isRunning() == true  → 토글 후 정지 → 프로브 정지
  // isRunning() == false → 토글 후 시작 → 프로브 시작
  if (bridge && Platform.OS === "android") {
    if (bridge.isRunning()) {
      androidProbe?.stop();
    } else {
      return androidProbe?.start();
    }
  }
  return undefined;
}

/**
 * OS 레벨 오디오 인터럽션이 시작됐을 때 호출. 전화 수신, Siri, 알람,
 * 다른 앱의 미디어 재생 시작 등으로 AVAudioSession이 우리 오디오를 강제
 * 정지시키는 시점이다. 메트로놈 엔진(JS 스케줄러)도 함께 멈춰서, 인터럽션이
 * 끝난 뒤 일관된 상태에서 재개할 수 있게 한다. 멱등하게 동작한다.
 */
export function notifyInterruptionBegin(): void {
  if (pausedByInterruption) return;
  try {
    const pausedSupplemental = pauseSupplementalPlayback();
    if (bridge?.isRunning()) {
      markAudioInterrupted("interruption");
      suppressUserToggle++;
      try {
        bridge.pause();
        // 주의: androidProbe?.stop() 을 호출하지 않는다.
        // 프로브는 OS 인터럽션 동안 살아있어야 포커스 회복(isPlaying: true)을
        // 감지하고 onFocusGain → notifyInterruptionEnd 를 호출할 수 있다.
      } finally {
        suppressUserToggle--;
      }
      pausedByInterruption = true;
      metronomeWasInterrupted = true;
      userToggledDuringInterruption = false;
      logger.info("[audioSession] interruption begin → metronome paused");
    } else if (activeCallers.size > 0) {
      // 메트로놈은 이미 모달 acquire로 멈춰있는 상태에서 인터럽션이 들어옴.
      // 모달이 release될 때 인터럽션이 끝났는지 확인할 수 있도록 플래그를
      // 세운다. (인터럽션 진행 중에 모달이 닫혀도 통화가 끝날 때까지 자동
      // 재개를 미루는 데 사용)
      pausedByInterruption = true;
      userToggledDuringInterruption = false;
      logger.info("[audioSession] interruption begin → already paused by modal, flagged");
    } else if (pausedSupplemental) {
      markAudioInterrupted("interruption");
      pausedByInterruption = true;
      userToggledDuringInterruption = false;
      logger.info("[audioSession] interruption begin → supplemental playback paused");
    } else {
      // 메트로놈이 꺼져 있고 모달도 없는 상태 → 추적할 게 없다.
      logger.info("[audioSession] interruption begin → metronome already off, no-op");
    }
  } catch (e) {
    logger.warn("[audioSession] interruption pause failed:", e);
  }
}

/**
 * OS 레벨 오디오 인터럽션이 종료됐을 때 호출. 우리가 begin에서 멈췄고,
 * 사용자가 인터럽션 도중 직접 토글하지 않았으며, 다른 모달 caller도 활성
 * 상태가 아닐 때만 자동 재개한다.
 */
export function notifyInterruptionEnd(): void {
  if (!pausedByInterruption) return;
  const wasUserToggled = userToggledDuringInterruption;
  pausedByInterruption = false;
  userToggledDuringInterruption = false;
  if (wasUserToggled) {
    metronomeWasInterrupted = false;
    finishSupplementalInterruption(false);
    markAudioStopped();
    logger.info("[audioSession] interruption end → user toggled during interruption, skipping auto-resume");
    return;
  }
  // 모달이 아직 열려 있으면 모달 release 시점이 재개를 담당하도록 owner를
  // 이전한다 (인터럽션 동안 모달이 새로 열린 경우에도 release에서 정상
  // 재개되도록 pausedByUs를 켠다).
  if (activeCallers.size > 0) {
    pausedByUs = metronomeWasInterrupted || supplementalPlaybackWasInterrupted;
    deferredSupplementalInterruptionEnd = supplementalPlaybackWasInterrupted;
    logger.info("[audioSession] interruption end → modal still open, ownership transferred to modal release");
    return;
  }
  if (!autoResumeAfterInterruption) {
    metronomeWasInterrupted = false;
    finishSupplementalInterruption(false);
    markAudioStopped();
    logger.info("[audioSession] interruption end → auto-resume disabled by user setting, skipping resume");
    return;
  }
  try {
    const resumesMetronome = metronomeWasInterrupted;
    metronomeWasInterrupted = false;
    const resumesSupplemental = supplementalPlaybackWasInterrupted;
    if (resumesSupplemental) markAudioRecovering("interruption");
    const resumedSupplemental = finishSupplementalInterruption(true);
    if (resumesMetronome && bridge && !bridge.isRunning()) {
      markAudioRecovering("interruption");
      suppressUserToggle++;
      try {
        settleAutomaticResume(bridge.resume(), "interruption");
        // 주의: androidProbe?.start() 를 호출하지 않는다.
        // 프로브는 이미 살아있다 — OS 가 Sound 를 자동 재개해 isPlaying: true
        // 이벤트를 발생시키고 그 이벤트가 이 함수를 호출했다.
      } finally {
        suppressUserToggle--;
      }
      logger.info("[audioSession] interruption end → metronome resumed");
    } else if (resumesMetronome && bridge) {
      logger.info("[audioSession] interruption end → metronome already running, no-op");
    } else if (resumesSupplemental) {
      if (resumedSupplemental) markAudioRecoverySucceeded();
      else markAudioStopped();
      logger.info("[audioSession] interruption end → supplemental playback resumed");
    }
  } catch (e) {
    markAudioRecoveryFailed("interruption");
    logger.warn("[audioSession] interruption resume failed:", e);
  }
}

/**
 * Earphones were unplugged or lost their connection. Stops as if the user had
 * pressed pause: the sound must not go on through the speaker, and it does not
 * come back by itself.
 */
export function notifyOutputLost(): void {
  if (pausedByInterruption) {
    userToggledDuringInterruption = true;
    return;
  }
  try {
    for (const handler of supplementalPlaybackHandlers) {
      if (!handler.isRunning()) continue;
      handler.pauseForInterruption();
      handler.finishInterruption(false);
    }
    if (bridge?.isRunning()) bridge.pause();
    logger.info("[audioSession] earphones lost → playback paused");
  } catch (e) {
    logger.warn("[audioSession] pause after losing earphones failed:", e);
  }
}

const playbackWatchOwners = new Set<string>();

/**
 * Keeps calls, alarms and lost earphones watched while `owner` plays. The
 * play button already starts the watch; this covers playback that starts
 * elsewhere, such as the note queue and the score.
 */
export function setPlaybackWatched(owner: string, playing: boolean): void {
  if (playing) {
    playbackWatchOwners.add(owner);
    if (!needsRecordingCategory()) void androidProbe?.start();
    return;
  }
  if (!playbackWatchOwners.delete(owner) || playbackWatchOwners.size > 0) return;
  // The watch must survive an interruption, or its end would go unnoticed.
  if (!pausedByInterruption) androidProbe?.stop();
}

/** 모달이 에러로 종료되어도 finally에서 안전하게 호출할 수 있는 헬퍼. */
export async function withAudioSession<T>(
  callerId: string,
  mode: SessionMode,
  fn: () => Promise<T>,
): Promise<T> {
  await acquireAudioSession(callerId, mode);
  try {
    return await fn();
  } finally {
    await releaseAudioSession(callerId);
  }
}

export function _resetAudioSessionForTests() {
  _resetAudioLifecycleForTests();
  activeCallers.clear();
  bridge = null;
  pausedByUs = false;
  userToggledDuringSession = false;
  suppressUserToggle = 0;
  pausedByInterruption = false;
  metronomeWasInterrupted = false;
  userToggledDuringInterruption = false;
  androidProbe = null;
  supplementalPlaybackHandlers.clear();
  playbackWatchOwners.clear();
  supplementalPlaybackWasInterrupted = false;
  deferredSupplementalInterruptionEnd = false;
  backgroundPlayEnabled = true;
  autoResumeAfterInterruption = true;
  _resetAudioModeCacheForTests();
}

export function _audioSessionDebugState() {
  return {
    activeCallers: Array.from(activeCallers.entries()),
    pausedByUs,
    pausedByInterruption,
    hasBridge: bridge !== null,
  };
}
