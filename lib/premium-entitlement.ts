import RawAsyncStorage from "@react-native-async-storage/async-storage";
import type { PracticeEntry } from "@/lib/storage";
import { usesNotebookAudio } from "@/lib/note-queue-notebook";

/**
 * Device-global store entitlement key.
 * Intentionally uses raw AsyncStorage (NOT lib/profile-storage.ts) and is
 * excluded from backup export/import so local profile switches, app data
 * resets, and backup restores never grant, duplicate, or revoke store rights.
 */
export const PREMIUM_ENTITLEMENT_STORAGE_KEY = "pulfors_store_entitlement_v1";
export const LIFETIME_PREMIUM_PRODUCT_ID = "pulfors_lifetime_premium";
export const LIFETIME_PREMIUM_ENTITLEMENT_ID = "lifetime_premium";

export type EntitlementStatus =
  | "unpurchased"
  | "checking"
  | "purchasing"
  | "restoring"
  | "pending"
  | "active"
  | "revoked";

export type PremiumFeature =
  | "staffNotebook"
  | "practiceCamera"
  | "lab";

export type FeatureAccess = "allowed" | "locked" | "unavailable";

export type StoreCheckOutcome =
  | { kind: "active"; verifiedAt: number; localizedPrice?: string }
  | { kind: "not_owned"; verifiedAt: number; localizedPrice?: string }
  | { kind: "pending"; localizedPrice?: string }
  | { kind: "cancelled" }
  | { kind: "transient_error"; code: string; message: string };

export interface StoreProductInfo {
  productId: string;
  localizedPrice: string | null;
}

export interface StoreBillingAdapter {
  fetchProductInfo(): Promise<StoreProductInfo>;
  checkEntitlement(): Promise<StoreCheckOutcome>;
  purchaseLifetime(): Promise<StoreCheckOutcome>;
  restorePurchases(): Promise<StoreCheckOutcome>;
}

export interface PersistedEntitlementCache {
  version: 1;
  verifiedActive: boolean;
  lastVerifiedAt: number;
  revokedAt?: number;
}

export interface PremiumState {
  status: EntitlementStatus;
  /** True when cached store verification confirmed ownership. */
  cachedVerifiedActive: boolean;
  /** Effective entitlement used by UI/execution gates (survives transient offline failures). */
  hasPremium: boolean;
  localizedPrice: string | null;
  lastError: string | null;
  lastVerifiedAt: number | null;
}

export function createInitialPremiumState(isWeb: boolean): PremiumState {
  return {
    status: isWeb ? "unpurchased" : "checking",
    cachedVerifiedActive: false,
    hasPremium: false,
    localizedPrice: null,
    lastError: null,
    lastVerifiedAt: null,
  };
}

/**
 * Pure state transition for entitlement refresh/purchase/restore results.
 * - Transient/offline errors NEVER revoke a verified cached purchase.
 * - Only an explicit `not_owned` outcome transitions verified ownership to `revoked`.
 * - `pending` and `checking` remain distinct from `unpurchased` and `revoked`.
 */
export function reduceEntitlementOutcome(
  prev: PremiumState,
  outcome: StoreCheckOutcome,
): PremiumState {
  const nextPrice =
    "localizedPrice" in outcome && outcome.localizedPrice
      ? outcome.localizedPrice
      : prev.localizedPrice;

  switch (outcome.kind) {
    case "active":
      return {
        status: "active",
        cachedVerifiedActive: true,
        hasPremium: true,
        localizedPrice: nextPrice,
        lastError: null,
        lastVerifiedAt: outcome.verifiedAt,
      };
    case "not_owned":
      return {
        status: prev.cachedVerifiedActive ? "revoked" : "unpurchased",
        cachedVerifiedActive: false,
        hasPremium: false,
        localizedPrice: nextPrice,
        lastError: null,
        lastVerifiedAt: outcome.verifiedAt,
      };
    case "pending":
      return {
        ...prev,
        status: "pending",
        localizedPrice: nextPrice,
        lastError: null,
      };
    case "cancelled":
      return {
        ...prev,
        status: prev.cachedVerifiedActive ? "active" : "unpurchased",
        hasPremium: prev.cachedVerifiedActive,
        lastError: null,
      };
    case "transient_error":
      return {
        ...prev,
        status: prev.cachedVerifiedActive ? "active" : "unpurchased",
        hasPremium: prev.cachedVerifiedActive,
        lastError: outcome.message,
      };
  }
}

