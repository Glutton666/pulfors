import React, { useEffect, useState } from "react";
import { NativeCameraPreviewView } from "@/lib/practice-camera-native";

/**
 * Android frees the camera for the whole app when a camera view goes away, and
 * that happens a moment after the angle preview leaves the screen. A recording
 * camera opened before then is switched off and never writes a file.
 */
export const CAMERA_HANDOVER_MS = 500;

export function NoteRecordingCamera(props: Omit<React.ComponentProps<typeof NativeCameraPreviewView>, "mode">) {
  const [free, setFree] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setFree(true), CAMERA_HANDOVER_MS);
    return () => clearTimeout(timer);
  }, []);
  return free ? <NativeCameraPreviewView {...props} mode="video" /> : null;
}
