import React from "react";
import { G, Path, Rect, Text } from "react-native-svg";
import { ROW_HEIGHT, STAFF_GAP, STAFF_TOP, rowAt } from "@/lib/staff-notebook-layout";
import type { StaffStamp } from "@/lib/staff-notebook";
import { flamBounds, flamPositions, type NotebookFlam, type NotebookSticking } from "@/lib/notebook-percussion";
import { NotebookNoteGlyph } from "./NotebookNoteGlyph";

export function NotebookFlamGlyph({ stamp, flam, width, pending, active }: {
  stamp: StaffStamp; flam: NotebookFlam; width: number; pending: boolean; active: boolean;
}) {
  const points = flamPositions(stamp, flam, width);
  const point = flam.offset < 0 ? points[points.length - 1] : points[0];
  const bounds = flamBounds(stamp, flam, width);
  const scale = stamp.size / 26;
  const size = Math.max(4, stamp.size * .57);
  const start = point.x + Math.sign(stamp.x - point.x) * 3 * scale;
  const end = stamp.x - Math.sign(stamp.x - point.x) * 3 * scale;
  const y = stamp.y + 5 * scale;
  const color = pending ? "#986929" : "#111111";
  return <G testID={`notebook-flam-${stamp.id}`} opacity={pending ? .72 : 1}>
    {active && <Rect {...bounds}
      fill="#e8c477" fillOpacity={.35} stroke="#a36f36" strokeWidth={1} />}
    {points.map((head, i) => <G key={i} testID="notebook-grace-head">
      <NotebookNoteGlyph duration="eighth" x={head.x} y={head.y} size={size} color={color}
        beam={points.length > 1 ? { direction: "up", stemY: head.y - 42 * size / 26 } : undefined} />
    </G>)}
    {points.length > 1 && <Path testID="notebook-grace-beam"
      d={`M${points[0].x + 4.8 * size / 26} ${point.y - 42 * size / 26} H${points[points.length - 1].x + 4.8 * size / 26}`}
      fill="none" stroke={color} strokeWidth={3 * scale} />}
    <Path testID="notebook-flam-slash" d={`M${point.x - 2 * scale} ${point.y - 12 * scale} l${11 * scale} ${-9 * scale}`}
      fill="none" stroke={color} strokeWidth={1.2 * scale} strokeLinecap="round" />
    <Path d={`M${start} ${y} Q${(start + end) / 2} ${y + 12 * scale} ${end} ${y}`}
      fill="none" stroke={color} strokeWidth={1.1 * scale} />
  </G>;
}

export function NotebookStickingGlyph({ stamp, value, x, count, bracketBottom = 0, part }: {
  stamp: StaffStamp; value?: NotebookSticking; x: number; count: number; bracketBottom?: number; part: "note" | "flam";
}) {
  if (!value?.lines.some(Boolean)) return null;
  const row = rowAt(stamp.y, count);
  const top = Math.max(row * ROW_HEIGHT + STAFF_TOP + STAFF_GAP * 4, stamp.y + stamp.size * .24, bracketBottom) + 4;
  return <G>
    {value.lines.map((letter, i) => letter && <Text key={i} testID={`notebook-sticking-${stamp.id}-${part}-${i + 1}`}
      x={x} y={top + value.size + i * (value.size + 2)} fontSize={value.size}
      textAnchor="middle" fill="#483421" fontWeight="600">{letter}</Text>)}
  </G>;
}