/**
 * True only in builds made with the `test-apk` EAS profile, which has no store keys.
 * Opens feature access for device testing without granting an entitlement, so ads
 * and purchase state still behave as they do for a free user.
 */
export function isPremiumTestUnlockBuild(): boolean {
  return process.env.EXPO_PUBLIC_PREMIUM_TEST_UNLOCK === "1";
}

/**
 * Resolves feature visibility & execution rights for the current platform and entitlement.
 * - Web: Premium features remain visible as grayed-out disabled buttons (`unavailable`)
 *   and never open an unusable app-store paywall.
 * - App (iOS/Android): Allowed when `hasPremium`; locked when unpurchased/checking/pending/revoked.
 */
export function getFeatureAccess(
  feature: PremiumFeature,
  platformOS: string,
  hasPremium: boolean,
): FeatureAccess {
  if (platformOS === "web") {
    return "unavailable";
  }
  if (hasPremium || isPremiumTestUnlockBuild()) {
    return "allowed";
  }
  // Entry points stay visible with a lock/PRO badge. Voice count and Bar TTS
  // are free features and are not part of PremiumFeature.
  return "locked";
}

export function isStaffNotebookQueueEntry(entry: PracticeEntry): boolean {
  return Boolean(entry.queueNotebook) || usesNotebookAudio(entry);
}

export interface MixedQueueAnalysis {
  totalCount: number;
  lockedIndices: number[];
  unlockedIndices: number[];
  lockedLabels: string[];
  hasLocked: boolean;
  allLocked: boolean;
}

/**
 * Inspects a Note mode queue for locked Staff Notebook entries without mutating
 * or deleting any user data.
 */
export function analyzeNoteQueuePremiumAccess(
  queue: readonly PracticeEntry[],
  canUseStaffNotebook: boolean,
): MixedQueueAnalysis {
  if (canUseStaffNotebook) {
    return {
      totalCount: queue.length,
      lockedIndices: [],
      unlockedIndices: queue.map((_, i) => i),
      lockedLabels: [],
      hasLocked: false,
      allLocked: false,
    };
  }
  const lockedIndices: number[] = [];
  const unlockedIndices: number[] = [];
  const lockedLabels: string[] = [];
  queue.forEach((entry, index) => {
    if (isStaffNotebookQueueEntry(entry)) {
      lockedIndices.push(index);
      lockedLabels.push(entry.label || `#${index + 1}`);
    } else {
      unlockedIndices.push(index);
    }
  });
  return {
    totalCount: queue.length,
    lockedIndices,
    unlockedIndices,
    lockedLabels,
    hasLocked: lockedIndices.length > 0,
    allLocked: queue.length > 0 && unlockedIndices.length === 0,
  };
}

export function selectInitialAllowedNoteIndex(
  queue: readonly PracticeEntry[],
  canUseStaffNotebook: boolean,
  playMode: "once" | "loop" | "random",
  createShuffled: (len: number) => number[],
): { startIndex: number; shuffled?: number[] } {
  const analysis = analyzeNoteQueuePremiumAccess(queue, canUseStaffNotebook);
  if (analysis.unlockedIndices.length === 0) return { startIndex: -1 };
  if (playMode === "random") {
    const shuffled = createShuffled(analysis.unlockedIndices.length).map((k) => analysis.unlockedIndices[k]);
    return { startIndex: shuffled[0], shuffled };
  }
  return { startIndex: analysis.unlockedIndices[0] };
}

