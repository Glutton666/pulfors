import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useTheme } from "@/contexts/ThemeContext";
import type { BeatType } from "@/lib/metronome-engine";
import { getBeatStaffCellHeight, getBeatStaffRows, findBeatStaffCellTarget, nextBeatCountForStaffAdd, MIN_BEATS, type BeatStaffCellRects } from "@/lib/beat-staff-logic";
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
  beatTypeLabels: Record<BeatType, string>;
  onOpenSettings?: () => void;
}

export function BeatStaffMode({
  beatsPerMeasure, beatDenominator, beatTypes, beatSubdivisions,
  currentBeat, activeSubNote, isPlaying, isPreparing, onTogglePlay, onPlayLongPress, playLongPressHint, onBeatsChange, onBeatTypeChange,
  onDeleteBeat, cellRectsRef, dropTargetBeat, hintText, settingsText,
  playText, stopText, beatTypeLabels, onOpenSettings,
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
  // Adding or removing a line moves the other cells without resizing them.
  useEffect(() => {
    const timer = setTimeout(measureCells, 0);
    return () => clearTimeout(timer);
  }, [beatsPerMeasure, cellHeight, measureCells]);
  // Swiping on the play row: right adds a beat, left removes the last one.
  const isRowSwipe = (g: { dx: number; dy: number }) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy);
  const playRowPan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => isRowSwipe(g),
    onMoveShouldSetPanResponder: (_, g) => isRowSwipe(g),
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      const current = latest.current;
      if (current.isPlaying || Math.abs(g.dx) < 20 || Math.abs(g.dx) <= Math.abs(g.dy)) return;
      if (g.dx > 0) {
        const nextCount = nextBeatCountForStaffAdd(current.beatsPerMeasure);
        if (nextCount === null) return;
        current.onBeatsChange(nextCount);
      } else {
        if (current.beatsPerMeasure <= MIN_BEATS) return;
        current.onDeleteBeat(current.beatsPerMeasure - 1);
      }
      if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
  })).current;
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
              dropBeat={dropTargetBeat} mergeRests repeatSignature />
          </View>}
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
      <View {...playRowPan.panHandlers} style={[styles.controls, Platform.OS === "web" && ({ touchAction: "none", userSelect: "none" } as object)]} testID="beat-staff-play-row">
        {/* Index -1 is the "apply to every beat" drop target, as on the dial hub. */}
        <View
          ref={(node) => { cellRefs.current[-1] = node; }}
          onLayout={measureCells}
          testID="beat-staff-apply-all"
          style={[styles.playTarget, { borderColor: dropTargetBeat === -1 ? C.accent : "transparent" }]}
        >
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
        </View>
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
  settings: { minHeight: 30, justifyContent: "center", paddingHorizontal: 8 },
  controls: { alignSelf: "stretch", alignItems: "center" },
  playTarget: { padding: 6, borderRadius: 36, borderWidth: 2 },
  controlButton: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  hint: { fontSize: 11, textAlign: "center" },
});