import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useTheme } from "@/contexts/ThemeContext";
import type { BeatType } from "@/lib/metronome-engine";
import { getBeatStaffCellHeight, getBeatStaffRows, findBeatStaffCellTarget, getBeatStaffRowLabel, nextBeatCountForStaffAdd, MAX_BEATS, type BeatStaffCellRects } from "@/lib/beat-staff-logic";
import { BeatNotebookStaff } from "@/components/BeatNotebookStaff";
import { onAccentColor } from "@/lib/color-contrast";

interface Props {
  beatsPerMeasure: number;
  beatDenominator: 2 | 4 | 8;
  beatTypes: BeatType[];
  beatSubdivisions: Record<string, BeatType[]>;
  currentBeat: number;
  activeSubNote: number;
  isPlaying: boolean;
  isPreparing: boolean;
  onTogglePlay: () => void;
  onPlayLongPress?: () => void;
  playLongPressHint?: string;
  onBeatsChange: (count: number) => void;
  onBeatTypeChange: (index: number, type: BeatType) => void;
  onDeleteBeat: (index: number) => void;
  cellRectsRef: React.MutableRefObject<BeatStaffCellRects>;
  dropTargetBeat: number | null;
  hintText: string;
  settingsText: string;
  playText: string;
  stopText: string;
  addText: string;
  beatTypeLabels: Record<BeatType, string>;
  onOpenSettings?: () => void;
  language?: "ko" | "en";
}