export function selectNextAllowedNoteIndex(params: {
  queue: readonly PracticeEntry[];
  currentIndex: number;
  playMode: "once" | "loop" | "random";
  skipLockedOnly: boolean;
  canUseStaffNotebook: boolean;
  shuffledIndices: number[];
  shuffledPos: number;
  createShuffled: (len: number) => number[];
}): { nextIndex: number; shuffledIndices?: number[]; shuffledPos?: number } {
  const { queue, currentIndex, playMode, skipLockedOnly, canUseStaffNotebook, shuffledIndices, shuffledPos, createShuffled } = params;
  const isAllowed = (idx: number) => canUseStaffNotebook || !skipLockedOnly || !isStaffNotebookQueueEntry(queue[idx]);
  if (playMode === "once") {
    for (let i = currentIndex + 1; i < queue.length; i++) {
      if (isAllowed(i)) return { nextIndex: i };
    }
    return { nextIndex: -1 };
  }
  if (playMode === "loop") {
    for (let step = 1; step <= queue.length; step++) {
      const candidate = (currentIndex + step) % queue.length;
      if (isAllowed(candidate)) return { nextIndex: candidate };
    }
    return { nextIndex: -1 };
  }
  let pos = shuffledPos + 1;
  while (pos < shuffledIndices.length && (shuffledIndices[pos] >= queue.length || !isAllowed(shuffledIndices[pos]))) {
    pos += 1;
  }
  if (pos < shuffledIndices.length && shuffledIndices[pos] < queue.length) {
    return { nextIndex: shuffledIndices[pos], shuffledPos: pos };
  }
  const allowed = queue.map((_, i) => i).filter(isAllowed);
  if (allowed.length === 0) return { nextIndex: -1 };
  const nextShuffled = createShuffled(allowed.length).map((k) => allowed[k]);
  // A new round must not open with the item that just played.
  if (nextShuffled.length > 1 && nextShuffled[0] === currentIndex) nextShuffled.push(nextShuffled.shift()!);
  return { nextIndex: nextShuffled[0], shuffledIndices: nextShuffled, shuffledPos: 0 };
}

let registeredNativePurchases: any | null = null;
const nativePurchasesListeners = new Set<() => void>();

