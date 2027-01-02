import { requireOptionalNativeModule } from "expo-modules-core";

export interface SplashThemeNative {
  /**
   * Android 12 and later: the style the system draws its splash screen with from
   * the next start on. Android remembers it. Resolves to false when it was not set.
   */
  setStyle(name: string): Promise<boolean>;
}

/** Android only; null elsewhere and in builds made before this module existed. */
export default requireOptionalNativeModule<SplashThemeNative>("SplashTheme");
