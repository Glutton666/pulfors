import Constants from "expo-constants";
import { Platform } from "react-native";
import { registerNativePurchasesModule } from "@/lib/premium-entitlement";
import { registerNativeAdMobModule } from "@/components/AdBannerSlot";
import {
  loadNativeAdMobModule,
  loadNativePurchasesModule,
} from "@/lib/native-monetization-loaders";

export interface NativeMonetizationBootstrapDeps {
  platformOS?: string;
  isExpoGo?: boolean;
  loadPurchases?: () => any | null;
  loadAdMob?: () => any | null;
  registerPurchases?: (mod: any | null) => void;
  registerAdMob?: (mod: any | null) => void;
}

export interface NativeMonetizationBootstrapResult {
  skipped: boolean;
  purchasesRegistered: boolean;
  adMobRegistered: boolean;
  canRequestAds: boolean;
}

let bootstrapPromise: Promise<NativeMonetizationBootstrapResult> | null = null;

export function isRunningInExpoGo(): boolean {
  const execEnv = (Constants as { executionEnvironment?: string } | null)?.executionEnvironment;
  const ownership = (Constants as { appOwnership?: string | null } | null)?.appOwnership;
  return execEnv === "storeClient" || ownership === "expo";
}

/**
 * Runs Google UMP consent flow (EEA/UK/CH) before requesting any AdMob ads.
 * Returns whether the SDK is permitted to request ads.
 */
async function gatherAdMobConsent(admob: any): Promise<boolean> {
  const consent = admob?.AdsConsent;
  if (!consent) return true;
  if (typeof consent.gatherConsent === "function") {
    const info = await consent.gatherConsent();
    return Boolean(info?.canRequestAds);
  }
  if (typeof consent.requestInfoUpdate === "function") {
    const info = await consent.requestInfoUpdate();
    if (
      info?.isConsentFormAvailable &&
      (info.status === "REQUIRED" || info.status === "UNKNOWN") &&
      typeof consent.loadAndShowConsentFormIfRequired === "function"
    ) {
      const updated = await consent.loadAndShowConsentFormIfRequired();
      return Boolean(updated?.canRequestAds);
    }
    return Boolean(info?.canRequestAds);
  }
  return true;
}

async function runBootstrap(
  deps: NativeMonetizationBootstrapDeps = {},
): Promise<NativeMonetizationBootstrapResult> {
  const platformOS = deps.platformOS ?? Platform.OS;
  const expoGo = deps.isExpoGo ?? isRunningInExpoGo();

  // Never load native IAP or AdMob SDKs on Web or inside Expo Go.
  if (platformOS === "web" || expoGo) {
    return {
      skipped: true,
      purchasesRegistered: false,
      adMobRegistered: false,
      canRequestAds: false,
    };
  }

  const loadPurchases = deps.loadPurchases ?? loadNativePurchasesModule;
  const loadAdMob = deps.loadAdMob ?? loadNativeAdMobModule;
  const registerPurchases = deps.registerPurchases ?? registerNativePurchasesModule;
  const registerAdMob = deps.registerAdMob ?? registerNativeAdMobModule;

  let purchasesRegistered = false;
  try {
    const purchases = loadPurchases();
    if (purchases) {
      registerPurchases(purchases);
      purchasesRegistered = true;
    }
  } catch {
    // Missing or incompatible native billing module must never crash the app.
  }

  let adMobRegistered = false;
  let canRequestAds = false;
  try {
    const admob = loadAdMob();
    if (admob) {
      canRequestAds = await gatherAdMobConsent(admob);
      if (canRequestAds) {
        const initFn = typeof admob.default === "function" ? admob.default : admob.mobileAds;
        if (typeof initFn === "function") {
          const instance = initFn();
          if (typeof instance?.initialize === "function") {
            await instance.initialize();
          }
        }
        registerAdMob(admob);
        adMobRegistered = true;
      } else {
        registerAdMob(null);
      }
    }
  } catch {
    // Consent or AdMob init failure must never crash the app or block audio.
    try {
      registerAdMob(null);
    } catch {
      // ignore
    }
  }

  return {
    skipped: false,
    purchasesRegistered,
    adMobRegistered,
    canRequestAds,
  };
}

/**
 * Idempotent, non-blocking startup initializer for native RevenueCat & AdMob.
 * Safe to invoke from root layout without delaying font or audio startup.
 */
export function bootstrapNativeMonetization(
  deps?: NativeMonetizationBootstrapDeps,
): Promise<NativeMonetizationBootstrapResult> {
  if (!bootstrapPromise) {
    bootstrapPromise = runBootstrap(deps);
  }
  return bootstrapPromise;
}

/** Test-only helper to reset the one-shot bootstrap guard. */
export function resetNativeMonetizationBootstrapForTest(): void {
  bootstrapPromise = null;
}
