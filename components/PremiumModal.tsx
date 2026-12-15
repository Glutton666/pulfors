import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePremium } from "@/contexts/PremiumContext";
import { onAccentColor } from "@/lib/color-contrast";

/**
 * Replaceable custom icon / emoji slot inside the primary Premium CTA button.
 * Swap this component's internals when a custom brand icon or emoji is ready.
 */
export function PremiumCtaIconSlot({ color }: { color: string }) {
  return (
    <View testID="premium-cta-icon-slot" style={styles.ctaIconSlot}>
      <Ionicons name="sparkles" size={16} color={color} />
    </View>
  );
}

export function PremiumModal({
  ctaIcon,
}: {
  /** Optional custom icon/emoji override for the primary purchase CTA slot. */
  ctaIcon?: React.ReactNode;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const {
    state,
    isWeb,
    storeConfigured,
    modalVisible,
    closePremiumModal,
    purchasePremium,
    restorePremium,
  } = usePremium();

  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    if (modalVisible) {
      setRoadmapOpen(false);
      setStatusNotice(null);
    }
  }, [modalVisible]);

  // Web monetization is out of scope — never render an unusable paywall on Web.
  if (isWeb || Platform.OS === "web" || !modalVisible) {
    return null;
  }

  const copy = (key: string) => (t as (section: string, key: string) => string)("premium", key);
  const busy = state.status === "purchasing" || state.status === "restoring";
  const ctaText = state.localizedPrice
    ? `${copy("ctaSupport")} · ${state.localizedPrice}`
    : copy("ctaSupport");

  const handlePurchase = async () => {
    setStatusNotice(null);
    const ok = await purchasePremium();
    if (!ok) {
      setStatusNotice(null);
    }
  };

  const handleRestore = async () => {
    setStatusNotice(null);
    const ok = await restorePremium();
    if (!ok) {
      setStatusNotice(copy("restoreNotFound"));
    }
  };

  const benefits = [
    copy("benefitNoAds"),
    copy("benefitStaffNotebook"),
    copy("benefitPracticeCamera"),
    copy("benefitLabAll"),
  ];

  const roadmapItems = [
    copy("roadmapCloud"),
    copy("roadmapTeacher"),
    copy("roadmapOnlineJam"),
  ];

  const onAccent = onAccentColor(C.accent);

  return (
    <Modal
      visible={modalVisible}
      transparent
      animationType="fade"
      onRequestClose={closePremiumModal}
    >
      <View style={styles.backdrop}>
        <View
          testID="premium-modal"
          accessibilityViewIsModal
          style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}
        >
          <View style={styles.header}>
            <Text testID="premium-modal-title" style={[styles.title, { color: C.text }]}>
              {copy("title")}
            </Text>
            <Pressable
              testID="premium-modal-close-icon"
              accessibilityRole="button"
              accessibilityLabel={copy("close")}
              onPress={closePremiumModal}
              style={[styles.closeIconBtn, { borderColor: C.border }]}
            >
              <Ionicons name="close" size={18} color={C.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.body, { color: C.textSecondary }]}>
              {copy("bodyLine1")}
              {"\n"}
              {copy("bodyLine2")}
            </Text>

            <View style={[styles.sectionBox, { backgroundColor: C.background, borderColor: C.border }]}>
              <Text style={[styles.sectionTitle, { color: C.accent }]}>
                {copy("subtitleImmediate")}
              </Text>
              <View style={styles.list}>
                {benefits.map((line, index) => (
                  <View key={index} style={styles.bulletRow}>
                    <Ionicons name="checkmark-circle" size={16} color={C.accent} style={styles.bulletIcon} />
                    <Text style={[styles.bulletText, { color: C.text }]}>{line}</Text>
                  </View>
                ))}
              </View>
              <Text style={[styles.earlyAccessNote, { color: C.textTertiary }]}>
                {copy("earlyAccessNote")}
              </Text>
            </View>

            {/* Collapsible future directions section (collapsed by default) */}
            <View style={[styles.roadmapBox, { borderColor: C.border, backgroundColor: C.background }]}>
              <Pressable
                testID="premium-roadmap-toggle"
                accessibilityRole="button"
                accessibilityState={{ expanded: roadmapOpen }}
                onPress={() => setRoadmapOpen((prev) => !prev)}
                style={styles.roadmapToggle}
              >
                <Text style={[styles.roadmapToggleText, { color: C.textSecondary }]}>
                  {roadmapOpen ? "▾" : "▸"} {copy("roadmapTitle")}
                </Text>
              </Pressable>
              {roadmapOpen && (
                <View testID="premium-roadmap-content" style={styles.roadmapContent}>
                  {roadmapItems.map((item, idx) => (
                    <Text key={idx} style={[styles.roadmapItem, { color: C.textSecondary }]}>
                      • {item}
                    </Text>
                  ))}
                  <Text
                    testID="premium-roadmap-disclaimer"
                    style={[styles.roadmapDisclaimer, { color: C.textTertiary }]}
                  >
                    {copy("roadmapDisclaimer")}
                  </Text>
                </View>
              )}
            </View>

            {storeConfigured && state.status === "pending" && (
              <Text testID="premium-status-pending" style={[styles.statusText, { color: C.accent }]}>
                {copy("statusPending")}
              </Text>
            )}
            {storeConfigured && state.status === "checking" && (
              <Text testID="premium-status-checking" style={[styles.statusText, { color: C.textSecondary }]}>
                {copy("statusChecking")}
              </Text>
            )}
            {storeConfigured && state.status === "revoked" && (
              <Text testID="premium-status-revoked" style={[styles.statusText, { color: C.textSecondary }]}>
                {copy("statusRevoked")}
              </Text>
            )}
            {storeConfigured && !!state.lastError && (
              <Text testID="premium-status-error" accessibilityRole="alert" style={[styles.statusText, { color: C.danger ?? C.accent }]}>
                {copy("statusError")}
              </Text>
            )}
            {storeConfigured && !!statusNotice && !state.lastError && (
              <Text testID="premium-status-notice" style={[styles.statusText, { color: C.textSecondary }]}>
                {statusNotice}
              </Text>
            )}
          </ScrollView>

          <View style={styles.actions}>
            {storeConfigured ? (
              <>
                <Pressable
                  testID="premium-purchase-btn"
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void handlePurchase()}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    {
                      backgroundColor: C.accent,
                      opacity: busy ? 0.6 : pressed ? 0.82 : 1,
                    },
                  ]}
                >
                  {state.status === "purchasing" ? (
                    <ActivityIndicator size="small" color={onAccent} />
                  ) : (
                    <>
                      {ctaIcon ?? <PremiumCtaIconSlot color={onAccent} />}
                      <Text style={[styles.primaryBtnText, { color: onAccent }]}>
                        {ctaText}
                      </Text>
                    </>
                  )}
                </Pressable>

                <View style={styles.secondaryRow}>
                  <Pressable
                    testID="premium-restore-btn"
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void handleRestore()}
                    style={({ pressed }) => [
                      styles.secondaryBtn,
                      { borderColor: C.border, opacity: busy ? 0.55 : pressed ? 0.72 : 1 },
                    ]}
                  >
                    <Text style={[styles.secondaryBtnText, { color: C.text }]}>
                      {state.status === "restoring" ? copy("statusRestoring") : copy("restore")}
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="premium-close-btn"
                    accessibilityRole="button"
                    onPress={closePremiumModal}
                    style={({ pressed }) => [
                      styles.secondaryBtn,
                      { borderColor: C.border, opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <Text style={[styles.secondaryBtnText, { color: C.textSecondary }]}>
                      {copy("close")}
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View
                  testID="premium-store-preparing"
                  style={[styles.preparingBox, { backgroundColor: C.background, borderColor: C.border }]}
                >
                  <Ionicons name="time-outline" size={16} color={C.textSecondary} />
                  <Text style={[styles.preparingText, { color: C.textSecondary }]}>
                    {copy("storePreparing")}
                  </Text>
                </View>
                <Pressable
                  testID="premium-close-btn"
                  accessibilityRole="button"
                  onPress={closePremiumModal}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    styles.fullWidthBtn,
                    { borderColor: C.border, opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Text style={[styles.secondaryBtnText, { color: C.textSecondary }]}>
                    {copy("close")}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(5,7,10,0.74)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  card: {
    width: "100%",
    maxWidth: 460,
    maxHeight: "90%",
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: "700",
    lineHeight: 24,
  },
  closeIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: { flexShrink: 1 },
  scrollContent: { gap: 12, paddingBottom: 4 },
  body: { fontSize: 13.5, lineHeight: 20 },
  sectionBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
    gap: 9,
  },
  sectionTitle: { fontSize: 13, fontWeight: "700" },
  list: { gap: 8 },
  bulletRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  bulletIcon: { marginTop: 2 },
  bulletText: { flex: 1, fontSize: 13, lineHeight: 19 },
  earlyAccessNote: { fontSize: 11.5, lineHeight: 17, marginTop: 2 },
  roadmapBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  roadmapToggle: {
    minHeight: 42,
    paddingHorizontal: 13,
    paddingVertical: 10,
    justifyContent: "center",
  },
  roadmapToggleText: { fontSize: 13, fontWeight: "600" },
  roadmapContent: {
    paddingHorizontal: 13,
    paddingBottom: 12,
    gap: 6,
  },
  roadmapItem: { fontSize: 12.5, lineHeight: 18 },
  roadmapDisclaimer: { fontSize: 11.5, lineHeight: 16, marginTop: 4, fontWeight: "600" },
  statusText: { fontSize: 12, lineHeight: 17 },
  actions: { gap: 8, paddingTop: 2 },
  primaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  ctaIconSlot: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: { fontSize: 14.5, fontWeight: "700" },
  secondaryRow: { flexDirection: "row", gap: 8 },
  secondaryBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  secondaryBtnText: { fontSize: 13, fontWeight: "600" },
  fullWidthBtn: { flex: 0, width: "100%" },
  preparingBox: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  preparingText: { fontSize: 13.5, fontWeight: "600" },
});
