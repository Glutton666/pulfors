import React, { useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Line, Rect } from "react-native-svg";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { calculateWaveformPeaks } from "@/lib/audio-analysis-pure";

const PREVIEW_COLUMNS = 96;

export function ProcessedWaveformPreview({
  pcm,
  sampleRate,
  onPressPlay,
  playing,
  disabled = false,
}: {
  pcm: Float32Array;
  sampleRate: number;
  onPressPlay?: () => void;
  playing?: boolean;
  disabled?: boolean;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const durationSec = sampleRate > 0 ? pcm.length / sampleRate : 0;
  const peaks = useMemo(() => calculateWaveformPeaks(pcm, PREVIEW_COLUMNS), [pcm]);
  const peakMax = Math.max(0.01, ...peaks);

  const lines = useMemo(
    () =>
      peaks.map((peak, index) => {
        const x = ((index + 0.5) / Math.max(1, peaks.length)) * 1000;
        const h = Math.max(4, (peak / peakMax) * 78);
        return { key: index, x, y1: 50 - h / 2, y2: 50 + h / 2 };
      }),
    [peaks, peakMax],
  );

  return (
    <Pressable
      testID="extraction-processed-waveform"
      accessibilityRole="button"
      accessibilityLabel={t("sampleExtraction", "processedWaveform")}
      disabled={disabled || !onPressPlay}
      onPress={onPressPlay}
      style={{
        borderRadius: 12,
        borderWidth: 1,
        borderColor: playing ? C.accent : C.border,
        backgroundColor: C.surfaceLight,
        overflow: "hidden",
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 10,
          paddingTop: 6,
          paddingBottom: 2,
        }}
      >
        <Text style={{ color: C.textSecondary, fontSize: 12, fontWeight: "600" }}>
          {t("sampleExtraction", "processedWaveform")}
        </Text>
        <Text
          testID="extraction-processed-duration"
          style={{ color: C.accent, fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] }}
        >
          {durationSec.toFixed(3)} {t("sampleExtraction", "seconds")}
        </Text>
      </View>
      <View style={{ height: 76, width: "100%" }}>
        <Svg width="100%" height="100%" viewBox="0 0 1000 100" preserveAspectRatio="none" pointerEvents="none">
          <Rect x="0" y="0" width="1000" height="100" fill={C.surfaceLight} />
          <Line x1="0" x2="1000" y1="50" y2="50" stroke={C.border} strokeWidth="1.5" />
          {lines.map((line) => (
            <Line
              key={line.key}
              x1={line.x}
              x2={line.x}
              y1={line.y1}
              y2={line.y2}
              stroke={C.accent}
              strokeOpacity={0.85}
              strokeWidth={Math.max(2, 740 / PREVIEW_COLUMNS)}
              strokeLinecap="round"
            />
          ))}
        </Svg>
      </View>
    </Pressable>
  );
}
