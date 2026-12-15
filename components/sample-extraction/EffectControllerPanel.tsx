import React, { useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Circle, Line, Path, Rect } from "react-native-svg";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  EXTRACTION_RATE,
  measureCompressorGainReductionDb,
  measureLimiterGainReductionDb,
  type ExtractionEffectNode,
  type FadeCurveType,
  type PitchShiftMode,
  type SaturationMode,
} from "@/lib/sample-extraction-pure";
import { CreativeEffectControllers } from "./CreativeEffectControllers";

const MIN_TOUCH = 44;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function StepBar({
  label,
  valueText,
  value,
  min,
  max,
  step,
  onChange,
  disabled,
  testIDPrefix,
  bidirectional = false,
}: {
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  testIDPrefix: string;
  bidirectional?: boolean;
}) {
  const { colors: C } = useTheme();
  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
  const zeroRatio = max > min ? clamp((0 - min) / (max - min), 0, 1) : 0.5;
  const fillLeft = bidirectional ? Math.min(ratio, zeroRatio) * 100 : 0;
  const fillWidth = bidirectional ? Math.abs(ratio - zeroRatio) * 100 : ratio * 100;

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ color: C.text, fontSize: 13, fontWeight: "600" }}>{label}</Text>
        <Text
          testID={`${testIDPrefix}-value`}
          style={{ color: C.accent, fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] }}
        >
          {valueText}
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Pressable
          testID={`${testIDPrefix}-dec`}
          accessibilityRole="button"
          accessibilityLabel={`${label} -`}
          disabled={disabled || value <= min}
          onPress={() => onChange(Number(clamp(value - step, min, max).toFixed(3)))}
          style={{
            minWidth: MIN_TOUCH,
            minHeight: MIN_TOUCH,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: C.border,
            backgroundColor: C.surface,
            alignItems: "center",
            justifyContent: "center",
            opacity: disabled || value <= min ? 0.4 : 1,
          }}
        >
          <Text style={{ color: C.text, fontSize: 18, fontWeight: "700" }}>−</Text>
        </Pressable>
        <View
          style={{
            flex: 1,
            height: 12,
            borderRadius: 6,
            backgroundColor: C.surfaceLight,
            borderWidth: 1,
            borderColor: C.border,
            overflow: "hidden",
            position: "relative",
          }}
        >
          {bidirectional && (
            <View
              style={{
                position: "absolute",
                left: `${zeroRatio * 100}%`,
                top: 0,
                bottom: 0,
                width: 2,
                backgroundColor: C.textSecondary,
                opacity: 0.5,
              }}
            />
          )}
          <View
            style={{
              position: "absolute",
              left: `${fillLeft}%`,
              width: `${fillWidth}%`,
              top: 0,
              bottom: 0,
              backgroundColor: C.accent,
              opacity: 0.85,
            }}
          />
        </View>
        <Pressable
          testID={`${testIDPrefix}-inc`}
          accessibilityRole="button"
          accessibilityLabel={`${label} +`}
          disabled={disabled || value >= max}
          onPress={() => onChange(Number(clamp(value + step, min, max).toFixed(3)))}
          style={{
            minWidth: MIN_TOUCH,
            minHeight: MIN_TOUCH,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: C.border,
            backgroundColor: C.surface,
            alignItems: "center",
            justifyContent: "center",
            opacity: disabled || value >= max ? 0.4 : 1,
          }}
        >
          <Text style={{ color: C.text, fontSize: 18, fontWeight: "700" }}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ChoiceChips<T extends string>({
  options,
  value,
  onChange,
  disabled,
  testIDPrefix,
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
  testIDPrefix: string;
}) {
  const { colors: C } = useTheme();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            testID={`${testIDPrefix}-${opt.value}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: active, disabled }}
            aria-checked={active}
            disabled={disabled}
            onPress={() => onChange(opt.value)}
            style={{
              minHeight: MIN_TOUCH,
              paddingHorizontal: 12,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: active ? C.accent : C.border,
              backgroundColor: active ? C.accentDim : C.surface,
              alignItems: "center",
              justifyContent: "center",
              opacity: disabled ? 0.45 : 1,
            }}
          >
            <Text style={{ color: active ? C.accent : C.text, fontSize: 13, fontWeight: "600" }}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function GainReductionMeter({ grDb, label }: { grDb: number; label: string }) {
  const { colors: C } = useTheme();
  const pct = clamp(grDb / 24, 0, 1) * 100;
  return (
    <View testID="effect-gr-meter" style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: C.textSecondary, fontSize: 12 }}>{label}</Text>
        <Text style={{ color: C.accent, fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
          -{grDb.toFixed(1)} dB
        </Text>
      </View>
      <View
        style={{
          height: 8,
          borderRadius: 4,
          backgroundColor: C.surfaceLight,
          borderWidth: 1,
          borderColor: C.border,
          overflow: "hidden",
        }}
      >
        <View style={{ width: `${pct}%`, height: "100%", backgroundColor: C.danger, opacity: 0.85 }} />
      </View>
    </View>
  );
}

export function EffectControllerPanel({
  node,
  onChange,
  samplePcm,
  disabled = false,
}: {
  node: ExtractionEffectNode;
  onChange: (next: ExtractionEffectNode) => void;
  samplePcm: Float32Array;
  disabled?: boolean;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const copy = (key: string) => t("sampleExtraction", key as "title");

  const compGr = useMemo(
    () => (node.type === "compressor" ? measureCompressorGainReductionDb(samplePcm, node, EXTRACTION_RATE) : 0),
    [samplePcm, node],
  );
  const limGr = useMemo(
    () => (node.type === "limiter" ? measureLimiterGainReductionDb(samplePcm, node, EXTRACTION_RATE) : 0),
    [samplePcm, node],
  );

  if (node.type === "compressor") {
    const threshNorm = (node.thresholdDb + 48) / 48; // 0..1
    const tx = threshNorm * 200;
    const ty = 100 - threshNorm * 100;
    const topOver = (0 - node.thresholdDb) / node.ratio;
    const endOutNorm = clamp((node.thresholdDb + topOver + 48) / 48, 0, 1);
    const endY = 100 - endOutNorm * 100;
    return (
      <View testID="effect-controller-compressor" style={{ gap: 12 }}>
        <View style={{ height: 96, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="100" x2="200" y2="0" stroke={C.border} strokeWidth="1.5" strokeDasharray="4 4" />
            <Line x1={tx} y1="0" x2={tx} y2="100" stroke={C.textSecondary} strokeWidth="1" strokeDasharray="3 3" />
            <Path d={`M 0 100 L ${tx} ${ty} L 200 ${endY}`} stroke={C.accent} strokeWidth="3" fill="none" />
            <Circle cx={tx} cy={ty} r="4.5" fill={C.accent} />
          </Svg>
        </View>
        <GainReductionMeter grDb={compGr} label={copy("effectGainReduction")} />
        <StepBar label={copy("effectThreshold")} valueText={`${node.thresholdDb} dB`} value={node.thresholdDb} min={-48} max={0} step={2} disabled={disabled} testIDPrefix="effect-comp-threshold" onChange={(thresholdDb) => onChange({ ...node, thresholdDb })} />
        <StepBar label={copy("effectRatio")} valueText={`${node.ratio}:1`} value={node.ratio} min={1} max={20} step={1} disabled={disabled} testIDPrefix="effect-comp-ratio" onChange={(ratio) => onChange({ ...node, ratio })} />
        <StepBar label={copy("effectAttack")} valueText={`${node.attackMs} ms`} value={node.attackMs} min={0.5} max={100} step={2.5} disabled={disabled} testIDPrefix="effect-comp-attack" onChange={(attackMs) => onChange({ ...node, attackMs })} />
        <StepBar label={copy("effectRelease")} valueText={`${node.releaseMs} ms`} value={node.releaseMs} min={10} max={500} step={20} disabled={disabled} testIDPrefix="effect-comp-release" onChange={(releaseMs) => onChange({ ...node, releaseMs })} />
        <StepBar label={copy("effectMakeup")} valueText={`+${node.makeupDb} dB`} value={node.makeupDb} min={0} max={24} step={1} disabled={disabled} testIDPrefix="effect-comp-makeup" onChange={(makeupDb) => onChange({ ...node, makeupDb })} />
      </View>
    );
  }

  if (node.type === "transient") {
    const atkH = clamp(50 + (node.attack / 100) * 38, 12, 90);
    const susH = clamp(32 + (node.sustain / 100) * 26, 6, 66);
    return (
      <View testID="effect-controller-transient" style={{ gap: 12 }}>
        <View style={{ height: 84, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="88" x2="200" y2="88" stroke={C.border} strokeWidth="1.5" />
            <Path d={`M 8 88 L 30 ${88 - atkH} L 54 ${88 - susH} L 188 88`} stroke={C.accent} strokeWidth="3" fill="none" />
            <Circle cx="30" cy={88 - atkH} r="4.5" fill={C.accent} />
            <Circle cx="54" cy={88 - susH} r="4" fill={C.textSecondary} />
          </Svg>
        </View>
        <StepBar label={copy("effectAttack")} valueText={`${node.attack > 0 ? "+" : ""}${node.attack}%`} value={node.attack} min={-100} max={100} step={10} bidirectional disabled={disabled} testIDPrefix="effect-trans-attack" onChange={(attack) => onChange({ ...node, attack })} />
        <StepBar label={copy("effectSustain")} valueText={`${node.sustain > 0 ? "+" : ""}${node.sustain}%`} value={node.sustain} min={-100} max={100} step={10} bidirectional disabled={disabled} testIDPrefix="effect-trans-sustain" onChange={(sustain) => onChange({ ...node, sustain })} />
      </View>
    );
  }

  if (node.type === "gate") {
    const threshNorm = (node.thresholdDb + 60) / 54;
    const tx = clamp(threshNorm, 0, 1) * 200;
    const ty = 100 - clamp(threshNorm, 0, 1) * 100;
    return (
      <View testID="effect-controller-gate" style={{ gap: 12 }}>
        <View style={{ height: 88, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Rect x="0" y="0" width={tx} height="100" fill={C.text} opacity={0.08} />
            <Line x1="0" y1="100" x2="200" y2="0" stroke={C.border} strokeWidth="1.5" strokeDasharray="4 4" />
            <Path d={`M 0 98 L ${tx} 98 L ${tx} ${ty} L 200 0`} stroke={C.accent} strokeWidth="3" fill="none" />
            <Circle cx={tx} cy={ty} r="4.5" fill={C.accent} />
          </Svg>
        </View>
        <StepBar label={copy("effectThreshold")} valueText={`${node.thresholdDb} dB`} value={node.thresholdDb} min={-60} max={-6} step={3} disabled={disabled} testIDPrefix="effect-gate-threshold" onChange={(thresholdDb) => onChange({ ...node, thresholdDb })} />
        <StepBar label={copy("effectHold")} valueText={`${node.holdMs} ms`} value={node.holdMs} min={0} max={200} step={10} disabled={disabled} testIDPrefix="effect-gate-hold" onChange={(holdMs) => onChange({ ...node, holdMs })} />
        <StepBar label={copy("effectRelease")} valueText={`${node.releaseMs} ms`} value={node.releaseMs} min={5} max={300} step={15} disabled={disabled} testIDPrefix="effect-gate-release" onChange={(releaseMs) => onChange({ ...node, releaseMs })} />
      </View>
    );
  }

  if (node.type === "limiter") {
    const ceilNorm = clamp((node.ceilingDb + 12) / 12, 0.05, 1);
    const cy = 100 - ceilNorm * 88;
    return (
      <View testID="effect-controller-limiter" style={{ gap: 12 }}>
        <View style={{ height: 88, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1={cy} x2="200" y2={cy} stroke={C.danger} strokeWidth="1.5" strokeDasharray="4 3" />
            <Path d={`M 0 100 L ${ceilNorm * 160} ${cy} L 200 ${cy}`} stroke={C.accent} strokeWidth="3" fill="none" />
            <Circle cx={ceilNorm * 160} cy={cy} r="4.5" fill={C.accent} />
          </Svg>
        </View>
        <GainReductionMeter grDb={limGr} label={copy("effectGainReduction")} />
        <StepBar label={copy("effectCeiling")} valueText={`${node.ceilingDb.toFixed(1)} dB`} value={node.ceilingDb} min={-12} max={-0.1} step={0.5} disabled={disabled} testIDPrefix="effect-lim-ceiling" onChange={(ceilingDb) => onChange({ ...node, ceilingDb })} />
        <StepBar label={copy("effectDrive")} valueText={`+${node.driveDb} dB`} value={node.driveDb} min={0} max={18} step={1} disabled={disabled} testIDPrefix="effect-lim-drive" onChange={(driveDb) => onChange({ ...node, driveDb })} />
      </View>
    );
  }

  if (node.type === "envelope") {
    const sampleMs = Math.max(50, (samplePcm.length / EXTRACTION_RATE) * 1000);
    const inX = clamp((node.fadeInMs / sampleMs) * 200, 0, 96);
    const outX = 200 - clamp((node.fadeOutMs / sampleMs) * 200, 0, 96);
    const inCtrlX = node.fadeInCurve === "sharp" ? inX * 0.85 : node.fadeInCurve === "smooth" ? inX * 0.5 : inX * 0.5;
    const inCtrlY = node.fadeInCurve === "sharp" ? 92 : node.fadeInCurve === "smooth" ? 14 : 53;
    const outCtrlX = node.fadeOutCurve === "sharp" ? outX + (200 - outX) * 0.15 : outX + (200 - outX) * 0.5;
    const outCtrlY = node.fadeOutCurve === "sharp" ? 92 : node.fadeOutCurve === "smooth" ? 14 : 53;
    const curveOptions: ReadonlyArray<{ value: FadeCurveType; label: string }> = [
      { value: "linear", label: copy("effectCurveLinear") },
      { value: "smooth", label: copy("effectCurveSmooth") },
      { value: "sharp", label: copy("effectCurveSharp") },
    ];
    return (
      <View testID="effect-controller-envelope" style={{ gap: 12 }}>
        <View style={{ height: 90, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="92" x2="200" y2="92" stroke={C.border} strokeWidth="1.5" />
            <Path
              d={`M 0 92 Q ${inCtrlX} ${inCtrlY} ${inX} 14 L ${outX} 14 Q ${outCtrlX} ${outCtrlY} 200 92`}
              stroke={C.accent}
              strokeWidth="3"
              fill="none"
            />
            <Circle cx={inX} cy="14" r="4.5" fill={C.accent} />
            <Circle cx={outX} cy="14" r="4.5" fill={C.accent} />
          </Svg>
        </View>
        <StepBar label={copy("effectFadeIn")} valueText={`${node.fadeInMs} ms`} value={node.fadeInMs} min={0} max={2000} step={10} disabled={disabled} testIDPrefix="effect-env-fadein" onChange={(fadeInMs) => onChange({ ...node, fadeInMs })} />
        <ChoiceChips options={curveOptions} value={node.fadeInCurve} disabled={disabled} testIDPrefix="effect-env-incurve" onChange={(fadeInCurve) => onChange({ ...node, fadeInCurve })} />
        <StepBar label={copy("effectFadeOut")} valueText={`${node.fadeOutMs} ms`} value={node.fadeOutMs} min={0} max={2000} step={10} disabled={disabled} testIDPrefix="effect-env-fadeout" onChange={(fadeOutMs) => onChange({ ...node, fadeOutMs })} />
        <ChoiceChips options={curveOptions} value={node.fadeOutCurve} disabled={disabled} testIDPrefix="effect-env-outcurve" onChange={(fadeOutCurve) => onChange({ ...node, fadeOutCurve })} />
      </View>
    );
  }

  if (node.type === "eq") {
    const toY = (db: number) => 50 - (db / 12) * 38;
    const ly = toY(node.lowDb);
    const my = toY(node.midDb);
    const hy = toY(node.highDb);
    return (
      <View testID="effect-controller-eq" style={{ gap: 12 }}>
        <View style={{ height: 96, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="50" x2="200" y2="50" stroke={C.border} strokeWidth="1.5" strokeDasharray="4 4" />
            <Path
              d={`M 0 ${ly} Q 50 ${ly} 100 ${my} T 200 ${hy}`}
              stroke={C.accent}
              strokeWidth="3"
              fill="none"
            />
            <Circle cx="34" cy={ly} r="5" fill={C.accent} />
            <Circle cx="100" cy={my} r="5" fill={C.accent} />
            <Circle cx="166" cy={hy} r="5" fill={C.accent} />
          </Svg>
        </View>
        <StepBar label={copy("effectLow")} valueText={`${node.lowDb > 0 ? "+" : ""}${node.lowDb} dB`} value={node.lowDb} min={-12} max={12} step={1} bidirectional disabled={disabled} testIDPrefix="effect-eq-low" onChange={(lowDb) => onChange({ ...node, lowDb })} />
        <StepBar label={copy("effectMid")} valueText={`${node.midDb > 0 ? "+" : ""}${node.midDb} dB`} value={node.midDb} min={-12} max={12} step={1} bidirectional disabled={disabled} testIDPrefix="effect-eq-mid" onChange={(midDb) => onChange({ ...node, midDb })} />
        <StepBar label={copy("effectHigh")} valueText={`${node.highDb > 0 ? "+" : ""}${node.highDb} dB`} value={node.highDb} min={-12} max={12} step={1} bidirectional disabled={disabled} testIDPrefix="effect-eq-high" onChange={(highDb) => onChange({ ...node, highDb })} />
      </View>
    );
  }

  if (node.type === "saturation") {
    const k = 1 + (node.drive / 100) * 8;
    const norm = Math.tanh(k) || 1;
    const pts: string[] = [];
    for (let i = 0; i <= 20; i++) {
      const xNorm = (i / 20) * 2 - 1;
      let yNorm = xNorm;
      if (node.mode === "tape") yNorm = Math.tanh(xNorm * k) / norm;
      else if (node.mode === "tube") yNorm = (Math.tanh(xNorm * k + 0.2) - Math.tanh(0.2)) / norm;
      else yNorm = clamp(xNorm * (1 + (node.drive / 100) * 5), -0.85, 0.85) / 0.85;
      const sx = (i / 20) * 200;
      const sy = 50 - yNorm * 40;
      pts.push(`${i === 0 ? "M" : "L"} ${sx.toFixed(1)} ${sy.toFixed(1)}`);
    }
    const modeOptions: ReadonlyArray<{ value: SaturationMode; label: string }> = [
      { value: "tape", label: copy("effectSatTape") },
      { value: "tube", label: copy("effectSatTube") },
      { value: "hard", label: copy("effectSatHard") },
    ];
    return (
      <View testID="effect-controller-saturation" style={{ gap: 12 }}>
        <View style={{ height: 88, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="90" x2="200" y2="10" stroke={C.border} strokeWidth="1.5" strokeDasharray="4 4" />
            <Path d={pts.join(" ")} stroke={C.accent} strokeWidth="3" fill="none" />
          </Svg>
        </View>
        <ChoiceChips options={modeOptions} value={node.mode} disabled={disabled} testIDPrefix="effect-sat-mode" onChange={(mode) => onChange({ ...node, mode })} />
        <StepBar label={copy("effectDrive")} valueText={`${node.drive}%`} value={node.drive} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-sat-drive" onChange={(drive) => onChange({ ...node, drive })} />
        <StepBar label={copy("effectMix")} valueText={`${node.mix}%`} value={node.mix} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-sat-mix" onChange={(mix) => onChange({ ...node, mix })} />
      </View>
    );
  }

  if (node.type === "subHarmonic") {
    const subHeight = 14 + (node.amount / 100) * 68;
    const cutoffX = 50 + ((node.cutoffHz - 60) / 120) * 100;
    return (
      <View testID="effect-controller-subHarmonic" style={{ gap: 12 }}>
        <View style={{ height: 82, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="90" x2="200" y2="90" stroke={C.border} strokeWidth="1.5" />
            <Rect x="28" y={90 - subHeight} width="26" height={subHeight} rx="4" fill={C.accent} opacity={0.85} />
            <Rect x={cutoffX} y="32" width="22" height="58" rx="4" fill={C.textSecondary} opacity={0.45} />
          </Svg>
        </View>
        <StepBar label={copy("effectAmount")} valueText={`${node.amount}%`} value={node.amount} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-sub-amount" onChange={(amount) => onChange({ ...node, amount })} />
        <StepBar label={copy("effectCutoff")} valueText={`${node.cutoffHz} Hz`} value={node.cutoffHz} min={60} max={180} step={10} disabled={disabled} testIDPrefix="effect-sub-cutoff" onChange={(cutoffHz) => onChange({ ...node, cutoffHz })} />
      </View>
    );
  }

  if (node.type === "exciter") {
    const freqX = 55 + ((node.freqHz - 2000) / 6000) * 90;
    const boostY = 72 - (node.amount / 100) * 54;
    return (
      <View testID="effect-controller-exciter" style={{ gap: 12 }}>
        <View style={{ height: 82, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="72" x2="200" y2="72" stroke={C.border} strokeWidth="1.5" strokeDasharray="4 4" />
            <Path d={`M 0 72 L ${freqX} 72 Q ${(freqX + 200) / 2} ${boostY} 200 ${boostY}`} stroke={C.accent} strokeWidth="3" fill="none" />
            <Circle cx={freqX} cy="72" r="4.5" fill={C.accent} />
          </Svg>
        </View>
        <StepBar label={copy("effectAmount")} valueText={`${node.amount}%`} value={node.amount} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-exc-amount" onChange={(amount) => onChange({ ...node, amount })} />
        <StepBar label={copy("effectFreq")} valueText={`${node.freqHz} Hz`} value={node.freqHz} min={2000} max={8000} step={200} disabled={disabled} testIDPrefix="effect-exc-freq" onChange={(freqHz) => onChange({ ...node, freqHz })} />
      </View>
    );
  }

  if (node.type === "reverb") {
    const maxTimeMs = 3000;
    const decayX = clamp((node.decayMs / maxTimeMs) * 184 + 12, 24, 196);
    const gateX = clamp((node.gateMs / maxTimeMs) * 184 + 12, 20, 192);
    const topY = 88 - (0.25 + (node.mix / 100) * 0.65) * 74;
    const decayPath = node.gated
      ? `M 12 ${topY} Q ${(12 + gateX) / 2} ${topY + 14} ${gateX} ${Math.min(84, topY + 26)} L ${gateX + 4} 88 L 196 88`
      : `M 12 ${topY} Q ${(12 + decayX) / 2} ${Math.min(86, topY + 46)} ${decayX} 88 L 196 88`;
    return (
      <View testID="effect-controller-reverb" style={{ gap: 12 }}>
        <View style={{ height: 90, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="88" x2="200" y2="88" stroke={C.border} strokeWidth="1.5" />
            <Path d={decayPath} stroke={C.accent} strokeWidth="3" fill="none" />
            {node.gated && (
              <Line x1={gateX} y1="8" x2={gateX} y2="88" stroke={C.danger} strokeWidth="1.5" strokeDasharray="4 3" />
            )}
          </Svg>
        </View>
        <Pressable
          testID="effect-reverb-gated-toggle"
          accessibilityRole="switch"
          accessibilityState={{ checked: node.gated, disabled }}
          disabled={disabled}
          onPress={() => onChange({ ...node, gated: !node.gated })}
          style={{
            minHeight: MIN_TOUCH,
            paddingHorizontal: 12,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: node.gated ? C.accent : C.border,
            backgroundColor: node.gated ? C.accentDim : C.surfaceLight,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Text style={{ color: node.gated ? C.accent : C.text, fontSize: 13, fontWeight: "600" }}>
            {copy("effectGatedReverb")}
          </Text>
          <Text style={{ color: node.gated ? C.accent : C.textSecondary, fontSize: 12, fontWeight: "700" }}>
            {copy(node.gated ? "effectOn" : "effectBypassed")}
          </Text>
        </Pressable>
        <StepBar label={copy("effectRoomSize")} valueText={`${node.roomSize}%`} value={node.roomSize} min={10} max={100} step={5} disabled={disabled} testIDPrefix="effect-rev-room" onChange={(roomSize) => onChange({ ...node, roomSize })} />
        <StepBar label={copy("effectDecay")} valueText={`${node.decayMs} ms`} value={node.decayMs} min={100} max={3000} step={100} disabled={disabled} testIDPrefix="effect-rev-decay" onChange={(decayMs) => onChange({ ...node, decayMs })} />
        <StepBar label={copy("effectMix")} valueText={`${node.mix}%`} value={node.mix} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-rev-mix" onChange={(mix) => onChange({ ...node, mix })} />
        {node.gated && (
          <StepBar label={copy("effectGateCut")} valueText={`${node.gateMs} ms`} value={node.gateMs} min={50} max={1200} step={25} disabled={disabled} testIDPrefix="effect-rev-gate" onChange={(gateMs) => onChange({ ...node, gateMs })} />
        )}
      </View>
    );
  }

  if (node.type === "delay") {
    const stepPx = clamp((node.delayMs / 800) * 56 + 14, 14, 70);
    const fb = node.feedback / 100;
    const bars: Array<{ x: number; h: number; dry: boolean }> = [{ x: 14, h: 72, dry: true }];
    for (let i = 1; i <= 6; i++) {
      const x = 14 + i * stepPx;
      if (x > 190) break;
      const amp = (node.mix / 100) * Math.pow(Math.max(0.15, fb), i - 1);
      bars.push({ x, h: Math.max(6, amp * 68), dry: false });
    }
    return (
      <View testID="effect-controller-delay" style={{ gap: 12 }}>
        <View style={{ height: 88, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="88" x2="200" y2="88" stroke={C.border} strokeWidth="1.5" />
            {bars.map((bar, idx) => (
              <Rect
                key={idx}
                x={bar.x}
                y={88 - bar.h}
                width="8"
                height={bar.h}
                rx="3"
                fill={bar.dry ? C.textSecondary : C.accent}
                opacity={bar.dry ? 0.55 : 0.85}
              />
            ))}
          </Svg>
        </View>
        <StepBar label={copy("effectDelayTime")} valueText={`${node.delayMs} ms`} value={node.delayMs} min={15} max={800} step={15} disabled={disabled} testIDPrefix="effect-del-time" onChange={(delayMs) => onChange({ ...node, delayMs })} />
        <StepBar label={copy("effectFeedback")} valueText={`${node.feedback}%`} value={node.feedback} min={0} max={85} step={5} disabled={disabled} testIDPrefix="effect-del-fb" onChange={(feedback) => onChange({ ...node, feedback })} />
        <StepBar label={copy("effectMix")} valueText={`${node.mix}%`} value={node.mix} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-del-mix" onChange={(mix) => onChange({ ...node, mix })} />
      </View>
    );
  }

  if (node.type === "reverse") {
    return (
      <View testID="effect-controller-reverse" style={{ gap: 10 }}>
        <View style={{ height: 72, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="50" x2="200" y2="50" stroke={C.border} strokeWidth="1.5" />
            <Path d="M 18 50 Q 110 46 182 14 L 182 86 Q 110 54 18 50" stroke={C.accent} strokeWidth="2.5" fill={C.accentDim} />
            <Path d="M 118 35 L 92 50 L 118 65" stroke={C.accent} strokeWidth="3" fill="none" />
          </Svg>
        </View>
        <Text style={{ color: C.textSecondary, fontSize: 13 }}>{copy("effectReverseHint")}</Text>
      </View>
    );
  }

  if (node.type === "pitch") {
    const pitchPos = clamp((node.semitones + 12) / 24, 0, 1);
    const markerX = 16 + pitchPos * 168;
    const pitchModeOptions: ReadonlyArray<{ value: PitchShiftMode; label: string }> = [
      { value: "resample", label: copy("effectPitchResample") },
      { value: "preserve", label: copy("effectPitchPreserve") },
    ];
    return (
      <View testID="effect-controller-pitch" style={{ gap: 12 }}>
        <View style={{ height: 72, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="16" y1="50" x2="184" y2="50" stroke={C.border} strokeWidth="2" />
            <Line x1="100" y1="24" x2="100" y2="76" stroke={C.textSecondary} strokeWidth="1.5" strokeDasharray="3 3" />
            <Line x1="100" y1="50" x2={markerX} y2="50" stroke={C.accent} strokeWidth="4" />
            <Circle cx={markerX} cy="50" r="7" fill={C.accent} />
          </Svg>
        </View>
        <ChoiceChips options={pitchModeOptions} value={node.mode} disabled={disabled} testIDPrefix="effect-pitch-mode" onChange={(mode) => onChange({ ...node, mode })} />
        <StepBar label={copy("effectSemitones")} valueText={`${node.semitones > 0 ? "+" : ""}${node.semitones} st`} value={node.semitones} min={-12} max={12} step={1} bidirectional disabled={disabled} testIDPrefix="effect-pitch-semi" onChange={(semitones) => onChange({ ...node, semitones })} />
        <StepBar label={copy("effectCents")} valueText={`${node.cents > 0 ? "+" : ""}${node.cents} ct`} value={node.cents} min={-50} max={50} step={5} bidirectional disabled={disabled} testIDPrefix="effect-pitch-cents" onChange={(cents) => onChange({ ...node, cents })} />
      </View>
    );
  }

  return (
    <CreativeEffectControllers
      node={node}
      onChange={onChange}
      disabled={disabled}
      StepBar={StepBar}
      ChoiceChips={ChoiceChips}
    />
  );
}
