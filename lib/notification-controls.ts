import { AppRegistry, Platform } from "react-native";
import { setNotificationTimersEnabled } from "@/modules/sparse-metronome/src";
import Constants from "expo-constants";
import { createT, type Language } from "@/lib/i18n";
import { logger } from "./logger";
import { clearMediaCard, isMediaCardAvailable, updateMediaCard } from "./media-card";
import {
  holdForegroundForPausedNotification,
  releasePausedNotificationHold,
} from "./android-foreground-service";
import {
  arePlaybackNotificationsEnabled,
  getPlaybackNotificationsRevision,
  setPlaybackNotificationsEnabled as setPlaybackNotificationsPreference,
} from "./notification-preferences";

const CATEGORY_ID = "metronome_controls";
const NOTIFICATION_ID = "metronome_playback";
// Android never lowers the importance of an existing channel, so the quiet
// channel needs its own id; "metronome" was the earlier pop-up channel.
const CHANNEL_ID = "metronome_controls";

if (Platform.OS === "android") {
  // Stays pending on purpose: the native side ends the task.
  AppRegistry?.registerHeadlessTask?.("PulforsNotificationTimers", () => () => new Promise<void>(() => {}));
}

async function keepTimersRunning(enabled: boolean): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    await setNotificationTimersEnabled?.(enabled);
  } catch (e) {
    logger.warn("Notification timer hold error:", e);
  }
}

/** Android reads the channel from the trigger; without it a pop-up fallback channel is used. */
function buildTrigger() {
  return Platform.OS === "android" ? { channelId: CHANNEL_ID } : null;
}

let isSetup = false;
let sparsePlaybackActive = false;
let sparsePlaybackStopper: (() => void) | null = null;
let pausedNotificationRequestGeneration = 0;
// The newest play/pause request wins. Without this, a paused notification that
// waited for its hold could land on top of the playback started meanwhile.
let displayGeneration = 0;
let shownButton: "play" | "pause" | null = null;

/** True while the visible notification offers Play, not Pause. */
export function isPlayButtonShown(): boolean {
  return shownButton === "play";
}

/** Sparse Beat/Bar output has its own foreground service, so drop the paused hold on entry. */
export function setSparseNotificationMode(enabled: boolean): void {
  if (enabled) releasePausedNotificationHold();
}

/** Lightweight shared ownership state for audio-pipeline handoffs. */
export function setSparsePlaybackActive(active: boolean): void {
  sparsePlaybackActive = active;
}

export function isSparsePlaybackActive(): boolean {
  return sparsePlaybackActive;
}

export function registerSparsePlaybackStopper(stop: (() => void) | null): void {
  sparsePlaybackStopper = stop;
}

/** Lets the shared audio pipeline relinquish sparse native ownership. */
export function stopActiveSparsePlayback(): void {
  sparsePlaybackStopper?.();
}
let Notifications: typeof import("expo-notifications") | null = null;

// Expo SDK 54에서 appOwnership이 deprecated — executionEnvironment도 함께 확인
const isExpoGo =
  Constants.appOwnership === "expo" ||
  (Constants as any).executionEnvironment === "storeClient";

async function getNotifications() {
  if (Notifications) return Notifications;
  if (Platform.OS === "web") return null;
  if (isExpoGo) return null;
  try {
    Notifications = await import("expo-notifications");
    return Notifications;
  } catch {
    // Jest's CommonJS runtime cannot execute dynamic import callbacks without
    // experimental VM modules. Native bundlers support the import above; this
    // fallback keeps the same optional-module behavior testable in Jest.
    try {
      Notifications = require("expo-notifications") as typeof import("expo-notifications");
      return Notifications;
    } catch {
      return null;
    }
  }
}

async function initHandler() {
  const N = await getNotifications();
  if (!N) return;
  try {
    N.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: false,
        shouldShowList: true,
      }),
    });
  } catch {}
}

initHandler();

export function buildNotificationActions(isPlaying: boolean, lang: Language = "ko") {
  const t = createT(lang);
  const actions = [
    {
      identifier: "BPM_DOWN",
      buttonTitle: "− BPM",
      // BPM adjustments are intentionally handled while the app stays
      // backgrounded. The response listener still receives live and cold-start
      // actions even when the platform does not foreground the UI.
      options: { opensAppToForeground: false },
    },
    {
      identifier: "TOGGLE_PLAY",
      buttonTitle: isPlaying
        ? `⏸ ${t("notification", "pause")}`
        : `▶ ${t("notification", "play")}`,
      // 재생 중과 정지 알림 유지 중 모두 일반 포그라운드 서비스가 살아 있으므로
      // 앱 화면을 열지 않고 알림 안에서 처리한다.
      options: { opensAppToForeground: false },
    },
    {
      identifier: "BPM_UP",
      buttonTitle: "+ BPM",
      options: { opensAppToForeground: false },
    },
  ];
  // BPM is locked during playback, so do not offer buttons that do nothing.
  return isPlaying ? actions.filter((action) => action.identifier === "TOGGLE_PLAY") : actions;
}