export function BeatStaffMode({
  beatsPerMeasure, beatDenominator, beatTypes, beatSubdivisions,
  currentBeat, activeSubNote, isPlaying, isPreparing, onTogglePlay, onPlayLongPress, playLongPressHint, onBeatsChange, onBeatTypeChange,
  onDeleteBeat, cellRectsRef, dropTargetBeat, hintText, settingsText,
  playText, stopText, addText, beatTypeLabels, onOpenSettings, language = "ko",
}: Props) {
  const { colors: C } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [paperWidth, setPaperWidth] = useState(0);
  const rows = useMemo(() => getBeatStaffRows(beatsPerMeasure), [beatsPerMeasure]);
  const cellHeight = useMemo(
    () => getBeatStaffCellHeight(windowWidth, windowHeight, rows.length),
    [rows.length, windowHeight, windowWidth],
  );
  const startRef = useRef({ x: 0, y: 0, cell: -1 });
  const cellRefs = useRef<Record<number, View | null>>({});
  const latest = useRef({ isPlaying, beatsPerMeasure, onBeatsChange, onDeleteBeat });
  latest.current = { isPlaying, beatsPerMeasure, onBeatsChange, onDeleteBeat };
  const measureCells = useCallback(() => {
    Object.entries(cellRefs.current).forEach(([key, node]) => {
      node?.measureInWindow?.((x, y, w, h) => {
        cellRectsRef.current[Number(key)] = { x, y, w, h };
      });
    });
  }, [cellRectsRef]);
  useEffect(() => {
    for (const key of Object.keys(cellRectsRef.current)) {
      if (Number(key) >= beatsPerMeasure) delete cellRectsRef.current[Number(key)];
    }
  }, [beatsPerMeasure, cellRectsRef]);
  useEffect(() => {
    cellRectsRef.current = {};
    const timer = setTimeout(measureCells, 0);
    return () => clearTimeout(timer);
  }, [cellRectsRef, measureCells, windowHeight, windowWidth]);
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 18 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderGrant: (e, g) => {
      const x = Number.isFinite(g.x0) ? g.x0 : e.nativeEvent.pageX;
      const y = Number.isFinite(g.y0) ? g.y0 : e.nativeEvent.pageY;
      startRef.current = { x, y, cell: findBeatStaffCellTarget(x, y, cellRectsRef.current) ?? -1 };
    },
    onPanResponderRelease: (e, g) => {
      const current = latest.current;
      if (current.isPlaying) return;
      if (Math.abs(g.dx) <= Math.abs(g.dy)) return;
      if (startRef.current.cell >= 0 && g.dx < -36) {
        current.onDeleteBeat(startRef.current.cell);
      } else if (g.dx > 44) {
        const nextCount = nextBeatCountForStaffAdd(current.beatsPerMeasure);
        if (nextCount !== null) current.onBeatsChange(nextCount);
      }
    },
    onPanResponderTerminate: () => {
      startRef.current = { x: 0, y: 0, cell: -1 };
    },
  })).current;

  return (
    <View {...pan.panHandlers} style={styles.root} testID="beat-staff-area">
      {onOpenSettings && <View style={styles.header}>
          <Pressable onPress={onOpenSettings} style={styles.settings} testID="open-beat-settings">
            <Text style={{ color: C.textSecondary }}>{settingsText}</Text>
          </Pressable>
      </View>}
      <View style={styles.paper} onLayout={({ nativeEvent }) => setPaperWidth(nativeEvent.layout.width)}>
        {rows.map((row, ri) => (
        <View key={ri} style={[styles.row, { height: cellHeight }]}>
          {paperWidth > 0 && <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
            <BeatNotebookStaff width={paperWidth} height={cellHeight} start={row[0]}
              groups={row.map((beat) => beatSubdivisions[String(beat)] ?? [beatTypes[beat] ?? "normal"])}
              activeBeat={isPlaying ? currentBeat : -1} activeSubNote={activeSubNote}
              denominator={beatDenominator} numerator={beatsPerMeasure} lastRow={ri === rows.length - 1}
              dropBeat={dropTargetBeat} mergeRests />
          </View>}
          <Text pointerEvents="none" numberOfLines={1} testID={`beat-staff-row-label-${ri}`} style={styles.rowLabel}>
            {getBeatStaffRowLabel(row.map((beat) => beatSubdivisions[String(beat)] ?? [beatTypes[beat] ?? "normal"]), beatDenominator, language)}
          </Text>
          {row.map((beat) => {
            return (
              <Pressable
                ref={(node) => { cellRefs.current[beat] = node; }}
                key={beat}
                testID={`beat-staff-cell-${beat}`}
                accessibilityRole="button"
                accessibilityLabel={`${beat + 1}/${beatsPerMeasure}, ${beatTypeLabels[beatTypes[beat] ?? "normal"]}`}
                accessibilityHint={hintText}
                accessibilityState={{ selected: isPlaying && currentBeat === beat, disabled: isPlaying }}
                aria-selected={isPlaying && currentBeat === beat}
                accessibilityActions={[{ name: "decrement", label: "Delete beat" }]}
                onAccessibilityAction={(event) => {
                  if (event.nativeEvent.actionName === "decrement" && !isPlaying) onDeleteBeat(beat);
                }}
                style={styles.cell}
                onPress={() => {
                if (isPlaying) return;
                const current = beatTypes[beat] ?? "normal";
                const next = current === "strong" ? "accent" : current === "accent" ? "normal" : current === "normal" ? "mute" : "strong";
                onBeatTypeChange(beat, next);
              }}
                onLayout={measureCells}
              />
            );
          })}
        </View>
        ))}
      </View>
      <View style={styles.controls}>
        <Pressable
          testID="beat-staff-play-toggle"
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? stopText : playText}
          disabled={isPreparing}
          onPress={onTogglePlay}
          // Same quick save as the dial's play button; a long press does not also toggle playback.
          onLongPress={onPlayLongPress ? () => {
            if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            onPlayLongPress();
          } : undefined}
          delayLongPress={450}
          accessibilityHint={onPlayLongPress ? playLongPressHint : undefined}
          style={[styles.controlButton, { backgroundColor: C.accent, opacity: isPreparing ? 0.55 : 1 }]}
        >
          {isPreparing
            ? <ActivityIndicator size="small" color={onAccentColor(C.accent)} />
            : <Ionicons name={isPlaying ? "stop" : "play"} size={19} color={onAccentColor(C.accent)} />}
        </Pressable>
        <Pressable
          testID="beat-staff-add"
          accessibilityRole="button"
          accessibilityLabel={addText}
          disabled={beatsPerMeasure >= MAX_BEATS || isPlaying}
          onPress={() => {
            const nextCount = nextBeatCountForStaffAdd(beatsPerMeasure);
            if (nextCount !== null) onBeatsChange(nextCount);
          }}
          style={[styles.addButton, { borderColor: C.border, opacity: beatsPerMeasure >= MAX_BEATS || isPlaying ? 0.45 : 1 }]}
        >
          <Text style={[styles.controlText, { color: C.textSecondary }]}>＋</Text>
        </Pressable>
      </View>
      <Text style={[styles.hint, { color: C.textTertiary }]}>{hintText}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: "100%", maxWidth: 860, alignItems: "center", gap: 6, paddingHorizontal: 12 },
  header: { width: "100%", flexDirection: "row", justifyContent: "flex-end" },
  paper: { width: "100%", backgroundColor: "#fffcf5", borderRadius: 8, overflow: "hidden" },
  row: { width: "100%", flexDirection: "row" },
  cell: { flex: 1 },
  rowLabel: { position: "absolute", left: 6, right: 6, bottom: 0, fontSize: 9, lineHeight: 11, color: "#6b6254" },
  settings: { minHeight: 30, justifyContent: "center", paddingHorizontal: 8 },
  controls: { flexDirection: "row", alignItems: "center", gap: 8 },
  controlButton: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  addButton: { width: 40, height: 40, borderWidth: 1, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  controlText: { fontSize: 14, fontWeight: "700" },
  hint: { fontSize: 11 },
});