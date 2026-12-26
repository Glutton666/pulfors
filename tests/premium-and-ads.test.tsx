/**
 * @jest-environment jsdom
 */
import React from "react";
import { render, fireEvent, act } from "@testing-library/react";
import {
  analyzeNoteQueuePremiumAccess,
  createInitialPremiumState,
  getFeatureAccess,
  PREMIUM_ENTITLEMENT_STORAGE_KEY,
  reduceEntitlementOutcome,
  type StoreBillingAdapter,
} from "@/lib/premium-entitlement";
import {
  computeAdLayout,
  getAdMobBannerUnitId,
  isAdSuppressed,
  ADMOB_TEST_BANNER_IDS,
} from "@/lib/ad-layout-policy";
import { PremiumProvider } from "@/contexts/PremiumContext";
import { PremiumModal } from "@/components/PremiumModal";
import type { PracticeEntry } from "@/lib/storage";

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

function makeEntry(overrides: Partial<PracticeEntry> = {}): PracticeEntry {
  return {
    id: overrides.id ?? "e1",
    label: overrides.label ?? "Practice Item",
    mode: "bar",
    bpm: 120,
    beatsPerMeasure: 4,
    beatTypes: ["strong", "normal", "normal", "normal"],
    beatSubdivisions: {},
    barRepeats: {},
    barLoopMode: "loop",
    subdivisionPattern: [],
    createdAt: Date.now(),
    ...overrides,
  };
}

describe("Premium entitlement state machine & policy", () => {
  it("keeps distinct states and preserves verified ownership across transient offline errors", () => {
    const initial = createInitialPremiumState(false);
    expect(initial.status).toBe("checking");
    expect(initial.hasPremium).toBe(false);

    const active = reduceEntitlementOutcome(initial, {
      kind: "active",
      verifiedAt: 1000,
      localizedPrice: "₩9,900",
    });
    expect(active.status).toBe("active");
    expect(active.hasPremium).toBe(true);
    expect(active.localizedPrice).toBe("₩9,900");

    // Transient offline/network error must NEVER revoke an active purchase.
    const offline = reduceEntitlementOutcome(active, {
      kind: "transient_error",
      code: "offline",
      message: "Network unavailable",
    });
    expect(offline.status).toBe("active");
    expect(offline.hasPremium).toBe(true);
    expect(offline.cachedVerifiedActive).toBe(true);

    // Explicit store not_owned after verified ownership transitions to revoked.
    const revoked = reduceEntitlementOutcome(offline, {
      kind: "not_owned",
      verifiedAt: 2000,
    });
    expect(revoked.status).toBe("revoked");
    expect(revoked.hasPremium).toBe(false);
    expect(revoked.cachedVerifiedActive).toBe(false);

    // Pending stays distinct from unpurchased/revoked.
    const pending = reduceEntitlementOutcome(createInitialPremiumState(false), {
      kind: "pending",
      localizedPrice: "₩9,900",
    });
    expect(pending.status).toBe("pending");
    expect(pending.hasPremium).toBe(false);
  });

  it("enforces platform feature access matrix (web unavailable, free app locked, premium allowed)", () => {
    // Web shows the 3 Premium features as grayed-out unavailable buttons (never exposes an unpayable IAP flow).
    expect(getFeatureAccess("staffNotebook", "web", false)).toBe("unavailable");
    expect(getFeatureAccess("lab", "web", false)).toBe("unavailable");
    expect(getFeatureAccess("practiceCamera", "web", false)).toBe("unavailable");

    // Free App shows the 3 entry points as locked.
    expect(getFeatureAccess("staffNotebook", "ios", false)).toBe("locked");
    expect(getFeatureAccess("lab", "android", false)).toBe("locked");
    expect(getFeatureAccess("practiceCamera", "ios", false)).toBe("locked");

    // Premium App unlocks everything without requiring Lab discovery.
    expect(getFeatureAccess("staffNotebook", "ios", true)).toBe("allowed");
    expect(getFeatureAccess("lab", "android", true)).toBe("allowed");
    expect(getFeatureAccess("practiceCamera", "ios", true)).toBe("allowed");
  });

  it("analyzes mixed Note mode queues without mutating or deleting locked Staff Notebook entries", () => {
    const freeItem = makeEntry({ id: "free-1", label: "Beat Practice" });
    const notebookItem = makeEntry({
      id: "nb-1",
      label: "Etude 1",
      queueNotebook: {
        notebookId: "nb-doc-1",
        measuresPerRow: 2,
      } as any,
    });
    const queue = [freeItem, notebookItem];

    const lockedAnalysis = analyzeNoteQueuePremiumAccess(queue, false);
    expect(lockedAnalysis.hasLocked).toBe(true);
    expect(lockedAnalysis.allLocked).toBe(false);
    expect(lockedAnalysis.lockedIndices).toEqual([1]);
    expect(lockedAnalysis.unlockedIndices).toEqual([0]);
    expect(queue).toHaveLength(2); // original queue untouched

    const allLocked = analyzeNoteQueuePremiumAccess([notebookItem], false);
    expect(allLocked.allLocked).toBe(true);
    expect(allLocked.unlockedIndices).toEqual([]);

    const unlocked = analyzeNoteQueuePremiumAccess(queue, true);
    expect(unlocked.hasLocked).toBe(false);
    expect(unlocked.unlockedIndices).toEqual([0, 1]);
  });

  it("keeps store entitlement key isolated from user backup & profile storage", () => {
    expect(PREMIUM_ENTITLEMENT_STORAGE_KEY).toBe("pulfors_store_entitlement_v1");
  });
});