export function getRevenueCatApiKey(platformOS: string): string | null {
  const raw =
    platformOS === "ios"
      ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
      : platformOS === "android"
        ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
        : undefined;
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

export function isRevenueCatKeyConfigured(platformOS: string): boolean {
  return getRevenueCatApiKey(platformOS) !== null;
}

/**
 * Registers the native `react-native-purchases` SDK in native builds without
 * introducing an unresolved static `require()` that would break Metro bundling.
 */
export function registerNativePurchasesModule(mod: any | null): void {
  registeredNativePurchases = mod?.default ?? mod ?? null;
  for (const listener of nativePurchasesListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeNativePurchasesRegistration(listener: () => void): () => void {
  nativePurchasesListeners.add(listener);
  return () => {
    nativePurchasesListeners.delete(listener);
  };
}

export function getRegisteredNativePurchasesModule(): any | null {
  return registeredNativePurchases;
}

export async function loadPersistedEntitlement(): Promise<PersistedEntitlementCache | null> {
  try {
    const raw = await RawAsyncStorage.getItem(PREMIUM_ENTITLEMENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedEntitlementCache>;
    if (parsed.version !== 1 || typeof parsed.verifiedActive !== "boolean") return null;
    return {
      version: 1,
      verifiedActive: parsed.verifiedActive,
      lastVerifiedAt: typeof parsed.lastVerifiedAt === "number" ? parsed.lastVerifiedAt : 0,
      ...(typeof parsed.revokedAt === "number" ? { revokedAt: parsed.revokedAt } : {}),
    };
  } catch {
    return null;
  }
}

export async function savePersistedEntitlement(cache: PersistedEntitlementCache): Promise<void> {
  try {
    await RawAsyncStorage.setItem(PREMIUM_ENTITLEMENT_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Storage write failures must never crash playback or free features.
  }
}

/**
 * Web no-op adapter: Web never performs native store lookups or IAP purchases.
 */
export const webNoopStoreAdapter: StoreBillingAdapter = {
  async fetchProductInfo() {
    return { productId: LIFETIME_PREMIUM_PRODUCT_ID, localizedPrice: null };
  },
  async checkEntitlement() {
    return { kind: "not_owned", verifiedAt: Date.now() };
  },
  async purchaseLifetime() {
    return { kind: "transient_error", code: "web_unsupported", message: "Web does not support app store purchases." };
  },
  async restorePurchases() {
    return { kind: "transient_error", code: "web_unsupported", message: "Web does not support app store restore." };
  },
};

/**
 * Native store adapter that integrates with RevenueCat (`react-native-purchases`)
 * when installed and configured in a native development/production build.
 * Safely degrades to `transient_error` in Expo Go or unconfigured builds so
 * free features and audio are never blocked.
 */
export function createNativeStoreAdapter(platformOS: string): StoreBillingAdapter {
  let configured = false;

  const getPurchasesModule = (): any | null => getRegisteredNativePurchasesModule();

  const ensureConfigured = (): any | null => {
    const Purchases = getPurchasesModule();
    if (!Purchases || typeof Purchases.configure !== "function") return null;
    if (configured) return Purchases;
    const apiKey = getRevenueCatApiKey(platformOS);
    if (!apiKey) return null;
    try {
      Purchases.configure({ apiKey });
      configured = true;
      return Purchases;
    } catch {
      return null;
    }
  };

  const hasActiveEntitlement = (customerInfo: any): boolean => {
    const active = customerInfo?.entitlements?.active;
    if (!active || typeof active !== "object") return false;
    return Boolean(active[LIFETIME_PREMIUM_ENTITLEMENT_ID]) || Object.keys(active).length > 0;
  };

  const findLifetimePackage = async (Purchases: any): Promise<any | null> => {
    const offerings = await Purchases.getOfferings();
    const current = offerings?.current;
    if (!current) return null;
    if (current.lifetime) return current.lifetime;
    const packages: any[] = Array.isArray(current.availablePackages) ? current.availablePackages : [];
    return (
      packages.find((pkg) => pkg?.product?.identifier === LIFETIME_PREMIUM_PRODUCT_ID) ??
      packages[0] ??
      null
    );
  };

  return {
    async fetchProductInfo() {
      const Purchases = ensureConfigured();
      if (!Purchases) return { productId: LIFETIME_PREMIUM_PRODUCT_ID, localizedPrice: null };
      try {
        const pkg = await findLifetimePackage(Purchases);
        return {
          productId: pkg?.product?.identifier ?? LIFETIME_PREMIUM_PRODUCT_ID,
          localizedPrice: pkg?.product?.priceString ?? null,
        };
      } catch {
        return { productId: LIFETIME_PREMIUM_PRODUCT_ID, localizedPrice: null };
      }
    },

    async checkEntitlement() {
      const Purchases = ensureConfigured();
      if (!Purchases) {
        return {
          kind: "transient_error",
          code: "store_not_configured",
          message: "Store billing requires a configured native build.",
        };
      }
      try {
        const [info, pkg] = await Promise.all([
          Purchases.getCustomerInfo(),
          findLifetimePackage(Purchases).catch(() => null),
        ]);
        const localizedPrice = pkg?.product?.priceString ?? undefined;
        return hasActiveEntitlement(info)
          ? { kind: "active", verifiedAt: Date.now(), localizedPrice }
          : { kind: "not_owned", verifiedAt: Date.now(), localizedPrice };
      } catch (err: any) {
        return {
          kind: "transient_error",
          code: "check_failed",
          message: err?.message ?? "Could not verify store entitlement.",
        };
      }
    },

    async purchaseLifetime() {
      const Purchases = ensureConfigured();
      if (!Purchases) {
        return {
          kind: "transient_error",
          code: "store_not_configured",
          message: "Store billing requires a configured native build.",
        };
      }
      try {
        const pkg = await findLifetimePackage(Purchases);
        if (!pkg) {
          return {
            kind: "transient_error",
            code: "product_not_found",
            message: "Lifetime Premium product is unavailable.",
          };
        }
        const res = await Purchases.purchasePackage(pkg);
        const info = res?.customerInfo ?? res;
        return hasActiveEntitlement(info)
          ? { kind: "active", verifiedAt: Date.now(), localizedPrice: pkg?.product?.priceString }
          : { kind: "pending", localizedPrice: pkg?.product?.priceString };
      } catch (err: any) {
        if (err?.userCancelled) {
          return { kind: "cancelled" };
        }
        if (err?.code === "PAYMENT_PENDING_ERROR") {
          return { kind: "pending" };
        }
        return {
          kind: "transient_error",
          code: String(err?.code ?? "purchase_failed"),
          message: err?.message ?? "Purchase could not be completed.",
        };
      }
    },

    async restorePurchases() {
      const Purchases = ensureConfigured();
      if (!Purchases) {
        return {
          kind: "transient_error",
          code: "store_not_configured",
          message: "Store restore requires a configured native build.",
        };
      }
      try {
        const info = await Purchases.restorePurchases();
        return hasActiveEntitlement(info)
          ? { kind: "active", verifiedAt: Date.now() }
          : { kind: "not_owned", verifiedAt: Date.now() };
      } catch (err: any) {
        return {
          kind: "transient_error",
          code: "restore_failed",
          message: err?.message ?? "Could not restore purchases.",
        };
      }
    },
  };
}
