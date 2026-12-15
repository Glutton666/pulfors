import React, { useRef } from "react";
import { PanResponder, Platform, Text, View, type LayoutChangeEvent } from "react-native";
import Svg, { Circle, Line, Path, Rect } from "react-native-svg";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type {
  AutoFilterSource,
  ExtractionEffectNode,
  ModulationMode,
} from "@/lib/sample-extraction-pure";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function XyPad({
  xLabel,
  yLabel,
  xNorm,
  yNorm,
  onChangeNorm,
  disabled,
  testID,
}: {
  xLabel: string;
  yLabel: string;
  xNorm: number;
  yNorm: number;
  onChangeNorm: (x: number, y: number) => void;
  disabled?: boolean;
  testID: string;
}) {
  const { colors: C } = useTheme();
  const sizeRef = useRef({ width: 200, height: 112 });
  const latest = useRef({ onChangeNorm, disabled });
  latest.current = { onChangeNorm, disabled };

  const applyFromEvent = (locationX: number, locationY: number) => {
    const { width, height } = sizeRef.current;
    if (latest.current.disabled || width <= 0 || height <= 0) return;
    if (!Number.isFinite(locationX) || !Number.isFinite(locationY)) return;
    const nx = clamp(locationX / width, 0, 1);
    const ny = clamp(1 - locationY / height, 0, 1);
    latest.current.onChangeNorm(nx, ny);
  };

  const panRef = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  if (!panRef.current) {
    panRef.current = PanResponder.create({
      onStartShouldSetPanResponder: () => !latest.current.disabled,
      onMoveShouldSetPanResponder: () => !latest.current.disabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => applyFromEvent(e.nativeEvent.locationX, e.nativeEvent.locationY),
      onPanResponderMove: (e) => applyFromEvent(e.nativeEvent.locationX, e.nativeEvent.locationY),
    });
  }

  const handleLayout = (e: LayoutChangeEvent) => {
    sizeRef.current = {
      width: e.nativeEvent.layout.width,
      height: e.nativeEvent.layout.height,
    };
  };

  const cx = clamp(xNorm, 0, 1) * 200;
  const cy = (1 - clamp(yNorm, 0, 1)) * 100;

  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: C.textSecondary, fontSize: 11, fontWeight: "600" }}>↔ {xLabel}</Text>
        <Text style={{ color: C.textSecondary, fontSize: 11, fontWeight: "600" }}>↕ {yLabel}</Text>
      </View>
      <View
        {...panRef.current.panHandlers}
        testID={testID}
        onLayout={handleLayout}
        style={{
          height: 112,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: C.border,
          backgroundColor: C.surfaceLight,
          overflow: "hidden",
          opacity: disabled ? 0.5 : 1,
          ...(Platform.OS === "web" ? { touchAction: "none" as const } : {}),
        }}
      >
        <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none" pointerEvents="none">
          <Line x1="100" y1="0" x2="100" y2="100" stroke={C.border} strokeWidth="1" strokeDasharray="3 3" />
          <Line x1="0" y1="50" x2="200" y2="50" stroke={C.border} strokeWidth="1" strokeDasharray="3 3" />
          <Line x1={cx} y1="0" x2={cx} y2="100" stroke={C.accent} strokeOpacity={0.35} strokeWidth="1.5" />
          <Line x1="0" y1={cy} x2="200" y2={cy} stroke={C.accent} strokeOpacity={0.35} strokeWidth="1.5" />
          <Circle cx={cx} cy={cy} r="7" fill={C.accent} />
        </Svg>
      </View>
    </View>
  );
}

type StepBarComponent = React.ComponentType<{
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
}>;

type ChoiceChipsComponent = <T extends string>(props: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
  testIDPrefix: string;
}) => React.ReactElement;