describe("Ad suppression & responsive placement policy", () => {
  const playing = {
    hasPremium: false,
    isPlaying: true,
    noteIsPlaying: false,
    isAudioRecovering: false,
    hasActiveVideoSession: false,
    hasActiveCameraSession: false,
    isPreviewAudioActive: false,
    isKeyboardVisible: false,
    hasBlockingModal: false,
  };

  it("shows ads only while the metronome or the note queue is playing", () => {
    expect(isAdSuppressed(playing)).toBe(false);
    expect(isAdSuppressed({ ...playing, isPlaying: false, noteIsPlaying: true })).toBe(false);
    expect(isAdSuppressed({ ...playing, isPlaying: false })).toBe(true);
  });

  it.each([
    "hasPremium", "isAudioRecovering", "hasActiveVideoSession", "hasActiveCameraSession",
    "isPreviewAudioActive", "isKeyboardVisible", "hasBlockingModal",
  ] as const)("suppresses ads during playback when %s", (signal) => {
    expect(isAdSuppressed({ ...playing, [signal]: true })).toBe(true);
  });

  it("places 1 top banner on App/Narrow Web/Mobile Web and 2 side banners on Wide PC Web", () => {
    // App (iOS / Android)
    expect(computeAdLayout({
      platformOS: "ios", width: 1300, height: 900, suppressed: false, consentGranted: true, slotAvailable: true,
    }).mode).toBe("top");
    expect(computeAdLayout({
      platformOS: "android", width: 412, height: 915, suppressed: false, consentGranted: true, slotAvailable: true,
    }).mode).toBe("top");

    // Wide PC Web -> 2 side banners
    const wideWeb = computeAdLayout({
      platformOS: "web", width: 1280, height: 800, suppressed: false, consentGranted: true, slotAvailable: true,
    });
    expect(wideWeb.mode).toBe("sides");
    expect(wideWeb.sideRailWidth).toBeGreaterThan(0);

    // Narrow PC Web & Mobile Web -> 1 top banner
    expect(computeAdLayout({
      platformOS: "web", width: 960, height: 700, suppressed: false, consentGranted: true, slotAvailable: true,
    }).mode).toBe("top");
    expect(computeAdLayout({
      platformOS: "web", width: 390, height: 844, suppressed: false, consentGranted: true, slotAvailable: true,
    }).mode).toBe("top");

    // Suppressed / unconsented / blocked -> zero dimensions
    // A phone held sideways has no free strip: the banner would cover controls.
    expect(computeAdLayout({
      platformOS: "android", width: 844, height: 390, suppressed: false, consentGranted: true, slotAvailable: true,
    }).mode).toBe("none");

    const collapsed = computeAdLayout({
      platformOS: "web", width: 1280, height: 800, suppressed: true, consentGranted: true, slotAvailable: true,
    });
    expect(collapsed).toEqual({ mode: "none", topBannerHeight: 0, sideRailWidth: 0 });

    // Default test AdMob IDs on native platforms
    expect(getAdMobBannerUnitId("ios")).toBe(ADMOB_TEST_BANNER_IDS.ios);
    expect(getAdMobBannerUnitId("android")).toBe(ADMOB_TEST_BANNER_IDS.android);
    expect(getAdMobBannerUnitId("web")).toBeNull();
  });
});

