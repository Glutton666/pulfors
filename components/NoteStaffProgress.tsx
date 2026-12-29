import React, { useState } from "react";
import { View } from "react-native";
import { BeatNotebookStaff } from "@/components/BeatNotebookStaff";
import { getBeatStaffRows } from "@/lib/beat-staff-logic";
import type { PracticeEntry } from "@/lib/storage";

const BARS_PER_PAGE = 4;

/** Staff view of a queued entry: a beat entry is one measure, a bar entry one staff per bar.
 * `maxHeight` lets the staff grow into a stage; without it the rows keep their small fixed size. */
export function NoteStaffProgress({ entry, currentBeat, activeSubNote, compact = false, maxHeight, label }: {
  entry: PracticeEntry; currentBeat: number; activeSubNote: number; compact?: boolean; maxHeight?: number; label: string;
}) {
  const [width, setWidth] = useState(0);
  const denominator = entry.staffNotation?.denominator ?? 4;
  const count = Math.max(1, entry.beatsPerMeasure);
  const isBar = entry.mode === "bar";
  // Long bar entries show the page holding the playing bar.
  const pageStart = Math.floor(Math.max(0, currentBeat) / BARS_PER_PAGE) * BARS_PER_PAGE;
  const rows = isBar
    ? Array.from({ length: Math.min(BARS_PER_PAGE, count - pageStart) }, (_, i) => [pageStart + i])
    : getBeatStaffRows(count);
  const height = maxHeight
    ? Math.max(44, Math.min(132, maxHeight / rows.length))
    : compact ? (rows.length > 2 ? 44 : 60) : (rows.length > 2 ? 60 : 76);
  return (
    <View testID="note-staff-progress" accessible accessibilityLabel={label}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{ alignSelf: "stretch", width: "100%", backgroundColor: "#fffcf5", borderRadius: 8, overflow: "hidden" }}>
      {width > 0 && rows.map((row) => (
        <BeatNotebookStaff key={row[0]} width={width} height={height} start={row[0]}
          testID={`note-staff-row-${row[0]}`} testIDPrefix={`note-staff-${row[0]}`}
          groups={row.map((beat) => {
            const cells = entry.beatSubdivisions?.[String(beat)];
            return cells?.length ? cells : [entry.beatTypes?.[beat] ?? "normal"];
          })}
          activeBeat={currentBeat} activeSubNote={activeSubNote} denominator={denominator}
          numerator={isBar ? undefined : count} lastRow={isBar || row === rows[rows.length - 1]}
          mergeRests={!isBar} beamAllNotes={isBar} />
      ))}
    </View>
  );
}
