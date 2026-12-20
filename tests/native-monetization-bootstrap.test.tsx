/**
 * @jest-environment jsdom
 */
import React from "react";
import { readFileSync } from "node:fs";
import { render, fireEvent, act } from "@testing-library/react";
import {
  bootstrapNativeMonetization,
  resetNativeMonetizationBootstrapForTest,
} from "@/lib/native-monetization-bootstrap";
import { PremiumProvider, usePremium } from "@/contexts/PremiumContext";
import { PremiumModal } from "@/components/PremiumModal";

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { executionEnvironment: "standalone", appOwnership: null },
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: () => null,
}));

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    colors: {
      background: "#0B0F15",
      surface: "#121822",
      surfaceLight: "#1A2230",
      border: "#263042",
      text: "#F3F5F8",
      textSecondary: "#9AA5B8",
      textTertiary: "#6F7B90",
      accent: "#3B82F6",
      accentDim: "rgba(59,130,246,0.16)",
      danger: "#EF4444",
    },
  }),
}));

jest.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => {
    const { translations: mockTranslations } = require("@/lib/i18n.data");
    return {
      language: "ko",
      t: (section: string, key: string) =>
        (mockTranslations as Record<string, Record<string, { ko: string; en: string }>>)[section]?.[key]?.ko ?? key,
    };
  },
}));

