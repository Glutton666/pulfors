import React from "react";
import Svg, { Circle, G, Line, Path, Rect, Text } from "react-native-svg";
import { NotebookNoteGlyph, notebookNoteTop, type NotebookNoteDuration } from "@/components/lab-score/notebook/NotebookNoteGlyph";
import { StaffRestGlyph } from "@/components/staff/StaffGlyphs";
import { getStaffRestGroups, getStaffRhythmNotation } from "@/lib/staff-rhythm-notation";
import { notebookRestEngraving } from "@/lib/notebook-rest-engraving";
import type { BeatType } from "@/lib/metronome-engine";

const INK = "#24211e";
const DURATION: Record<number, NotebookNoteDuration> = {
  2: "half", 4: "quarter", 8: "eighth", 16: "sixteenth", 32: "thirty_second",
};
const NORMAL = ["normal"] as const;

export function BeatNotebookStaff({ width, height, start = 0, groups, denominator, numerator,
  activeBeat = -1, activeSubNote = -1, dropBeat = null, lastRow = true, compact = false,
  testID = `beat-notebook-staff-${start}`, highlightBeatBackground = true,
  lineColor = "#50483b", inkColor = INK, activeColor = "#815000", activeBackgroundColor = "#f2dfaf",
  testIDPrefix, beamAllNotes = false, mergeRests = false, repeatSignature = false, maxGap,
}: {
  width: number; height: number; start?: number; groups: readonly (readonly BeatType[])[];
  denominator: 2 | 4 | 8; numerator?: number; activeBeat?: number; activeSubNote?: number;
  dropBeat?: number | null; lastRow?: boolean; compact?: boolean; testID?: string;
  highlightBeatBackground?: boolean;
  lineColor?: string; inkColor?: string; activeColor?: string; activeBackgroundColor?: string;
  testIDPrefix?: string;
  beamAllNotes?: boolean;
  mergeRests?: boolean;
  /** Draw the meter at the start of every line, not only the first. */
  repeatSignature?: boolean;
  /** Largest space between staff lines; raise it to draw bigger notes. */
  maxGap?: number;
}) {
  // Coordinates are measured in screen units and stay identical on every tick.
  const gap = Math.max(4, Math.min(maxGap ?? (compact ? 6 : 12), height * 0.116, width / 29));
  const top = height / 2 - 2 * gap;
  const bottom = top + 4 * gap;
  const noteY = top + 3 * gap;
  const cellWidth = width / Math.max(1, groups.length);
  const showSignature = numerator != null && !compact && (start === 0 || repeatSignature);
  return <Svg testID={testID} width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet">
    {groups.map((_, i) => {
      const beat = start + i;
      return ((beat === activeBeat && highlightBeatBackground) || dropBeat === beat) && <Rect key={beat}
        testID={testIDPrefix ? `${testIDPrefix}-${beat === activeBeat ? "current" : "drop"}` : beat === activeBeat ? "beat-staff-current" : "beat-staff-drop"}
        x={i * cellWidth + 2} y={1} width={Math.max(1, cellWidth - 4)} height={height - 2} rx={4}
        fill={beat === activeBeat && highlightBeatBackground ? activeBackgroundColor : "#dfceaa"} />;
    })}
    {Array.from({ length: 5 }, (_, i) => <Line key={i} testID={testIDPrefix ? `${testIDPrefix}-staff-line-${i}` : `beat-staff-line-${start}-${i}`}
      x1={L_MARGIN} x2={width - L_MARGIN} y1={top + gap * i} y2={top + gap * i}
      stroke={lineColor} strokeWidth={compact ? 0.7 : 0.95} />)}
    {showSignature && <G testID={`beat-staff-signature-${start}`} pointerEvents="none">
      <Path d={`M10 ${top + gap} v${gap * 2} M15 ${top + gap} v${gap * 2}`} stroke={inkColor} strokeWidth={2.3} />
      <Text x={24} y={top + 1.8 * gap} fontFamily="serif" fontWeight="bold" fontSize={gap * 1.45} fill={inkColor}>{numerator}</Text>
      <Text x={24} y={top + 3.8 * gap} fontFamily="serif" fontWeight="bold" fontSize={gap * 1.45} fill={inkColor}>{denominator}</Text>
    </G>}
    {lastRow && <Line x1={width - L_MARGIN} x2={width - L_MARGIN} y1={top} y2={bottom} stroke={INK} strokeWidth={1.1} />}
    {groups.map((stored, i) => {
      const notes = stored.length ? stored : NORMAL;
      const beat = start + i;
      const left = i * cellWidth + (i === 0 && showSignature ? Math.min(42, cellWidth * 0.55) : 5);
      const step = Math.max(1, (cellWidth * (i + 1) - left - 5) / notes.length);
      const x = (index: number) => left + (index + 0.5) * step;
      const notation = getStaffRhythmNotation(denominator, notes.length);
      const nominal = notation.noteValueDenominator;
      const duration = DURATION[nominal] ?? "thirty_second";
      const scale = Math.min(gap / 12, step / 15);
      const size = scale * 26;
      const voiced = notes.flatMap((type, index) => type === "mute" ? [] : [index]);
      const hasBeam = notation.useBeam && (beamAllNotes ? notes.length > 1 : voiced.length > 1);
      const stemY = Math.max(gap * 1.35, noteY - gap * 3.42);
      const first = beamAllNotes ? 0 : voiced[0] ?? 0;
      const last = beamAllNotes ? notes.length - 1 : voiced[voiced.length - 1] ?? notes.length - 1;
      const beatActive = beat === activeBeat;
      const restGroups = mergeRests ? getStaffRestGroups(denominator, notes.map((type) => type === "mute")) : undefined;
      const wholeBeatRest = restGroups?.get(0)?.span === notes.length;
      return <G key={beat}>
        {hasBeam && Array.from({ length: notation.beamCount }, (_, b) => <Line key={b}
          testID={testIDPrefix ? `${testIDPrefix}-rhythm-beam-${b}` : undefined}
          x1={x(first) + 4.8 * scale} x2={x(last) + 4.8 * scale} y1={stemY + b * gap * 0.23} y2={stemY + b * gap * 0.23}
          stroke={inkColor} strokeWidth={gap * 0.16} />)}
        {notation.isTuplet && !wholeBeatRest && <G testID={testIDPrefix ? `${testIDPrefix}-tuplet-${notes.length}` : undefined}>
          {!hasBeam && <Path d={`M${x(0) - step * 0.28} ${stemY + 4} v-4 H${x(notes.length - 1) + step * 0.28} v4`}
            stroke={inkColor} strokeWidth={0.8} fill="none" />}
          <Text testID={testIDPrefix ? `${testIDPrefix}-tuplet-number-${notes.length}` : undefined}
            x={x((notes.length - 1) / 2)} y={stemY - 2} textAnchor="middle" fontSize={Math.max(6, gap * 0.86)} fill={inkColor}>{notes.length}</Text>
        </G>}
        {notes.map((type, j) => {
          const restGroup = type === "mute" ? restGroups?.get(j) : undefined;
          // Cells covered by an earlier merged rest draw nothing of their own.
          if (type === "mute" && restGroups && !restGroup) return null;
          const span = restGroup?.span ?? 1;
          const active = beatActive && (notes.length === 1 || (activeSubNote >= j && activeSubNote < j + span));
          const color = active ? activeColor : inkColor;
          const cx = x(j + (span - 1) / 2);
          const beam = hasBeam ? { direction: "up" as const, stemY } : undefined;
          const restValue = restGroup?.noteValueDenominator ?? nominal;
          const restY = restValue === 2 ? top + 2 * gap : noteY;
          const rest = type === "mute" ? notebookRestEngraving({ glyph: `rest-${DURATION[restValue] ?? "thirty_second"}`, x: cx, y: restY, size, dotted: false }, false) : undefined;
          const restKind = restValue <= 1 ? "whole" : restValue <= 2 ? "half" : restValue <= 4 ? "quarter" : restValue <= 8 ? "eighth" : "short";
          return <G key={j} testID={testIDPrefix ? `${testIDPrefix}-note-${type}-${j}` : `beat-staff-symbol-${beat}-${j}`}>
            {restGroup?.dotted && rest && <Circle testID={`beat-staff-rest-dot-${beat}-${j}`}
              cx={2 * cx - rest.left + gap * 0.35} cy={restY - gap / 2} r={Math.max(1, gap * 0.18)} fill={color} />}
            {type === "mute" ? restValue <= 32 && rest ? <Path testID={testIDPrefix ? `${testIDPrefix}-rest-${restKind}-${j}` : undefined} d={rest.path} fill={color}
              transform={`translate(${rest.left} ${rest.originY}) scale(${rest.scale} ${-rest.scale})`} />
              : <G transform={`translate(${cx} ${restY}) scale(${scale})`}>
                <StaffRestGlyph x={0} index={j} noteValueDenominator={restValue} beamCount={notation.beamCount}
                  grouped={false} color={color} noteY={0} stemTop={-14} beamGap={2.45} />
              </G>
            : <>
              <NotebookNoteGlyph duration={duration} x={cx} y={noteY} size={size} color={color} beam={beam} />
              {!hasBeam && nominal > 32 && Array.from({ length: notation.beamCount - 3 }, (_, flag) => <Path
                key={flag} d="M4.8 -24 Q12 -23 11 -15" fill="none" stroke={color} strokeWidth={1.6}
                transform={`translate(${cx} ${noteY + flag * scale * 6}) scale(${scale})`} />)}
              {(type === "strong" || type === "accent") && <Path
                testID={testIDPrefix && type === "strong" ? `${testIDPrefix}-note-strong-strike-${j}` : undefined}
                d={type === "strong" ? "M-6 -5 L6 -2.5 -6 0" : "M-5 0 H5"} fill="none" stroke={color} strokeWidth={1.5}
                transform={`translate(${cx} ${noteY + (notebookNoteTop(duration, noteY, scale, beam) - 3.5) * scale}) scale(${scale})`} />}
            </>}
          </G>;
        })}
      </G>;
    })}
  </Svg>;
}

const L_MARGIN = 5;
