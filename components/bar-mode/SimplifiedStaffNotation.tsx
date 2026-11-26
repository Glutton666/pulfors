import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { BeatType } from "@/components/beat-indicator.types";
import { BeatNotebookStaff } from "@/components/BeatNotebookStaff";
import type { BarModeColors } from "./BarModeTypes";

export { getStaffRhythmNotation } from "@/lib/staff-rhythm-notation";

interface SimplifiedStaffNotationProps {
  beat: number;
  notes: BeatType[];
  activeSubNote: number;
  isCurrentBeat: boolean;
  colors: BarModeColors;
  meterDenominator: 2 | 4 | 8;
  rightInset?: number;
  viewBoxWidth?: number;
}

/**
 * Render one staff per Bar Mode row. Keeping the staff inside the row preserves
 * each bar's own rhythm while sharing the note engraving used in Beat mode.
 */
export function SimplifiedStaffNotation({
  beat,
  notes,
  activeSubNote,
  isCurrentBeat,
  colors,
  meterDenominator,
  rightInset = 0,
  viewBoxWidth = 260,
}: SimplifiedStaffNotationProps) {
  const [size, setSize] = useState({ width: viewBoxWidth, height: 32 });
  const visibleNotes = notes.length > 0 ? notes : ["normal" as BeatType];

  return (
    <View
      testID={`bar-staff-${beat}`}
      pointerEvents="none"
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0) setSize({ width, height });
      }}
      style={[
        StyleSheet.absoluteFill,
        {
          right: rightInset,
          borderRadius: 4,
          overflow: "hidden",
          backgroundColor: "#fffcf5",
        },
      ]}
    >
      <BeatNotebookStaff
        width={Math.max(1, size.width)}
        height={Math.max(1, size.height)}
        start={beat}
        groups={[visibleNotes]}
        denominator={meterDenominator}
        activeBeat={isCurrentBeat ? beat : -1}
        activeSubNote={activeSubNote}
        lastRow
        compact
        testID={`bar-staff-svg-${beat}`}
        testIDPrefix={`bar-${beat}`}
        highlightBeatBackground={false}
        beamAllNotes
        lineColor="#50483b"
        inkColor="#24211e"
        activeColor={colors.accent}
      />
    </View>
  );
}