describe("Native monetization bootstrap", () => {
  beforeEach(() => {
    resetNativeMonetizationBootstrapForTest();
  });

  it("registers RevenueCat and AdMob once on native startup after UMP consent succeeds", async () => {
    const order: string[] = [];
    const registerPurchases = jest.fn(() => order.push("registerPurchases"));
    const registerAdMob = jest.fn(() => order.push("registerAdMob"));
    const initialize = jest.fn(async () => { order.push("mobileAds.initialize"); });
    const gatherConsent = jest.fn(async () => {
      order.push("AdsConsent.gatherConsent");
      return { canRequestAds: true, status: "OBTAINED" };
    });

    const mockPurchases = { configure: jest.fn() };
    const mockAdMob = {
      default: () => ({ initialize }),
      BannerAd: () => null,
      BannerAdSize: { BANNER: "BANNER" },
      AdsConsent: { gatherConsent },
    };

    const first = await bootstrapNativeMonetization({
      platformOS: "ios",
      isExpoGo: false,
      loadPurchases: () => mockPurchases,
      loadAdMob: () => mockAdMob,
      registerPurchases,
      registerAdMob,
    });
    // Second call must be a no-op (one-shot startup guard).
    const second = await bootstrapNativeMonetization({
      platformOS: "ios",
      isExpoGo: false,
      loadPurchases: () => mockPurchases,
      loadAdMob: () => mockAdMob,
      registerPurchases,
      registerAdMob,
    });

    expect(first).toEqual({
      skipped: false,
      purchasesRegistered: true,
      adMobRegistered: true,
      canRequestAds: true,
    });
    expect(second).toEqual(first);
    expect(registerPurchases).toHaveBeenCalledTimes(1);
    expect(registerPurchases).toHaveBeenCalledWith(mockPurchases);
    expect(registerAdMob).toHaveBeenCalledTimes(1);
    expect(registerAdMob).toHaveBeenCalledWith(mockAdMob);
    expect(gatherConsent).toHaveBeenCalledTimes(1);
    expect(initialize).toHaveBeenCalledTimes(1);
    // UMP consent must complete before MobileAds initialization and banner registration.
    expect(order.indexOf("AdsConsent.gatherConsent")).toBeLessThan(order.indexOf("mobileAds.initialize"));
    expect(order.indexOf("mobileAds.initialize")).toBeLessThan(order.indexOf("registerAdMob"));
  });

  it("does not register AdMob when UMP consent reports canRequestAds=false", async () => {
    const registerAdMob = jest.fn();
    const initialize = jest.fn(async () => {});
    const mockAdMob = {
      default: () => ({ initialize }),
      BannerAd: () => null,
      BannerAdSize: { BANNER: "BANNER" },
      AdsConsent: {
        gatherConsent: jest.fn(async () => ({ canRequestAds: false, status: "REQUIRED" })),
      },
    };

    const res = await bootstrapNativeMonetization({
      platformOS: "android",
      isExpoGo: false,
      loadPurchases: () => null,
      loadAdMob: () => mockAdMob,
      registerPurchases: jest.fn(),
      registerAdMob,
    });

    expect(res.adMobRegistered).toBe(false);
    expect(res.canRequestAds).toBe(false);
    expect(initialize).not.toHaveBeenCalled();
    expect(registerAdMob).toHaveBeenCalledWith(null);
  });

  it("skips loading native SDKs on Web and in Expo Go", async () => {
    const loadPurchases = jest.fn();
    const loadAdMob = jest.fn();

    const webRes = await bootstrapNativeMonetization({
      platformOS: "web",
      isExpoGo: false,
      loadPurchases,
      loadAdMob,
    });
    expect(webRes.skipped).toBe(true);
    expect(loadPurchases).not.toHaveBeenCalled();
    expect(loadAdMob).not.toHaveBeenCalled();

    resetNativeMonetizationBootstrapForTest();
    const expoGoRes = await bootstrapNativeMonetization({
      platformOS: "ios",
      isExpoGo: true,
      loadPurchases,
      loadAdMob,
    });
    expect(expoGoRes.skipped).toBe(true);
    expect(loadPurchases).not.toHaveBeenCalled();
    expect(loadAdMob).not.toHaveBeenCalled();
  });

  it("never crashes when native modules are missing or throw during load", async () => {
    const registerPurchases = jest.fn();
    const registerAdMob = jest.fn();

    const res = await bootstrapNativeMonetization({
      platformOS: "android",
      isExpoGo: false,
      loadPurchases: () => {
        throw new Error("Native RNPurchases missing");
      },
      loadAdMob: () => {
        throw new Error("Native RNGoogleMobileAds missing");
      },
      registerPurchases,
      registerAdMob,
    });

    expect(res).toEqual({
      skipped: false,
      purchasesRegistered: false,
      adMobRegistered: false,
      canRequestAds: false,
    });
    expect(registerPurchases).not.toHaveBeenCalled();
    expect(registerAdMob).toHaveBeenCalledWith(null);
  });

  it("shows preparing notice instead of a dead purchase button when RevenueCat key is missing", async () => {
    const origIos = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;
    delete process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;

    function Trigger() {
      const { openPremiumModal } = usePremium();
      return (
        <button data-testid="open-premium-missing-key" onClick={openPremiumModal}>
          open
        </button>
      );
    }

    const { Platform } = require("react-native");
    const origOS = Platform.OS;
    Platform.OS = "ios";
    try {
      const ui = render(
        <PremiumProvider platformOverride="ios">
          <Trigger />
          <PremiumModal />
        </PremiumProvider>,
      );

      await act(async () => {
        await Promise.resolve();
      });

      fireEvent.click(ui.getByTestId("open-premium-missing-key"));

      expect(ui.getByTestId("premium-store-preparing")).toBeTruthy();
      expect(ui.getByText("스토어 연결을 준비하고 있어요.")).toBeTruthy();
      expect(ui.queryByTestId("premium-purchase-btn")).toBeNull();
      expect(ui.queryByTestId("premium-restore-btn")).toBeNull();
      expect(ui.getByTestId("premium-close-btn")).toBeTruthy();
    } finally {
      Platform.OS = origOS;
      if (origIos !== undefined) process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY = origIos;
    }
  });

  it("configures AdMob plugin app IDs in app.json without overriding iOS permission text", () => {
    const appJson = JSON.parse(readFileSync("app.json", "utf8")).expo;
    const admobPlugin = appJson.plugins.find(
      (p: unknown) => Array.isArray(p) && p[0] === "react-native-google-mobile-ads",
    );
    expect(admobPlugin).toBeTruthy();
    expect(admobPlugin[1].androidAppId).toMatch(/^ca-app-pub-\d+~\d+$/);
    expect(admobPlugin[1].iosAppId).toMatch(/^ca-app-pub-\d+~\d+$/);
    expect(admobPlugin[1].userTrackingUsageDescription).toBeUndefined();
    expect(appJson.ios.infoPlist.NSUserTrackingUsageDescription).toEqual(expect.any(String));
  });
});
