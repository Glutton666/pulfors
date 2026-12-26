/**
 * Pure ad visibility and responsive layout policy.
 *
 * Rules:
 * - Ads show only while the metronome (or the note queue) is playing & not Premium.
 * - App (iOS/Android): 1 top banner.
 * - Wide PC Web (width >= 1180 && height >= 600): 2 side banners (left & right rails).
 * - Narrow PC Web / Mobile Web: 1 top banner.
 * - Phone held sideways (landscape, height < 480): none. The controls already use
 *   the full height there, so a banner could only cover them.
 * - Suppressed on ALL platforms while stopped, and during audio recovery, video
 *   playback/seeking, camera session, audio preview, keyboard open, or blocking modal.
 * - Collapses to zero dimensions when suppressed, blocked, unconsented, or failed
 *   so no blank gap or touch-blocking box ever remains.
 */

export interface AdActivitySignals {
  hasPremium: boolean;
  isPlaying: boolean;
  noteIsPlaying: boolean;
  isAudioRecovering: boolean;
  hasActiveVideoSession: boolean;
  hasActiveCameraSession: boolean;
  isPreviewAudioActive: boolean;
  isKeyboardVisible: boolean;
  hasBlockingModal: boolean;
}

export type AdPlacementMode = "none" | "top" | "sides";

export interface AdLayoutDecision {
  mode: AdPlacementMode;
  topBannerHeight: number;
  sideRailWidth: number;
}

export const WIDE_WEB_AD_MIN_WIDTH = 1180;
export const WIDE_WEB_AD_MIN_HEIGHT = 600;
export const TOP_AD_MIN_LANDSCAPE_HEIGHT = 480;
export const TOP_AD_BANNER_HEIGHT = 52;
export const SIDE_AD_RAIL_WIDTH = 160;

/** Google AdMob official test banner unit IDs (safe defaults before production swap). */
export const ADMOB_TEST_BANNER_IDS = {
  ios: "ca-app-pub-3940256099942544/2934735716",
  android: "ca-app-pub-3940256099942544/6300978111",
} as const;

export function getAdMobBannerUnitId(platformOS: string): string | null {
  if (platformOS === "ios") {
    return process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS || ADMOB_TEST_BANNER_IDS.ios;
  }
  if (platformOS === "android") {
    return process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID || ADMOB_TEST_BANNER_IDS.android;
  }
  return null;
}

export function isAdSuppressed(signals: AdActivitySignals): boolean {
  return (
    signals.hasPremium ||
    !(signals.isPlaying || signals.noteIsPlaying) ||
    signals.isAudioRecovering ||
    signals.hasActiveVideoSession ||
    signals.hasActiveCameraSession ||
    signals.isPreviewAudioActive ||
    signals.isKeyboardVisible ||
    signals.hasBlockingModal
  );
}

export function computeAdLayout(params: {
  platformOS: string;
  width: number;
  height: number;
  suppressed: boolean;
  consentGranted: boolean;
  slotAvailable: boolean;
}): AdLayoutDecision {
  const { platformOS, width, height, suppressed, consentGranted, slotAvailable } = params;
  if (suppressed || !consentGranted || !slotAvailable) {
    return { mode: "none", topBannerHeight: 0, sideRailWidth: 0 };
  }
  if (width > height && height < TOP_AD_MIN_LANDSCAPE_HEIGHT) {
    return { mode: "none", topBannerHeight: 0, sideRailWidth: 0 };
  }
  if (platformOS === "web") {
    if (width >= WIDE_WEB_AD_MIN_WIDTH && height >= WIDE_WEB_AD_MIN_HEIGHT) {
      return { mode: "sides", topBannerHeight: 0, sideRailWidth: SIDE_AD_RAIL_WIDTH };
    }
    return { mode: "top", topBannerHeight: TOP_AD_BANNER_HEIGHT, sideRailWidth: 0 };
  }
  // iOS & Android app: single top banner
  return { mode: "top", topBannerHeight: TOP_AD_BANNER_HEIGHT, sideRailWidth: 0 };
}
