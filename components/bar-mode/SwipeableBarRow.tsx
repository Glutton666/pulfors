/**
 * SwipeableBarRow — single bar row with horizontal swipe and vertical drag.
 */
import { tutorialTarget } from "@/lib/tutorial/bridge";
import React, { useRef, useMemo } from "react";
import { View, Text, Pressable, PanResponder, Animated, Platform, StyleSheet } from "react-native";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient as ExpoLinearGradient } from "expo-linear-gradient";
import type { BeatType, BarRepeat } from "@/components/beat-indicator.types";
import type { ProgressInfo } from "@/lib/metronome-engine";
import { FontSize } from "@/constants/tokens";
import {
  BAR_ROW_H,
  SWIPE_ACTION_THRESHOLD,
  formatBarCenterInfo,
  type BarModeColors,
  type SampleCellCoverage,
} from "./BarModeTypes";
import { SimplifiedStaffNotation } from "./SimplifiedStaffNotation";

export interface SwipeableBarRowProps {
  beat: number;
  beatType: BeatType;
  subdivisions: BeatType[];
  repeat: BarRepeat | null;
  isCurrentBeat: boolean;
  activeSubNote?: number;
  isEditingBeat: boolean;
  blockDepth: number;
  blockStart: boolean;
  blockEnd: boolean;
  blockEditIndex?: number;
  blockRepeatText?: string | null;
  symbolBadges: string[];
  isPlaying: boolean;
  progressCurrent?: number;
  progressTotal?: number;
  bpm: number;
  meterNumerator: number;
  meterDenominator: 2 | 4 | 8;
  beatsPerMeasure: number;
  onPress: (beat: number) => void;
  onSwipeLeft: (beat: number) => void;
  onSwipeRight: (beat: number) => void;
  onLongPress: (beat: number) => void;
  onEditBlock?: (blockIndex: number) => void;
  onDragStart?: (beat: number) => void;
  onDragMove?: (beat: number, dy: number) => void;
  onDragEnd?: (beat: number, dy: number) => void;
  isDragging?: boolean;
  isPatternDropTarget?: boolean;
  showDropLineAbove?: boolean;
  dragTranslateY?: Animated.Value;
  colors: BarModeColors;
  ms: (size: number, factor?: number) => number;
  rowHeight?: number;
  showStaffNotation?: boolean;
  cellOverlayOpacity?: number;
  sampleCells?: boolean[];
  sampleCellCoverage?: (SampleCellCoverage | undefined)[];
}

export function getBarRightRailLayout(blockEnd: boolean, blockRepeatText?: string | null) {
  const blockEndWidth = blockEnd ? 10 : 0;
  const blockRepeatWidth = blockRepeatText ? 28 : 0;
  return {
    blockEndWidth,
    blockRepeatWidth,
    blockRightInset: blockEndWidth + blockRepeatWidth,
  };
}

/** The info line under the cells, so the bar itself can use the full row width. */
const BAR_INFO_H = 14;

export function getBarCellsHeight(rowHeight: number): number {
  return Math.max(14, rowHeight - BAR_INFO_H - 6);
}

export const BAR_SAMPLE_COVERAGE_LAYOUT = {
  top: 1,
  height: 3,
} as const;

export function getBarSampleCoverageLineWidth(kind: SampleCellCoverage["kind"]): number {
  return kind === "direct" ? 3 : 2;
}

