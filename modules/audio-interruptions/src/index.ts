import { requireOptionalNativeModule } from "expo-modules-core";

export interface AudioInterruptionEvent {
  /** "outputLost" (Android): earphones were unplugged or disconnected. */
  type: "began" | "ended" | "outputLost";
}

export interface AudioInterruptionsNative {
  /** Begins watching; repeated calls are harmless. */
  start(): void;
  stop(): void;
  addListener(event: "onInterruption", listener: (event: AudioInterruptionEvent) => void): { remove(): void };
}

/** Null on web and in app builds made before this module existed. */
export default requireOptionalNativeModule<AudioInterruptionsNative>("AudioInterruptions");
