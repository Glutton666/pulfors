export interface StaffRhythmNotation {
  noteValueDenominator: number;
  beamCount: number;
  isTuplet: boolean;
  useBeam: boolean;
  useBracket: boolean;
}

function isPowerOfTwo(value: number): boolean {
  return value > 0 && (value & (value - 1)) === 0;
}

export function getStaffRhythmNotation(
  meterDenominator: 2 | 4 | 8,
  subdivisionCount: number,
): StaffRhythmNotation {
  const count = Math.max(1, Math.floor(subdivisionCount));
  const standardDivision = 2 ** Math.floor(Math.log2(count));
  const noteValueDenominator = meterDenominator * standardDivision;
  const beamCount = Math.max(0, Math.round(Math.log2(noteValueDenominator / 4)));
  const isTuplet = count > 1 && !isPowerOfTwo(count);
  return {
    noteValueDenominator,
    beamCount,
    isTuplet,
    useBeam: count > 1 && beamCount > 0,
    useBracket: isTuplet && beamCount === 0,
  };
}

export interface StaffRestGroup {
  span: number;
  noteValueDenominator: number;
  dotted: boolean;
}

/**
 * Merges consecutive muted cells of one beat into longer rests, keyed by the
 * first cell index. Merges only follow the beat's halving grid, so a rest never
 * hides where the middle of the beat is. A fully muted beat is one beat rest.
 * Partial tuplets keep one rest per cell.
 */
export function getStaffRestGroups(
  meterDenominator: 2 | 4 | 8,
  muted: readonly boolean[],
): Map<number, StaffRestGroup> {
  const groups = new Map<number, StaffRestGroup>();
  const count = muted.length;
  if (count === 0) return groups;
  const { noteValueDenominator } = getStaffRhythmNotation(meterDenominator, count);
  const add = (start: number, span: number, value: number, dotted = false) =>
    groups.set(start, { span, noteValueDenominator: value, dotted });

  if (muted.every(Boolean)) {
    add(0, count, meterDenominator);
  } else if (!isPowerOfTwo(count)) {
    muted.forEach((mute, index) => { if (mute) add(index, 1, noteValueDenominator); });
  } else {
    const allMuted = (start: number, size: number) => muted.slice(start, start + size).every(Boolean);
    const visit = (start: number, size: number) => {
      const value = meterDenominator * (count / size);
      if (allMuted(start, size)) {
        add(start, size, value);
      } else if (size >= 4 && allMuted(start, (size / 4) * 3)) {
        // Dotted rest: the first three quarters of this block.
        add(start, (size / 4) * 3, value * 2, true);
        visit(start + (size / 4) * 3, size / 4);
      } else if (size > 1) {
        visit(start, size / 2);
        visit(start + size / 2, size / 2);
      }
    };
    visit(0, count);
  }
  return groups;
}
