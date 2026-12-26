import { loadPCM } from "./pcm-loader";
import { getClickPCM, getDecodedPCM } from "./pcm-cache";
import { emphasizeCountPCM, voiceCountEvent, type VoiceCountLanguage, type VoiceCountSlot, type VoiceCountSpeaker } from "./voice-count";
import type { ClickPCMs } from "./audio-renderer";
import { levelVoiceCountPCM, raiseVoiceCountPitch } from "./voice-count-pitch";

// Static requires are intentional: Metro must include every offline speaker.
import { NoteTtsSession, OFFLINE_KOREAN_COUNT_WORDS } from "./note-tts";
import { noteTtsNative } from "@/lib/note-tts-runtime";
import { prepareNoteTtsFile } from "./note-tts-file";
import { logger } from "./logger";
const catalog = {
  en: {
    male: [
      require("@/assets/sounds/count/en-male-0.wav"), require("@/assets/sounds/count/en-male-1.wav"),
      require("@/assets/sounds/count/en-male-2.wav"), require("@/assets/sounds/count/en-male-3.wav"),
      require("@/assets/sounds/count/en-male-4.wav"), require("@/assets/sounds/count/en-male-5.wav"),
      require("@/assets/sounds/count/en-male-6.wav"), require("@/assets/sounds/count/en-male-7.wav"),
      require("@/assets/sounds/count/en-male-8.wav"), require("@/assets/sounds/count/en-male-9.wav"),
      require("@/assets/sounds/count/en-male-10.wav"), require("@/assets/sounds/count/en-male-11.wav"),
      require("@/assets/sounds/count/en-male-12.wav"), require("@/assets/sounds/count/en-male-13.wav"),
      require("@/assets/sounds/count/en-male-14.wav"), require("@/assets/sounds/count/en-male-15.wav"),
      require("@/assets/sounds/count/en-male-16.wav"),
    ],
    female: [
      require("@/assets/sounds/count/en-female-0.wav"), require("@/assets/sounds/count/en-female-1.wav"),
      require("@/assets/sounds/count/en-female-2.wav"), require("@/assets/sounds/count/en-female-3.wav"),
      require("@/assets/sounds/count/en-female-4.wav"), require("@/assets/sounds/count/en-female-5.wav"),
      require("@/assets/sounds/count/en-female-6.wav"), require("@/assets/sounds/count/en-female-7.wav"),
      require("@/assets/sounds/count/en-female-8.wav"), require("@/assets/sounds/count/en-female-9.wav"),
      require("@/assets/sounds/count/en-female-10.wav"), require("@/assets/sounds/count/en-female-11.wav"),
      require("@/assets/sounds/count/en-female-12.wav"), require("@/assets/sounds/count/en-female-13.wav"),
      require("@/assets/sounds/count/en-female-14.wav"), require("@/assets/sounds/count/en-female-15.wav"),
      require("@/assets/sounds/count/en-female-16.wav"),
    ],
  },
};

let koreanTtsQueue = Promise.resolve();

type PreparedKoreanCount = { voiceId: string; pcmByNumber: Map<number, Float32Array> };

type VoiceCountUnavailableListener = (language: VoiceCountLanguage) => void;
const unavailableListeners = new Set<VoiceCountUnavailableListener>();
/** Tells the UI that playback started without the spoken count. */
export function onVoiceCountUnavailable(listener: VoiceCountUnavailableListener): () => void {
  unavailableListeners.add(listener);
  return () => { unavailableListeners.delete(listener); };
}

/** Longest wait for speech before a start goes ahead with plain clicks. */
const VOICE_COUNT_WAIT_MS = 5000;

/**
 * Count clips for one render. A missing or slow voice must never keep the
 * metronome from playing, so it then answers "off" and the clicks sound.
 */
