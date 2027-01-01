import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
} from "react-native";
import { AnimatedSlideModal } from "@/components/AnimatedModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { Radius, Spacing, FontSize } from "@/constants/tokens";
import { isScreenHidden } from "@/lib/screen-hidden";
import { getScheduledPreparationDelay } from "@/lib/scheduled-start";
import { reserveStart, type StartGate } from "@/lib/sync/start-gate";
import { SetupWizard } from "@/components/setup/SetupWizard";
import { useSetupDraft } from "@/hooks/useSetupDraft";

export interface ScheduledStartModalProps {
  visible: boolean;
  onClose: () => void;
  bpm: number;
  beatsPerMeasure: number;
  onScheduled: (params: { start: StartGate }) => void;
  onCancelScheduled?: () => void;
}

const OFFSET_STEP = 50;
const OFFSET_MAX = 2000;

function getDefaultTarget(): { h: number; m: number; s: number } {
  const now = new Date();
  now.setSeconds(now.getSeconds() + 60);
  return { h: now.getHours(), m: now.getMinutes(), s: now.getSeconds() };
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function formatRemaining(ms: number) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  return `${pad2(m)}:${pad2(s)}`;
}

function formatOffset(ms: number): string {
  if (ms === 0) return "0 ms";
  return (ms > 0 ? "+" : "") + ms + " ms";
}

interface SpinnerProps {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  accent: string;
  text: string;
  border: string;
  surface: string;
}

function Spinner({ value, min, max, onChange, label, accent, text, border, surface }: SpinnerProps) {
  const inc = () => onChange(value >= max ? min : value + 1);
  const dec = () => onChange(value <= min ? max : value - 1);
  return (
    <View style={spinnerStyles.col}>
      <Text style={[spinnerStyles.label, { color: text + "88" }]}>{label}</Text>
      <Pressable
        onPress={inc}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`${label} increase`}
        accessibilityValue={{ now: value, min, max }}
        accessibilityState={{ disabled: false }}
        style={[spinnerStyles.chevron, { borderColor: border, backgroundColor: surface }]}
      >
        <Ionicons name="chevron-up" size={20} color={accent} />
      </Pressable>
      <View style={[spinnerStyles.valueBox, { borderColor: border, backgroundColor: surface }]}>
        <Text style={[spinnerStyles.value, { color: text }]}>{pad2(value)}</Text>
      </View>
      <Pressable
        onPress={dec}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`${label} decrease`}
        accessibilityValue={{ now: value, min, max }}
        accessibilityState={{ disabled: false }}
        style={[spinnerStyles.chevron, { borderColor: border, backgroundColor: surface }]}
      >
        <Ionicons name="chevron-down" size={20} color={accent} />
      </Pressable>
    </View>
  );
}

