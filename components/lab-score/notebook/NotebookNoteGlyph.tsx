import React from "react";
import Svg, { Circle, Ellipse, G, Line, Path } from "react-native-svg";
import type { NotebookBeamStem } from "@/lib/notebook-beaming";
import type { NoteHeadType } from "@/lib/score-types";
import { BRAVURA_FLAG_OUTLINES } from "@/components/lab-score/notebook/BravuraFlagOutlines";
import { NOTEBOOK_WHOLE_NOTE_OUTLINE } from "@/components/lab-score/notebook/NotebookWholeNoteOutline";

export type NotebookNoteDuration =
  | "whole"
  | "half"
  | "quarter"
  | "eighth"
  | "sixteenth"
  | "thirty_second";

type RenderedBeamStem = Pick<NotebookBeamStem, "direction" | "stemY">;

export interface NotebookNoteGlyphProps {
  duration: NotebookNoteDuration;
  x: number;
  y: number;
  size: number;
  color?: string;
  beam?: RenderedBeamStem;
  noteHead?: NoteHeadType;
  tremolo?: 1 | 2 | 3;
}

const flagCountByDuration: Record<NotebookNoteDuration, number> = {
  whole: 0,
  half: 0,
  quarter: 0,
  eighth: 1,
  sixteenth: 2,
  thirty_second: 3,
};

const STEM_TOP = -42;
const WHOLE_HEAD_TOP = -5;
const NOTE_HEAD_RADIUS_Y = 3.85;

/** Top of the actual ink in unscaled glyph coordinates, not the preview box. */
export function notebookNoteTop(duration: NotebookNoteDuration, y: number, scale: number, beam?: RenderedBeamStem, tremolo?: 1 | 2 | 3) {
  if (duration === "whole") return tremolo ? Math.min(WHOLE_HEAD_TOP, -24.4 - (tremolo - 1) * 3) : WHOLE_HEAD_TOP;
  if (!beam) return STEM_TOP;
  return Math.min(-NOTE_HEAD_RADIUS_Y, (beam.stemY - y) / scale);
}

export function NotebookNoteGlyph({
  duration,
  x,
  y,
  size,
  color = "#111111",
  beam,
  noteHead = "normal",
  tremolo,
}: NotebookNoteGlyphProps) {
  const isWhole = duration === "whole";
  const isOpen = isWhole || duration === "half";
  const flagCount = flagCountByDuration[duration];
  const scale = size / 26;
  const beamedStemX = beam ? (beam.direction === "up" ? 4.8 : -4.8) : 4.8;
  // A normal stem spans 3.5 staff spaces (12 units each).
  const beamedStemEnd = beam ? (beam.stemY - y) / scale : STEM_TOP;
  // Bravura's 32nd flag origin is below its top; align that top to the stem.
  const flagTop = STEM_TOP + (duration === "thirty_second" ? 215 * 0.025 : 0);
  const head = noteHead === "normal" ? (isWhole ? (
    <Path
      testID="notebook-note-head"
      d={NOTEBOOK_WHOLE_NOTE_OUTLINE}
      fill={color}
      fillRule="evenodd"
    />
  ) : (
    <Ellipse
      testID="notebook-note-head"
      cx={0}
      cy={0}
      rx={5.8}
      ry={NOTE_HEAD_RADIUS_Y}
      transform="rotate(-24 0 0)"
      fill={isOpen ? "none" : color}
      stroke={color}
      strokeWidth={isOpen ? 1.45 : 0}
    />
  )) : noteHead === "cross" ? (
    <Path testID="notebook-note-head-cross" d="M-5.8 -4 L5.8 4 M-5.8 4 L5.8 -4"
      fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
  ) : noteHead === "cross_open" ? (
    <G testID="notebook-note-head-cross-open">
      <Path d="M-5.8 -4 L5.8 4 M-5.8 4 L5.8 -4" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
      <Circle cx={0} cy={-8.2} r={2} fill="none" stroke={color} strokeWidth={1.1} />
    </G>
  ) : noteHead === "open_circle" ? (
    <Ellipse testID="notebook-note-head-open-circle" cx={0} cy={0} rx={4.8} ry={4.8}
      fill="none" stroke={color} strokeWidth={1.45} />
  ) : noteHead === "diamond" ? (
    <Path testID="notebook-note-head-diamond" d="M0 -6 L5.8 0 L0 6 L-5.8 0 Z"
      fill={isOpen ? "none" : color} stroke={color} strokeWidth={1.2} />
  ) : noteHead === "triangle" ? (
    <Path testID="notebook-note-head-triangle" d="M0 -5.8 L5.8 4.2 L-5.8 4.2 Z"
      fill={isOpen ? "none" : color} stroke={color} strokeWidth={1.2} />
  ) : (
    <Line testID="notebook-note-head-slash" x1={-6} y1={3.8} x2={6} y2={-3.8}
      stroke={color} strokeWidth={2.2} strokeLinecap="round" />
  );

  return (
    <G
      testID={`notebook-note-${duration}`}
      transform={`translate(${x} ${y}) scale(${size / 26})`}
    >
      {!isWhole && (
        <Path
          testID="notebook-note-stem"
          d={`M ${beamedStemX} 0 L ${beamedStemX} ${beamedStemEnd}`}
          fill="none"
          stroke={color}
          strokeWidth={1.55}
          strokeLinecap="round"
        />
      )}
      {!beam && flagCount > 0 && (
        <Path
          testID="notebook-note-flag-0"
          d={BRAVURA_FLAG_OUTLINES[duration === "eighth" ? "eighth" : duration === "sixteenth" ? "sixteenth" : "thirtySecond"]}
          transform={`translate(4.8 ${flagTop}) scale(0.025 -0.025)`}
          fill={color}
          stroke={color}
          strokeWidth={0.35}
          strokeLinejoin="round"
        />
      )}
      {head}
      {tremolo && <G testID="notebook-tremolo">
        {Array.from({ length: tremolo }, (_, i) => {
          const centerY = (isWhole ? -20 : beamedStemEnd * 0.52) + (i - (tremolo - 1) / 2) * 6;
          const centerX = isWhole ? 0 : beamedStemX;
          return <Line key={i} testID="notebook-tremolo-stroke"
            x1={centerX - 7} y1={centerY + 3} x2={centerX + 7} y2={centerY - 3}
            stroke={color} strokeWidth={2.8} />;
        })}
      </G>}
    </G>
  );
}

export function NotebookNoteGlyphPreview({
  duration,
  size = 26,
  color = "#111111",
}: {
  duration: NotebookNoteDuration;
  size?: number;
  color?: string;
}) {
  return (
    <Svg
      width={size + 28}
      height={size + 38}
      viewBox="0 0 70 78"
    >
      <NotebookNoteGlyph
        duration={duration}
        x={35}
        y={48}
        size={size}
        color={color}
      />
    </Svg>
  );
}
