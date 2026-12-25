import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import {
  addNotificationActionListener,
  buildNotificationActions,
  setPlaybackNotificationsEnabled,
  setSparseNotificationMode,
  setSparsePlaybackActive,
  isPlayButtonShown,
  isSparsePlaybackActive,
  registerSparsePlaybackStopper,
  stopActiveSparsePlayback,
  showPausedNotification,
  showPlayingNotification,
  setupNotificationControls,
} from "../lib/notification-controls";
import * as androidForegroundService from "../lib/android-foreground-service";

const mockSetNotificationHandler = jest.fn();
const mockRequestPermissionsAsync = jest.fn();
const mockSetNotificationChannelAsync = jest.fn();
const mockDeleteNotificationChannelAsync = jest.fn();
const mockSetNotificationCategoryAsync = jest.fn();
const mockScheduleNotificationAsync = jest.fn();
const mockDismissNotificationAsync = jest.fn();
const mockGetLastNotificationResponseAsync = jest.fn();
const mockClearLastNotificationResponse = jest.fn();
const mockAddNotificationResponseReceivedListener = jest.fn();

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    appOwnership: null,
    executionEnvironment: "standalone",
  },
}));

jest.mock("expo-notifications", () => ({
  __esModule: true,
  setNotificationHandler: mockSetNotificationHandler,
  requestPermissionsAsync: mockRequestPermissionsAsync,
  setNotificationChannelAsync: mockSetNotificationChannelAsync,
  deleteNotificationChannelAsync: mockDeleteNotificationChannelAsync,
  setNotificationCategoryAsync: mockSetNotificationCategoryAsync,
  scheduleNotificationAsync: mockScheduleNotificationAsync,
  dismissNotificationAsync: mockDismissNotificationAsync,
  getLastNotificationResponseAsync: mockGetLastNotificationResponseAsync,
  clearLastNotificationResponse: mockClearLastNotificationResponse,
  addNotificationResponseReceivedListener: mockAddNotificationResponseReceivedListener,
  AndroidImportance: { LOW: "low" },
  AndroidNotificationVisibility: { PUBLIC: "public" },
}));

let liveResponseListener: ((response: { actionIdentifier: string }) => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  setPlaybackNotificationsEnabled(false);
  setSparseNotificationMode(false);
  setSparsePlaybackActive(false);
  registerSparsePlaybackStopper(null);
  mockRequestPermissionsAsync.mockResolvedValue({ status: "granted" });
  mockDeleteNotificationChannelAsync.mockResolvedValue(undefined);
  mockSetNotificationChannelAsync.mockResolvedValue(undefined);
  mockSetNotificationCategoryAsync.mockResolvedValue(undefined);
  mockScheduleNotificationAsync.mockResolvedValue("notification-id");
  mockGetLastNotificationResponseAsync.mockResolvedValue(null);
  liveResponseListener = null;
  mockAddNotificationResponseReceivedListener.mockImplementation((listener) => {
    liveResponseListener = listener;
    return { remove: jest.fn() };
  });
  jest.spyOn(androidForegroundService, "holdForegroundForPausedNotification").mockResolvedValue(undefined);
});

afterEach(() => {
  jest.useRealTimers();
});

test("all notification actions stay backgrounded", () => {
  const actions = buildNotificationActions(false, "en");
  const byId = Object.fromEntries(actions.map((action) => [action.identifier, action]));

  assert.equal(byId.BPM_UP.options.opensAppToForeground, false);
  assert.equal(byId.BPM_DOWN.options.opensAppToForeground, false);
  assert.equal(byId.TOGGLE_PLAY.options.opensAppToForeground, false);
});

test("notification category registration preserves action options", async () => {
  await setupNotificationControls("en");

  const categoryCall = mockSetNotificationCategoryAsync.mock.calls.at(-1);
  assert.equal(categoryCall?.[0], "metronome_controls");
  const actions = categoryCall?.[1] as ReturnType<typeof buildNotificationActions>;
  const byId = Object.fromEntries(actions.map((action) => [action.identifier, action]));
  assert.equal(byId.BPM_UP.options.opensAppToForeground, false);
  assert.equal(byId.BPM_DOWN.options.opensAppToForeground, false);
  assert.equal(byId.TOGGLE_PLAY.options.opensAppToForeground, false);
});

test("playback popup stays disabled until the user enables it", async () => {
  await setupNotificationControls("en");
  mockScheduleNotificationAsync.mockClear();

  await showPlayingNotification(120, "Beat", "en");
  assert.equal(mockScheduleNotificationAsync.mock.calls.length, 0);

  setPlaybackNotificationsEnabled(true);
  await showPlayingNotification(120, "Beat", "en");
  assert.equal(mockScheduleNotificationAsync.mock.calls.length, 1);

  setPlaybackNotificationsEnabled(false);
  await Promise.resolve();
  assert.ok(mockDismissNotificationAsync.mock.calls.length >= 1);
});

test("disabling while a popup is being prepared prevents the stale popup", async () => {
  await setupNotificationControls("en");
  mockScheduleNotificationAsync.mockClear();
  setPlaybackNotificationsEnabled(true);

  let finishCategory!: () => void;
  mockSetNotificationCategoryAsync.mockImplementationOnce(
    () => new Promise<void>((resolve) => { finishCategory = resolve; }),
  );
  const showing = showPlayingNotification(120, "Beat", "en");
  await Promise.resolve();
  await Promise.resolve();

  setPlaybackNotificationsEnabled(false);
  finishCategory();
  await showing;

  assert.equal(mockScheduleNotificationAsync.mock.calls.length, 0);
});

