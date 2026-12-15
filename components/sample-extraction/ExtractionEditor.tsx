import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useExtractionPreview } from "@/hooks/useExtractionPreview";
import { extractionCandidates, extractRange, EXTRACTION_RATE, processExtraction, type ExtractionEffects } from "@/lib/sample-extraction-pure";
import { ExtractionWaveform } from "./ExtractionWaveform";
import { ProcessedWaveformPreview } from "./ProcessedWaveformPreview";
import { EffectRackPanel } from "./EffectRackPanel";

export function ExtractionEditor({ pcm, start, end, onChange, effects, onEffectsChange, effectsOnly = false, disabled = false, previewController }: {
  pcm: Float32Array; start: number; end: number;
  onChange: (start: number, end: number) => void;
  effects: ExtractionEffects; onEffectsChange: (effects: ExtractionEffects) => void;
  effectsOnly?: boolean;
  disabled?: boolean;
  previewController?: ReturnType<typeof useExtractionPreview>;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const ownPreview = useExtractionPreview();
  const { play, stop, error, playing } = previewController ?? ownPreview;
  const [candidates, setCandidates] = useState<number[] | null>(null);
  const [loop, setLoop] = useState(true);
  const [fineEditCollapsed, setFineEditCollapsed] = useState(false);
  const auditionCandidate = useRef(false);
  const [previousRegion, setPreviousRegion] = useState<{ start: number; end: number } | null>(null);
  const raw = useMemo(() => extractRange(pcm, EXTRACTION_RATE, start, end), [pcm, start, end]);
  const processed = useMemo(() => processExtraction(raw, effects), [raw, effects]);
  useEffect(() => {
    stop();
    if (auditionCandidate.current && !disabled) {
      auditionCandidate.current = false;
      void play(raw, false);
    }
  }, [pcm, start, end, effects, raw, stop, play, disabled]);
  useEffect(() => { setCandidates(null); setPreviousRegion(null); }, [pcm]);
  const togglePlay = useCallback(() => {
    if (disabled) return;
    if (playing) stop();
    else void play(effectsOnly ? processed : raw, loop);
  }, [disabled, playing, stop, play, effectsOnly, processed, raw, loop]);
  const button = (key: string, press: () => void, id = key) =>
    <Pressable testID={`extraction-${id}`} accessibilityRole="button" onPress={press} disabled={disabled}
      style={{ minHeight: 44, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface }}>
      <Text style={{ color: C.accent }}>{t("sampleExtraction", key as "original")}</Text>
    </Pressable>;
  const hasCandidates = !!candidates?.length;
  const stepOneBelowViewport = !effectsOnly ? (
    <View testID="extraction-below-viewport" style={{ gap: 8 }}>
      {hasCandidates ? (
        button("back", () => {
          if (previousRegion) onChange(previousRegion.start, previousRegion.end);
          setPreviousRegion(null);
          setCandidates(null);
        }, "candidates-back")
      ) : (
        button("findHits", () => {
          const found = extractionCandidates(pcm, EXTRACTION_RATE, start, end);
          setPreviousRegion(found.length ? { start, end } : null);
          setCandidates(found);
        })
      )}
      {candidates?.length === 0 && <View style={{ gap: 8 }}>
        <Text style={{ color: C.textSecondary }}>{t("sampleExtraction", "noHits")}</Text>
        {button("chooseManually", () => setCandidates(null))}
      </View>}
      {hasCandidates && <View style={{ gap: 8 }}>
        <Text testID="extraction-candidate-legend" style={{ color: C.textSecondary, fontSize: 12 }}>
          {t("sampleExtraction", "candidateLegend")}
        </Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {candidates.map((time, index) => <Pressable key={time} testID={`extraction-candidate-${index}`}
            accessibilityRole="button" disabled={disabled} onPress={() => {
              const from = Math.max(0, time - 0.015), to = Math.min(pcm.length / EXTRACTION_RATE, time + 0.3);
              setPreviousRegion(current => current ?? { start, end });
              auditionCandidate.current = true;
              onChange(from, to);
            }} style={{ minHeight: 44, padding: 12, backgroundColor: C.accentDim, borderRadius: 8 }}>
            <Text style={{ color: C.accent }}>{time.toFixed(3)} s</Text>
          </Pressable>)}
        </View>
      </View>}
    </View>
  ) : undefined;
  const selectionLength = Math.max(0, end - start);
  const secondsUnit = t("sampleExtraction", "seconds");
  return <View style={{ gap: 14 }}>
    {effectsOnly ? (
      <View style={{ gap: 10 }}>
        <Pressable
          testID="extraction-fine-edit-toggle"
          accessibilityRole="button"
          accessibilityState={{ expanded: !fineEditCollapsed }}
          onPress={() => setFineEditCollapsed(collapsed => !collapsed)}
          style={{
            minHeight: 44,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: C.border,
            backgroundColor: C.surface,
            gap: 4,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ color: C.text, fontWeight: "600" }}>{t("sampleExtraction", "fineEdit")}</Text>
            <Text style={{ color: C.accent, fontWeight: "600" }}>
              {t("sampleExtraction", fineEditCollapsed ? "expandFineEdit" : "collapseFineEdit")}
            </Text>
          </View>
          {fineEditCollapsed && (
            <Text testID="extraction-fine-edit-summary" style={{ color: C.textSecondary, fontSize: 13, fontVariant: ["tabular-nums"] }}>
              {start.toFixed(3)} – {end.toFixed(3)} {secondsUnit} ({selectionLength.toFixed(3)} {secondsUnit})
            </Text>
          )}
        </Pressable>
        {!fineEditCollapsed ? (
          <ExtractionWaveform
            pcm={pcm}
            sampleRate={EXTRACTION_RATE}
            start={start}
            end={end}
            onChange={onChange}
            disabled={disabled}
            onTogglePlay={togglePlay}
            initialMarginSeconds={0.15}
          />
        ) : (
          <View style={{ gap: 10 }}>
            <ProcessedWaveformPreview
              pcm={processed}
              sampleRate={EXTRACTION_RATE}
              onPressPlay={togglePlay}
              playing={playing}
              disabled={disabled}
            />
            <EffectRackPanel
              chain={effects.chain ?? []}
              onChangeChain={(chain) => onEffectsChange({ ...effects, chain })}
              samplePcm={raw}
              disabled={disabled}
            />
          </View>
        )}
      </View>
    ) : (
      <ExtractionWaveform
        pcm={pcm}
        sampleRate={EXTRACTION_RATE}
        start={start}
        end={end}
        onChange={onChange}
        disabled={disabled}
        belowViewport={stepOneBelowViewport}
        onTogglePlay={togglePlay}
      />
    )}
    {effectsOnly && effects.band && effects.band !== "off" && (
      <View
        testID="extraction-legacy-band-banner"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: C.border,
          backgroundColor: C.surface,
        }}
      >
        <Text style={{ color: C.textSecondary, fontSize: 13, flex: 1 }}>
          {t("sampleExtraction", "legacyBandActive")} · {t("sampleExtraction", `band_${effects.band}`)}
        </Text>
        <Pressable
          testID="extraction-legacy-band-clear"
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => onEffectsChange({ ...effects, band: "off" })}
          style={{
            minHeight: 44,
            paddingHorizontal: 12,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: C.border,
            backgroundColor: C.surfaceLight,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: C.accent, fontSize: 13, fontWeight: "600" }}>
            {t("sampleExtraction", "legacyBandClear")}
          </Text>
        </Pressable>
      </View>
    )}
    {effectsOnly && (["trimSilence", "fade", "normalize"] as const).map(key =>
      <View key={key} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <Text style={{ flex: 1, color: C.text }}>{t("sampleExtraction", key)}</Text>
        <Switch testID={`extraction-${key}`} accessibilityLabel={t("sampleExtraction", key)} disabled={disabled}
          value={effects[key]} onValueChange={value => onEffectsChange({ ...effects, [key]: value })} />
      </View>)}
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Text style={{ color: C.text }}>{t("sampleExtraction", "loop")}</Text>
      <Switch accessibilityLabel={t("sampleExtraction", "loop")} value={loop} disabled={disabled} onValueChange={value => { stop(); setLoop(value); }} />
    </View>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {button("original", () => { void play(raw, loop); })}
      {effectsOnly && button("processed", () => { void play(processed, loop); })}
      {button("stop", stop)}
    </View>
    {playing && <Text testID="extraction-playing" accessibilityLiveRegion="polite" style={{ color: C.accent }}>{t("sampleExtraction", "playing")}</Text>}
    {!!error && <Text accessibilityRole="alert" style={{ color: C.danger }}>{t("sampleExtraction", "previewError")}</Text>}
  </View>;
}
