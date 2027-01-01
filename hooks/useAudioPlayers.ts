import { useEffect, useMemo, useRef, useCallback } from "react";
import type { AudioPlayer as ExpoAudioPlayer, AudioSource } from "expo-audio";
import { soundSets } from "@/lib/metronome-engine";
import type { SoundSet } from "@/lib/storage";
import type { AudioOutputOwner } from "@/lib/audio-output-owner";
import { loadPCM } from "@/lib/pcm-loader";
import { registerSpareAudioPools } from "@/lib/spare-audio-pools";
import { getDecodedPCM } from "@/lib/pcm-cache";

/**
 * 빌트인 사운드셋 플레이어 풀 크기 (역할당 인스턴스 수).
 *
 * A/B 2-인스턴스 임계점 분석:
 *   hit 간격(ms) = 60000 / (BPM × subdivisions)
 *   필요 인스턴스 ≈ ceil(sampleDuration / hitInterval) + 1
 *
 *   샘플 평균 재생 길이 ~120ms 기준:
 *     pool=2 → 안전 hit 간격 ≥ 120ms → BPM×sub ≤ 500 (예: 125 BPM × 4sub)
 *     pool=3 → 안전 hit 간격 ≥ 60ms  → BPM×sub ≤ 1000 (예: 250 BPM × 4sub)
 *     pool=4 → 안전 hit 간격 ≥ 40ms  → BPM×sub ≤ 1500 (예: 300 BPM × 5sub)
 *
 *   앱 최대 BPM 300 × 최대 서브디비전 4 = 1200 → pool=4로 전 영역을 커버합니다.
 *   (같은 role이 매 틱마다 호출되지 않으므로 1 마진은 충분히 보수적입니다.)
 */
export const BUILTIN_POOL_SIZE = 4;

export interface SoundSetPlayers {
  highA: ExpoAudioPlayer;
  highB: ExpoAudioPlayer;
  highC: ExpoAudioPlayer;
  highD: ExpoAudioPlayer;
  lowA: ExpoAudioPlayer;
  lowB: ExpoAudioPlayer;
  lowC: ExpoAudioPlayer;
  lowD: ExpoAudioPlayer;
  strongA: ExpoAudioPlayer;
  strongB: ExpoAudioPlayer;
  strongC: ExpoAudioPlayer;
  strongD: ExpoAudioPlayer;
}

export type BuiltinPlayers = Record<keyof typeof soundSets, SoundSetPlayers>;
export function pickSoundSetPlayer(p: SoundSetPlayers, role: "high" | "low" | "strong", index: number) {
  const suffix = (["A", "B", "C", "D"] as const)[index % BUILTIN_POOL_SIZE];
  return p[`${role}${suffix}`];
}