const spinnerStyles = StyleSheet.create({
  col: {
    alignItems: "center" as const,
    gap: Spacing.xs,
  },
  label: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.caption,
    marginBottom: Spacing.xxs,
  },
  chevron: {
    width: 44,
    minWidth: 44,
    minHeight: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  valueBox: {
    width: 60,
    height: 52,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  value: {
    fontFamily: "SpaceMono_400Regular",
    fontSize: 28,
  },
});

export function ScheduledStartModal({
  visible,
  onClose,
  bpm,
  beatsPerMeasure,
  onScheduled,
  onCancelScheduled,
}: ScheduledStartModalProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(C), [C]);
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const webBottomInset = Platform.OS === "web" ? 34 : 0;

  const [targetH, setTargetH] = useState(0);
  const [targetM, setTargetM] = useState(0);
  const [targetS, setTargetS] = useState(0);
  const [offsetMs, setOffsetMs] = useState(0);
  const [nowStr, setNowStr] = useState("");
  const [pastError, setPastError] = useState(false);
  /** The last reservation was called off because loading took too long. */
  const [missed, setMissed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const reservedRef = useRef<ReturnType<typeof reserveStart> | null>(null);
  const [counting, setCounting] = useState(false);
  const [countdownMs, setCountdownMs] = useState(0);
  const [wizardStep, setWizardStep] = useState(0);
  const restoredDraft = useRef(false);
  const scheduleDraft = useSetupDraft<{ h: number; m: number; s: number; offset: number; step?: number }>({
    id: "scheduled-start",
    enabled: visible && !counting,
    snapshot: { h: targetH, m: targetM, s: targetS, offset: offsetMs, step: wizardStep },
    restore: value => {
      restoredDraft.current = true;
      setTargetH(value.h); setTargetM(value.m); setTargetS(value.s); setOffsetMs(value.offset);
      setWizardStep(value.step === 1 ? 1 : 0);
    },
    validate: (value): value is { h: number; m: number; s: number; offset: number } =>
      !!value && typeof value === "object" && Number.isInteger((value as {h?: number}).h) && (value as {h:number}).h >= 0 && (value as {h:number}).h <= 23 &&
      Number.isInteger((value as {m?: number}).m) && (value as {m:number}).m >= 0 && (value as {m:number}).m <= 59 &&
      Number.isInteger((value as {s?: number}).s) && (value as {s:number}).s >= 0 && (value as {s:number}).s <= 59 &&
      Number.isInteger((value as {offset?: number}).offset) && Math.abs((value as {offset:number}).offset) <= OFFSET_MAX,
  });

  const clockTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fireTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prepareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reservationActiveRef = useRef(false);
  const onCancelScheduledRef = useRef(onCancelScheduled);
  onCancelScheduledRef.current = onCancelScheduled;

  const clearAll = useCallback(() => {
    if (clockTimerRef.current) { clearInterval(clockTimerRef.current); clockTimerRef.current = null; }
    if (tickTimerRef.current) { clearInterval(tickTimerRef.current); tickTimerRef.current = null; }
    if (fireTimerRef.current) { clearTimeout(fireTimerRef.current); fireTimerRef.current = null; }
    if (prepareTimerRef.current) { clearTimeout(prepareTimerRef.current); prepareTimerRef.current = null; }
    reservedRef.current?.cancel();
    reservedRef.current = null;
  }, []);

  const updateNow = useCallback(() => {
    const now = new Date();
    setNowStr(`${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`);
  }, []);

  useEffect(() => {
    if (visible && !counting) {
      if (!restoredDraft.current) {
        const def = getDefaultTarget();
        setTargetH(def.h);
        setTargetM(def.m);
        setTargetS(def.s);
        setOffsetMs(0);
      }
      setPastError(false);
      setWizardStep(0);
      updateNow();
      clockTimerRef.current = setInterval(updateNow, 1000);
    }
    if (!visible) {
      clearAll();
      setCounting(false);
      setCountdownMs(0);
      setPastError(false);
      restoredDraft.current = false;
    }
    return () => {
      if (clockTimerRef.current) { clearInterval(clockTimerRef.current); clockTimerRef.current = null; }
    };
  }, [visible, counting, clearAll, updateNow]);

  useEffect(() => {
    if (!visible && reservationActiveRef.current) {
      reservationActiveRef.current = false;
      onCancelScheduledRef.current?.();
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      clearAll();
      if (reservationActiveRef.current) {
        reservationActiveRef.current = false;
        onCancelScheduledRef.current?.();
      }
    };
  }, [clearAll]);

  const cancelRef = useRef<() => void>(() => {});
  const computeFireAt = useCallback((): number | null => {
    const now = new Date();
    const target = new Date(now);
    target.setHours(targetH, targetM, targetS, 0);
    const rawFireAt = target.getTime() + offsetMs;
    if (rawFireAt <= Date.now() + 500) {
      target.setDate(target.getDate() + 1);
      const nextFireAt = target.getTime() + offsetMs;
      if (nextFireAt <= Date.now() + 500) return null;
      return nextFireAt;
    }
    return rawFireAt;
  }, [targetH, targetM, targetS, offsetMs]);

  const handleStart = useCallback(() => {
    clearAll();
    const fireAt = computeFireAt();
    if (!fireAt) {
      setPastError(true);
      return;
    }
    setPastError(false);
    setMissed(false);
    setLoaded(false);
    reservationActiveRef.current = true;
    const delayMs = fireAt - Date.now();
    const startAtPerf =
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now() + delayMs
        : Date.now() + delayMs;

    setCounting(true);
    setCountdownMs(delayMs);

    tickTimerRef.current = setInterval(() => {
      const remaining = fireAt - Date.now();
      if (!isScreenHidden() || remaining <= 50) setCountdownMs(Math.max(0, remaining));
      if (remaining <= 50) {
        clearInterval(tickTimerRef.current!);
        tickTimerRef.current = null;
      }
    }, 250);

    const beginPreparation = () => {
      prepareTimerRef.current = null;
      // The sheet covers the player, so only a file can be played ahead of time here.
      reservedRef.current = reserveStart(startAtPerf, {
        onReady: () => setLoaded(true),
        onMissed: () => { reservedRef.current = null; cancelRef.current(); setMissed(true); },
      }, true);
      onScheduled({ start: reservedRef.current.gate });
    };
    const prepareDelayMs = getScheduledPreparationDelay(delayMs);
    if (prepareDelayMs === 0) {
      beginPreparation();
    } else {
      prepareTimerRef.current = setTimeout(beginPreparation, prepareDelayMs);
    }

    fireTimerRef.current = setTimeout(() => {
      fireTimerRef.current = null;
      reservedRef.current = null;
      clearAll();
      setCounting(false);
      reservationActiveRef.current = false;
      onClose();
    }, delayMs);
  }, [computeFireAt, clearAll, onScheduled, onClose]);

  const handleCancel = useCallback(() => {
    clearAll();
    reservationActiveRef.current = false;
    onCancelScheduledRef.current?.();
    setCounting(false);
    setCountdownMs(0);
    updateNow();
    clockTimerRef.current = setInterval(updateNow, 1000);
  }, [clearAll, updateNow]);

  cancelRef.current = handleCancel;

  const incOffset = useCallback(() => {
    setOffsetMs((v) => Math.min(OFFSET_MAX, v + OFFSET_STEP));
    setPastError(false);
  }, []);

  const decOffset = useCallback(() => {
    setOffsetMs((v) => Math.max(-OFFSET_MAX, v - OFFSET_STEP));
    setPastError(false);
  }, []);

  const resetOffset = useCallback(() => {
    setOffsetMs(0);
    setPastError(false);
  }, []);
  const requestClose = useCallback(async () => {
    if (counting) { handleCancel(); return; }
    try { await scheduleDraft.flush(); onClose(); }
    catch { setPastError(true); }
  }, [counting, handleCancel, scheduleDraft, onClose]);
  const finishSchedule = useCallback(async () => {
    if (!computeFireAt()) { setPastError(true); return; }
    try {
      await scheduleDraft.clear();
      setWizardStep(0);
      handleStart();
    } catch { setPastError(true); }
  }, [scheduleDraft, handleStart, computeFireAt]);

  return (
    <AnimatedSlideModal visible={visible} transparent onRequestClose={() => void requestClose()}>
      <View style={styles.overlay}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: C.background,
              borderColor: C.border,
              paddingTop: (insets.top || webTopInset) + 16,
              paddingBottom: 24 + (insets.bottom || webBottomInset),
            },
          ]}
        >
          <View style={styles.header}>
            <View style={{ width: 26 }} />
            <Text style={[styles.headerTitle, { color: C.text }]}>{t("scheduledStart", "title")}</Text>
            <Pressable
              onPress={() => void requestClose()}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={counting ? t("scheduledStart", "cancel") : t("scheduledStart", "close")}
              accessibilityState={{ disabled: false }}
              style={styles.closeButton}
              testID="scheduled-start-close"
            >
              <Ionicons name="close" size={26} color={C.text} />
            </Pressable>
          </View>

          <View style={[styles.body, !counting && styles.setupBody]}>
            {!counting ? (
              <SetupWizard
                draftLoadFailed={scheduleDraft.error === "draft-load"}
                testID="scheduled-start-wizard"
                step={wizardStep}
                steps={[{
                  id: "schedule",
                  title: t("scheduledStart", "targetTimeLabel"),
                  summary: `${pad2(targetH)}:${pad2(targetM)}:${pad2(targetS)} · ${formatOffset(offsetMs)}`,
                  content: null,
                }]}
                onStepChange={setWizardStep}
                onComplete={() => void finishSchedule()}
                onDiscard={async () => {
                  try { await scheduleDraft.clear(); setWizardStep(0); onClose(); }
                  catch { setPastError(true); }
                }}
                busy={!scheduleDraft.ready || !!scheduleDraft.error}
                error={pastError ? t("scheduledStart", "pastTimeError") : scheduleDraft.error ? t("scheduledStart", "pastTimeError") : undefined}
                completeLabel={t("scheduledStart", "start")}
                review={<View style={{ gap: Spacing.md }}>
                  <Text style={{ color: C.text, fontFamily: "SpaceMono_400Regular", fontSize: 30, textAlign: "center" }}>
                    {pad2(targetH)}:{pad2(targetM)}:{pad2(targetS)}
                  </Text>
                  <Text style={{ color: C.textSecondary, textAlign: "center" }}>
                    {formatOffset(offsetMs)} · {t("scheduledStart", "settingsSummary").replace("%bpm", String(bpm)).replace("%meter", String(beatsPerMeasure))}
                  </Text>
                  {!!pastError && <Text accessibilityRole="alert" style={{ color: C.danger }}>{t("scheduledStart", "pastTimeError")}</Text>}
                </View>}
              >
                <View style={styles.scrollContent} pointerEvents={scheduleDraft.ready && !scheduleDraft.error ? "auto" : "none"}>
                  <View style={styles.nowRow}>
                    <Text style={[styles.nowLabel, { color: C.textTertiary }]}>{t("scheduledStart", "nowLabel")}</Text>
                    <Text style={[styles.nowTime, { color: C.textSecondary }]}>{nowStr}</Text>
                  </View>

                  <Text style={[styles.sectionLabel, { color: C.text }]}>
                    {t("scheduledStart", "targetTimeLabel")}
                  </Text>

                  <View style={styles.spinnerRow}>
                    <Spinner
                      value={targetH} min={0} max={23}
                      onChange={(v) => { setTargetH(v); setPastError(false); }}
                      label={t("scheduledStart", "hourLabel")}
                      accent={C.accent} text={C.text} border={C.border} surface={C.surface}
                    />
                    <Text style={[styles.colon, { color: C.text }]}>:</Text>
                    <Spinner
                      value={targetM} min={0} max={59}
                      onChange={(v) => { setTargetM(v); setPastError(false); }}
                      label={t("scheduledStart", "minLabel")}
                      accent={C.accent} text={C.text} border={C.border} surface={C.surface}
                    />
                    <Text style={[styles.colon, { color: C.text }]}>:</Text>
                    <Spinner
                      value={targetS} min={0} max={59}
                      onChange={(v) => { setTargetS(v); setPastError(false); }}
                      label={t("scheduledStart", "secLabel")}
                      accent={C.accent} text={C.text} border={C.border} surface={C.surface}
                    />
                  </View>

                  <View style={styles.offsetRow}>
                    <Text style={[styles.offsetLabel, { color: C.textSecondary }]}>
                      {t("scheduledStart", "offsetLabel")}
                    </Text>
                    <View style={styles.offsetControls}>
                      <Pressable
                        onPress={decOffset}
                        hitSlop={8}
                        style={[styles.offsetBtn, { borderColor: C.border, backgroundColor: C.surface }]}
                        testID="offset-dec"
                        accessibilityRole="button"
                        accessibilityLabel={t("scheduledStart", "offsetDecrease")}
                        accessibilityValue={{ now: offsetMs, min: -OFFSET_MAX, max: OFFSET_MAX, text: formatOffset(offsetMs) }}
                        accessibilityState={{ disabled: offsetMs <= -OFFSET_MAX }}
                      >
                        <Ionicons name="remove" size={16} color={C.text} />
                      </Pressable>
                      <Pressable
                        onPress={resetOffset}
                        style={[styles.offsetValue, { borderColor: offsetMs !== 0 ? C.accent : C.border, backgroundColor: C.surface }]}
                        testID="offset-value"
                        accessibilityRole="button"
                        accessibilityLabel={t("scheduledStart", "offsetReset")}
                        accessibilityValue={{ now: offsetMs, min: -OFFSET_MAX, max: OFFSET_MAX, text: formatOffset(offsetMs) }}
                        accessibilityState={{ disabled: offsetMs === 0 }}
                      >
                        <Text style={[styles.offsetValueText, { color: offsetMs !== 0 ? C.accent : C.textSecondary }]}>
                          {formatOffset(offsetMs)}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={incOffset}
                        hitSlop={8}
                        style={[styles.offsetBtn, { borderColor: C.border, backgroundColor: C.surface }]}
                        testID="offset-inc"
                        accessibilityRole="button"
                        accessibilityLabel={t("scheduledStart", "offsetIncrease")}
                        accessibilityValue={{ now: offsetMs, min: -OFFSET_MAX, max: OFFSET_MAX, text: formatOffset(offsetMs) }}
                        accessibilityState={{ disabled: offsetMs >= OFFSET_MAX }}
                      >
                        <Ionicons name="add" size={16} color={C.text} />
                      </Pressable>
                    </View>
                    <Text style={[styles.offsetHint, { color: C.textTertiary }]}>
                      {t("scheduledStart", "offsetHint")}
                    </Text>
                  </View>

                  {(pastError || missed) && (
                    <Text style={[styles.errorText, { color: C.danger }]} testID="scheduled-start-error">
                      {t("scheduledStart", missed ? "missed" : "pastTimeError")}
                    </Text>
                  )}

                  <Text style={[styles.summaryText, { color: C.textSecondary }]}>
                    {t("scheduledStart", "settingsSummary")
                      .replace("%bpm", String(bpm))
                      .replace("%meter", String(beatsPerMeasure))}
                  </Text>
                </View>
              </SetupWizard>
            ) : (
              <View style={styles.countdownBox}>
                <Text style={[styles.countdownLabel, { color: C.textSecondary }]}>
                  {t("scheduledStart", "countdownInfo")
                    .replace("%bpm", String(bpm))
                    .replace("%meter", String(beatsPerMeasure))}
                </Text>
                <Text style={[styles.targetTimeText, { color: C.textTertiary }]}>
                  {pad2(targetH)}:{pad2(targetM)}:{pad2(targetS)}
                  {offsetMs !== 0 && (
                    <Text style={{ fontSize: FontSize.small }}>{"  "}{formatOffset(offsetMs)}</Text>
                  )}
                </Text>
                <Text style={[styles.countdown, { color: C.accent }]} testID="scheduled-start-countdown">
                  {formatRemaining(countdownMs)}
                </Text>
                <Text style={{ color: C.textSecondary, textAlign: "center" }} testID="scheduled-start-loading">
                  {t("scheduledStart", loaded ? "loaded" : "loading")}
                </Text>
                <Pressable
                  style={({ pressed }) => [styles.secondaryBtn, { borderColor: C.border, backgroundColor: C.surface }, pressed && { opacity: 0.85 }]}
                  onPress={handleCancel}
                  testID="scheduled-start-cancel"
                >
                  <Text style={[styles.secondaryBtnText, { color: C.text }]}>{t("scheduledStart", "cancel")}</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </View>
    </AnimatedSlideModal>
  );
}

