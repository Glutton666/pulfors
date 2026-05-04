import { Platform } from "react-native";
import { Audio, InterruptionModeAndroid } from "expo-av";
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
 * 우선순위:
 * 1. expo-audio 가 나중에 인터럽션 콜백을 노출하면 그 API를 우선 사용
 *    (현재 expo-audio v1.x 에서는 미노출 → 가드 조건이 false 로 평가됨).
 * 2. 현재는 expo-av 폴백으로 동작한다.
 *
 * 멱등성: onFocusLoss / onFocusGain 은 audio-session 의
 * notifyInterruptionBegin / notifyInterruptionEnd 를 연결하는 것을 전제로
 * 하며, 두 함수 모두 멱등하게 구현돼 있어 중복 호출이 안전하다.
 */

type FocusCallback = () => void;

interface ProbeState {
  sound: Audio.Sound;
  probeIntentionallyPlaying: boolean;
  interrupted: boolean;
}

let probe: ProbeState | null = null;
let _onFocusLoss: FocusCallback | null = null;
let _onFocusGain: FocusCallback | null = null;

function handlePlaybackStatus(status: any): void {
  if (!probe) return;
  if (!status.isLoaded) return;

  const isPlaying: boolean = status.isPlaying;

  if (!isPlaying && probe.probeIntentionallyPlaying && !probe.interrupted) {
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
 * Android 전용 오디오 포커스 모니터를 시작한다.
 *
 * @returns 모니터를 정지하고 리소스를 해제하는 cleanup 함수.
 *          iOS/Web 에서는 즉시 no-op 함수를 반환한다.
 */
export async function startAndroidAudioFocusMonitor(
  onFocusLoss: FocusCallback,
  onFocusGain: FocusCallback,
): Promise<() => void> {
  if (Platform.OS !== "android") return () => {};

  // ── 우선순위 1: expo-audio 가 네이티브 인터럽션 콜백을 노출하는 경우 ──────
  // expo-audio 가 향후 addInterruptionListener 등을 노출하면 여기서 사용한다.
  // 현재(expo-audio ^1.1.x)는 해당 API 가 없으므로 조건이 false 로 평가된다.
  try {
    const expoAudio = await import("expo-audio");
    const audioModule = (expoAudio as any).AudioModule;
    if (audioModule && typeof audioModule.addInterruptionListener === "function") {
      logger.info("[androidFocus] using expo-audio native interruption callbacks");
      const beginSub = audioModule.addInterruptionListener("interruption", (event: any) => {
        if (event?.type === "began") {
          logger.info("[androidFocus] expo-audio interruption began");
          onFocusLoss();
        } else if (event?.type === "ended") {
          logger.info("[androidFocus] expo-audio interruption ended");
          onFocusGain();
        }
      });
      return () => {
        try { beginSub?.remove?.(); } catch (_) {}
      };
    }
  } catch (_) {
    // expo-audio 미설치 또는 API 미노출 → expo-av 폴백으로 진행
  }

  // ── 우선순위 2: expo-av Sound 프로브 (현재 폴백) ──────────────────────────
  logger.info("[androidFocus] starting expo-av sound probe for audio focus detection");

  _onFocusLoss = onFocusLoss;
  _onFocusGain = onFocusGain;

  try {
    // shouldDuckAndroid=false: 포커스를 잃으면 덕킹 대신 일시정지되어
    // isPlaying 이 false 로 전환 → JS 에서 감지 가능.
    // DuckOthers: 우리 앱이 포커스를 요청할 때 다른 앱 오디오를 덕킹함.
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

    probe = {
      sound,
      probeIntentionallyPlaying: true,
      interrupted: false,
    };

    logger.info("[androidFocus] expo-av focus probe started");
  } catch (e) {
    logger.warn("[androidFocus] failed to start focus probe:", e);
    probe = null;
  }

  return async () => {
    logger.info("[androidFocus] stopping expo-av focus probe");
    _onFocusLoss = null;
    _onFocusGain = null;
    if (probe) {
      probe.probeIntentionallyPlaying = false;
      try {
        await probe.sound.unloadAsync();
      } catch (e) {
        logger.warn("[androidFocus] probe cleanup failed:", e);
      }
      probe = null;
    }
  };
}