export function SwipeableBarRow({
  beat, beatType, subdivisions, repeat, isCurrentBeat, isEditingBeat,
  activeSubNote = -1,
  blockDepth: _blockDepth, blockStart, blockEnd, blockEditIndex, blockRepeatText, symbolBadges, isPlaying,
  progressCurrent, progressTotal, bpm, meterNumerator, meterDenominator, beatsPerMeasure,
  onPress, onSwipeLeft, onSwipeRight, onLongPress, onEditBlock,
  onDragStart, onDragMove, onDragEnd, isDragging, isPatternDropTarget = false,
  showDropLineAbove, dragTranslateY,
  colors: C, ms,
  rowHeight, showStaffNotation = false, cellOverlayOpacity = 0.55, sampleCells = [], sampleCellCoverage = [],
}: SwipeableBarRowProps) {
  const translateX = useRef(new Animated.Value(0)).current;
  const actionTriggered = useRef(false);
  const sampleNoteIndexes = sampleCells.reduce<number[]>((indexes, hasSample, index) => {
    if (hasSample) indexes.push(index + 1);
    return indexes;
  }, []);
  const rowAccessibilityLabel = sampleNoteIndexes.length > 0
    ? `Bar ${beat + 1}, audio samples on notes ${sampleNoteIndexes.join(", ")}`
    : `Bar ${beat + 1}`;

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_e, g) =>
      !isPlaying && Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderGrant: () => { actionTriggered.current = false; },
    onPanResponderMove: (_e, g) => {
      translateX.setValue(Math.max(-80, Math.min(80, g.dx * 0.5)));
    },
    onPanResponderRelease: (_e, g) => {
      if (!actionTriggered.current) {
        if (g.dx < -SWIPE_ACTION_THRESHOLD) {
          if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          onSwipeLeft(beat);
        } else if (g.dx > SWIPE_ACTION_THRESHOLD) {
          if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          onSwipeRight(beat);
        }
      }
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true, tension: 120, friction: 8 }).start();
    },
    onPanResponderTerminate: () => {
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true, tension: 120, friction: 8 }).start();
    },
  }), [isPlaying, beat, onSwipeLeft, onSwipeRight]);

  const beatNumDragStarted = useRef(false);
  const beatNumPan = useMemo(() => PanResponder.create({
    // Claim the touch at once: after the enclosing Pressable owns it, a view
    // inside that Pressable is never asked again. A tap still selects the row,
    // and until a vertical drag starts the row can take over for its swipe.
    onStartShouldSetPanResponder: () => !isPlaying,
    onPanResponderTerminationRequest: () => !beatNumDragStarted.current,
    onPanResponderMove: (_e, g) => {
      if (!beatNumDragStarted.current && Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2) {
        beatNumDragStarted.current = true;
        onDragStart?.(beat);
      }
      if (beatNumDragStarted.current) { onDragMove?.(beat, g.dy); }
    },
    onPanResponderRelease: (_e, g) => {
      if (beatNumDragStarted.current) onDragEnd?.(beat, g.dy);
      else if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) onPress(beat);
      beatNumDragStarted.current = false;
    },
    onPanResponderTerminate: (_e, g) => {
      if (beatNumDragStarted.current) { onDragEnd?.(beat, g.dy ?? 0); }
      beatNumDragStarted.current = false;
    },
  }), [isPlaying, beat, onDragStart, onDragMove, onDragEnd, onPress]);

  const cells: BeatType[] = subdivisions.length > 0 ? subdivisions : [beatType];
  const {
    blockEndWidth,
    blockRepeatWidth,
    blockRightInset,
  } = getBarRightRailLayout(blockEnd, blockRepeatText);

  const rowH = rowHeight ?? BAR_ROW_H;
  const highlighted = isPatternDropTarget || isCurrentBeat;
  const cellGap = showStaffNotation ? 0 : 3;
  const [tempoText, repeatText] = (
    formatBarCenterInfo(repeat, bpm, meterNumerator, meterDenominator) ?? String(Math.round(bpm))
  ).split(" / ");
  const progressText = isPlaying && progressTotal && progressTotal > 1 && progressCurrent !== undefined
    ? `${progressCurrent + 1}/${progressTotal}`
    : null;
  const extraInfo = [repeatText, progressText, ...symbolBadges].filter(Boolean).join(" ");
  const infoTextStyle = [styles.barInfoText, { fontSize: ms(11, 0.3), color: isCurrentBeat ? C.accent : C.textSecondary }];

  const rowTransform = dragTranslateY
    ? [{ translateX }, { translateY: dragTranslateY }]
    : [{ translateX }];

  return (
    <View
      testID={`bar-row-clip-container-${beat}`}
      style={{ position: "relative", overflow: isDragging ? "visible" : "hidden" }}
    >
      {showDropLineAbove && (
        <View style={{ height: 2, backgroundColor: "#5b9cf6", borderRadius: 1, marginHorizontal: 4 }} />
      )}
      <Animated.View
        style={[
          { transform: rowTransform },
          isDragging && {
            zIndex: 20,
            shadowColor: "#000",
            shadowOpacity: 0.3,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 4 },
            elevation: 10,
            opacity: 0.92,
          },
        ]}
        {...panResponder.panHandlers}
      >
        <Pressable
          ref={tutorialTarget(`bar-row-${beat}`)}
          testID={`bar-row-${beat}`}
          onPress={() => { if (!isPlaying) onPress(beat); }}
          onLongPress={() => { if (!isPlaying) onLongPress(beat); }}
          delayLongPress={500}
          accessibilityLabel={rowAccessibilityLabel}
          style={[styles.barRow, { height: rowH }]}
        >
          <View
            pointerEvents="none"
            style={[
              styles.barCard,
              {
                backgroundColor: isPatternDropTarget
                  ? C.accent + "22"
                  : isCurrentBeat
                  ? C.accent + "18"
                  : C.overlay06,
                borderColor: highlighted ? C.accent : isEditingBeat ? C.textSecondary : "transparent",
              },
            ]}
          />
          {/* 바 번호 + 드래그 핸들 */}
          <View
            ref={tutorialTarget(`bar-number-${beat}`)}
            collapsable={false}
            style={[styles.barRowNumber, { width: ms(32, 0.5), paddingHorizontal: 2 }]}
            {...beatNumPan.panHandlers}
          >
            <Text
              style={[
                styles.barRowNumberText,
                {
                  fontSize: ms(13, 0.45),
                  color: isDragging
                    ? "#5b9cf6"
                    : isCurrentBeat
                    ? C.accent
                    : beatType === "strong" ? C.accent
                    : beatType === "accent" ? C.accentMuted
                    : beatType === "mute" ? C.textTertiary
                    : C.textSecondary,
                  fontFamily: isDragging || isCurrentBeat ? "SpaceGrotesk_700Bold" : "SpaceGrotesk_500Medium",
                  opacity: isDragging ? 0.9 : 1,
                },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {beat + 1}
            </Text>
            <View style={{ flexDirection: "column", gap: 2, marginLeft: 1, opacity: isDragging ? 0.7 : 0.6 }}>
              {[0, 1, 2].map(i => (
                <View key={i} style={{ width: 10, height: 1.5, borderRadius: 1, backgroundColor: isDragging ? "#5b9cf6" : C.textTertiary }} />
              ))}
            </View>
          </View>

          {/* 중앙: 비트 셀 */}
          <View style={styles.barRowBody}>
           <View style={[styles.barRowCells, { height: getBarCellsHeight(rowH), gap: cellGap, borderWidth: showStaffNotation ? 1 : 0 }]}>
              {showStaffNotation && (
                <SimplifiedStaffNotation
                  beat={beat}
                  notes={cells}
                  activeSubNote={activeSubNote}
                  isCurrentBeat={isCurrentBeat}
                  colors={C}
                  meterDenominator={meterDenominator}
                  rightInset={blockRightInset}
                />
              )}
            {cells.map((ct, ci) => {
              const isLast = ci === cells.length - 1;
               const isActiveCell = isCurrentBeat && ci === activeSubNote;
              const coverage = sampleCellCoverage[ci];
              const hasSample = Boolean(coverage || sampleCells[ci]);
               const isDirectSample = coverage?.kind === "direct" || (!coverage && hasSample);
              return (
                <View
                  key={ci}
                  testID={
                    !hasSample
                      ? `bar-cell-${beat}-${ci}`
                      : isDirectSample
                      ? `bar-sample-cell-${beat}-${ci}`
                      : `bar-sample-coverage-cell-${beat}-${ci}`
                  }
                  accessible={hasSample}
                  accessibilityRole={hasSample ? "image" : undefined}
                  accessibilityLabel={
                    hasSample
                      ? `${coverage?.source === "import" ? "Imported" : "Recorded"} sample ${
                        isDirectSample ? "starts" : "continues"
                      } on note ${ci + 1} of bar ${beat + 1}`
                      : undefined
                  }
                  style={[
                    styles.barMiniCell,
                    showStaffNotation ? !isLast && { borderRightWidth: 1, borderRightColor: C.overlay10 } : styles.barColorCell,
                    {
                      backgroundColor: isActiveCell ? C.accent + "12" : "transparent",
                      borderTopWidth: isActiveCell ? 2 : 0,
                      borderBottomWidth: isActiveCell ? 2 : 0,
                      borderTopColor: isActiveCell ? C.white : ct === "strong" ? C.white + "80" : ct === "mute" ? C.textTertiary + "80" : "transparent",
                      borderBottomColor: isActiveCell ? C.white : ct === "strong" ? C.background + "A6" : ct === "mute" ? C.textTertiary + "80" : "transparent",
                    },
                  ]}
                >
                    {!showStaffNotation && ct === "strong" && (
                      <ExpoLinearGradient
                        testID={`bar-cell-strong-gradient-${beat}-${ci}`}
                        pointerEvents="none"
                        colors={[C.accent, C.accentMuted, C.accent + "66"]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={[StyleSheet.absoluteFill, { opacity: cellOverlayOpacity }]}
                      />
                    )}
                    {!showStaffNotation && ct !== "strong" && (
                      <View
                        testID={`bar-cell-color-${beat}-${ci}`}
                        pointerEvents="none"
                        style={[
                          StyleSheet.absoluteFill,
                          {
                            backgroundColor: ct === "accent"
                              ? C.accentMuted
                              : ct === "mute"
                                ? C.textTertiary
                                : C.textSecondary,
                            opacity: ct === "mute" ? cellOverlayOpacity * 0.45 : cellOverlayOpacity,
                          },
                        ]}
                      />
                    )}
                   {isActiveCell && (
                     <View
                       testID={`bar-active-cell-${beat}-${ci}`}
                       pointerEvents="none"
                       style={[styles.barActiveCellMarker, { backgroundColor: C.white }]}
                     />
                   )}
                   {isDirectSample && (
                     <View
                       testID={`bar-sample-start-marker-${beat}-${ci}`}
                       pointerEvents="none"
                       style={[
                         styles.barSampleStartMarker,
                         { backgroundColor: coverage?.source === "import" ? C.textSecondary : C.text },
                       ]}
                     />
                   )}
                </View>
              );
            })}

            {/* Keep sample coverage as a line above the cells so beat accents
                remain the only source of cell background color. */}
            {sampleCellCoverage.some(Boolean) && <View
              testID={`bar-sample-coverage-overlay-${beat}`}
              pointerEvents="none"
              style={[styles.barSampleCoverageOverlay, { gap: cellGap }]}
            >
              {cells.map((_, ci) => {
                const coverage = sampleCellCoverage[ci];
                if (!coverage) return <View key={ci} style={styles.barSampleCoverageSpacer} />;
                // 예전엔 C.accent/C.accentMuted를 썼는데, 악센트 배경도 같은
                // 색이라 악센트 비트 위에 샘플이 있으면 이 선이 배경에 묻혀
                // 안 보였다 (2026-08-24 사용자 확인). C.text/C.textSecondary는
                // 테마의 accent 색과 무관해 어떤 테마에서도 배경과 구별되면서,
                // import/recording 구분(진하기 차이)도 그대로 유지한다.
                const sampleColor = coverage.source === "import" ? C.textSecondary : C.text;
                return (
                  <View
                    key={ci}
                    testID={`bar-sample-coverage-segment-${beat}-${ci}`}
                    style={[
                      styles.barSampleCoverageSegment,
                      {
                        borderTopWidth: getBarSampleCoverageLineWidth(coverage.kind),
                        borderTopColor: sampleColor + (coverage.kind === "direct" ? "D9" : "A6"),
                      },
                    ]}
                  />
                );
              })}
            </View>}

            {/* 좌측 블록 시작 괄호 */}
            {blockStart && (
              <View
                style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 10, alignItems: "center", justifyContent: "center" }}
                pointerEvents="none"
              >
                <Text style={{ fontSize: ms(14, 0.5), color: C.accent, fontFamily: "SpaceGrotesk_700Bold", opacity: 0.85, includeFontPadding: false }}>{"["}</Text>
              </View>
            )}

            {/* 우측 블록 끝 괄호 */}
            {blockEnd && (
              <View
                testID={`bar-block-end-marker-${beat}`}
                style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 10, alignItems: "center", justifyContent: "center" }}
                pointerEvents="none"
              >
                <Text style={{ fontSize: ms(14, 0.5), color: C.accent, fontFamily: "SpaceGrotesk_700Bold", opacity: 0.85, includeFontPadding: false }}>{"]"}</Text>
              </View>
            )}

            {/* 반복 횟수 뱃지 (×N) */}
            {blockRepeatText && (
              <View
                testID={`bar-block-repeat-${beat}`}
                style={{
                  position: "absolute",
                  right: blockEndWidth,
                  top: 0,
                  bottom: 0,
                  width: blockRepeatWidth,
                  alignItems: "center",
                  justifyContent: "flex-start",
                  paddingTop: 2,
                }}
                pointerEvents="none"
              >
                <Text style={{ fontSize: ms(9, 0.4), color: C.accent, fontFamily: "SpaceGrotesk_700Bold", opacity: 0.9 }}>{blockRepeatText}</Text>
              </View>
            )}
          </View>

          {/* 바 아래 한 줄: 박자·반복은 왼쪽, 템포는 오른쪽 */}
          <View style={styles.barInfoRow} pointerEvents="none">
            <Text style={infoTextStyle} numberOfLines={1}>{`${meterNumerator}/${meterDenominator}`}</Text>
            <Text style={[infoTextStyle, styles.barInfoExtra]} numberOfLines={1}>{extraInfo}</Text>
            <Text style={infoTextStyle} numberOfLines={1}>{tempoText}</Text>
            <Text style={infoTextStyle} numberOfLines={1}>BPM</Text>
          </View>
          </View>

          {blockEditIndex !== undefined && !isPlaying && (
            <Pressable
              testID={`bar-block-edit-${beat}`}
              accessibilityRole="button"
              accessibilityLabel={`Edit block starting at bar ${beat + 1}`}
              onPress={(event) => {
                event.stopPropagation();
                onEditBlock?.(blockEditIndex);
              }}
              hitSlop={8}
              style={[styles.blockEditButton, { backgroundColor: C.accent + "18" }]}
            >
              <Ionicons name="settings-outline" size={ms(15, 0.4)} color={C.accent} />
            </Pressable>
          )}

        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  barRow: {
    flexDirection: "row",
    alignItems: "center",
    height: BAR_ROW_H,
    paddingLeft: 4,
    paddingRight: 8,
  },
  barCard: {
    position: "absolute",
    top: 1,
    bottom: 1,
    left: 2,
    right: 2,
    borderRadius: 8,
    borderWidth: 1,
  },
  barRowBody: {
    flex: 1,
    minWidth: 0,
    marginHorizontal: 2,
  },
  barInfoRow: {
    height: BAR_INFO_H,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  barInfoText: {
    fontFamily: "SpaceGrotesk_500Medium",
    lineHeight: BAR_INFO_H,
    includeFontPadding: false,
  },
  barInfoExtra: {
    flex: 1,
    minWidth: 0,
  },
  barRowNumber: {
    width: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  barRowNumberText: {
    fontSize: FontSize.caption,
  },
  barRowCells: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 2,
    overflow: "visible",
    borderColor: "rgba(255,255,255,0.16)",
  },
  blockEditButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 4,
  },
  barMiniCell: {
    flex: 1,
    height: "100%",
    borderRadius: 0,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 2,
    position: "relative",
  },
  barColorCell: {
    borderRadius: 4,
    overflow: "hidden",
  },
  barSampleStartMarker: {
    position: "absolute",
    top: 3,
    alignSelf: "center",
    width: 5,
    height: 5,
    borderRadius: 1,
    transform: [{ rotate: "45deg" }],
  },
  barActiveCellMarker: {
    position: "absolute",
    top: 1,
    alignSelf: "center",
    width: 12,
    height: 2,
    borderRadius: 1,
  },
  barSampleCoverageOverlay: {
    position: "absolute",
    // Keep the line inside the clipped row. A negative top offset is cut off
    // by the swipe container whenever the row is not being dragged.
    top: BAR_SAMPLE_COVERAGE_LAYOUT.top,
    left: 0,
    right: 0,
    height: BAR_SAMPLE_COVERAGE_LAYOUT.height,
    flexDirection: "row",
    zIndex: 5,
  },
  barSampleCoverageSegment: {
    flex: 1,
    borderTopWidth: 1,
    backgroundColor: "transparent",
  },
  barSampleCoverageSpacer: {
    flex: 1,
    backgroundColor: "transparent",
  },
});
