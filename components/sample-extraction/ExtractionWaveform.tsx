import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PanResponder,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import Svg, { Line, Rect } from "react-native-svg";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { calculateWaveformPeaks } from "@/lib/audio-analysis-pure";

type ExtractionWaveformProps = {
  pcm: Float32Array;
  sampleRate: number;
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
  disabled?: boolean;
  belowViewport?: React.ReactNode;
  onTogglePlay?: () => void;
  initialMarginSeconds?: number;
};

const PEAK_COLUMNS = 128;
const MIN_TOUCH_SIZE = 44;
const DOUBLE_TAP_WINDOW_MS = 350;
const DOUBLE_TAP_MAX_DRIFT_PX = 36;
const DRAG_ACTIVATION_PX = 4;

export function computeInitialWaveformView(
  validDuration: number,
  selectionStart: number,
  selectionEnd: number,
  initialMarginSeconds?: number,
): { zoom: number; viewCenter: number } {
  if (!Number.isFinite(validDuration) || validDuration <= 0) {
    return { zoom: 1, viewCenter: 0 };
  }
  if (!Number.isFinite(initialMarginSeconds) || !initialMarginSeconds || initialMarginSeconds <= 0) {
    return { zoom: 1, viewCenter: validDuration / 2 };
  }
  const selectionLength = Math.max(0, selectionEnd - selectionStart);
  const targetVisible = Math.min(validDuration, selectionLength + initialMarginSeconds * 2);
  const zoom = targetVisible > 0 ? Math.max(1, Math.min(256, validDuration / targetVisible)) : 1;
  return { zoom, viewCenter: (selectionStart + selectionEnd) / 2 };
}

