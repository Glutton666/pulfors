/**
 * Web / non-native fallback loaders.
 * Keeps native IAP and AdMob SDKs completely out of the web bundle.
 */
export function loadNativePurchasesModule(): any | null {
  return null;
}

export function loadNativeAdMobModule(): any | null {
  return null;
}
