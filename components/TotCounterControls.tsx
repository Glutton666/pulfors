import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useScale } from "@/lib/scale";
import { useLanguage } from "@/contexts/LanguageContext";
import { getScheduledPreparationDelay } from "@/lib/scheduled-start";
import { onAccentColor } from "@/lib/color-contrast";
import Colors from "@/constants/colors";
import type { ScaleValues } from "@/lib/scale";

export interface TotCounterControlsProps {
  onScheduledStart?: (startAtPerformanceTime: number) => void;
  onCancelScheduled?: () => void;
  disabled?: boolean;
}

const OFFSET_STEP = 50;
const OFFSET_MAX = 500;

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

function formatClock(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `T-${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  return `T-${pad2(m)}:${pad2(s)}`;
}

function defaultTargetFromNow(): { h: number; m: number; s: number } {
  const next = new Date(Date.now() + 60_000);
  return { h: next.getHours(), m: next.getMinutes(), s: 0 };
}

function parseBoundedInt(raw: string, max: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  const val = Number(trimmed);
  return Number.isInteger(val) && val >= 0 && val <= max ? val : null;
}

export function TotCounterControls({
  onScheduledStart,
  onCancelScheduled,
  disabled = false,
}: TotCounterControlsProps) {
  const { colors: C } = useTheme();
  const S = useScale();
  const { language } = useLanguage();
  const ko = language === "ko";
  const styles = useMemo(() => makeStyles(C, S), [C, S]);

  const [enabled, setEnabled] = useState(false);
  const [nowText, setNowText] = useState(() => formatClock(new Date()));
  const [hDraft, setHDraft] = useState(() => pad2(defaultTargetFromNow().h));
  const [mDraft, setMDraft] = useState(() => pad2(defaultTargetFromNow().m));
  const [sDraft, setSDraft] = useState("00");
  const [offsetMs, setOffsetMs] = useState(0);
  const [counting, setCounting] = useState(false);
  const [countdownMs, setCountdownMs] = useState(0);
  const [errorText, setErrorText] = useState("");

  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const prepareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fireTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reservationActiveRef = useRef(false);
  const onCancelScheduledRef = useRef(onCancelScheduled);
  onCancelScheduledRef.current = onCancelScheduled;

  const clearTimers = useCallback(() => {
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
    if (prepareTimerRef.current) {
      clearTimeout(prepareTimerRef.current);
      prepareTimerRef.current = null;
    }
    if (fireTimerRef.current) {
      clearTimeout(fireTimerRef.current);
      fireTimerRef.current = null;
    }
  }, []);

  const cancelReservation = useCallback(() => {
    clearTimers();
    if (reservationActiveRef.current) {
      reservationActiveRef.current = false;
      onCancelScheduledRef.current?.();
    }
    setCounting(false);
    setCountdownMs(0);
  }, [clearTimers]);

  // Keep current clock ticking only while panel is ON
  useEffect(() => {
    if (!enabled) return;
    setNowText(formatClock(new Date()));
    const id = setInterval(() => {
      setNowText(formatClock(new Date()));
    }, 1000);
    return () => clearInterval(id);
  }, [enabled]);

  // Clean up timers & any pending reservation on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      if (reservationActiveRef.current) {
        reservationActiveRef.current = false;
        onCancelScheduledRef.current?.();
      }
    };
  }, [clearTimers]);

  const handleToggle = useCallback(() => {
    if (disabled && !enabled) return;
    setEnabled((prev) => {
      const next = !prev;
      if (next) {
        const def = defaultTargetFromNow();
        setHDraft(pad2(def.h));
        setMDraft(pad2(def.m));
        setSDraft(pad2(def.s));
        setErrorText("");
      } else {
        cancelReservation();
        setErrorText("");
      }
      return next;
    });
  }, [disabled, enabled, cancelReservation]);

  const computeFireAt = useCallback((): number | null => {
    const h = parseBoundedInt(hDraft, 23);
    const m = parseBoundedInt(mDraft, 59);
    const s = parseBoundedInt(sDraft, 59);
    if (h === null || m === null || s === null) return null;

    const now = new Date();
    const target = new Date(now);
    target.setHours(h, m, s, 0);
    const rawFireAt = target.getTime() + offsetMs;
    if (rawFireAt <= Date.now() + 500) {
      target.setDate(target.getDate() + 1);
      const nextFireAt = target.getTime() + offsetMs;
      return nextFireAt > Date.now() + 500 ? nextFireAt : null;
    }
    return rawFireAt;
  }, [hDraft, mDraft, sDraft, offsetMs]);

  const handleStart = useCallback(() => {
    if (!onScheduledStart) return;
    clearTimers();
    const fireAt = computeFireAt();
    if (!fireAt) {
      setErrorText(ko ? "올바른 시각(HH:MM:SS)을 입력하세요." : "Enter a valid HH:MM:SS time.");
      return;
    }
    setErrorText("");
    const delayMs = fireAt - Date.now();
    const startAtPerf =
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now() + delayMs
        : Date.now() + delayMs;

    reservationActiveRef.current = true;
    setCounting(true);
    setCountdownMs(delayMs);

    tickTimerRef.current = setInterval(() => {
      const rem = fireAt - Date.now();
      setCountdownMs(Math.max(0, rem));
      if (rem <= 50 && tickTimerRef.current) {
        clearInterval(tickTimerRef.current);
        tickTimerRef.current = null;
      }
    }, 250);

    const beginPreparation = () => {
      prepareTimerRef.current = null;
      onScheduledStart(startAtPerf);
    };
    const prepDelay = getScheduledPreparationDelay(delayMs);
    if (prepDelay === 0) {
      beginPreparation();
    } else {
      prepareTimerRef.current = setTimeout(beginPreparation, prepDelay);
    }

    fireTimerRef.current = setTimeout(() => {
      fireTimerRef.current = null;
      clearTimers();
      reservationActiveRef.current = false;
      setCounting(false);
      setCountdownMs(0);
    }, delayMs);
  }, [clearTimers, computeFireAt, ko, onScheduledStart]);

  const nudgeSeconds = useCallback((deltaSec: number) => {
    const h = parseBoundedInt(hDraft, 23) ?? new Date().getHours();
    const m = parseBoundedInt(mDraft, 59) ?? new Date().getMinutes();
    const s = parseBoundedInt(sDraft, 59) ?? 0;
    const total = (h * 3600 + m * 60 + s + deltaSec + 86400) % 86400;
    setHDraft(pad2(Math.floor(total / 3600)));
    setMDraft(pad2(Math.floor((total % 3600) / 60)));
    setSDraft(pad2(total % 60));
    setErrorText("");
  }, [hDraft, mDraft, sDraft]);

  return (
    <View style={styles.container} testID="tot-counter-section">
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: enabled, disabled: disabled && !enabled }}
        accessibilityLabel={ko ? "TOT 카운터" : "TOT Counter"}
        disabled={disabled && !enabled}
        onPress={handleToggle}
        testID="tot-counter-toggle"
        style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}
      >
        <View style={styles.toggleCopy}>
          <Text style={styles.title}>{ko ? "TOT 카운터" : "TOT Counter"}</Text>
          <Text style={styles.subtitle}>
            {ko ? "지정 시각에 메트로놈 동시 시작" : "Start metronome at an exact clock time"}
          </Text>
        </View>
        <View style={[styles.switchTrack, enabled && styles.switchTrackOn, disabled && !enabled && styles.dimmed]}>
          <View style={[styles.switchThumb, enabled && styles.switchThumbOn]} />
        </View>
      </Pressable>

      {enabled && (
        <View style={styles.fields}>
          <View style={styles.nowRow}>
            <Text style={styles.label}>{ko ? "현재 시각" : "Now"}</Text>
            <Text style={styles.nowValue} testID="tot-counter-now">{nowText}</Text>
          </View>

          {counting ? (
            <View style={styles.countdownBox}>
              <Text style={styles.countdownText} testID="tot-counter-countdown">
                {formatCountdown(countdownMs)}
              </Text>
              <Text style={styles.countdownSub}>
                {`${hDraft}:${mDraft}:${sDraft}`}
                {offsetMs !== 0 ? ` (${offsetMs > 0 ? `+${offsetMs}` : offsetMs}ms)` : ""}
              </Text>
              <Pressable
                onPress={cancelReservation}
                testID="tot-counter-cancel"
                accessibilityRole="button"
                style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
              >
                <Text style={styles.cancelBtnText}>{ko ? "예약 취소" : "Cancel"}</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.timeInputRow}>
                <TextInput
                  testID="tot-input-hour"
                  value={hDraft}
                  onChangeText={setHDraft}
                  onBlur={() => {
                    const v = parseBoundedInt(hDraft, 23);
                    if (v !== null) setHDraft(pad2(v));
                  }}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={styles.timeInput}
                  accessibilityLabel={ko ? "시" : "Hour"}
                />
                <Text style={styles.colon}>:</Text>
                <TextInput
                  testID="tot-input-min"
                  value={mDraft}
                  onChangeText={setMDraft}
                  onBlur={() => {
                    const v = parseBoundedInt(mDraft, 59);
                    if (v !== null) setMDraft(pad2(v));
                  }}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={styles.timeInput}
                  accessibilityLabel={ko ? "분" : "Minute"}
                />
                <Text style={styles.colon}>:</Text>
                <TextInput
                  testID="tot-input-sec"
                  value={sDraft}
                  onChangeText={setSDraft}
                  onBlur={() => {
                    const v = parseBoundedInt(sDraft, 59);
                    if (v !== null) setSDraft(pad2(v));
                  }}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={styles.timeInput}
                  accessibilityLabel={ko ? "초" : "Second"}
                />
              </View>

              <View style={styles.nudgeRow}>
                <Pressable onPress={() => nudgeSeconds(-10)} style={styles.miniBtn} accessibilityRole="button">
                  <Text style={styles.miniBtnText}>-10s</Text>
                </Pressable>
                <Pressable onPress={() => nudgeSeconds(10)} style={styles.miniBtn} accessibilityRole="button">
                  <Text style={styles.miniBtnText}>+10s</Text>
                </Pressable>
                <Pressable onPress={() => nudgeSeconds(60)} style={styles.miniBtn} accessibilityRole="button">
                  <Text style={styles.miniBtnText}>+1m</Text>
                </Pressable>
              </View>

              <View style={styles.offsetRow}>
                <Text style={styles.label}>{ko ? "보정" : "Offset"}</Text>
                <View style={styles.offsetBtns}>
                  <Pressable
                    onPress={() => setOffsetMs((v) => Math.max(-OFFSET_MAX, v - OFFSET_STEP))}
                    style={styles.miniBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.miniBtnText}>-{OFFSET_STEP}</Text>
                  </Pressable>
                  <Pressable onPress={() => setOffsetMs(0)} style={styles.miniBtn} accessibilityRole="button">
                    <Text style={[styles.miniBtnText, offsetMs !== 0 && { color: C.accent }]}>
                      {offsetMs > 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setOffsetMs((v) => Math.min(OFFSET_MAX, v + OFFSET_STEP))}
                    style={styles.miniBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.miniBtnText}>+{OFFSET_STEP}</Text>
                  </Pressable>
                </View>
              </View>

              {!!errorText && <Text style={styles.errorText}>{errorText}</Text>}

              <Pressable
                onPress={handleStart}
                testID="tot-counter-start"
                disabled={!onScheduledStart}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.startBtn,
                  !onScheduledStart && styles.dimmed,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.startBtnText}>
                  {ko ? "TOT 시작 예약" : "Start TOT"}
                </Text>
              </Pressable>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const makeStyles = (C: typeof Colors, S: ScaleValues) =>
  StyleSheet.create({
    container: {
      width: "100%",
      marginTop: S.ms(8, 0.3),
      paddingTop: S.ms(8, 0.3),
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: C.border,
      gap: S.ms(8, 0.3),
    },
    toggleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: S.ms(8, 0.3),
    },
    toggleCopy: { flex: 1, gap: 2 },
    title: {
      fontFamily: "SpaceGrotesk_600SemiBold",
      fontSize: S.ms(12, 0.3),
      color: C.text,
    },
    subtitle: {
      fontFamily: "SpaceGrotesk_400Regular",
      fontSize: S.ms(10, 0.3),
      color: C.textTertiary,
    },
    switchTrack: {
      width: S.ms(38, 0.3),
      height: S.ms(22, 0.3),
      borderRadius: S.ms(11, 0.3),
      backgroundColor: C.background,
      borderWidth: 1,
      borderColor: C.border,
      padding: 2,
      justifyContent: "center",
    },
    switchTrackOn: {
      backgroundColor: C.accent,
      borderColor: C.accent,
    },
    switchThumb: {
      width: S.ms(16, 0.3),
      height: S.ms(16, 0.3),
      borderRadius: S.ms(8, 0.3),
      backgroundColor: C.textSecondary,
    },
    switchThumbOn: {
      backgroundColor: onAccentColor(C.accent),
      alignSelf: "flex-end",
    },
    fields: { gap: S.ms(7, 0.3) },
    nowRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    label: {
      fontFamily: "SpaceGrotesk_500Medium",
      fontSize: S.ms(10, 0.3),
      color: C.textTertiary,
    },
    nowValue: {
      fontFamily: "SpaceGrotesk_600SemiBold",
      fontSize: S.ms(12, 0.3),
      color: C.textSecondary,
      fontVariant: ["tabular-nums"],
    },
    timeInputRow: {
      width: "100%",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: S.ms(4, 0.3),
    },
    timeInput: {
      flex: 1,
      minWidth: 0,
      width: 0,
      minHeight: S.ms(32, 0.3),
      borderRadius: S.ms(7, 0.3),
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.background,
      color: C.text,
      textAlign: "center",
      fontFamily: "SpaceGrotesk_700Bold",
      fontSize: S.ms(13, 0.3),
      fontVariant: ["tabular-nums"],
      paddingHorizontal: S.ms(4, 0.3),
      paddingVertical: S.ms(4, 0.3),
    },
    colon: {
      fontFamily: "SpaceGrotesk_700Bold",
      fontSize: S.ms(14, 0.3),
      color: C.textTertiary,
    },
    nudgeRow: {
      flexDirection: "row",
      gap: S.ms(4, 0.3),
    },
    offsetRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: S.ms(6, 0.3),
    },
    offsetBtns: {
      flexDirection: "row",
      gap: S.ms(4, 0.3),
    },
    miniBtn: {
      flex: 1,
      minHeight: S.ms(26, 0.3),
      borderRadius: S.ms(6, 0.3),
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.background,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: S.ms(6, 0.3),
    },
    miniBtnText: {
      fontFamily: "SpaceGrotesk_600SemiBold",
      fontSize: S.ms(10, 0.3),
      color: C.textSecondary,
      fontVariant: ["tabular-nums"],
    },
    startBtn: {
      minHeight: S.ms(34, 0.3),
      borderRadius: S.ms(8, 0.3),
      backgroundColor: C.accent,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: S.ms(10, 0.3),
    },
    startBtnText: {
      fontFamily: "SpaceGrotesk_700Bold",
      fontSize: S.ms(12, 0.3),
      color: onAccentColor(C.accent),
    },
    countdownBox: {
      alignItems: "center",
      gap: S.ms(6, 0.3),
      paddingVertical: S.ms(6, 0.3),
      borderRadius: S.ms(8, 0.3),
      backgroundColor: C.background,
      borderWidth: 1,
      borderColor: C.accent,
      paddingHorizontal: S.ms(8, 0.3),
    },
    countdownText: {
      fontFamily: "SpaceGrotesk_700Bold",
      fontSize: S.ms(20, 0.3),
      color: C.accent,
      fontVariant: ["tabular-nums"],
    },
    countdownSub: {
      fontFamily: "SpaceGrotesk_500Medium",
      fontSize: S.ms(11, 0.3),
      color: C.textSecondary,
      fontVariant: ["tabular-nums"],
    },
    cancelBtn: {
      width: "100%",
      minHeight: S.ms(30, 0.3),
      borderRadius: S.ms(7, 0.3),
      borderWidth: 1,
      borderColor: C.danger,
      alignItems: "center",
      justifyContent: "center",
    },
    cancelBtnText: {
      fontFamily: "SpaceGrotesk_600SemiBold",
      fontSize: S.ms(11, 0.3),
      color: C.danger,
    },
    errorText: {
      fontFamily: "SpaceGrotesk_400Regular",
      fontSize: S.ms(10, 0.3),
      color: C.danger,
    },
    pressed: { opacity: 0.72 },
    dimmed: { opacity: 0.45 },
  });
