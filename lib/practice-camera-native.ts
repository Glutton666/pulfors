import React from "react";
import { Platform, StyleSheet, View } from "react-native";
import type { PracticeVideoNative } from "@/modules/practice-video/src";
import type { PracticeCameraFacing, PracticeCameraResolution } from "./practice-camera-types";

interface ExpoCameraModule {
  Camera?: {
    requestCameraPermissionsAsync?: () => Promise<{ granted: boolean }>;
    requestMicrophonePermissionsAsync?: () => Promise<{ granted: boolean }>;
  };
  CameraView?: React.ComponentType<any>;
}

interface ExpoMediaLibraryModule {
  requestPermissionsAsync?: (writeOnly?: boolean) => Promise<{ granted: boolean }>;
  saveToLibraryAsync?: (localUri: string) => Promise<void>;
}

let cachedCameraMod: ExpoCameraModule | null | undefined;
let cachedMediaMod: ExpoMediaLibraryModule | null | undefined;
let cachedNativeBinaryPresent: boolean | undefined;

function hasLinkedExpoCameraBinary(): boolean {
  if (Platform.OS === "web") return false;
  if (cachedNativeBinaryPresent !== undefined) return cachedNativeBinaryPresent;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require("expo-modules-core") as {
      requireOptionalNativeModule?: (name: string) => unknown;
    };
    if (typeof core?.requireOptionalNativeModule === "function") {
      cachedNativeBinaryPresent = Boolean(core.requireOptionalNativeModule("ExpoCamera"));
      return cachedNativeBinaryPresent;
    }
  } catch {
    // If expo-modules-core isn't mocked in Jest or unavailable, fall through to module check
  }
  cachedNativeBinaryPresent = true;
  return true;
}

function loadExpoCamera(): ExpoCameraModule | null {
  if (Platform.OS === "web") return null;
  if (cachedCameraMod !== undefined) return cachedCameraMod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-camera") as ExpoCameraModule;
    cachedCameraMod = mod?.CameraView ? mod : null;
  } catch {
    cachedCameraMod = null;
  }
  return cachedCameraMod;
}

function loadExpoMediaLibrary(): ExpoMediaLibraryModule | null {
  if (Platform.OS === "web") return null;
  if (cachedMediaMod !== undefined) return cachedMediaMod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-media-library") as ExpoMediaLibraryModule;
    cachedMediaMod = mod?.saveToLibraryAsync ? mod : null;
  } catch {
    cachedMediaMod = null;
  }
  return cachedMediaMod;
}

/** True on iOS/Android when expo-camera native module is actually linked in this build. */
export function isNativeCameraAvailable(): boolean {
  if (Platform.OS === "web") return false;
  if (!hasLinkedExpoCameraBinary()) return false;
  const mod = loadExpoCamera();
  return Boolean(mod?.CameraView && mod?.Camera?.requestCameraPermissionsAsync);
}

export async function requestNativeCameraPermissions(
  micEnabled: boolean,
): Promise<{ granted: boolean }> {
  const mod = loadExpoCamera();
  if (!mod?.Camera?.requestCameraPermissionsAsync) {
    return { granted: false };
  }
  const camPerm = await mod.Camera.requestCameraPermissionsAsync();
  if (!camPerm?.granted) return { granted: false };
  if (micEnabled && mod.Camera.requestMicrophonePermissionsAsync) {
    const micPerm = await mod.Camera.requestMicrophonePermissionsAsync();
    if (!micPerm?.granted) return { granted: false };
  }
  return { granted: true };
}

/** Null when this app build was made without the timelapse and replay module. */
export function getPracticeVideoNative(): PracticeVideoNative | null {
  if (Platform.OS === "web") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("@/modules/practice-video/src") as typeof import("@/modules/practice-video/src")).default;
  } catch {
    return null;
  }
}

export function deleteNativeFile(uri: string): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { File } = require("expo-file-system") as typeof import("expo-file-system");
    new File(uri).delete();
  } catch {
    /* already gone; the system clears the cache folder as well */
  }
}

export async function saveNativeFileToGallery(localUri: string): Promise<boolean> {
  const mod = loadExpoMediaLibrary();
  if (!mod?.saveToLibraryAsync) return false;
  try {
    if (mod.requestPermissionsAsync) {
      const perm = await mod.requestPermissionsAsync(true);
      if (!perm?.granted) return false;
    }
    await mod.saveToLibraryAsync(localUri);
    return true;
  } catch {
    return false;
  }
}

export function startNativeVideoRecording(
  cameraRef: React.MutableRefObject<any>,
  maxSeconds?: number,
): Promise<string | null> | null {
  const cam = cameraRef.current;
  if (!cam || typeof cam.recordAsync !== "function") return null;
  try {
    const promise = cam.recordAsync(maxSeconds ? { maxDuration: maxSeconds } : undefined) as Promise<{ uri?: string } | undefined>;
    return promise
      .then((res) => (typeof res?.uri === "string" && res.uri.length > 0 ? res.uri : null))
      .catch(() => null);
  } catch {
    return null;
  }
}

export function stopNativeVideoRecording(cameraRef: React.MutableRefObject<any>): void {
  const cam = cameraRef.current;
  if (!cam || typeof cam.stopRecording !== "function") return;
  try {
    cam.stopRecording();
  } catch {
    /* ignore */
  }
}

export function NativeCameraPreviewView({
  cameraRef,
  facing,
  micEnabled = false,
  mode = "picture",
  videoQuality,
  onCameraReady,
}: {
  cameraRef?: React.MutableRefObject<any>;
  facing: PracticeCameraFacing;
  micEnabled?: boolean;
  mode?: "picture" | "video";
  videoQuality?: PracticeCameraResolution;
  onCameraReady?: () => void;
}) {
  if (Platform.OS === "web") return null;
  const mod = loadExpoCamera();
  const CameraView = mod?.CameraView;
  if (!CameraView) {
    return React.createElement(View, {
      style: [StyleSheet.absoluteFillObject, { backgroundColor: "#000" }],
    });
  }
  return React.createElement(CameraView, {
    ref: cameraRef,
    style: StyleSheet.absoluteFillObject,
    facing,
    mode,
    ...(videoQuality ? { videoQuality } : {}),
    mute: !micEnabled,
    onCameraReady,
  });
}