function buildContent(
  bpm: number,
  _mode: string,
  isPlaying: boolean,
  lang: Language = "ko"
) {
  const t = createT(lang);
  return {
    title: `${isPlaying ? "▶" : "⏸"} ${bpm} BPM`,
    body: `${_mode} · ${isPlaying ? t("notification", "playing") : t("notification", "paused")}`,
    categoryIdentifier: CATEGORY_ID,
    sticky: true,
    autoDismiss: false,
    ...(Platform.OS === "android" ? { priority: "low" as const } : {}),
  };
}

export async function setupNotificationControls(lang: Language = "ko") {
  if (isSetup) return;
  if (Platform.OS === "web") return;
  if (isExpoGo) return;

  const N = await getNotifications();
  if (!N) return;

  try {
    const { status } = await N.requestPermissionsAsync();
    if (status !== "granted") return;

    const t = createT(lang);
    if (Platform.OS === "android") {
      // LOW keeps the status-bar icon and buttons without popping up on each update.
      try { await N.deleteNotificationChannelAsync("metronome"); } catch {}
      await N.setNotificationChannelAsync(CHANNEL_ID, {
        name: t("notification", "channelName"),
        importance: N.AndroidImportance.LOW,
        sound: undefined,
        vibrationPattern: [],
        enableVibrate: false,
        lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
        showBadge: false,
      });
    }

    await N.setNotificationCategoryAsync(CATEGORY_ID, buildNotificationActions(false, lang));

    isSetup = true;
  } catch (e) {
    logger.warn("Notification setup error:", e);
  }
}

export async function showPlayingNotification(
  bpm: number,
  mode: string,
  lang: Language = "ko"
) {
  if (!arePlaybackNotificationsEnabled()) return;
  const preferenceRevision = getPlaybackNotificationsRevision();
  if (Platform.OS === "web") return;
  if (isExpoGo) return;
  const generation = ++displayGeneration;
  if (isMediaCardAvailable()) {
    // The card belongs to the playback service itself: no second notification.
    releasePausedNotificationHold();
    updateMediaCard({ bpm, modeLabel: mode, playing: true, language: lang });
    await keepTimersRunning(true);
    return;
  }
  if (!isSetup) {
    await setupNotificationControls(lang);
    if (!isSetup) return;
  }

  if (generation !== displayGeneration) return;

  // Detailed notification state is optional. The actual playback lifecycle
  // owns the mandatory general foreground-service notification independently.
  releasePausedNotificationHold();

  const N = await getNotifications();
  if (!N || generation !== displayGeneration) return;

  try {
    await N.setNotificationCategoryAsync(
      CATEGORY_ID,
      buildNotificationActions(true, lang)
    );
    if (
      generation !== displayGeneration ||
      !arePlaybackNotificationsEnabled() ||
      getPlaybackNotificationsRevision() !== preferenceRevision
    ) return;

    await keepTimersRunning(true);
    if (generation !== displayGeneration) return;
    shownButton = "pause";
    await N.scheduleNotificationAsync({
      identifier: NOTIFICATION_ID,
      content: buildContent(bpm, mode, true, lang),
      trigger: buildTrigger(),
    });
  } catch (e) {
    logger.warn("Show notification error:", e);
  }
}

export async function updateNotificationBpm(
  bpm: number,
  mode: string,
  isPlaying: boolean = true,
  lang: Language = "ko"
) {
  if (!arePlaybackNotificationsEnabled() || Platform.OS === "web" || !isSetup) return;
  const preferenceRevision = getPlaybackNotificationsRevision();
  if (isExpoGo) return;

  const N = await getNotifications();
  if (!N) return;
  if (
    !arePlaybackNotificationsEnabled() ||
    getPlaybackNotificationsRevision() !== preferenceRevision
  ) return;

  try {
    await N.scheduleNotificationAsync({
      identifier: NOTIFICATION_ID,
      content: buildContent(bpm, mode, isPlaying, lang),
      trigger: buildTrigger(),
    });
  } catch (e) {
    logger.warn("Update notification BPM error:", e);
  }
}

