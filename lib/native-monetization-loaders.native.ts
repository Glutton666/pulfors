/**
 * Native-only (iOS / Android) loaders for RevenueCat and Google Mobile Ads.
 * Wrapped in try/catch so missing native binaries (e.g. Expo Go or unlinked builds)
 * never crash app startup or audio initialization.
 */
export function loadNativePurchasesModule(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-purchases");
    return mod?.default ?? mod ?? null;
  } catch {
    return null;
  }
}

export function loadNativeAdMobModule(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-google-mobile-ads");
  } catch {
    return null;
  }
}
