import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { isScreenHidden } from "@/lib/screen-hidden";
import { useScale } from "@/lib/scale";
import { useLanguage } from "@/contexts/LanguageContext";
import { getScheduledPreparationDelay, SCHEDULED_PREPARE_LEAD_MS } from "@/lib/scheduled-start";
import { onAccentColor } from "@/lib/color-contrast";
import {
  clampTotSoundOffset, getMeasuredStartLagMs, loadTotSoundOffset, saveTotSoundOffset, TOT_SOUND_OFFSET_LIMIT_MS,
} from "@/lib/tot-sound-offset";
import { TotSoundMatch } from "@/components/sync/TotSoundMatch";
import { getTotMatch, matchedStartAt, setMatchedPlayback } from "@/lib/sync/matched-start";
import { reserveStart, type StartGate } from "@/lib/sync/start-gate";
import { isSoundMatchSupported } from "@/lib/sync/sync-audio";
import Colors from "@/constants/colors";
import type { ScaleValues } from "@/lib/scale";

export interface TotCounterControlsProps {
  /** Load now and start when the gate opens. */
  onScheduledStart?: (start: StartGate) => void;
  onCancelScheduled?: () => void;
  onTotFired?: () => void;
  disabled?: boolean;
}

type TimeField = "h" | "m" | "s";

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

function formatOffset(ms: number): string {
  return `${ms > 0 ? "+" : ""}${ms} ms`;
}

function defaultTargetFromNow(minLeadMs = 0): { h: number; m: number; s: number } {
  const next = new Date(Date.now() + minLeadMs + 60_000);
  return { h: next.getHours(), m: next.getMinutes(), s: 0 };
}

/** An untouched default this close would pass before the user presses start. */
const DEFAULT_TARGET_MIN_LEAD_MS = 5000;

function parseBoundedInt(raw: string, max: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  const val = Number(trimmed);
  return Number.isInteger(val) && val >= 0 && val <= max ? val : null;
}