export async function showPausedNotification(
  bpm: number,
  mode: string,
  lang: Language = "ko",
  withSilentPlayer = true,
) {
  if (!arePlaybackNotificationsEnabled()) {
    await dismissNotification();
    return;
  }
  // Count the request even before setup: a playing notification may still be
  // waiting for the permission prompt.
  const generation = ++displayGeneration;
  if (isMediaCardAvailable()) {
    // Same turn as the stop: the hold takes over the running service.
    const cardHold = holdForegroundForPausedNotification(withSilentPlayer);
    updateMediaCard({ bpm, modeLabel: mode, playing: false, language: lang });
    try {
      await cardHold;
    } catch (e) {
      logger.warn("Paused notification hold error:", e);
    }
    if (generation === displayGeneration) await keepTimersRunning(true);
    return;
  }
  if (Platform.OS === "web" || !isSetup) return;
  if (isExpoGo) return;
  const preferenceRevision = getPlaybackNotificationsRevision();
  const requestGeneration = ++pausedNotificationRequestGeneration;
  // Without this hold Android may freeze the app and ignore the Play button.
  // Ask before any await, while the service of the playback that just stopped
  // is still up: Android 12+ does not let the background start a new one.
  const hold = holdForegroundForPausedNotification(withSilentPlayer).catch((e) => {
    logger.warn("Paused notification hold error:", e);
  });

  const N = await getNotifications();
  if (!N) return;
  if (
    !arePlaybackNotificationsEnabled() ||
    getPlaybackNotificationsRevision() !== preferenceRevision
  ) {
    if (requestGeneration === pausedNotificationRequestGeneration) releasePausedNotificationHold();
    return;
  }

  try {
    await hold;
    if (generation !== displayGeneration) return;
    if (
      !arePlaybackNotificationsEnabled() ||
      getPlaybackNotificationsRevision() !== preferenceRevision
    ) {
      if (requestGeneration === pausedNotificationRequestGeneration) releasePausedNotificationHold();
      return;
    }
    await N.setNotificationCategoryAsync(
      CATEGORY_ID,
      buildNotificationActions(false, lang)
    );
    if (generation !== displayGeneration) return;
    if (
      !arePlaybackNotificationsEnabled() ||
      getPlaybackNotificationsRevision() !== preferenceRevision
    ) {
      if (requestGeneration === pausedNotificationRequestGeneration) releasePausedNotificationHold();
      return;
    }

    await keepTimersRunning(true);
    if (generation !== displayGeneration) return;
    shownButton = "play";
    await N.scheduleNotificationAsync({
      identifier: NOTIFICATION_ID,
      content: buildContent(bpm, mode, false, lang),
      trigger: buildTrigger(),
    });
  } catch (e) {
    if (requestGeneration === pausedNotificationRequestGeneration) releasePausedNotificationHold();
    logger.warn("Show paused notification error:", e);
  }
}

export async function dismissNotification() {
  if (Platform.OS === "web") return;
  if (isExpoGo) return;
  displayGeneration += 1;
  shownButton = null;
  clearMediaCard();
  releasePausedNotificationHold();
  await keepTimersRunning(false);

  const N = await getNotifications();
  if (!N) return;

  try {
    await N.dismissNotificationAsync(NOTIFICATION_ID);
  } catch (e) {
    logger.warn("Dismiss notification error:", e);
  }
}

export function setPlaybackNotificationsEnabled(enabled: boolean): void {
  setPlaybackNotificationsPreference(enabled);
  if (!enabled) void dismissNotification();
}

export function addNotificationActionListener(
  callback: (actionId: string) => void
) {
  if (Platform.OS === "web") {
    return { remove: () => {} };
  }
  if (isExpoGo) {
    return { remove: () => {} };
  }

  let sub: { remove: () => void } | null = null;
  let removed = false;

  let handledLive = false;

  // 앱이 종료 상태에서 알림 버튼으로 실행된 경우를 처리
  getNotifications().then(async (N) => {
    if (!N || removed) return;

    // 앱 실행 시 이미 대기 중인 알림 응답 처리
    try {
      const lastResponse = await N.getLastNotificationResponseAsync();
      // Expo keeps the last response for the life of the process. Forget it, or
      // the next mount of this screen would press the same button again.
      N.clearLastNotificationResponse?.();
      if (lastResponse && !removed) {
        const actionId = lastResponse.actionIdentifier;
        if (
          actionId === "TOGGLE_PLAY" ||
          actionId === "BPM_DOWN" ||
          actionId === "BPM_UP"
        ) {
          // 앱이 완전히 마운트된 후 처리
          setTimeout(() => {
            if (!removed && !handledLive) callback(actionId);
          }, 500);
        }
      }
    } catch {}

    if (removed) return;

    sub = N.addNotificationResponseReceivedListener((response) => {
      const actionId = response.actionIdentifier;
      if (
        actionId === "TOGGLE_PLAY" ||
        actionId === "BPM_DOWN" ||
        actionId === "BPM_UP"
      ) {
        handledLive = true;
        try { N.clearLastNotificationResponse?.(); } catch {}
        callback(actionId);
      }
    });
  });

  return {
    remove: () => {
      removed = true;
      sub?.remove();
    },
  };
}