test("live notification responses dispatch supported actions without changing the listener flow", async () => {
  const callback = jest.fn();
  addNotificationActionListener(callback);
  await Promise.resolve();
  await Promise.resolve();

  liveResponseListener?.({ actionIdentifier: "BPM_UP" });
  liveResponseListener?.({ actionIdentifier: "BPM_DOWN" });
  liveResponseListener?.({ actionIdentifier: "TOGGLE_PLAY" });
  liveResponseListener?.({ actionIdentifier: "UNSUPPORTED" });

  assert.deepEqual(callback.mock.calls.map(([action]) => action), [
    "BPM_UP",
    "BPM_DOWN",
    "TOGGLE_PLAY",
  ]);
});

test("cold-start notification responses dispatch after the app mount delay", async () => {
  jest.useFakeTimers();
  mockGetLastNotificationResponseAsync.mockResolvedValue({
    actionIdentifier: "BPM_DOWN",
  });
  const callback = jest.fn();

  addNotificationActionListener(callback);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(callback.mock.calls.length, 0);

  jest.advanceTimersByTime(500);
  assert.deepEqual(callback.mock.calls.map(([action]) => action), ["BPM_DOWN"]);
  // Otherwise the next mount would press the same button again.
  expect(mockClearLastNotificationResponse).toHaveBeenCalledTimes(1);
});

test("a playing notification offers only the button that works during playback", () => {
  assert.deepEqual(
    buildNotificationActions(true, "en").map((action) => action.identifier),
    ["TOGGLE_PLAY"],
  );
});

test("the paused hold is requested before the stopping turn ends", async () => {
  await setupNotificationControls("en");
  setPlaybackNotificationsEnabled(true);
  const holdForeground = jest.spyOn(androidForegroundService, "holdForegroundForPausedNotification");
  holdForeground.mockClear();

  const showing = showPausedNotification(120, "Beat", "en");
  assert.equal(holdForeground.mock.calls.length, 1);
  await showing;
});

test("a failed hold still replaces the playing notification", async () => {
  await setupNotificationControls("en");
  setPlaybackNotificationsEnabled(true);
  jest.spyOn(androidForegroundService, "holdForegroundForPausedNotification")
    .mockRejectedValueOnce(new Error("background start not allowed"));
  mockScheduleNotificationAsync.mockClear();

  await showPausedNotification(120, "Beat", "en");
  assert.equal(mockScheduleNotificationAsync.mock.calls.length, 1);
});

test("a paused notification that waited for its hold never covers newer playback", async () => {
  await setupNotificationControls("en");
  setPlaybackNotificationsEnabled(true);
  let finishHold!: () => void;
  jest.spyOn(androidForegroundService, "holdForegroundForPausedNotification")
    .mockReturnValueOnce(new Promise<void>((resolve) => { finishHold = resolve; }));
  mockScheduleNotificationAsync.mockClear();

  const pausing = showPausedNotification(120, "Beat", "en");
  await showPlayingNotification(120, "Beat", "en");
  finishHold();
  await pausing;

  const titles = mockScheduleNotificationAsync.mock.calls.map(([request]) => request.content.title);
  assert.deepEqual(titles, ["▶ 120 BPM"]);
  assert.equal(isPlayButtonShown(), false);
});

test("the button follows every one of many play and pause rounds", async () => {
  await setupNotificationControls("en");
  setPlaybackNotificationsEnabled(true);
  for (let round = 0; round < 6; round += 1) {
    await showPlayingNotification(120, "Beat", "en");
    assert.equal(isPlayButtonShown(), false);
    await showPausedNotification(120, "Beat", "en");
    assert.equal(isPlayButtonShown(), true);
  }
});

test("sparse pauses hold the app so the Play button can restart it", async () => {
  await setupNotificationControls("en");
  setPlaybackNotificationsEnabled(true);
  setSparseNotificationMode(true);
  const holdForeground = jest.spyOn(androidForegroundService, "holdForegroundForPausedNotification");
  holdForeground.mockClear();
  mockScheduleNotificationAsync.mockClear();

  await showPausedNotification(120, "Beat", "en");

  assert.equal(holdForeground.mock.calls.length, 1);
  assert.equal(mockScheduleNotificationAsync.mock.calls.length, 1);
});

test("entering sparse mode releases a paused hold even when notifications are disabled", () => {
  const releaseHold = jest.spyOn(androidForegroundService, "releasePausedNotificationHold");
  setPlaybackNotificationsEnabled(false);
  releaseHold.mockClear();

  setSparseNotificationMode(true);

  expect(releaseHold).toHaveBeenCalledTimes(1);
});

test("sparse output ownership is shared with the audio pipeline", () => {
  const stop = jest.fn();
  registerSparsePlaybackStopper(stop);
  setSparsePlaybackActive(true);

  assert.equal(isSparsePlaybackActive(), true);
  stopActiveSparsePlayback();
  expect(stop).toHaveBeenCalledTimes(1);
});