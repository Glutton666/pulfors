import { Platform } from "react-native";
import {
  addMediaControlListener,
  isMediaCardSupported,
  setMediaControls,
  type MediaControl,
  type MediaControls,
} from "@/modules/sparse-metronome/src";
import { createT, type Language } from "@/lib/i18n";
import { logger } from "./logger";

/**
 * The Android system media card for the metronome: one card that says the BPM,
 * the mode, and whether it is playing. It is deliberately not updated per beat,
 * bar or note, which made an earlier version look restless.
 */
export interface MediaCardState {
  bpm: number;
  modeLabel: string;
  playing: boolean;
  language: Language;
}

let card: MediaCardState | null = null;
let published = "";
let keepsPlayingState = false;
let canAdjustBpm: (playing: boolean) => boolean = () => false;

export function isMediaCardAvailable(): boolean {
  return Platform.OS === "android" && isMediaCardSupported;
}

export function getMediaCard(): MediaCardState | null {
  return card;
}

/** The screen that owns the modes decides when the BPM buttons can work. */
export function setMediaCardBpmRule(rule: ((playing: boolean) => boolean) | null): void {
  canAdjustBpm = rule ?? (() => false);
}

function send(controls: MediaControls | null): void {
  const key = JSON.stringify(controls);
  if (key === published) return;
  published = key;
  void setMediaControls(controls).catch((error) => {
    published = "";
    logger.warn("[media-card] update failed:", error);
  });
}

export function updateMediaCard(next: MediaCardState): void {
  if (!isMediaCardAvailable()) return;
  card = keepsPlayingState ? { ...next, playing: true } : next;
  const t = createT(card.language);
  send({
    title: `${card.bpm} BPM`,
    subtitle: card.modeLabel,
    playing: card.playing,
    canAdjustBpm: canAdjustBpm(card.playing),
    playLabel: t("notification", "play"),
    pauseLabel: t("notification", "pause"),
    slowerLabel: t("notification", "slower"),
    fasterLabel: t("notification", "faster"),
  });
}

export function clearMediaCard(): void {
  card = null;
  if (isMediaCardAvailable()) send(null);
}

/**
 * A tempo change restarts the loop. The card keeps showing "playing" during
 * that short stop, so its button does not flash.
 */
export async function keepMediaCardPlaying(run: () => Promise<void>): Promise<void> {
  keepsPlayingState = true;
  try {
    await run();
  } finally {
    keepsPlayingState = false;
  }
}

export function addMediaCardListener(listener: (control: MediaControl) => void): { remove: () => void } {
  if (!isMediaCardAvailable()) return { remove: () => {} };
  return addMediaControlListener((control) => {
    // The native card already shows the pressed state, so what was last sent
    // from here no longer describes it.
    if (control === "PLAY" || control === "PAUSE") published = "";
    listener(control);
  }) ?? { remove: () => {} };
}
