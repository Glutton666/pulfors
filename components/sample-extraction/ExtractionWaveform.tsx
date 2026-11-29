import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PanResponder,
  Pressable,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import Svg, { Line, Rect } from "react-native-svg";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";

type ExtractionWaveformProps = {
  pcm: Float32Array;
  sampleRate: number;
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
  disabled?: boolean;
};

const PEAK_COLUMNS = 128;
const MIN_TOUCH_SIZE = 44;

export function ExtractionWaveform({
  pcm,
  sampleRate,
  start,
  end,
  onChange,
  disabled = false,
}: ExtractionWaveformProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 1;
  const duration = pcm.length / safeRate;
  const minSelection = duration > 0 ? Math.min(1 / safeRate, duration) : 0;
  const validDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const timePrecision = Math.min(6, Math.max(2, Math.ceil(Math.log10(safeRate))));
  const formatSeconds = useCallback((value: number) => value.toFixed(timePrecision), [timePrecision]);
  const boundedStart = Math.max(0, Math.min(Number.isFinite(start) ? start : 0, validDuration));
  const boundedEnd = Math.max(
    Math.min(validDuration, boundedStart + minSelection),
    Math.min(validDuration, Number.isFinite(end) ? end : validDuration),
  );
  const selectionStart = Math.min(boundedStart, Math.max(0, boundedEnd - minSelection));
  const selectionEnd = Math.max(selectionStart + minSelection, boundedEnd);
  const selectionLength = Math.max(minSelection, selectionEnd - selectionStart);

  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [viewCenter, setViewCenter] = useState(validDuration / 2);
  const [startText, setStartText] = useState(formatSeconds(selectionStart));
  const [endText, setEndText] = useState(formatSeconds(selectionEnd));
  const [editingStart, setEditingStart] = useState(false);
  const [editingEnd, setEditingEnd] = useState(false);
  const viewportRef = useRef<View>(null);
  const boundsRef = useRef({ x: 0, width: 0 });

  const visibleDuration = validDuration
    ? Math.min(validDuration, Math.max(selectionLength, validDuration / zoom))
    : 0;
  const viewStart = Math.max(0, Math.min(
    Math.max(0, validDuration - visibleDuration),
    viewCenter - visibleDuration / 2,
  ));
  const viewEnd = viewStart + visibleDuration;
  const latestRef = useRef({
    start: selectionStart,
    end: selectionEnd,
    onChange,
    disabled,
    validDuration,
    minSelection,
    viewStart,
    visibleDuration,
  });
  latestRef.current = {
    start: selectionStart,
    end: selectionEnd,
    onChange,
    disabled,
    validDuration,
    minSelection,
    viewStart,
    visibleDuration,
  };

  useEffect(() => {
    if (!editingStart) setStartText(formatSeconds(selectionStart));
    if (!editingEnd) setEndText(formatSeconds(selectionEnd));
  }, [selectionStart, selectionEnd, editingStart, editingEnd, formatSeconds]);

  useEffect(() => {
    if (!validDuration) {
      setViewCenter(0);
      setZoom(1);
      return;
    }
    if (selectionStart < viewStart || selectionEnd > viewEnd) {
      setViewCenter((selectionStart + selectionEnd) / 2);
    }
  }, [validDuration, selectionStart, selectionEnd, viewStart, viewEnd]);

  const peaks = useMemo(() => {
    if (!pcm.length) return [];
    return Array.from({ length: PEAK_COLUMNS }, (_, index) => {
      const from = Math.floor((index / PEAK_COLUMNS) * pcm.length);
      const to = Math.max(from + 1, Math.floor(((index + 1) / PEAK_COLUMNS) * pcm.length));
      let peak = 0;
      for (let i = from; i < Math.min(to, pcm.length); i += 1) {
        const sample = pcm[i];
        if (Number.isFinite(sample)) peak = Math.max(peak, Math.abs(sample));
      }
      return peak;
    });
  }, [pcm]);
  const peakMax = Math.max(0.01, ...peaks);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    setWidth(nextWidth);
    boundsRef.current.width = nextWidth;
  }, []);

  const clampSelection = useCallback((nextStart: number, nextEnd: number, active?: "start" | "end") => {
    if (!validDuration || disabled) return;
    const minLength = Math.min(minSelection, validDuration);
    const safeStart = Number.isFinite(nextStart) ? nextStart : 0;
    const safeEnd = Number.isFinite(nextEnd) ? nextEnd : validDuration;
    const low = active === "start"
      ? Math.max(0, Math.min(selectionEnd - minLength, safeStart))
      : Math.max(0, Math.min(validDuration - minLength, safeStart));
    const high = active === "end"
      ? Math.max(selectionStart + minLength, Math.min(validDuration, safeEnd))
      : Math.max(low + minLength, Math.min(validDuration, safeEnd));
    latestRef.current.onChange(low, high);
  }, [disabled, minSelection, selectionEnd, selectionStart, validDuration]);

  const makeResponder = (edge: "start" | "end") => PanResponder.create({
    onStartShouldSetPanResponder: () => !latestRef.current.disabled,
    onMoveShouldSetPanResponder: () => !latestRef.current.disabled,
    onPanResponderGrant: () => {
      viewportRef.current?.measureInWindow((x, _y, measuredWidth) => {
        boundsRef.current = { x, width: measuredWidth };
      });
    },
    onPanResponderMove: (event) => {
      const { x, width: measuredWidth } = boundsRef.current;
      const current = latestRef.current;
      if (measuredWidth <= 0 || current.visibleDuration <= 0) return;
      const pageX = event.nativeEvent.pageX;
      const ratio = Math.max(0, Math.min(1, (pageX - x) / measuredWidth));
      const value = current.viewStart + ratio * current.visibleDuration;
      const minLength = Math.min(current.minSelection, current.validDuration);
      if (edge === "start") {
        const nextStart = Math.max(0, Math.min(current.end - minLength, value));
        current.onChange(nextStart, current.end);
      } else {
        const nextEnd = Math.max(current.start + minLength, Math.min(current.validDuration, value));
        current.onChange(current.start, nextEnd);
      }
    },
  });
  const startPanRef = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  const endPanRef = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  if (!startPanRef.current) startPanRef.current = makeResponder("start");
  if (!endPanRef.current) endPanRef.current = makeResponder("end");
  const startPan = startPanRef.current;
  const endPan = endPanRef.current;

  const moveBy = (edge: "start" | "end", delta: number) => {
    if (disabled || !validDuration) return;
    if (edge === "start") {
      const next = Math.max(0, Math.min(selectionEnd - minSelection, selectionStart + delta));
      clampSelection(next, selectionEnd, "start");
    } else {
      const next = Math.max(selectionStart + minSelection, Math.min(validDuration, selectionEnd + delta));
      clampSelection(selectionStart, next, "end");
    }
  };

  const commitText = (edge: "start" | "end") => {
    const value = Number((edge === "start" ? startText : endText).trim());
    if (edge === "start") {
      setEditingStart(false);
      if (Number.isFinite(value)) clampSelection(value, selectionEnd, "start");
      else setStartText(formatSeconds(selectionStart));
    } else {
      setEditingEnd(false);
      if (Number.isFinite(value)) clampSelection(selectionStart, value, "end");
      else setEndText(formatSeconds(selectionEnd));
    }
  };

  const changeZoom = (direction: 1 | -1) => {
    if (!validDuration) return;
    const nextZoom = Math.max(1, Math.min(32, zoom * (direction > 0 ? 1.6 : 1 / 1.6)));
    setZoom(nextZoom);
    setViewCenter((selectionStart + selectionEnd) / 2);
  };

  const startX = visibleDuration ? ((selectionStart - viewStart) / visibleDuration) * 1000 : 0;
  const endX = visibleDuration ? ((selectionEnd - viewStart) / visibleDuration) * 1000 : 1000;
  const visiblePeaks = useMemo(() => {
    if (!validDuration || !peaks.length) return [];
    return peaks.map((peak, index) => {
      const time = ((index + 0.5) / peaks.length) * validDuration;
      if (time < viewStart || time > viewEnd) return null;
      const x = ((time - viewStart) / visibleDuration) * 1000;
      const height = Math.max(5, (peak / peakMax) * 76);
      return { x, y1: 50 - height / 2, y2: 50 + height / 2, key: index };
    }).filter((item): item is { x: number; y1: number; y2: number; key: number } => item !== null);
  }, [validDuration, peaks, viewStart, viewEnd, visibleDuration, peakMax]);

  const controlButton = (label: string, onPress: () => void, testID: string, accessibilityLabel: string) => (
    <Pressable
      key={testID}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minWidth: MIN_TOUCH_SIZE,
        minHeight: MIN_TOUCH_SIZE,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 10,
        borderWidth: 1,
        borderColor: C.border,
        backgroundColor: C.surface,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <Text style={{ color: C.text, fontSize: 18, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );

  const inputStyle = {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH_SIZE,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    backgroundColor: C.surface,
    color: C.text,
    fontSize: 16,
    fontVariant: ["tabular-nums"] as Array<"tabular-nums">,
    textAlign: "center" as const,
  };

  return (
    <View testID="extraction-waveform" style={{ gap: 12, width: "100%" }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
        {controlButton("−", () => changeZoom(-1), "extraction-zoom-out", t("sampleExtraction", "zoomOut"))}
        {controlButton("+", () => changeZoom(1), "extraction-zoom-in", t("sampleExtraction", "zoomIn"))}
      </View>

      <View
        ref={viewportRef}
        onLayout={handleLayout}
        style={{
          height: 106,
          borderRadius: 12,
          overflow: "hidden",
          backgroundColor: C.surfaceLight,
          position: "relative",
          opacity: disabled ? 0.55 : 1,
        }}
      >
        <Svg width="100%" height="100%" viewBox="0 0 1000 100" preserveAspectRatio="none">
          <Rect x="0" y="0" width="1000" height="100" fill={C.surfaceLight} />
          {visiblePeaks.map((peak) => (
            <Line
              key={peak.key}
              x1={peak.x}
              x2={peak.x}
              y1={peak.y1}
              y2={peak.y2}
              stroke={C.textSecondary}
              strokeOpacity={0.58}
              strokeWidth={Math.max(2, 760 / PEAK_COLUMNS)}
              strokeLinecap="round"
            />
          ))}
          <Rect x="0" y="0" width={Math.max(0, startX)} height="100" fill={C.text} opacity={0.12} />
          <Rect x={Math.min(1000, endX)} y="0" width={Math.max(0, 1000 - endX)} height="100" fill={C.text} opacity={0.12} />
          <Rect
            x={Math.max(0, startX)}
            y="1"
            width={Math.max(0, Math.min(1000, endX) - Math.max(0, startX))}
            height="98"
            fill={C.accent}
            opacity={0.19}
          />
          <Line x1={startX} x2={startX} y1="0" y2="100" stroke={C.accent} strokeWidth="3" />
          <Line x1={endX} x2={endX} y1="0" y2="100" stroke={C.accent} strokeWidth="3" />
        </Svg>

        {width > 0 && visibleDuration > 0 && (
          <>
            <View
              {...startPan.panHandlers}
              testID="extraction-start-handle"
              accessibilityRole="adjustable"
              accessibilityLabel={t("sampleExtraction", "start")}
              accessibilityHint={t("sampleExtraction", "earlier")}
              accessibilityValue={{ min: 0, max: validDuration, now: selectionStart }}
              pointerEvents={disabled ? "none" : "auto"}
              style={{
                position: "absolute",
                left: `${Math.max(0, Math.min(100, (startX / 1000) * 100))}%`,
                top: 0,
                bottom: 0,
                width: MIN_TOUCH_SIZE,
                marginLeft: -MIN_TOUCH_SIZE / 2,
                alignItems: "center",
                justifyContent: "center",
                zIndex: 2,
              }}
            >
              <View style={{ width: 4, height: 36, borderRadius: 3, backgroundColor: C.accent }} />
            </View>
            <View
              {...endPan.panHandlers}
              testID="extraction-end-handle"
              accessibilityRole="adjustable"
              accessibilityLabel={t("sampleExtraction", "end")}
              accessibilityHint={t("sampleExtraction", "later")}
              accessibilityValue={{ min: 0, max: validDuration, now: selectionEnd }}
              pointerEvents={disabled ? "none" : "auto"}
              style={{
                position: "absolute",
                left: `${Math.max(0, Math.min(100, (endX / 1000) * 100))}%`,
                top: 0,
                bottom: 0,
                width: MIN_TOUCH_SIZE,
                marginLeft: -MIN_TOUCH_SIZE / 2,
                alignItems: "center",
                justifyContent: "center",
                zIndex: 3,
              }}
            >
              <View style={{ width: 4, height: 36, borderRadius: 3, backgroundColor: C.accent }} />
            </View>
          </>
        )}
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ width: 48, color: C.textSecondary, fontSize: 13, fontWeight: "600" }}>
          {t("sampleExtraction", "start")}
        </Text>
        {controlButton("−", () => moveBy("start", -0.01), "extraction-start-earlier", t("sampleExtraction", "earlier"))}
        <TextInput
          testID="extraction-start"
          accessibilityLabel={t("sampleExtraction", "start")}
          value={startText}
          onChangeText={setStartText}
          onFocus={() => setEditingStart(true)}
          onBlur={() => commitText("start")}
          onSubmitEditing={() => commitText("start")}
          keyboardType="decimal-pad"
          returnKeyType="done"
          editable={!disabled}
          selectTextOnFocus
          style={{ ...inputStyle, opacity: disabled ? 0.55 : 1 }}
        />
        <Text style={{ color: C.textSecondary, fontSize: 12 }}>{t("sampleExtraction", "seconds")}</Text>
        {controlButton("+", () => moveBy("start", 0.01), "extraction-start-later", t("sampleExtraction", "later"))}
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ width: 48, color: C.textSecondary, fontSize: 13, fontWeight: "600" }}>
          {t("sampleExtraction", "end")}
        </Text>
        {controlButton("−", () => moveBy("end", -0.01), "extraction-end-earlier", t("sampleExtraction", "earlier"))}
        <TextInput
          testID="extraction-end"
          accessibilityLabel={t("sampleExtraction", "end")}
          value={endText}
          onChangeText={setEndText}
          onFocus={() => setEditingEnd(true)}
          onBlur={() => commitText("end")}
          onSubmitEditing={() => commitText("end")}
          keyboardType="decimal-pad"
          returnKeyType="done"
          editable={!disabled}
          selectTextOnFocus
          style={{ ...inputStyle, opacity: disabled ? 0.55 : 1 }}
        />
        <Text style={{ color: C.textSecondary, fontSize: 12 }}>{t("sampleExtraction", "seconds")}</Text>
        {controlButton("+", () => moveBy("end", 0.01), "extraction-end-later", t("sampleExtraction", "later"))}
      </View>
    </View>
  );
}
