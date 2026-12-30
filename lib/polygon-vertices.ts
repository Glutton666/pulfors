/** Most pieces one side can be split into. */
export const MAX_SIDE_PIECES = 8;
/** Vertices closer than this on a many-sided shape could not be touched apart. */
const MAX_SPLIT_VERTICES = 64;

export interface PolygonOutline {
  readonly sides: number;
  /** Pieces per side; missing or 1 means whole. The side count, and so the meter, never changes. */
  readonly splits?: readonly number[];
}

export interface PolygonVertexPlace {
  /** Side this vertex starts (piece 0, a corner) or sits on. */
  readonly side: number;
  readonly piece: number;
  readonly pieces: number;
}

/** A circle (1 side) has no side to split. */
export function polygonSidePieces(shape: PolygonOutline, side: number): number {
  return shape.sides <= 1 ? 1 : Math.max(1, Math.trunc(shape.splits?.[side] ?? 1));
}

/** Every vertex in playing order; `offsets` and `beatTypes` follow the same order. */
export function listPolygonVertices(shape: PolygonOutline): PolygonVertexPlace[] {
  const places: PolygonVertexPlace[] = [];
  for (let side = 0; side < Math.max(1, Math.min(16, Math.trunc(shape.sides))); side++) {
    const pieces = polygonSidePieces(shape, side);
    for (let piece = 0; piece < pieces; piece++) places.push({ side, piece, pieces });
  }
  return places;
}

/** The interval a vertex's offset is a share of: a whole side for corners, one piece otherwise. */
export function polygonVertexSlotMs(shape: PolygonOutline, vertex: number, sideMs: number): number {
  const place = listPolygonVertices(shape)[vertex];
  return place && place.piece > 0 ? sideMs / place.pieces : sideMs;
}

export function maxSidePieces(sides: number): number {
  return Math.min(MAX_SIDE_PIECES, Math.floor(MAX_SPLIT_VERTICES / Math.max(1, sides)));
}