const makeStyles = (C: any) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.5)",
    },
    sheet: {
      flex: 1,
      borderTopWidth: 1,
    },
    header: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      paddingHorizontal: Spacing.lg,
      paddingBottom: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
    },
    headerTitle: {
      fontFamily: "SpaceGrotesk_600SemiBold",
      fontSize: FontSize.subtitle,
    },
    closeButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: "center" as const,
      justifyContent: "center" as const,
    },
    setupBody: {
      paddingHorizontal: Spacing.lg,
      paddingTop: Spacing.sm,
    },
    body: {
      flex: 1,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      paddingVertical: Spacing.lg,
      gap: Spacing.lg,
    },
    bottomBar: {
      paddingHorizontal: Spacing.lg,
      paddingTop: Spacing.md,
      paddingBottom: Spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    nowRow: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: Spacing.sm,
    },
    nowLabel: {
      fontFamily: "SpaceGrotesk_400Regular",
      fontSize: FontSize.small,
    },
    nowTime: {
      fontFamily: "SpaceMono_400Regular",
      fontSize: FontSize.small,
    },
    sectionLabel: {
      fontFamily: "SpaceGrotesk_500Medium",
      fontSize: FontSize.body,
    },
    spinnerRow: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      gap: Spacing.sm,
    },
    colon: {
      fontFamily: "SpaceGrotesk_700Bold",
      fontSize: 28,
      marginTop: 24,
    },
    offsetRow: {
      gap: Spacing.xs,
    },
    offsetLabel: {
      fontFamily: "SpaceGrotesk_500Medium",
      fontSize: FontSize.small,
    },
    offsetControls: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: Spacing.sm,
    },
    offsetBtn: {
      width: 36,
      minWidth: 44,
      minHeight: 44,
      borderRadius: Radius.md,
      borderWidth: 1,
      alignItems: "center" as const,
      justifyContent: "center" as const,
    },
    offsetValue: {
      flex: 1,
      minHeight: 44,
      borderRadius: Radius.md,
      borderWidth: 1,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      paddingHorizontal: Spacing.sm,
    },
    offsetValueText: {
      fontFamily: "SpaceMono_400Regular",
      fontSize: FontSize.small,
    },
    offsetHint: {
      fontFamily: "SpaceGrotesk_400Regular",
      fontSize: FontSize.caption,
    },
    errorText: {
      fontFamily: "SpaceGrotesk_400Regular",
      fontSize: FontSize.small,
    },
    summaryText: {
      fontFamily: "SpaceGrotesk_400Regular",
      fontSize: FontSize.small,
    },
    primaryBtn: {
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.md,
      alignItems: "center" as const,
    },
    primaryBtnText: {
      fontFamily: "SpaceGrotesk_600SemiBold",
      fontSize: FontSize.body,
      color: "#fff",
    },
    countdownBox: {
      flex: 1,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      gap: Spacing.lg,
    },
    countdownLabel: {
      fontFamily: "SpaceGrotesk_400Regular",
      fontSize: FontSize.body,
    },
    targetTimeText: {
      fontFamily: "SpaceMono_400Regular",
      fontSize: FontSize.subtitle,
    },
    countdown: {
      fontFamily: "SpaceGrotesk_700Bold",
      fontSize: 72,
      textAlign: "center" as const,
    },
    secondaryBtn: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: Spacing.xs,
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.xl,
      borderRadius: Radius.md,
      borderWidth: 1,
    },
    secondaryBtnText: {
      fontFamily: "SpaceGrotesk_500Medium",
      fontSize: FontSize.body,
    },
  });