describe("Native banner slot", () => {
  it("reports the ad's own height once loaded and 0 when it goes", () => {
    const { Platform } = require("react-native");
    const { AdBannerSlot, registerNativeAdMobModule } = require("@/components/AdBannerSlot");
    const origOS = Platform.OS;
    Platform.OS = "android";
    let load: ((size: { width: number; height: number }) => void) | null = null;
    registerNativeAdMobModule({
      BannerAd: (props: any) => { load = props.onAdLoaded; return null; },
      BannerAdSize: { ANCHORED_ADAPTIVE_BANNER: "adaptive" },
    });
    try {
      const heights: number[] = [];
      const onHeightChange = (height: number) => heights.push(height);
      const ui = render(<AdBannerSlot placement="top" visible onHeightChange={onHeightChange} />);
      act(() => load!({ width: 412, height: 63.7 }));
      ui.rerender(<AdBannerSlot placement="top" visible={false} onHeightChange={onHeightChange} />);
      expect(heights).toEqual([0, 64, 0]);
    } finally {
      registerNativeAdMobModule(null);
      Platform.OS = origOS;
    }
  });
});

describe("Unified PremiumModal copy & interaction", () => {
  it("renders mandated Korean copy, collapsed roadmap, disclaimer, custom icon slot, and localized price on App", async () => {
    const adapter: StoreBillingAdapter = {
      fetchProductInfo: async () => ({ productId: "pulfors_lifetime_premium", localizedPrice: "₩9,900" }),
      checkEntitlement: async () => ({ kind: "not_owned", verifiedAt: Date.now(), localizedPrice: "₩9,900" }),
      purchaseLifetime: async () => ({ kind: "active", verifiedAt: Date.now(), localizedPrice: "₩9,900" }),
      restorePurchases: async () => ({ kind: "not_owned", verifiedAt: Date.now() }),
    };

    const { usePremium } = require("@/contexts/PremiumContext");
    function Trigger() {
      const { openPremiumModal } = usePremium();
      return <button data-testid="open-premium" onClick={openPremiumModal}>open</button>;
    }

    // Temporarily render as iOS app
    const { Platform } = require("react-native");
    const origOS = Platform.OS;
    Platform.OS = "ios";
    try {
      const ui = render(
        <PremiumProvider adapter={adapter} platformOverride="ios">
          <Trigger />
          <PremiumModal />
        </PremiumProvider>,
      );

      await act(async () => {
        await Promise.resolve();
      });

      fireEvent.click(ui.getByTestId("open-premium"));

      expect(ui.getByText("PulFors의 다음 단계를 응원해 주세요")).toBeTruthy();
      expect(ui.getByText("지금 바로 열려요 · 1회 결제, 계속 사용")).toBeTruthy();
      expect(ui.getByText("광고 제거: 재생 중에 나오는 배너 광고가 사라져요.")).toBeTruthy();
      expect(ui.getByText("오선 노트 (얼리 액세스): 악보를 쓰고 고치고 재생해요.")).toBeTruthy();
      expect(ui.getByText("연습 촬영 (얼리 액세스): 타임랩스, 60초 다시보기, 연주 영상 촬영")).toBeTruthy();
      expect(
        ui.getByText("실험실 전체: 어시스턴트, 다각형, 드럼킷, 그리고 앞으로 실험실에 추가되는 기능도 모두 포함돼요."),
      ).toBeTruthy();
      expect(
        ui.getByText("얼리 액세스 기능은 아직 다듬는 중이에요. 정식 기능이 되어도 계속 쓸 수 있어요."),
      ).toBeTruthy();

      // Roadmap is collapsed by default
      expect(ui.queryByTestId("premium-roadmap-content")).toBeNull();
      expect(ui.getByTestId("premium-cta-icon-slot")).toBeTruthy();
      expect(ui.getByText("응원하고 열기 · ₩9,900")).toBeTruthy();

      // Expanding roadmap reveals the 3 items + mandatory non-inclusion disclaimer
      fireEvent.click(ui.getByTestId("premium-roadmap-toggle"));
      expect(ui.getByTestId("premium-roadmap-content")).toBeTruthy();
      expect(ui.getByText("개발 방향이며, 이 결제에 포함되지 않아요.")).toBeTruthy();

      // Purchasing closes the modal immediately and unlocks features
      await act(async () => {
        fireEvent.click(ui.getByTestId("premium-purchase-btn"));
        await Promise.resolve();
      });
      expect(ui.queryByTestId("premium-modal")).toBeNull();
    } finally {
      Platform.OS = origOS;
    }
  });

  it("closes PremiumModal and unlocks staffNotebook immediately after restore succeeds", async () => {
    const adapter: StoreBillingAdapter = {
      fetchProductInfo: async () => ({ productId: "pulfors_lifetime_premium", localizedPrice: "₩9,900" }),
      checkEntitlement: async () => ({ kind: "not_owned", verifiedAt: Date.now(), localizedPrice: "₩9,900" }),
      purchaseLifetime: async () => ({ kind: "cancelled" }),
      restorePurchases: async () => ({ kind: "active", verifiedAt: Date.now() }),
    };

    const { usePremium } = require("@/contexts/PremiumContext");
    const latestRequireRef: { current: ((f: "staffNotebook") => boolean) | null } = { current: null };
    function Trigger() {
      const { openPremiumModal, requirePremium } = usePremium();
      latestRequireRef.current = requirePremium;
      return <button data-testid="open-premium" onClick={openPremiumModal}>open</button>;
    }

    const { Platform } = require("react-native");
    const origOS = Platform.OS;
    Platform.OS = "ios";
    try {
      const ui = render(
        <PremiumProvider adapter={adapter} platformOverride="ios">
          <Trigger />
          <PremiumModal />
        </PremiumProvider>,
      );

      await act(async () => {
        await Promise.resolve();
      });

      fireEvent.click(ui.getByTestId("open-premium"));
      expect(ui.getByTestId("premium-modal")).toBeTruthy();

      await act(async () => {
        fireEvent.click(ui.getByTestId("premium-restore-btn"));
        await Promise.resolve();
      });

      expect(ui.queryByTestId("premium-modal")).toBeNull();
      expect(latestRequireRef.current?.("staffNotebook")).toBe(true);
    } finally {
      Platform.OS = origOS;
    }
  });

  it("never renders PremiumModal on Web", () => {
    const { Platform } = require("react-native");
    const origOS = Platform.OS;
    Platform.OS = "web";
    try {
      const ui = render(
        <PremiumProvider platformOverride="web">
          <PremiumModal />
        </PremiumProvider>,
      );
      expect(ui.queryByTestId("premium-modal")).toBeNull();
    } finally {
      Platform.OS = origOS;
    }
  });
});
