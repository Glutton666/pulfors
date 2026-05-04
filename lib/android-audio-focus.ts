import { Platform } from "react-native";
import { Audio, InterruptionModeAndroid } from "expo-av";
import type { AVPlaybackStatus } from "expo-av";
import { logger } from "@/lib/logger";

/**
 * Android Audio Focus Monitor
 *
 * Android에서는 AppState 'inactive'가 거의 발생하지 않기 때문에, 전화 수신
 * 같은 포그라운드 인터럽션을 AppState만으로는 안정적으로 감지할 수 없다.
 * 본 모듈은 expo-av Sound를 "포커스 프로브"로 사용해 AudioManager의
 * AUDIOFOCUS_LOSS / AUDIOFOCUS_LOSS_TRANSIENT 이벤트를 JS 레벨에서 감지한다.
 *
 * 설계:
 * - volume=0 의 무음 루프 Sound를 expo-av로 생성한다.
 * - shouldDuckAndroid=false 로 설정해 포커스를 잃으면 덕킹이 아닌 일시정지가
 *   발생하도록 한다 (이래야 isPlaying 이 false 로 바뀌어 감지 가능).
 * - onPlaybackStatusUpdate 에서 isPlaying 이 예기치 않게 false 로 바뀌면
 *   onFocusLoss 를, 복귀하면 onFocusGain 을 호출한다.
 *
 * 프로브 생명주기:
 * - 메트로놈이 재생을 시작할 때만 프로브를 시작해 오디오 포커스를 점유한다.
 * - 메트로놈이 정지하면 프로브를 즉시 언로드해 다른 앱 오디오를 간섭하지 않는다.
 * - audio-session.ts 가 bridge.resume/pause 를 호출할 때 및 사용자 토글 시
 *   startAndroidFocusProbe / stopAndroidFocusProbe 를 각각 호출한다.
 *
 * 우선순위:
 * 1. expo-audio 가 나중에 인터럽션 콜백을 노출하면 그 API를 우선 사용
 *    (현재 expo-audio v1.x 에서는 미노출 → 가드 조건이 false 로 평가됨).
 * 2. 현재는 expo-av 폴백으로 동작한다.
 */

type FocusCallback = () => void;

interface ProbeState {
  sound: Audio.Sound;
  interrupted: boolean;
}

let probe: ProbeState | null = null;
let _onFocusLoss: FocusCallback | null = null;
let _onFocusGain: FocusCallback | null = null;

function handlePlaybackStatus(status: AVPlaybackStatus): void {
  if (!probe) return;
  if (!status.isLoaded) return;

  const isPlaying = status.isPlaying;

  if (!isPlaying && !probe.interrupted) {
    // 우리가 멈추지 않았는데 isPlaying 이 false → audio focus 손실
    probe.interrupted = true;
    logger.info("[androidFocus] audio focus lost → calling onFocusLoss");
    _onFocusLoss?.();
  } else if (isPlaying && probe.interrupted) {
    // 시스템이 focus 를 돌려줘 probe 가 자동 재개됨 → focus 회복
    probe.interrupted = false;
    logger.info("[androidFocus] audio focus regained → calling onFocusGain");
    _onFocusGain?.();
  }
}

/**
 * 인터럽션 콜백을 등록한다. 사운드 프로브는 시작하지 않는다.
 * 앱 마운트 시 한 번 호출한다.
 */
export function initAndroidFocusCallbacks(
  onFocusLoss: FocusCallback,
  onFocusGain: FocusCallback,
): void {
  if (Platform.OS !== "android") return;
  _onFocusLoss = onFocusLoss;
  _onFocusGain = onFocusGain;
}

/**
 * 오디오 포커스 프로브를 시작한다.
 * 메트로놈이 실제로 재생을 시작할 때만 호출해야 한다.
 * 이미 프로브가 실행 중이면 no-op 이다.
 */
export async function startAndroidFocusProbe(): Promise<void> {
  if (Platform.OS !== "android") return;
  if (probe) return; // 이미 실행 중

  // ── 우선순위 1: expo-audio 네이티브 인터럽션 콜백 (현재 미노출) ──────────
  // expo-audio 가 향후 addInterruptionListener 등을 노출하면 여기서 사용한다.
  // 현재(expo-audio ^1.1.x)는 해당 API 가 없으므로 조건이 false 로 평가된다.
  try {
    const expoAudioMod = await import("expo-audio");
    const audioModule = (expoAudioMod as Record<string, unknown>).AudioModule as
      | { addInterruptionListener?: (event: string, cb: (e: { type: string }) => void) => { remove: () => void } }
      | undefined;
    if (audioModule && typeof audioModule.addInterruptionListener === "function") {
      logger.info("[androidFocus] expo-audio native interruption API detected — will use it instead");
      // 네이티브 API 노출 시 프로브 없이 직접 콜백을 연결한다.
      audioModule.addInterruptionListener("interruption", (event) => {
        if (event.type === "began") {
          logger.info("[androidFocus] expo-audio: interruption began");
          _onFocusLoss?.();
        } else if (event.type === "ended") {
          logger.info("[androidFocus] expo-audio: interruption ended");
          _onFocusGain?.();
        }
      });
      return;
    }
  } catch (err) {
    logger.warn("[androidFocus] expo-audio import check failed:", err);
  }

  // ── 우선순위 2: expo-av Sound 프로브 ─────────────────────────────────────
  logger.info("[androidFocus] starting expo-av sound probe");
  try {
    // shouldDuckAndroid=false: 포커스를 잃으면 덕킹 대신 일시정지되어
    // isPlaying 이 false 로 전환 → JS 에서 감지 가능.
    await Audio.setAudioModeAsync({
      interruptionModeAndroid: InterruptionModeAndroid.DuckOthers,
      shouldDuckAndroid: false,
    });

    const { sound } = await Audio.Sound.createAsync(
      // 기존 에셋의 짧은 WAV 파일을 volume=0 루프로 사용 → 사용자에게 들리지 않음
      require("@/assets/sounds/click-low.wav"),
      {
        shouldPlay: true,
        isLooping: true,
        volume: 0,
        progressUpdateIntervalMillis: 300,
      },
      handlePlaybackStatus,
    );

    probe = { sound, interrupted: false };
    logger.info("[androidFocus] expo-av focus probe started");
  } catch (err) {
    logger.warn("[androidFocus] failed to start focus probe:", err);
    probe = null;
  }
}

/**
 * 오디오 포커스 프로브를 정지하고 리소스를 해제한다.
 * 메트로놈이 정지할 때 호출해야 한다.
 * 프로브가 없으면 no-op 이다.
 */
export async function stopAndroidFocusProbe(): Promise<void> {
  if (!probe) return;
  const p = probe;
  probe = null;
  try {
    await p.sound.unloadAsync();
    logger.info("[androidFocus] expo-av focus probe stopped");
  } catch (err) {
    logger.warn("[androidFocus] probe cleanup failed:", err);
  }
}

/** 테스트 전용: 모듈 수준 상태를 초기화한다. */
export function _resetAndroidFocusForTests(): void {
  probe = null;
  _onFocusLoss = null;
  _onFocusGain = null;
}
