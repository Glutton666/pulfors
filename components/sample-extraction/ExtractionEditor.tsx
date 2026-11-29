import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useExtractionPreview } from "@/hooks/useExtractionPreview";
import { extractionCandidates, extractRange, EXTRACTION_RATE, processExtraction, type ExtractionEffects } from "@/lib/sample-extraction-pure";
import { ExtractionWaveform } from "./ExtractionWaveform";

export function ExtractionEditor({ pcm, start, end, onChange, effects, onEffectsChange, effectsOnly = false, disabled = false }: {
  pcm: Float32Array; start: number; end: number;
  onChange: (start: number, end: number) => void;
  effects: ExtractionEffects; onEffectsChange: (effects: ExtractionEffects) => void;
  effectsOnly?: boolean;
  disabled?: boolean;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const { play, stop, error, playing } = useExtractionPreview();
  const [candidates, setCandidates] = useState<number[] | null>(null);
  const [loop, setLoop] = useState(true);
  const auditionCandidate = useRef(false);
  const raw = useMemo(() => extractRange(pcm, EXTRACTION_RATE, start, end), [pcm, start, end]);
  const processed = useMemo(() => processExtraction(raw, effects), [raw, effects]);
  useEffect(() => {
    stop(); setCandidates(null);
    if (auditionCandidate.current && !disabled) {
      auditionCandidate.current = false;
      void play(raw);
    }
  }, [pcm, start, end, effects, raw, stop, play, disabled]);
  const button = (key: string, press: () => void, id = key) =>
    <Pressable testID={`extraction-${id}`} accessibilityRole="button" onPress={press} disabled={disabled}
      style={{ minHeight: 44, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface }}>
      <Text style={{ color: C.accent }}>{t("sampleExtraction", key as "original")}</Text>
    </Pressable>;
  return <View style={{ gap: 14 }}>
    {!effectsOnly && <>
      <ExtractionWaveform pcm={pcm} sampleRate={EXTRACTION_RATE} start={start} end={end} onChange={onChange} disabled={disabled} />
      {button("findHits", () => setCandidates(extractionCandidates(pcm, EXTRACTION_RATE, start, end)))}
      {candidates?.length === 0 && <View>
        <Text style={{ color: C.textSecondary }}>{t("sampleExtraction", "noHits")}</Text>
        {button("chooseManually", () => setCandidates(null))}
      </View>}
      {!!candidates?.length && <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {candidates.map((time, index) => <Pressable key={time} testID={`extraction-candidate-${index}`}
          accessibilityRole="button" disabled={disabled} onPress={() => {
            const from = Math.max(start, time - 0.015), to = Math.min(end, time + 0.3);
            auditionCandidate.current = true;
            onChange(from, to);
          }} style={{ minHeight: 44, padding: 12, backgroundColor: C.accentDim, borderRadius: 8 }}>
          <Text style={{ color: C.accent }}>{time.toFixed(3)} s</Text>
        </Pressable>)}
      </View>}
    </>}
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
