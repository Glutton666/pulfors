import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import {
  createInitialPremiumState,
  createNativeStoreAdapter,
  getFeatureAccess,
  loadPersistedEntitlement,
  reduceEntitlementOutcome,
  savePersistedEntitlement,
  webNoopStoreAdapter,
  type FeatureAccess,
  type PremiumFeature,
  type PremiumState,
  type StoreBillingAdapter,
} from "@/lib/premium-entitlement";

export interface PremiumContextValue {
  state: PremiumState;
  hasPremium: boolean;
  isWeb: boolean;
  modalVisible: boolean;
  openPremiumModal: () => void;
  closePremiumModal: () => void;
  getAccess: (feature: PremiumFeature) => FeatureAccess;
  /** Checks access; opens the unified Premium modal on App if locked. Returns true iff allowed. */
  requirePremium: (feature: PremiumFeature) => boolean;
  refreshEntitlement: () => Promise<void>;
  purchasePremium: () => Promise<boolean>;
  restorePremium: () => Promise<boolean>;
}

const defaultValue: PremiumContextValue = {
  state: createInitialPremiumState(Platform.OS === "web"),
  hasPremium: false,
  isWeb: Platform.OS === "web",
  modalVisible: false,
  openPremiumModal: () => {},
  closePremiumModal: () => {},
  getAccess: (feature) => getFeatureAccess(feature, Platform.OS, false),
  requirePremium: () => false,
  refreshEntitlement: async () => {},
  purchasePremium: async () => false,
  restorePremium: async () => false,
};

const PremiumContext = createContext<PremiumContextValue>(defaultValue);

export function PremiumProvider({
  children,
  adapter: adapterProp,
  platformOverride,
}: {
  children: React.ReactNode;
  adapter?: StoreBillingAdapter;
  platformOverride?: string;
}) {
  const platformOS = platformOverride ?? Platform.OS;
  const isWeb = platformOS === "web";
  const adapter = useMemo<StoreBillingAdapter>(
    () => adapterProp ?? (isWeb ? webNoopStoreAdapter : createNativeStoreAdapter(platformOS)),
    [adapterProp, isWeb, platformOS],
  );

  const [state, setState] = useState<PremiumState>(() => createInitialPremiumState(isWeb));
  const [modalVisible, setModalVisible] = useState(false);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
    };
  }, []);

  const persistIfVerified = useCallback((next: PremiumState) => {
    if (isWeb) return;
    if (next.status === "active") {
      void savePersistedEntitlement({
        version: 1,
        verifiedActive: true,
        lastVerifiedAt: next.lastVerifiedAt ?? Date.now(),
      });
    } else if (next.status === "revoked" || next.status === "unpurchased") {
      void savePersistedEntitlement({
        version: 1,
        verifiedActive: false,
        lastVerifiedAt: next.lastVerifiedAt ?? Date.now(),
        ...(next.status === "revoked" ? { revokedAt: Date.now() } : {}),
      });
    }
  }, [isWeb]);

  const refreshEntitlement = useCallback(async () => {
    if (isWeb) return;
    const gen = ++generationRef.current;
    setState((prev) => ({
      ...prev,
      status: prev.cachedVerifiedActive ? "active" : "checking",
      lastError: null,
    }));
    const [outcome, productInfo] = await Promise.all([
      adapter.checkEntitlement(),
      adapter.fetchProductInfo().catch(() => ({ productId: "", localizedPrice: null })),
    ]);
    if (!mountedRef.current || gen !== generationRef.current) return;
    setState((prev) => {
      const merged = reduceEntitlementOutcome(
        {
          ...prev,
          localizedPrice: productInfo.localizedPrice ?? prev.localizedPrice,
        },
        outcome,
      );
      persistIfVerified(merged);
      return merged;
    });
  }, [adapter, isWeb, persistIfVerified]);

  useEffect(() => {
    if (isWeb) return;
    let active = true;
    void (async () => {
      const cached = await loadPersistedEntitlement();
      if (!active || !mountedRef.current) return;
      if (cached?.verifiedActive) {
        setState((prev) => ({
          ...prev,
          status: "active",
          cachedVerifiedActive: true,
          hasPremium: true,
          lastVerifiedAt: cached.lastVerifiedAt,
        }));
      }
      await refreshEntitlement();
    })();
    return () => {
      active = false;
    };
  }, [isWeb, refreshEntitlement]);

  const openPremiumModal = useCallback(() => {
    if (isWeb) return;
    setModalVisible(true);
  }, [isWeb]);

  const closePremiumModal = useCallback(() => {
    setModalVisible(false);
  }, []);

  const getAccess = useCallback(
    (feature: PremiumFeature) => getFeatureAccess(feature, platformOS, state.hasPremium),
    [platformOS, state.hasPremium],
  );

  const requirePremium = useCallback(
    (feature: PremiumFeature) => {
      const access = getFeatureAccess(feature, platformOS, state.hasPremium);
      if (access === "allowed") return true;
      if (access === "locked" && !isWeb) {
        setModalVisible(true);
      }
      return false;
    },
    [platformOS, state.hasPremium, isWeb],
  );

  const purchasePremium = useCallback(async () => {
    if (isWeb) return false;
    const gen = ++generationRef.current;
    setState((prev) => ({ ...prev, status: "purchasing", lastError: null }));
    const outcome = await adapter.purchaseLifetime();
    if (!mountedRef.current || gen !== generationRef.current) return false;
    let acquired = false;
    setState((prev) => {
      const next = reduceEntitlementOutcome(prev, outcome);
      acquired = next.hasPremium;
      persistIfVerified(next);
      return next;
    });
    if (acquired) setModalVisible(false);
    return acquired;
  }, [adapter, isWeb, persistIfVerified]);

  const restorePremium = useCallback(async () => {
    if (isWeb) return false;
    const gen = ++generationRef.current;
    setState((prev) => ({ ...prev, status: "restoring", lastError: null }));
    const outcome = await adapter.restorePurchases();
    if (!mountedRef.current || gen !== generationRef.current) return false;
    let acquired = false;
    setState((prev) => {
      const next = reduceEntitlementOutcome(prev, outcome);
      acquired = next.hasPremium;
      persistIfVerified(next);
      return next;
    });
    if (acquired) setModalVisible(false);
    return acquired;
  }, [adapter, isWeb, persistIfVerified]);

  const value = useMemo<PremiumContextValue>(
    () => ({
      state,
      hasPremium: !isWeb && state.hasPremium,
      isWeb,
      modalVisible: !isWeb && modalVisible,
      openPremiumModal,
      closePremiumModal,
      getAccess,
      requirePremium,
      refreshEntitlement,
      purchasePremium,
      restorePremium,
    }),
    [
      state,
      isWeb,
      modalVisible,
      openPremiumModal,
      closePremiumModal,
      getAccess,
      requirePremium,
      refreshEntitlement,
      purchasePremium,
      restorePremium,
    ],
  );

  return <PremiumContext.Provider value={value}>{children}</PremiumContext.Provider>;
}

export function usePremium(): PremiumContextValue {
  return useContext(PremiumContext);
}