export function ExtractionWaveform({
  pcm,
  sampleRate,
  start,
  end,
  onChange,
  disabled = false,
  belowViewport,
  onTogglePlay,
  initialMarginSeconds,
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

  const initialView = computeInitialWaveformView(validDuration, selectionStart, selectionEnd, initialMarginSeconds);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(initialView.zoom);
  const [viewCenter, setViewCenter] = useState(initialView.viewCenter);
  const [startText, setStartText] = useState(formatSeconds(selectionStart));
  const [endText, setEndText] = useState(formatSeconds(selectionEnd));
  const [editingStart, setEditingStart] = useState(false);
  const [editingEnd, setEditingEnd] = useState(false);
  const viewportRef = useRef<View>(null);
  const boundsRef = useRef({ x: 0, width: 0 });
  const dragRef = useRef({ start, end, span: 0 });
  const lastInsideTapRef = useRef<{ atMs: number; x: number } | null>(null);
  const textRef = useRef({ start: startText, end: endText });
  textRef.current = { start: startText, end: endText };

  const visibleDuration = validDuration ? validDuration / zoom : 0;
  const viewStart = Math.max(0, Math.min(
    Math.max(0, validDuration - visibleDuration),
    viewCenter - visibleDuration / 2,
  ));
  const viewEnd = viewStart + visibleDuration;
  const visibleBounds = useRef({ start: viewStart, end: viewEnd });
  visibleBounds.current = { start: viewStart, end: viewEnd };
  const latestRef = useRef({
    start: selectionStart,
    end: selectionEnd,
    onChange,
    onTogglePlay,
    disabled,
    validDuration,
    minSelection,
    viewStart,
    visibleDuration,
    initialMarginSeconds,
  });
  latestRef.current = {
    start: selectionStart,
    end: selectionEnd,
    onChange,
    onTogglePlay,
    disabled,
    validDuration,
    minSelection,
    viewStart,
    visibleDuration,
    initialMarginSeconds,
  };

  useEffect(() => {
    if (!editingStart) setStartText(formatSeconds(selectionStart));
    if (!editingEnd) setEndText(formatSeconds(selectionEnd));
  }, [selectionStart, selectionEnd, editingStart, editingEnd, formatSeconds]);

  useEffect(() => {
    const next = computeInitialWaveformView(
      validDuration,
      latestRef.current.start,
      latestRef.current.end,
      initialMarginSeconds,
    );
    setZoom(next.zoom);
    setViewCenter(next.viewCenter);
  }, [pcm, validDuration, initialMarginSeconds]);

  useEffect(() => {
    if (!validDuration) {
      setViewCenter(0);
      setZoom(1);
      return;
    }
    if (selectionStart < visibleBounds.current.start || selectionEnd > visibleBounds.current.end) {
      setViewCenter((selectionStart + selectionEnd) / 2);
    }
  }, [validDuration, selectionStart, selectionEnd]);

  const peaks = useMemo(() => {
    return calculateWaveformPeaks(pcm.subarray(Math.floor(viewStart * safeRate), Math.ceil(viewEnd * safeRate)), PEAK_COLUMNS);
  }, [pcm, viewStart, viewEnd, safeRate]);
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
      ? Math.max(0, Math.min(validDuration - minLength, safeStart))
      : Math.max(0, Math.min(validDuration - minLength, safeStart));
    if (active === "end") {
      const high = Math.max(minLength, Math.min(validDuration, safeEnd));
      latestRef.current.onChange(high > low ? low : Math.max(0, high - selectionLength), high);
    } else {
      const high = Math.min(validDuration, Math.max(low + minLength, safeEnd > low ? safeEnd : low + selectionLength));
      latestRef.current.onChange(low, high);
    }
  }, [disabled, minSelection, selectionLength, validDuration]);

  const makeResponder = (edge: "start" | "end") => PanResponder.create({
    onStartShouldSetPanResponder: () => !latestRef.current.disabled,
    onMoveShouldSetPanResponder: () => !latestRef.current.disabled,
    onMoveShouldSetPanResponderCapture: (_event, gesture) => !latestRef.current.disabled && Math.abs(gesture.dx) > 3,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      const current = latestRef.current;
      dragRef.current = { start: current.start, end: current.end, span: current.visibleDuration };
      viewportRef.current?.measureInWindow((x, _y, measuredWidth) => {
        boundsRef.current = { x, width: measuredWidth };
      });
    },
    onPanResponderMove: (_event, gesture) => {
      const { width: measuredWidth } = boundsRef.current;
      const current = latestRef.current;
      if (current.disabled || measuredWidth <= 0 || dragRef.current.span <= 0) return;
      const origin = dragRef.current;
      const value = (edge === "start" ? origin.start : origin.end) + gesture.dx / measuredWidth * origin.span;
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
  const regionDrag = useRef({ start: 0, length: 0, span: 0, inside: false, moved: false, grantX: 0 });
  const bodyPan = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  if (!bodyPan.current) bodyPan.current = PanResponder.create({
    onStartShouldSetPanResponder: () => !latestRef.current.disabled,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: event => {
      const current = latestRef.current, measuredWidth = boundsRef.current.width;
      regionDrag.current = { start: 0, length: 0, span: 0, inside: false, moved: false, grantX: 0 };
      const localX = Number.isFinite(event.nativeEvent.locationX)
        ? event.nativeEvent.locationX
        : event.nativeEvent.pageX - boundsRef.current.x;
      if (measuredWidth <= 0 || current.validDuration <= 0 || !Number.isFinite(localX)) return;
      const at = current.viewStart + Math.max(0, Math.min(1, localX / measuredWidth)) * current.visibleDuration;
      const selectedLength = current.end - current.start;
      const isFullAudio = current.start <= current.minSelection + 0.001
        && current.end >= current.validDuration - current.minSelection - 0.001
        && !(current.initialMarginSeconds && current.initialMarginSeconds > 0);
      const insideSelection = !isFullAudio && at >= current.start && at <= current.end;
      if (insideSelection) {
        regionDrag.current = {
          start: current.start,
          length: selectedLength,
          span: current.visibleDuration,
          inside: true,
          moved: false,
          grantX: localX,
        };
        return;
      }
      lastInsideTapRef.current = null;
      const length = Math.min(current.validDuration, !isFullAudio && selectedLength < current.visibleDuration * 0.8 ? selectedLength : 0.3);
      const from = Math.max(0, Math.min(current.validDuration - length, at - length / 2));
      regionDrag.current = { start: from, length, span: current.visibleDuration, inside: false, moved: false, grantX: localX };
      current.onChange(from, from + length);
    },
    onPanResponderMove: (_event, gesture) => {
      const current = latestRef.current, drag = regionDrag.current, measuredWidth = boundsRef.current.width;
      if (current.disabled || !measuredWidth || !drag.length) return;
      if (drag.inside && !drag.moved && Math.abs(gesture.dx) < DRAG_ACTIVATION_PX) return;
      drag.moved = true;
      const from = Math.max(0, Math.min(current.validDuration - drag.length, drag.start + gesture.dx / measuredWidth * drag.span));
      current.onChange(from, from + drag.length);
    },
    onPanResponderRelease: () => {
      const current = latestRef.current, drag = regionDrag.current;
      if (drag.inside && !drag.moved && !current.disabled) {
        const now = Date.now();
        const prev = lastInsideTapRef.current;
        if (prev && now - prev.atMs <= DOUBLE_TAP_WINDOW_MS && Math.abs(drag.grantX - prev.x) <= DOUBLE_TAP_MAX_DRIFT_PX) {
          lastInsideTapRef.current = null;
          current.onTogglePlay?.();
        } else {
          lastInsideTapRef.current = { atMs: now, x: drag.grantX };
        }
      } else if (drag.moved) {
        lastInsideTapRef.current = null;
      }
    },
  });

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

  const commitText = (edge: "start" | "end", submitted?: string) => {
    const text = (submitted ?? textRef.current[edge]).trim();
    const value = text ? Number(text) : NaN;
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
    const nextZoom = Math.max(1, Math.min(256, zoom * (direction > 0 ? 1.6 : 1 / 1.6)));
    setZoom(nextZoom);
    setViewCenter((selectionStart + selectionEnd) / 2);
  };

  const startX = visibleDuration ? ((selectionStart - viewStart) / visibleDuration) * 1000 : 0;
  const endX = visibleDuration ? ((selectionEnd - viewStart) / visibleDuration) * 1000 : 1000;
  const startHandleLeft = Math.max(0, Math.min(width - MIN_TOUCH_SIZE, startX / 1000 * width - MIN_TOUCH_SIZE / 2));
  const endHandleLeft = Math.max(0, Math.min(width - MIN_TOUCH_SIZE, endX / 1000 * width - MIN_TOUCH_SIZE / 2));
  const visiblePeaks = useMemo(() => {
    if (!validDuration || !peaks.length) return [];
    return peaks.map((peak, index) => {
      const x = ((index + 0.5) / peaks.length) * 1000;
      const height = Math.max(5, (peak / peakMax) * 76);
      return { x, y1: 50 - height / 2, y2: 50 + height / 2, key: index };
    }).filter((item): item is { x: number; y1: number; y2: number; key: number } => item !== null);
  }, [validDuration, peaks, viewStart, viewEnd, visibleDuration, peakMax]);

  const controlButton = (
    label: string,
    onPress: () => void,
    testID: string,
    accessibilityLabel: string,
    variant: "symbol" | "text" = "symbol",
  ) => {
    const isText = variant === "text";
    return (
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
          paddingHorizontal: isText ? 12 : 0,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 10,
          borderWidth: 1,
          borderColor: C.border,
          backgroundColor: C.surface,
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <Text
          numberOfLines={1}
          style={{
            color: C.text,
            fontSize: isText ? 13 : 18,
            fontWeight: isText ? "600" : "700",
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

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
      <View
        testID="extraction-zoom-toolbar"
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text
          testID="extraction-zoom-label"
          numberOfLines={1}
          style={{
            color: C.textSecondary,
            fontSize: 13,
            fontWeight: "600",
            fontVariant: ["tabular-nums"],
          }}
        >
          {t("sampleExtraction", "scale")} {(visibleDuration ? validDuration / visibleDuration : 1).toFixed(1)}×
        </Text>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "flex-end",
            flexGrow: 1,
            gap: 8,
          }}
        >
          <View
            testID="extraction-zoom-group"
            style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}
          >
            {controlButton("−", () => changeZoom(-1), "extraction-zoom-out", t("sampleExtraction", "zoomOut"))}
            {controlButton("+", () => changeZoom(1), "extraction-zoom-in", t("sampleExtraction", "zoomIn"))}
            {controlButton(
              t("sampleExtraction", "showAll"),
              () => { setZoom(1); setViewCenter(validDuration / 2); },
              "extraction-show-all",
              t("sampleExtraction", "showAll"),
              "text",
            )}
          </View>
          {zoom > 1 && (
            <View
              testID="extraction-pan-group"
              style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}
            >
              {controlButton("‹", () => setViewCenter(Math.max(visibleDuration / 2, viewCenter - visibleDuration * 0.7)), "extraction-pan-earlier", t("sampleExtraction", "earlier"))}
              {controlButton("›", () => setViewCenter(Math.min(validDuration - visibleDuration / 2, viewCenter + visibleDuration * 0.7)), "extraction-pan-later", t("sampleExtraction", "later"))}
            </View>
          )}
        </View>
      </View>

      <View
        ref={viewportRef}
        testID="extraction-waveform-viewport"
        collapsable={false}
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
        <Svg width="100%" height="100%" viewBox="0 0 1000 100" preserveAspectRatio="none" pointerEvents="none">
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
        <View {...bodyPan.current.panHandlers} testID="extraction-region-drag"
          style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 1,
            ...(Platform.OS === "web" ? { touchAction: "none" as const } : {}) }} />

        {width > 0 && visibleDuration > 0 && (
          <>
            <View
              {...startPan.panHandlers}
              testID="extraction-start-handle"
              accessibilityRole="adjustable"
              accessibilityLabel={t("sampleExtraction", "start")}
              accessibilityHint={t("sampleExtraction", "earlier")}
              accessibilityValue={{ min: 0, max: validDuration, now: selectionStart }}
              pointerEvents={disabled || selectionStart < viewStart || selectionStart > viewEnd ? "none" : "auto"}
              style={{
                position: "absolute",
                left: startHandleLeft,
                top: 0,
                height: 53,
                width: MIN_TOUCH_SIZE,
                alignItems: "center",
                justifyContent: "center",
                zIndex: 2,
                opacity: selectionStart < viewStart || selectionStart > viewEnd ? 0 : 1,
                ...(Platform.OS === "web" ? { touchAction: "none" as const } : {}),
              }}
            >
              <View testID="extraction-start-grip" style={{ position: "absolute", top: 3,
                left: Math.max(0, Math.min(MIN_TOUCH_SIZE - 4, startX / 1000 * width - startHandleLeft - 2)),
                width: 4, height: 36, borderRadius: 3, backgroundColor: C.accent }} />
              <Text style={{ color: C.text, fontSize: 10, marginTop: 38 }}>{t("sampleExtraction", "start")}</Text>
            </View>
            <View
              {...endPan.panHandlers}
              testID="extraction-end-handle"
              accessibilityRole="adjustable"
              accessibilityLabel={t("sampleExtraction", "end")}
              accessibilityHint={t("sampleExtraction", "later")}
              accessibilityValue={{ min: 0, max: validDuration, now: selectionEnd }}
              pointerEvents={disabled || selectionEnd < viewStart || selectionEnd > viewEnd ? "none" : "auto"}
              style={{
                position: "absolute",
                left: endHandleLeft,
                top: 53,
                bottom: 0,
                width: MIN_TOUCH_SIZE,
                alignItems: "center",
                justifyContent: "center",
                zIndex: 3,
                opacity: selectionEnd < viewStart || selectionEnd > viewEnd ? 0 : 1,
                ...(Platform.OS === "web" ? { touchAction: "none" as const } : {}),
              }}
            >
              <View testID="extraction-end-grip" style={{ position: "absolute", top: 3,
                left: Math.max(0, Math.min(MIN_TOUCH_SIZE - 4, endX / 1000 * width - endHandleLeft - 2)),
                width: 4, height: 36, borderRadius: 3, backgroundColor: C.accent }} />
              <Text style={{ color: C.text, fontSize: 10, marginTop: 38 }}>{t("sampleExtraction", "end")}</Text>
            </View>
          </>
        )}
      </View>

      {belowViewport}

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ width: 48, color: C.textSecondary, fontSize: 13, fontWeight: "600" }}>
          {t("sampleExtraction", "start")}
        </Text>
        {controlButton("−", () => moveBy("start", -0.01), "extraction-start-earlier", t("sampleExtraction", "earlier"))}
        <TextInput
          testID="extraction-start"
          accessibilityLabel={t("sampleExtraction", "start")}
          value={startText}
          onChangeText={value => { textRef.current.start = value; setStartText(value); }}
          onFocus={() => setEditingStart(true)}
          onBlur={() => commitText("start")}
          onSubmitEditing={event => commitText("start", event.nativeEvent.text)}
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
          onChangeText={value => { textRef.current.end = value; setEndText(value); }}
          onFocus={() => setEditingEnd(true)}
          onBlur={() => commitText("end")}
          onSubmitEditing={event => commitText("end", event.nativeEvent.text)}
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
