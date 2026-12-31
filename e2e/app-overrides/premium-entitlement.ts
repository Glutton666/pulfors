/* eslint-disable import/export -- the local getFeatureAccess replaces the re-exported one on purpose */
import {
  getFeatureAccess as realGetFeatureAccess,
  type FeatureAccess,
  type PremiumFeature,
} from "@/lib/premium-entitlement";

export * from "@/lib/premium-entitlement";

/**
 * Replaces lib/premium-entitlement in the E2E server only (see metro.config.js).
 * The web app keeps Premium features closed, so without this no browser test
 * could reach the staff notebook. A page still sees the real, closed web app
 * unless the test calls unlockPremium().
 */
export function getFeatureAccess(
  feature: PremiumFeature,
  platformOS: string,
  hasPremium: boolean,
): FeatureAccess {
  if (globalThis.localStorage?.getItem("pulfors_e2e_premium") === "1") return "allowed";
  return realGetFeatureAccess(feature, platformOS, hasPremium);
}
