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
