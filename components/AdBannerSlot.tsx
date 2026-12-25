import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import {
  getAdMobBannerUnitId,
  SIDE_AD_RAIL_WIDTH,
  TOP_AD_BANNER_HEIGHT,
} from "@/lib/ad-layout-policy";

export interface AdBannerSlotProps {
  placement: "top" | "left" | "right";
  visible: boolean;
  testID?: string;
  /** Height the slot takes on screen: 0 until an ad has loaded and after it goes. */
  onHeightChange?: (height: number) => void;
}

function getAdSenseConfig(placement: "top" | "left" | "right"): { client: string; slot: string } | null {
  const client = process.env.EXPO_PUBLIC_ADSENSE_CLIENT;
  const slot =
    placement === "top"
      ? process.env.EXPO_PUBLIC_ADSENSE_SLOT_TOP
      : placement === "left"
        ? process.env.EXPO_PUBLIC_ADSENSE_SLOT_LEFT
        : process.env.EXPO_PUBLIC_ADSENSE_SLOT_RIGHT;
  if (!client || !slot) return null;
  return { client, slot };
}

let registeredNativeAdMob: { BannerAd: any; BannerAdSize: any } | null = null;
const nativeAdMobListeners = new Set<() => void>();

/**
 * Registers the native `react-native-google-mobile-ads` module in native builds
 * without an unresolved static `require()` that would break Metro bundling.
 */
export function registerNativeAdMobModule(mod: { BannerAd?: any; BannerAdSize?: any } | null): void {
  if (mod?.BannerAd && mod?.BannerAdSize) {
    registeredNativeAdMob = { BannerAd: mod.BannerAd, BannerAdSize: mod.BannerAdSize };
  } else {
    registeredNativeAdMob = null;
  }
  for (const listener of nativeAdMobListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

export function getRegisteredNativeAdMobModule(): { BannerAd: any; BannerAdSize: any } | null {
  return registeredNativeAdMob;
}

/**
 * Renders a single ad slot while playing & eligible, and collapses completely
 * (zero dimensions, zero blank space) when suppressed, blocked, unconfigured,
 * or failed to load.
 */
export function AdBannerSlot({ placement, visible, testID, onHeightChange }: AdBannerSlotProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // An adaptive banner picks its own height (about 50 to 90); showing less than
  // that would cut the ad off.
  const [bannerHeight, setBannerHeight] = useState(TOP_AD_BANNER_HEIGHT);
  const height = visible && loaded && !failed ? bannerHeight : 0;
  useEffect(() => { onHeightChange?.(height); }, [height, onHeightChange]);
  const [, setAdMobTick] = useState(0);
  const pushedRef = useRef(false);

  useEffect(() => {
    const listener = () => setAdMobTick((n) => n + 1);
    nativeAdMobListeners.add(listener);
    return () => {
      nativeAdMobListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!visible) {
      setFailed(false);
      setLoaded(false);
      pushedRef.current = false;
    }
  }, [visible]);

  const webConfig = Platform.OS === "web" ? getAdSenseConfig(placement) : null;

  useEffect(() => {
    if (Platform.OS !== "web" || !visible || !webConfig || pushedRef.current) return;
    try {
      const w = window as unknown as { adsbygoogle?: unknown[] };
      if (Array.isArray(w.adsbygoogle)) {
        w.adsbygoogle.push({});
        pushedRef.current = true;
        setLoaded(true);
      } else {
        // AdSense script blocked or not approved/loaded — collapse cleanly.
        setFailed(true);
      }
    } catch {
      setFailed(true);
    }
  }, [visible, webConfig]);

  if (!visible || failed) {
    return null;
  }

  if (Platform.OS === "web") {
    if (!webConfig) return null;
    const isSide = placement === "left" || placement === "right";
    return (
      <View
        testID={testID ?? `ad-banner-${placement}`}
        style={[
          styles.slot,
          isSide
            ? { width: loaded ? SIDE_AD_RAIL_WIDTH : 0, height: "100%" }
            : { height: loaded ? TOP_AD_BANNER_HEIGHT : 0, width: "100%" },
        ]}
      >
        {React.createElement("ins", {
          className: "adsbygoogle",
          style: {
            display: "block",
            width: isSide ? `${SIDE_AD_RAIL_WIDTH}px` : "100%",
            height: isSide ? "600px" : `${TOP_AD_BANNER_HEIGHT}px`,
          },
          "data-ad-client": webConfig.client,
          "data-ad-slot": webConfig.slot,
          "data-full-width-responsive": isSide ? "false" : "true",
        })}
      </View>
    );
  }

  // Native iOS / Android: AdMob BannerAd (requires native dev build; collapses cleanly in Expo Go)
  const admob = registeredNativeAdMob;
  const unitId = getAdMobBannerUnitId(Platform.OS);
  if (!admob || !unitId) {
    return null;
  }

  const { BannerAd, BannerAdSize } = admob;
  return (
    <View
      testID={testID ?? `ad-banner-${placement}`}
      style={[
        styles.slot,
        {
          height,
          width: "100%",
          overflow: "hidden",
        },
      ]}
    >
      <BannerAd
        unitId={unitId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER ?? BannerAdSize.BANNER}
        requestOptions={{ requestNonPersonalizedAdsOnly: true }}
        onAdLoaded={(size?: { height?: number }) => {
          setBannerHeight(Math.max(TOP_AD_BANNER_HEIGHT, Math.ceil(size?.height ?? 0)));
          setLoaded(true);
        }}
        onAdFailedToLoad={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
});
