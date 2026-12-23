import React, { useMemo, useRef } from "react";
import { PanResponder, Platform, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { MetroChannel, SampleChannel } from "@/lib/stereo-channel";

const KNOB = 52;
const DRAG_RANGE = 140;

/** Small rotary knob: drag up/right to raise, down/left to lower, or use − and +. */
export function MiniKnob({ label, accessibilityName, value, min, max, step, onChange, testID }: {
  label: string; accessibilityName: string; value: number; min: number; max: number; step: number;
  onChange: (value: number) => void; testID: string;
}) {
  const { colors: C } = useTheme();
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const start = useRef(value);
  const set = (next: number) => {
    const rounded = Math.round(Math.round(next / step) * step * 100) / 100;
    latest.current.onChange(Math.max(min, Math.min(max, rounded)));
  };
  const setRef = useRef(set);
  setRef.current = set;
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { start.current = latest.current.value; },
    onPanResponderMove: (_, g) => setRef.current(start.current + ((g.dx - g.dy) / DRAG_RANGE) * (max - min)),
  }), [min, max]);
  const percent = `${Math.round(value * 100)}%`;
  const angle = ((-135 + ((value - min) / (max - min)) * 270) * Math.PI) / 180;
  const button = (direction: -1 | 1) => (
    <Pressable onPress={() => set(value + direction * step)} hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`${direction < 0 ? "Decrease" : "Increase"} ${accessibilityName}`}
      style={{ width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: C.surfaceLight }}>
      <Ionicons name={direction < 0 ? "remove" : "add"} size={16} color={C.text} />
    </Pressable>
  );
  return (
    <View style={{ flex: 1, alignItems: "center", gap: 4 }}>
        <View {...pan.panHandlers} testID={testID} accessible accessibilityRole="adjustable"
          accessibilityLabel={label} accessibilityValue={{ text: percent }}
          style={[{ width: KNOB, height: KNOB, borderRadius: KNOB / 2, borderWidth: 2, borderColor: C.border,
            backgroundColor: C.surfaceLight, alignItems: "center", justifyContent: "center" },
            Platform.OS === "web" && ({ touchAction: "none", cursor: "ns-resize", userSelect: "none" } as object)]}>
          <View pointerEvents="none" style={{ position: "absolute", width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent,
            left: KNOB / 2 - 6 + Math.sin(angle) * (KNOB / 2 - 9), top: KNOB / 2 - 6 - Math.cos(angle) * (KNOB / 2 - 9) }} />
          <Text style={{ color: C.text, fontSize: 12, fontWeight: "700" }}>{percent}</Text>
        </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
        {button(-1)}
        <Text style={{ color: C.textSecondary, fontSize: 12 }}>{label}</Text>
        {button(1)}
      </View>
    </View>
  );
}

const COLUMNS = ["left", "both", "right"] as const;

/** One board for both sounds: each row places its sound in the left, both or right column. */
export function ChannelBoard({ sample, metronome, onSample, onMetronome, columnLabels, sampleLabel, metronomeLabel, offLabel }: {
  sample: SampleChannel; metronome: MetroChannel;
  onSample: (channel: SampleChannel) => void; onMetronome: (channel: MetroChannel) => void;
  columnLabels: Record<SampleChannel, string>; sampleLabel: string; metronomeLabel: string; offLabel: string;
}) {
  const { colors: C } = useTheme();
  const row = (id: "sample" | "metro", title: string, icon: "musical-note" | "timer-outline", current: MetroChannel, press: (c: SampleChannel) => void) => (
    <View style={{ flexDirection: "row", gap: 4, alignItems: "stretch" }}>
      <View style={{ width: 76, justifyContent: "center" }}>
        <Text style={{ color: C.textSecondary, fontSize: 12 }}>{title}</Text>
        {current === "off" && <Text style={{ color: C.textTertiary, fontSize: 11 }}>{offLabel}</Text>}
      </View>
      {COLUMNS.map((column) => {
        const active = current === column;
        return (
          <Pressable key={column} testID={`note-channel-${id}-${column}`} onPress={() => press(column)}
            accessibilityRole="button" accessibilityState={{ selected: active }} aria-pressed={active}
            accessibilityLabel={`${title} ${columnLabels[column]}`}
            style={{ flex: 1, minHeight: 34, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center",
              borderColor: active ? C.accent : C.border, backgroundColor: active ? C.accentDim : C.surface }}>
            {active && <Ionicons name={icon} size={18} color={C.accent} />}
          </Pressable>
        );
      })}
    </View>
  );
  return (
    <View testID="note-channel-board" style={{ alignSelf: "stretch", gap: 4 }}>
      <View style={{ flexDirection: "row", gap: 4 }}>
        <View style={{ width: 76 }} />
        {COLUMNS.map((column) => (
          <Text key={column} style={{ flex: 1, textAlign: "center", color: C.textSecondary, fontSize: 12 }}>{columnLabels[column]}</Text>
        ))}
      </View>
      {row("sample", sampleLabel, "musical-note", sample, onSample)}
      {row("metro", metronomeLabel, "timer-outline", metronome, (column) => onMetronome(metronome === column ? "off" : column))}
    </View>
  );
}
