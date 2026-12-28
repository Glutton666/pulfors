export const ERASER_SHAKE_TURNS = 4;
/** Clearing a page is a big step, so small finger tremors must not count. */
export const ERASER_SHAKE_STROKE = 12;
export const ERASER_SHAKE_WINDOW_MS = 2000;

/** Counts left/right turns of a held pointer. Travel is measured from the last
 * turning point, so the result does not depend on how often events arrive. */
export function createEraserShake(start: number) {
  let extreme = start, direction = 0, done = false;
  let turns: number[] = [];
  return (x: number, now: number): boolean => {
    if (done) return false;
    if (direction !== 0 && (x - extreme) * direction >= 0) { extreme = x; return false; }
    if (Math.abs(x - extreme) < ERASER_SHAKE_STROKE) return false;
    if (direction !== 0) turns = [...turns.filter((time) => now - time < ERASER_SHAKE_WINDOW_MS), now];
    direction = Math.sign(x - extreme);
    extreme = x;
    done = turns.length >= ERASER_SHAKE_TURNS;
    return done;
  };
}