export async function prepareVoiceCount(
  schedule: readonly VoiceCountSlot[], language: VoiceCountLanguage = "off", signal?: AbortSignal,
  speaker: VoiceCountSpeaker = "female",
): Promise<{ voiceCountPCMs: Map<number, ClickPCMs>; voiceCountLanguage: VoiceCountLanguage }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pcms = prepareVoiceCountPCMs(schedule, language, signal, speaker);
    const voiceCountPCMs = language === "off" ? await pcms : await Promise.race([
      pcms,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Voice count took too long to prepare.")), VOICE_COUNT_WAIT_MS);
      }),
    ]);
    return { voiceCountPCMs, voiceCountLanguage: language };
  } catch (error) {
    if (signal?.aborted || (error as Error)?.message === "RENDER_ABORTED") throw error;
    logger.warn("[voiceCount] playing without the count:", error);
    unavailableListeners.forEach(listener => listener(language));
    return { voiceCountPCMs: new Map(), voiceCountLanguage: "off" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Per-render immutable inputs; canonical decoding cache owns reuse/cancellation. */
export async function prepareVoiceCountPCMs(
  schedule: readonly VoiceCountSlot[], language: VoiceCountLanguage = "off", signal?: AbortSignal,
  speaker: VoiceCountSpeaker = "female",
): Promise<Map<number, ClickPCMs>> {
  if (language === "off") return new Map();
  const clips = new Set(schedule.map(tick => voiceCountEvent(tick, language)?.clip).filter(n => n !== undefined));
  if (!clips.size) return new Map();
  const koreanPCMs = language === "ko"
    ? await prepareOfflineKoreanCount([...clips] as number[], speaker, signal)
    : undefined;
  const prepared = await Promise.all([...clips].map(async number => {
    let pcm: Float32Array | undefined;
    if (language === "ko") {
      pcm = koreanPCMs?.pcmByNumber.get(number!);
    } else {
      const asset = catalog.en[speaker][number!];
      if (asset !== undefined) {
        pcm = await getDecodedPCM(
          `voice:en:${speaker}:${number}`,
          s => loadPCM({ kind: "asset", source: asset }, s),
          signal,
        );
      }
    }
    if (!pcm) throw new Error(`Missing ${language} voice count ${number}`);
    const rolesCacheKey = language === "ko"
      ? `voice:roles:ko:${koreanPCMs!.voiceId}:${number}`
      : `voice:roles:en:${speaker}:${number}`;
    const roles = await getClickPCM(rolesCacheKey, async () => {
      const leveled = levelVoiceCountPCM(pcm!, language, speaker, number!);
      return {
        strong: raiseVoiceCountPitch(emphasizeCountPCM(leveled, "strong")),
        high: emphasizeCountPCM(leveled, "high"),
        low: emphasizeCountPCM(leveled, "low"),
      };
    }, signal);
    return [number!, roles] as const;
  }));
  return new Map(prepared);
}

async function synthesizeKoreanCountPCM(
  word: string,
  voiceId: string,
  signal: AbortSignal,
): Promise<Float32Array> {
  const session = new NoteTtsSession(noteTtsNative!, prepareNoteTtsFile);
  let abortHandler: (() => void) | undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    abortHandler = () => {
      void session.reset().catch(() => {});
      reject(new Error("RENDER_ABORTED"));
    };
    signal.addEventListener("abort", abortHandler, { once: true });
  });
  try {
    const result = await Promise.race([session.generate(word, voiceId), abortPromise]);
    if (!result || signal.aborted) throw new Error("RENDER_ABORTED");
    const decoded = await loadPCM(result.uri, signal);
    if (!decoded) throw new Error("Korean voice produced invalid PCM.");
    return decoded;
  } finally {
    if (abortHandler) signal.removeEventListener("abort", abortHandler);
    await session.reset();
  }
}

async function prepareOfflineKoreanCount(
  numbers: readonly number[],
  speaker: VoiceCountSpeaker,
  signal?: AbortSignal,
): Promise<PreparedKoreanCount> {
  if (!noteTtsNative) {
    throw new Error("Offline Korean voice count is unavailable on this platform.");
  }
  if (signal?.aborted) throw new Error("RENDER_ABORTED");
  const voices = await noteTtsNative.getOfflineKoreanCountVoices();
  // Android engines rarely say whether a voice is male or female. Prefer the
  // chosen gender, then an unlabelled voice, then whatever Korean voice exists.
  const korean = voices.filter(candidate => candidate.language.toLowerCase().startsWith("ko"));
  const voice = korean.find(candidate => candidate.gender === speaker)
    ?? korean.find(candidate => candidate.gender === "unknown")
    ?? korean[0];
  if (!voice) {
    throw new Error("No installed offline Korean voice. Install a Korean TTS voice in device settings.");
  }

  const pcmByNumber = new Map<number, Float32Array>();
  // Both platform engines write one utterance at a time. Pre-render before
  // playback so the normal metronome PCM renderer owns every count onset.
  for (const number of numbers) {
    if (signal?.aborted) throw new Error("RENDER_ABORTED");
    const word = OFFLINE_KOREAN_COUNT_WORDS[number];
    if (!word) throw new Error(`Unsupported Korean count slot: ${number}`);
    const key = `voice:ko:native:${voice.id}:${number}`;
    const pcm = await getDecodedPCM(
      key,
      loadSignal => withKoreanTtsLock(loadSignal, () => synthesizeKoreanCountPCM(word, voice.id, loadSignal)),
      signal,
    );
    pcmByNumber.set(number, pcm);
  }
  return { voiceId: voice.id, pcmByNumber };
}

async function withKoreanTtsLock<T>(signal: AbortSignal, task: () => Promise<T>): Promise<T> {
  const previous = koreanTtsQueue;
  let release!: () => void;
  koreanTtsQueue = new Promise<void>(resolve => { release = resolve; });
  await previous;
  try {
    if (signal.aborted) throw new Error("RENDER_ABORTED");
    return await task();
  } finally {
    release();
  }
}