export function CreativeEffectControllers({
  node,
  onChange,
  disabled,
  StepBar,
  ChoiceChips,
}: {
  node: ExtractionEffectNode;
  onChange: (next: ExtractionEffectNode) => void;
  disabled?: boolean;
  StepBar: StepBarComponent;
  ChoiceChips: ChoiceChipsComponent;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const copy = (key: string) => t("sampleExtraction", key as "title");

  if (node.type === "modulation") {
    const modeOptions: ReadonlyArray<{ value: ModulationMode; label: string }> = [
      { value: "phaser", label: copy("effectModPhaser") },
      { value: "flanger", label: copy("effectModFlanger") },
      { value: "chorus", label: copy("effectModChorus") },
    ];
    return (
      <View testID="effect-controller-modulation" style={{ gap: 12 }}>
        <ChoiceChips options={modeOptions} value={node.mode} disabled={disabled} testIDPrefix="effect-mod-mode" onChange={(mode) => onChange({ ...node, mode })} />
        <XyPad
          testID="effect-mod-xypad"
          xLabel={`${copy("effectRate")} ${node.rateHz.toFixed(1)} Hz`}
          yLabel={`${copy("effectDepth")} ${node.depth}%`}
          xNorm={(node.rateHz - 0.2) / 11.8}
          yNorm={node.depth / 100}
          disabled={disabled}
          onChangeNorm={(nx, ny) =>
            onChange({
              ...node,
              rateHz: Number((0.2 + nx * 11.8).toFixed(1)),
              depth: Math.round(ny * 100),
            })
          }
        />
        <StepBar label={copy("effectRate")} valueText={`${node.rateHz.toFixed(1)} Hz`} value={node.rateHz} min={0.2} max={12} step={0.4} disabled={disabled} testIDPrefix="effect-mod-rate" onChange={(rateHz) => onChange({ ...node, rateHz })} />
        <StepBar label={copy("effectDepth")} valueText={`${node.depth}%`} value={node.depth} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-mod-depth" onChange={(depth) => onChange({ ...node, depth })} />
        <StepBar label={copy("effectMix")} valueText={`${node.mix}%`} value={node.mix} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-mod-mix" onChange={(mix) => onChange({ ...node, mix })} />
      </View>
    );
  }

  if (node.type === "autoFilter") {
    const srcOptions: ReadonlyArray<{ value: AutoFilterSource; label: string }> = [
      { value: "envelope", label: copy("effectFilterEnv") },
      { value: "lfo", label: copy("effectFilterLfo") },
    ];
    return (
      <View testID="effect-controller-autoFilter" style={{ gap: 12 }}>
        <ChoiceChips options={srcOptions} value={node.source} disabled={disabled} testIDPrefix="effect-af-source" onChange={(source) => onChange({ ...node, source })} />
        <XyPad
          testID="effect-af-xypad"
          xLabel={`${copy("effectCutoff")} ${Math.round(node.cutoffHz)} Hz`}
          yLabel={`${copy("effectResonance")} ${node.resonance}%`}
          xNorm={(node.cutoffHz - 150) / 5850}
          yNorm={node.resonance / 90}
          disabled={disabled}
          onChangeNorm={(nx, ny) =>
            onChange({
              ...node,
              cutoffHz: Math.round(150 + nx * 5850),
              resonance: Math.round(ny * 90),
            })
          }
        />
        <StepBar label={copy("effectCutoff")} valueText={`${Math.round(node.cutoffHz)} Hz`} value={node.cutoffHz} min={150} max={6000} step={150} disabled={disabled} testIDPrefix="effect-af-cutoff" onChange={(cutoffHz) => onChange({ ...node, cutoffHz })} />
        <StepBar label={copy("effectResonance")} valueText={`${node.resonance}%`} value={node.resonance} min={0} max={90} step={5} disabled={disabled} testIDPrefix="effect-af-res" onChange={(resonance) => onChange({ ...node, resonance })} />
        <StepBar label={copy("effectDepth")} valueText={`${node.depth}%`} value={node.depth} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-af-depth" onChange={(depth) => onChange({ ...node, depth })} />
        {node.source === "lfo" && (
          <StepBar label={copy("effectRate")} valueText={`${node.rateHz.toFixed(1)} Hz`} value={node.rateHz} min={0.5} max={12} step={0.5} disabled={disabled} testIDPrefix="effect-af-rate" onChange={(rateHz) => onChange({ ...node, rateHz })} />
        )}
      </View>
    );
  }

  if (node.type === "comb") {
    const spacing = clamp((node.freqHz / 1200) * 32 + 12, 12, 44);
    const peakH = 22 + (node.feedback / 92) * 62;
    const teeth: number[] = [];
    for (let x = 14; x < 192; x += spacing) teeth.push(x);
    return (
      <View testID="effect-controller-comb" style={{ gap: 12 }}>
        <View style={{ height: 84, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="88" x2="200" y2="88" stroke={C.border} strokeWidth="1.5" />
            {teeth.map((x, idx) => (
              <Line key={idx} x1={x} y1="88" x2={x} y2={88 - peakH} stroke={C.accent} strokeWidth="3.5" strokeLinecap="round" />
            ))}
          </Svg>
        </View>
        <StepBar label={copy("effectCombPitch")} valueText={`${node.freqHz} Hz`} value={node.freqHz} min={60} max={1200} step={20} disabled={disabled} testIDPrefix="effect-comb-freq" onChange={(freqHz) => onChange({ ...node, freqHz })} />
        <StepBar label={copy("effectFeedback")} valueText={`${node.feedback}%`} value={node.feedback} min={0} max={92} step={5} disabled={disabled} testIDPrefix="effect-comb-fb" onChange={(feedback) => onChange({ ...node, feedback })} />
        <StepBar label={copy("effectMix")} valueText={`${node.mix}%`} value={node.mix} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-comb-mix" onChange={(mix) => onChange({ ...node, mix })} />
      </View>
    );
  }

  if (node.type === "ringMod") {
    const cycles = 2 + (node.freqHz / 2000) * 10;
    const pts: string[] = [];
    for (let i = 0; i <= 40; i++) {
      const x = (i / 40) * 200;
      const env = Math.sin((i / 40) * Math.PI);
      const y = 50 - Math.sin((i / 40) * Math.PI * 2 * cycles) * env * 38;
      pts.push(`${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return (
      <View testID="effect-controller-ringMod" style={{ gap: 12 }}>
        <View style={{ height: 84, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="50" x2="200" y2="50" stroke={C.border} strokeWidth="1" />
            <Path d={pts.join(" ")} stroke={C.accent} strokeWidth="2.5" fill="none" />
          </Svg>
        </View>
        <StepBar label={copy("effectCarrierFreq")} valueText={`${node.freqHz} Hz`} value={node.freqHz} min={20} max={2000} step={30} disabled={disabled} testIDPrefix="effect-ring-freq" onChange={(freqHz) => onChange({ ...node, freqHz })} />
        <StepBar label={copy("effectMix")} valueText={`${node.mix}%`} value={node.mix} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-ring-mix" onChange={(mix) => onChange({ ...node, mix })} />
      </View>
    );
  }

  if (node.type === "bitcrusher") {
    const steps = Math.max(4, Math.round(32 / Math.max(1, node.downsample * 0.45)));
    const levels = Math.max(2, Math.min(16, node.bits));
    const pts: string[] = [];
    let prevY = 50;
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * 200;
      const rawY = Math.sin((i / steps) * Math.PI * 2);
      const qY = Math.round(rawY * (levels / 2)) / (levels / 2);
      const y = 50 - qY * 36;
      if (i === 0) pts.push(`M ${x.toFixed(1)} ${y.toFixed(1)}`);
      else pts.push(`L ${x.toFixed(1)} ${prevY.toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`);
      prevY = y;
    }
    return (
      <View testID="effect-controller-bitcrusher" style={{ gap: 12 }}>
        <View style={{ height: 84, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="50" x2="200" y2="50" stroke={C.border} strokeWidth="1" />
            <Path d={pts.join(" ")} stroke={C.accent} strokeWidth="2.5" fill="none" />
          </Svg>
        </View>
        <StepBar label={copy("effectBits")} valueText={`${node.bits} bit`} value={node.bits} min={2} max={16} step={1} disabled={disabled} testIDPrefix="effect-bit-bits" onChange={(bits) => onChange({ ...node, bits })} />
        <StepBar label={copy("effectDownsample")} valueText={`×${node.downsample}`} value={node.downsample} min={1} max={32} step={1} disabled={disabled} testIDPrefix="effect-bit-down" onChange={(downsample) => onChange({ ...node, downsample })} />
        <StepBar label={copy("effectMix")} valueText={`${node.mix}%`} value={node.mix} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-bit-mix" onChange={(mix) => onChange({ ...node, mix })} />
      </View>
    );
  }

  if (node.type === "stutter") {
    const decayFactor = 1 - (node.decay / 100) * 0.7;
    const blockW = Math.min(24, Math.floor(172 / Math.max(2, node.repeats + 1)));
    return (
      <View testID="effect-controller-stutter" style={{ gap: 12 }}>
        <View style={{ height: 84, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Line x1="0" y1="88" x2="200" y2="88" stroke={C.border} strokeWidth="1.5" />
            {Array.from({ length: node.repeats }, (_, idx) => {
              const h = Math.max(10, 68 * Math.pow(decayFactor, idx));
              return (
                <Rect
                  key={idx}
                  x={12 + idx * (blockW + 4)}
                  y={88 - h}
                  width={blockW}
                  height={h}
                  rx="3"
                  fill={C.accent}
                  opacity={0.85}
                />
              );
            })}
          </Svg>
        </View>
        <StepBar label={copy("effectSliceLength")} valueText={`${node.sliceMs} ms`} value={node.sliceMs} min={15} max={250} step={10} disabled={disabled} testIDPrefix="effect-stut-slice" onChange={(sliceMs) => onChange({ ...node, sliceMs })} />
        <StepBar label={copy("effectRepeats")} valueText={`${node.repeats}×`} value={node.repeats} min={2} max={8} step={1} disabled={disabled} testIDPrefix="effect-stut-rep" onChange={(repeats) => onChange({ ...node, repeats })} />
        <StepBar label={copy("effectDecay")} valueText={`${node.decay}%`} value={node.decay} min={0} max={90} step={5} disabled={disabled} testIDPrefix="effect-stut-decay" onChange={(decay) => onChange({ ...node, decay })} />
      </View>
    );
  }

  if (node.type === "tape") {
    const amp = 4 + (node.wowFlutter / 100) * 18;
    const pts: string[] = [];
    for (let i = 0; i <= 24; i++) {
      const x = (i / 24) * 200;
      const y = 50 + Math.sin((i / 24) * Math.PI * 4) * amp;
      pts.push(`${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return (
      <View testID="effect-controller-tape" style={{ gap: 12 }}>
        <View style={{ height: 84, borderRadius: 10, backgroundColor: C.surfaceLight, overflow: "hidden", borderWidth: 1, borderColor: C.border }}>
          <Svg width="100%" height="100%" viewBox="0 0 200 100" preserveAspectRatio="none">
            <Circle cx="52" cy="50" r="22" stroke={C.border} strokeWidth="2.5" fill="none" />
            <Circle cx="148" cy="50" r="22" stroke={C.border} strokeWidth="2.5" fill="none" />
            <Path d={pts.join(" ")} stroke={C.accent} strokeWidth="3" fill="none" />
          </Svg>
        </View>
        <StepBar label={copy("effectWowFlutter")} valueText={`${node.wowFlutter}%`} value={node.wowFlutter} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-tape-wow" onChange={(wowFlutter) => onChange({ ...node, wowFlutter })} />
        <StepBar label={copy("effectWarmth")} valueText={`${node.warmth}%`} value={node.warmth} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-tape-warmth" onChange={(warmth) => onChange({ ...node, warmth })} />
        <StepBar label={copy("effectDrive")} valueText={`${node.drive}%`} value={node.drive} min={0} max={100} step={5} disabled={disabled} testIDPrefix="effect-tape-drive" onChange={(drive) => onChange({ ...node, drive })} />
      </View>
    );
  }

  return null;
}
