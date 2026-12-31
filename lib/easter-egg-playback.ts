import { publishAudioOutput, type AudioOutputOwner, type AudioOutputResource } from "@/lib/audio-output-owner";
import type { AudioRenderResult } from "@/lib/audio-render-lifecycle";
import { ensureWebClickBuffers, getWebAudioContext } from "@/lib/audio-renderer";
import type { AudioToneSnapshot } from "@/lib/audio-tone-snapshot";
import { soundSets, type MetronomeEngine } from "@/lib/metronome-engine";

/** Loads the clicks on the web; true once they are ready. */
export async function prepareWebQuizClicks(soundSet: string): Promise<boolean> {
  try {
    const context = getWebAudioContext();
    const resume = async () => {
      if (context?.state === "suspended") await context.resume().catch(() => {});
    };
    await resume();
    const ready = await ensureWebClickBuffers((soundSets[soundSet as keyof typeof soundSets] || soundSets.classic) as any);
    await resume();
    return ready;
  } catch {
    return false;
  }
}

/**
 * Starts the BPM quiz. A phone plays one rendered loop, like ordinary playback.
 *
 * The per-tick path seeks a pooled player before every click, and those seeks
 * wait on the main thread, which is busy opening the quiz and the keyboard just
 * then. At quiz tempos the next chance is up to two seconds later. It stays for
 * the web and polygons, and as the fallback when the loop cannot be made or played.
 *
 * Returns false when the quiz was stopped before its sound began.
 */
export async function startEasterEggPlayback({
  engine, outputOwner, perTick, prepareRenderedPlayer, captureAudioToneSnapshot, setActiveAudioToneSnapshot, isWanted,
}: {
  engine: Pick<MetronomeEngine, "setPreRenderedAudio" | "start">;
  outputOwner: AudioOutputOwner;
  perTick: boolean;
  prepareRenderedPlayer: (plan: undefined, tone: AudioToneSnapshot, options: { clicksOnly: boolean }) => Promise<AudioRenderResult<AudioOutputResource>>;
  captureAudioToneSnapshot: () => AudioToneSnapshot;
  setActiveAudioToneSnapshot: (tone: AudioToneSnapshot) => void;
  isWanted: () => boolean;
}): Promise<boolean> {
  if (perTick) {
    engine.start();
    return true;
  }
  const tone = captureAudioToneSnapshot();
  setActiveAudioToneSnapshot(tone);
  // The quiz is one plain click. A voice would count "one" on every beat, a sound
  // recorded on beat one would play along, and a muted first bar would silence it.
  const result = await prepareRenderedPlayer(undefined, { ...tone, voiceCountLanguage: "off" }, { clicksOnly: true });
  if (result.status === "cancelled" || result.status === "superseded") return false;
  if (!isWanted()) {
    if (result.status === "completed") result.prepared.discard();
    return false;
  }
  if (result.status === "failed") {
    engine.setPreRenderedAudio(false);
    engine.start();
    return true;
  }

  let output: AudioOutputResource | null = null;
  const committed = result.prepared.commit((ready) => {
    if (publishAudioOutput(outputOwner, ready)) output = ready;
  });
  const loop = output as AudioOutputResource | null;
  if (!committed || !loop) return false;
  engine.setPreRenderedAudio(true);
  // play() runs before the promise is returned, so sound and beat start together.
  const accepted = loop.playAndConfirm?.("easterEgg.start") ?? Promise.resolve(false);
  engine.start();
  if (!(await accepted) && isWanted() && outputOwner.active() === loop) {
    outputOwner.publish(null);
    engine.setPreRenderedAudio(false);
  }
  return isWanted();
}