export interface AudioPlayersHook {
  allPlayers: BuiltinPlayers;
  allPlayersRef: React.MutableRefObject<BuiltinPlayers>;
  soundSetRef: React.MutableRefObject<SoundSet>;
  /** 0-based round-robin index for the "high" role (cycles 0→1→2→3→0…) */
  highToggle: React.MutableRefObject<number>;
  /** 0-based round-robin index for the "low" role */
  lowToggle: React.MutableRefObject<number>;
  /** 0-based round-robin index for the "strong" role */
  strongToggle: React.MutableRefObject<number>;
  /**
   * Sets volume on all currently-cached player pools AND stores it so that
   * pools created lazily afterward inherit the same volume.
   */
  setPoolsVolume: (v: number) => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// 헬퍼 함수 (모듈 레벨 — 훅 외부)
// ─────────────────────────────────────────────────────────────────────────────

type SoundSetDef = { high: AudioSource; low: AudioSource; strong: AudioSource };

// ─────────────────────────────────────────────────────────────────────────────
// 훅
// ─────────────────────────────────────────────────────────────────────────────

/** A pool the engine used this recently may belong to a layer or a block. */
const RECENT_USE_MS = 10_000;
/** The same when another screen needs the tracks: only what is sounding right now. */
const SOUNDING_MS = 2_000;

/**
 * 빌트인 사운드셋 플레이어 풀 — 지연(lazy) 생성 + 캐시 방식.
 *
 * 이전 구현은 11개 사운드셋 × 3 역할 × 4 풀 = 132개 AudioPlayer를 앱 시작 시
 * 한꺼번에 useAudioPlayer() 훅으로 생성했다. Android AudioFlinger의 트랙 슬롯이
 * 이미 대부분 소진되어 새 트랙 할당(createTrack_l)이 -12(ENOMEM)으로 실패하고
 * 무음이 발생했다.
 *
 * 새 구현:
 *   - 실제 접근이 일어나는 시점에 createAudioPlayer()로 해당 세트만 생성한다.
 *   - 생성한 플레이어는 cacheRef(Map)에 보관해 이후 재사용한다.
 *   - 사운드셋을 바꾸면 useEffect가 새 세트를 미리(warm-up) 만들어 두어
 *     첫 틱에서 지연이 없다.
 *   - 보통 사용자는 12개, 레이어/블록에서 세트를 3개 쓰면 36개만 생성된다.
 *   - 세트를 바꾸면 현재, 직전, 최근에 소리를 낸 세트만 남기고 해제한다.
 *     세트를 여러 개 눌러 보기만 해도 앱당 트랙 한도(40개)가 차기 때문이다.
 *   - 언마운트 시 모든 캐시된 플레이어를 해제한다.
 *
 * allPlayers / allPlayersRef는 Proxy로 구현돼 기존 allPlayersRef.current[key]
 * 접근 패턴과 완전히 호환된다 — 호출부 변경 불필요.
 *
 * Hook order is unconditional and stable so this is a safe extraction.
 */
export function useAudioPlayers(
  soundSet: SoundSet,
  playbackSoundSetRef: React.MutableRefObject<SoundSet>,
  owner: AudioOutputOwner,
): AudioPlayersHook {
  const playerOwner = owner;
  const playerOutput = owner.nativeAdapter;
  // soundset key → SoundSetPlayers 캐시
  const cacheRef = useRef<Map<string, SoundSetPlayers>>(new Map());
  const lastUsedRef = useRef<Map<string, number>>(new Map());
  const previousSetRef = useRef<string>(soundSet);
  // Tracks the last volume set via setPoolsVolume so newly created pools
  // inherit the correct volume rather than starting at the default (1.0).
  const currentVolumeRef = useRef(1);

  /**
   * 캐시에서 플레이어를 가져오거나 없으면 즉석 생성한다.
   * 동기 함수 — 엔진 틱 콜백 내에서도 안전하게 호출할 수 있다.
   * 새로 생성한 풀은 currentVolumeRef의 볼륨을 즉시 적용한다.
   */
  const getOrCreate = useCallback((key: string): SoundSetPlayers | undefined => {
    const hit = cacheRef.current.get(key);
    if (hit) return hit;
    const def = soundSets[key as keyof typeof soundSets] as SoundSetDef | undefined;
    if (!def) return undefined;
    const players = playerOutput.createPool(def) as SoundSetPlayers;
    playerOwner.manage(players, {
      stop: () => playerOutput.stopPool(players),
      release: () => playerOutput.disposePool(players),
    });
    // Apply current volume so the pool is ready at the right level on first use.
    const v = Math.max(0, Math.min(1, currentVolumeRef.current));
    for (const p of Object.values(players) as ExpoAudioPlayer[]) {
      try { p.volume = v; } catch {}
    }
    cacheRef.current.set(key, players);
    return players;

  }, [playerOutput, playerOwner]);

  /**
   * Sets volume on all currently-cached player pools AND stores the value so
   * that pools created lazily afterward inherit the same volume.
   * Called from useAudioPipeline whenever the reactive `volume` state changes.
   */
  const setPoolsVolume = useCallback((v: number) => {
    currentVolumeRef.current = v;
    const clamped = Math.max(0, Math.min(1, v));
    for (const set of cacheRef.current.values()) {
      try {
        set.highA.volume = clamped;
        set.highB.volume = clamped;
        set.highC.volume = clamped;
        set.highD.volume = clamped;
        set.lowA.volume = clamped;
        set.lowB.volume = clamped;
        set.lowC.volume = clamped;
        set.lowD.volume = clamped;
        set.strongA.volume = clamped;
        set.strongB.volume = clamped;
        set.strongC.volume = clamped;
        set.strongD.volume = clamped;
      } catch {}
    }

  }, []); // cacheRef and currentVolumeRef are refs — stable

  /**
   * allPlayers: Proxy를 통해 key 접근 시 지연 생성.
   * 기존 `allPlayersRef.current[soundSetKey].highA` 패턴과 완전 호환.
   */
  const allPlayers = useMemo<BuiltinPlayers>(
    () =>
      new Proxy({} as BuiltinPlayers, {
        get: (_t, prop: string) => {
          lastUsedRef.current.set(prop, Date.now());
          return getOrCreate(prop);
        },
        has: (_t, prop: string) => prop in soundSets,
      }),
    [getOrCreate],
  );

  // Proxy 자체는 교체되지 않으므로 ref를 별도로 갱신할 필요 없다.
  const allPlayersRef = useRef<BuiltinPlayers>(allPlayers);

  const highToggle   = useRef(0);
  const lowToggle    = useRef(0);
  const strongToggle = useRef(0);
  // useSettings can receive a sound-set change before React has rendered the
  // pipeline again. Sharing its ref lets the very next engine tick select the
  // requested pool instead of one beat of the previous instrument.
  const soundSetRef = playbackSoundSetRef;

  // Playback resources remain synchronously lazy for first-tick safety.
  useEffect(() => {
    playerOwner.activate();
    soundSetRef.current = soundSet;
    // Release first: the new pool may need the tracks the old ones hold.
    const now = Date.now();
    for (const [key, players] of cacheRef.current) {
      const recentlyUsed = now - (lastUsedRef.current.get(key) ?? -Infinity) < RECENT_USE_MS;
      // At start the first set is only the default that stood in for the saved one.
      const wasHeard = key === previousSetRef.current && lastUsedRef.current.has(key);
      if (key === soundSet || wasHeard || recentlyUsed) continue;
      cacheRef.current.delete(key);
      playerOwner.releaseManaged(players);
    }
    previousSetRef.current = soundSet;
    getOrCreate(soundSet);
  }, [soundSet, getOrCreate, playerOwner]);

  // A pool given back here is simply made again when it is next asked for.
  useEffect(() => registerSpareAudioPools(() => {
    const now = Date.now();
    for (const [key, players] of cacheRef.current) {
      if (key === soundSetRef.current || now - (lastUsedRef.current.get(key) ?? -Infinity) < SOUNDING_MS) continue;
      cacheRef.current.delete(key);
      playerOwner.releaseManaged(players);
    }
  }), [playerOwner, soundSetRef]);

  // PCM preparation is deliberately separate from pool creation and gain.
  useEffect(() => {
    const source = soundSets[soundSet as keyof typeof soundSets]?.strong;
    void (typeof source !== "number"
      ? Promise.resolve()
      : getDecodedPCM(
          `raw:asset:${String(source)}`,
          signal => loadPCM({ kind: "asset", source }, signal),
        ))
      .catch(() => undefined);
  }, [soundSet]);

  // 언마운트 시 모든 캐시된 플레이어 해제
  useEffect(() => {
    return () => {
      cacheRef.current.clear();
    };
  }, []);

  return { allPlayers, allPlayersRef, soundSetRef, highToggle, lowToggle, strongToggle, setPoolsVolume };
}
