/* eslint-disable import/export -- the local getFeatureAccess replaces the re-exported one on purpose */
import type { FeatureAccess } from "@/lib/premium-entitlement";

export * from "@/lib/premium-entitlement";

// scripts/prepare-web-hosting.mjs looks for this text and refuses to prepare a
// build that has it for the public address. Keep the two in step.
(globalThis as Record<string, unknown>).__pulforsBuild = "pulfors-dev-web-unlocked";

/**
 * Replaces lib/premium-entitlement in the developer web build only (see
 * metro.config.js). Every Premium feature is open, purchase state is untouched.
 */
export function getFeatureAccess(): FeatureAccess {
  return "allowed";
}