export function TotCounterControls({
  onScheduledStart,
  onCancelScheduled,
  onTotFired,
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
  const [selectedField, setSelectedField] = useState<TimeField>("m");
  const [counting, setCounting] = useState(false);
  const [countdownMs, setCountdownMs] = useState(0);
  const [errorText, setErrorText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const reservedRef = useRef<ReturnType<typeof reserveStart> | null>(null);

  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const prepareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fireTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reservationActiveRef = useRef(false);
  const targetEditedRef = useRef(false);
  const [soundOffset, setSoundOffset] = useState(0);
  const offsetEditedRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    void loadTotSoundOffset().then((saved) => {
      if (mounted && !offsetEditedRef.current) setSoundOffset(saved);
    });
    return () => { mounted = false; };
  }, []);

  const changeSoundOffset = useCallback((next: number) => {
    offsetEditedRef.current = true;
    const value = clampTotSoundOffset(next);
    setSoundOffset(value);
    saveTotSoundOffset(value);
  }, []);
  const onCancelScheduledRef = useRef(onCancelScheduled);
  onCancelScheduledRef.current = onCancelScheduled;
  const onTotFiredRef = useRef(onTotFired);
  onTotFiredRef.current = onTotFired;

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
    reservedRef.current?.cancel();
    reservedRef.current = null;
  }, []);

  const cancelReservation = useCallback(() => {
    clearTimers();
    if (reservationActiveRef.current) {
      reservationActiveRef.current = false;
      setMatchedPlayback(null);
      onCancelScheduledRef.current?.();
    }
    setCounting(false);
    setCountdownMs(0);
  }, [clearTimers]);

  const applyDefaultTarget = useCallback(() => {
    // Rounded to a full minute, so a target just ahead means the one after it.
    const def = defaultTargetFromNow(DEFAULT_TARGET_MIN_LEAD_MS);
    setHDraft(pad2(def.h));
    setMDraft(pad2(def.m));
    setSDraft(pad2(def.s));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    setNowText(formatClock(new Date()));
    const id = setInterval(() => {
      if (!isScreenHidden()) setNowText(formatClock(new Date()));
      // A default left to go stale would reserve the same time tomorrow.
      if (!targetEditedRef.current && !reservationActiveRef.current) applyDefaultTarget();
    }, 1000);
    return () => clearInterval(id);
  }, [enabled, applyDefaultTarget]);

  useEffect(() => {
    return () => {
      clearTimers();
      if (reservationActiveRef.current) {
        reservationActiveRef.current = false;
        setMatchedPlayback(null);
        onCancelScheduledRef.current?.();
      }
    };
  }, [clearTimers]);

  const handleToggle = useCallback(() => {
    if (disabled && !enabled) return;
    setEnabled((prev) => {
      const next = !prev;
      if (next) {
        targetEditedRef.current = false;
        applyDefaultTarget();
        setSelectedField("m");
        setErrorText("");
      } else {
        cancelReservation();
        setErrorText("");
      }
      return next;
    });
  }, [disabled, enabled, cancelReservation, applyDefaultTarget]);

  const editField = useCallback((field: TimeField) => {
    targetEditedRef.current = true;
    setSelectedField(field);
  }, []);

  const stepSelectedField = useCallback(
    (delta: 1 | -1) => {
      setErrorText("");
      targetEditedRef.current = true;
      if (selectedField === "h") {
        const cur = parseBoundedInt(hDraft, 23) ?? new Date().getHours();
        setHDraft(pad2((cur + delta + 24) % 24));
      } else if (selectedField === "m") {
        const cur = parseBoundedInt(mDraft, 59) ?? new Date().getMinutes();
        setMDraft(pad2((cur + delta + 60) % 60));
      } else {
        const cur = parseBoundedInt(sDraft, 59) ?? 0;
        setSDraft(pad2((cur + delta + 60) % 60));
      }
    },
    [selectedField, hDraft, mDraft, sDraft],
  );

  const computeFireAt = useCallback((): number | null => {
    const h = parseBoundedInt(hDraft, 23);
    const m = parseBoundedInt(mDraft, 59);
    const s = parseBoundedInt(sDraft, 59);
    if (h === null || m === null || s === null) return null;

    const now = new Date();
    const target = new Date(now);
    target.setHours(h, m, s, 0);
    const rawFireAt = target.getTime();
    if (rawFireAt <= Date.now() + 500) {
      target.setDate(target.getDate() + 1);
      const nextFireAt = target.getTime();
      return nextFireAt > Date.now() + 500 ? nextFireAt : null;
    }
    return rawFireAt;
  }, [hDraft, mDraft, sDraft]);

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
    const matched = getTotMatch() !== null;
    const startAtPerf = matched
      ? matchedStartAt(fireAt)
      : typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now() + delayMs
        : Date.now() + delayMs;

    reservationActiveRef.current = true;
    setLoaded(false);
    setCounting(true);
    setCountdownMs(delayMs);

    tickTimerRef.current = setInterval(() => {
      const rem = fireAt - Date.now();
      if (!isScreenHidden() || rem <= 50) setCountdownMs(Math.max(0, rem));
      if (rem <= 50 && tickTimerRef.current) {
        clearInterval(tickTimerRef.current);
        tickTimerRef.current = null;
      }
    }, 250);

    const beginPreparation = () => {
      prepareTimerRef.current = null;
      // Matched phones start on the same precise output the match was made with.
      setMatchedPlayback(matched ? { soundShiftMs: 0 } : null);
      reservedRef.current = reserveStart(startAtPerf + soundOffset, {
        onReady: () => setLoaded(true),
        onMissed: () => {
          cancelReservation();
          setErrorText(ko
            ? "정한 시각까지 로딩이 끝나지 않아 시작하지 않았어요. 시각을 다시 정해 주세요."
            : "Loading did not finish by the set time, so it did not start. Set a new time.");
        },
      });
      onScheduledStart(reservedRef.current.gate);
    };
    const prepDelay = getScheduledPreparationDelay(delayMs + soundOffset);
    if (prepDelay === 0) {
      beginPreparation();
    } else {
      prepareTimerRef.current = setTimeout(beginPreparation, prepDelay);
    }

    fireTimerRef.current = setTimeout(() => {
      fireTimerRef.current = null;
      reservedRef.current = null;
      clearTimers();
      reservationActiveRef.current = false;
      setMatchedPlayback(null);
      targetEditedRef.current = false;
      setCounting(false);
      setCountdownMs(0);
      onTotFiredRef.current?.();
    }, delayMs);
  }, [cancelReservation, clearTimers, computeFireAt, ko, onScheduledStart, soundOffset]);

  // Read on render: the clock above refreshes this panel every second.
  const measuredLagMs = getMeasuredStartLagMs();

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
              <Text style={styles.countdownSub}>{`${hDraft}:${mDraft}:${sDraft}`}</Text>
              <Text style={styles.countdownSub} testID="tot-counter-loading">
                {loaded ? (ko ? "로딩 완료" : "Loaded")
                  : countdownMs > SCHEDULED_PREPARE_LEAD_MS ? (ko ? "시작 1분 전부터 로딩해요" : "Loading begins a minute before")
                  : (ko ? "로딩 중" : "Loading")}
              </Text>
              {soundOffset !== 0 && (
                <Text style={styles.countdownSub} testID="tot-offset-active">
                  {`${ko ? "소리 보정" : "Sound offset"} ${formatOffset(soundOffset)}`}
                </Text>
              )}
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
                  onFocus={() => editField("h")}
                  onChangeText={setHDraft}
                  onBlur={() => {
                    const v = parseBoundedInt(hDraft, 23);
                    if (v !== null) setHDraft(pad2(v));
                  }}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={[styles.timeInput, selectedField === "h" && styles.timeInputSelected]}
                  accessibilityLabel={ko ? "시" : "Hour"}
                />
                <Text style={styles.colon}>:</Text>
                <TextInput
                  testID="tot-input-min"
                  value={mDraft}
                  onFocus={() => editField("m")}
                  onChangeText={setMDraft}
                  onBlur={() => {
                    const v = parseBoundedInt(mDraft, 59);
                    if (v !== null) setMDraft(pad2(v));
                  }}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={[styles.timeInput, selectedField === "m" && styles.timeInputSelected]}
                  accessibilityLabel={ko ? "분" : "Minute"}
                />
                <Text style={styles.colon}>:</Text>
                <TextInput
                  testID="tot-input-sec"
                  value={sDraft}
                  onFocus={() => editField("s")}
                  onChangeText={setSDraft}
                  onBlur={() => {
                    const v = parseBoundedInt(sDraft, 59);
                    if (v !== null) setSDraft(pad2(v));
                  }}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={[styles.timeInput, selectedField === "s" && styles.timeInputSelected]}
                  accessibilityLabel={ko ? "초" : "Second"}
                />
              </View>

              <View style={styles.stepRow}>
                <Pressable
                  onPress={() => stepSelectedField(-1)}
                  testID="tot-step-minus"
                  accessibilityRole="button"
                  accessibilityLabel={ko ? "감소" : "Decrease"}
                  style={({ pressed }) => [styles.stepBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.stepBtnText}>−</Text>
                </Pressable>
                <Pressable
                  onPress={() => stepSelectedField(1)}
                  testID="tot-step-plus"
                  accessibilityRole="button"
                  accessibilityLabel={ko ? "증가" : "Increase"}
                  style={({ pressed }) => [styles.stepBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.stepBtnText}>+</Text>
                </Pressable>
              </View>

              {isSoundMatchSupported() && <TotSoundMatch soundOffset={soundOffset} />}

              <View style={styles.offsetBox}>
                <View style={styles.nowRow}>
                  <Text style={styles.label}>{ko ? "소리 보정" : "Sound offset"}</Text>
                  <Text style={styles.nowValue} testID="tot-offset-value">{formatOffset(soundOffset)}</Text>
                </View>
                <View style={styles.stepRow}>
                  {[-10, -1, 0, 1, 10].map((step) => {
                    const blocked = step === 0
                      ? soundOffset === 0
                      : Math.abs(soundOffset) === TOT_SOUND_OFFSET_LIMIT_MS && Math.sign(step) === Math.sign(soundOffset);
                    const name = step === 0
                      ? (ko ? "소리 보정 초기화" : "Reset sound offset")
                      : step < 0
                        ? (ko ? `소리 ${-step}ms 빠르게` : `Sound ${-step} ms earlier`)
                        : (ko ? `소리 ${step}ms 느리게` : `Sound ${step} ms later`);
                    return (
                      <Pressable
                        key={step}
                        testID={`tot-offset-${step}`}
                        accessibilityRole="button"
                        accessibilityLabel={name}
                        disabled={blocked}
                        onPress={() => changeSoundOffset(step === 0 ? 0 : soundOffset + step)}
                        style={({ pressed }) => [styles.stepBtn, blocked && styles.dimmed, pressed && styles.pressed]}
                      >
                        <Text style={styles.offsetBtnText}>{step > 0 ? `+${step}` : String(step)}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={styles.subtitle}>
                  {ko ? "소리가 늦게 들리면 −, 빠르게 들리면 +로 맞춰요" : "Use − if the sound is late, + if it is early"}
                </Text>
                {measuredLagMs !== null && (
                  <Text style={styles.subtitle} testID="tot-offset-measured">
                    {ko
                      ? `지난 시작 때 앱이 잰 지연: ${measuredLagMs} ms (따로 자동 보정해요)`
                      : `Delay measured at the last start: ${measuredLagMs} ms (corrected separately)`}
                  </Text>
                )}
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
      minHeight: S.ms(34, 0.3),
      borderRadius: S.ms(7, 0.3),
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.background,
      color: C.text,
      textAlign: "center",
      fontFamily: "SpaceGrotesk_700Bold",
      fontSize: S.ms(14, 0.3),
      fontVariant: ["tabular-nums"],
      paddingHorizontal: S.ms(4, 0.3),
      paddingVertical: S.ms(4, 0.3),
    },
    timeInputSelected: {
      borderColor: C.accent,
      color: C.accent,
    },
    colon: {
      fontFamily: "SpaceGrotesk_700Bold",
      fontSize: S.ms(14, 0.3),
      color: C.textTertiary,
    },
    stepRow: {
      flexDirection: "row",
      gap: S.ms(6, 0.3),
    },
    stepBtn: {
      flex: 1,
      minHeight: S.ms(32, 0.3),
      borderRadius: S.ms(7, 0.3),
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.background,
      alignItems: "center",
      justifyContent: "center",
    },
    stepBtnText: {
      fontFamily: "SpaceGrotesk_700Bold",
      fontSize: S.ms(16, 0.3),
      color: C.text,
    },
    offsetBox: { gap: S.ms(5, 0.3) },
    offsetBtnText: {
      fontFamily: "SpaceGrotesk_600SemiBold",
      fontSize: S.ms(12, 0.3),
      color: C.text,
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
