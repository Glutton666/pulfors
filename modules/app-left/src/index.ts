import { requireOptionalNativeModule } from "expo-modules-core";

export interface AppLeftNative {
  /**
   * Waits a moment and tells whether the person really went to the home screen or
   * another app: not a permission question, a file picker, a locked screen,
   * music that still plays or a microphone in use. React Native's "background" is sent for all of those.
   */
  confirm(): Promise<boolean>;
}

/** Android only; null elsewhere and in builds made before this module existed. */
export default requireOptionalNativeModule<AppLeftNative>("AppLeft");
