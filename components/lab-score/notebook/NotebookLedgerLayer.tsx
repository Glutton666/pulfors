import React, { useId } from "react";
import { Defs, G, Line, Mask, Rect } from "react-native-svg";
import type { StaffStamp } from "@/lib/staff-notebook";
import type { NotebookLedgerLine } from "@/lib/notebook-ledger-lines";
import { paperErasures } from "@/lib/notebook-erasing";
import { notebookLedgerHalfWidth } from "@/lib/notebook-ledger-lines";
import { NotebookObjectMask } from "./NotebookObjectMask";

/** Draw shared chord ledgers once. Erasing one note cannot erase a neighbour's ledger. */
export function NotebookLedgerLayer({ line, owners }: { line: NotebookLedgerLine; owners: StaffStamp[] }) {
  const maskId = `ledger-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const ink = <Line testID="notebook-ledger-line" x1={line.x1} x2={line.x2} y1={line.y} y2={line.y} stroke="#141414" strokeWidth={1.1} />;
  if (!owners.some((note) => note.erasures?.length)) return ink;
  if (owners.length === 1) return <NotebookObjectMask cuts={paperErasures(owners[0])}>{ink}</NotebookObjectMask>;
  return <>
    <Defs><Mask id={maskId} maskUnits="userSpaceOnUse" x={line.x1 - 1} y={line.y - 2} width={line.x2 - line.x1 + 2} height={4}>
      <Rect x={line.x1 - 1} y={line.y - 2} width={line.x2 - line.x1 + 2} height={4} fill="black" />
      {owners.map((note) => <NotebookObjectMask key={note.id} cuts={paperErasures(note)}>
        <Rect x={note.x - notebookLedgerHalfWidth(note)} y={line.y - 2} width={notebookLedgerHalfWidth(note) * 2} height={4} fill="white" />
      </NotebookObjectMask>)}
    </Mask></Defs>
    <G mask={`url(#${maskId})`}>{ink}</G>
  </>;
}
