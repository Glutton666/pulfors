import type { BarRepeat, LoopBlock } from "@/components/beat-indicator.types";
import type { ProgressInfo } from "@/lib/metronome-engine";

export interface BarBlockSpan { blockIdx: number; isStart: boolean; isEnd: boolean; depth: number }

/** Loop blocks covering each bar, with nesting depth. Layer blocks are not drawn. */
export function getBarBlockSpans(loopBlocks: LoopBlock[], beatsPerMeasure: number): Map<number, BarBlockSpan[]> {
  const map = new Map<number, BarBlockSpan[]>();
  const nonLayered = loopBlocks.filter(b => b.layerOf === undefined);
  loopBlocks.forEach((block, blockIdx) => {
    if (block.layerOf !== undefined) return;
    const depth = 1 + nonLayered.filter(other => other !== block &&
      other.startBeat <= block.startBeat && other.endBeat >= block.endBeat &&
      (other.endBeat - other.startBeat) > (block.endBeat - block.startBeat)).length;
    for (let b = block.startBeat; b <= Math.min(block.endBeat, beatsPerMeasure - 1); b++) {
      map.set(b, [...(map.get(b) || []), {
        blockIdx, depth,
        isStart: b === block.startBeat,
        isEnd: b === block.endBeat || b === beatsPerMeasure - 1,
      }]);
    }
  });
  return map;
}

/** ×N beside a block: passes left on the block being played, otherwise its set count. */
export function getBarBlockRepeatText(
  spans: BarBlockSpan[], loopBlocks: LoopBlock[], progressInfo: ProgressInfo | null | undefined, isPlaying: boolean,
): string | null {
  const counted = (index: number) => {
    const block = loopBlocks[index];
    return block?.type === "count" && block.value > 1 ? block : null;
  };
  if (isPlaying && progressInfo && progressInfo.blockIndex >= 0) {
    const activeEnd = spans.find(e => e.isEnd && e.blockIdx === progressInfo.blockIndex);
    if (activeEnd && counted(activeEnd.blockIdx)) {
      const remaining = progressInfo.blockRepeatTotal - progressInfo.blockRepeatCurrent;
      return remaining > 0 ? `×${remaining}` : null;
    }
  }
  const start = spans.find(e => e.isStart);
  const block = start && counted(start.blockIdx);
  return block ? `×${block.value}` : null;
}

export function getBarSymbolBadges(repeat: BarRepeat | null | undefined, voltaLabel: string): string[] {
  const badges: string[] = [];
  if (repeat?.jumpFromId) badges.push(`→${repeat.jumpFromId}`);
  if (repeat?.jumpToId) badges.push(`←${repeat.jumpToId}`);
  if (repeat?.voltaMax) badges.push(voltaLabel.replace("{{n}}", String(repeat.voltaMax)));
  if (repeat?.isEnd) badges.push("■");
  return badges;
}
