/**
 * Source-derived SVG adapter for NotebookNoteGlyph/NotebookGlyphPreview.
 * The paths and engraving coordinates below come from the notebook source;
 * this file replaces only react-native-svg primitives with DOM SVG tags.
 */
import React from "react";

export type NotebookDuration = "whole" | "half" | "quarter" | "eighth" | "sixteenth" | "thirty_second";
export type NotebookRole = "normal" | "strong" | "ghost";
export const NOTEBOOK_DURATIONS: NotebookDuration[] = ["whole", "half", "quarter", "eighth", "sixteenth", "thirty_second"];

// Exact Bravura noteheadWhole outline from NotebookWholeNoteOutline.ts.
export const NOTEBOOK_WHOLE_NOTE_OUTLINE =
  "M 0.194 -5 C -5.111 -5 -8.444 -2.806 -8.444 -0.083 C -8.444 2.611 -6.167 5 -0.194 5 C 6.361 5 8.444 2.722 8.444 -0.083 C 8.444 -2.917 3.917 -5 0.194 -5 Z M -4 -2.528 C -3.556 -3.917 -2.083 -4.111 -0.833 -4.111 C 1.917 -4.111 4.111 -1.167 4.111 1.25 C 4.111 2.472 3.583 3.611 2.278 3.917 C 1.889 4.028 1.444 4.083 1.028 4.083 C -0.417 4.083 -1.889 3.111 -2.722 2 C -3.528 1.083 -4.111 -0.278 -4.111 -1.556 C -4.111 -1.889 -4.083 -2.194 -4 -2.528 Z";

// Exact Bravura eighth/sixteenth/32nd flag outlines from BravuraFlagOutlines.ts.
export const BRAVURA_FLAG_OUTLINES: Record<string, string> = {
  eighth: "M 343 -1138 C 343 -1138 380 -1001 380 -888 C 380 -708 305 -539 215 -395 C 141 -281 81 -157 58 -19 C 53 4 42 13 27 13 C 12 13 0 9 0 -9 L 0 -353 C 95 -370 232 -566 284 -688 C 305 -737 318 -819 318 -904 C 318 -969 308 -1037 284 -1102 C 281 -1110 279 -1117 279 -1123 C 279 -1146 294 -1159 302 -1165 C 311 -1171 336 -1162 343 -1138 Z",
  sixteenth: "M 392 -1146 C 397 -1139 402 -1057 402 -988 L 402 -956 C 402 -896 386 -837 360 -783 C 360 -779 359 -776 359 -770 C 359 -768 359 -765 360 -760 C 364 -752 396 -665 396 -577 C 396 -559 395 -543 392 -526 C 377 -428 340 -387 236 -275 C 158 -192 78 -168 53 -16 C 50 0 33 3 24 3 C 16 3 0 -1 0 -12 L 0 -570 L 7 -570 C 96 -573 199 -576 298 -778 C 331 -847 344 -917 344 -992 C 344 -1034 340 -1077 333 -1120 C 331 -1126 331 -1129 331 -1133 C 331 -1152 343 -1171 363 -1171 C 373 -1171 383 -1165 392 -1146 Z M 301 -661 C 278 -625 253 -596 223 -562 C 156 -484 89 -449 59 -331 C 58 -330 58 -328 58 -327 C 58 -321 66 -312 78 -312 L 89 -312 C 177 -312 255 -393 302 -464 C 328 -501 341 -546 341 -592 C 341 -602 341 -611 340 -621 C 337 -632 337 -647 330 -658 C 328 -662 318 -667 311 -667 C 307 -667 304 -665 301 -661 Z",
  thirtySecond: "M 374 -969 C 372 -913 359 -858 337 -806 C 336 -804 336 -801 336 -796 C 336 -793 336 -791 337 -788 C 340 -778 370 -698 370 -616 C 370 -570 360 -524 340 -482 C 353 -445 369 -386 369 -330 C 369 -315 369 -302 366 -289 C 350 -202 317 -163 220 -58 C 148 20 71 43 46 187 C 45 200 35 215 20 215 C 12 215 0 207 0 197 L 0 -609 L 7 -609 C 91 -612 186 -615 278 -802 C 310 -865 323 -930 323 -999 C 323 -1040 318 -1080 311 -1122 C 311 -1126 310 -1129 310 -1132 C 310 -1149 318 -1162 328 -1166 C 331 -1168 334 -1169 337 -1169 C 346 -1169 356 -1162 366 -1146 C 370 -1138 376 -1071 376 -1009 C 376 -995 374 -982 374 -969 Z M 300 -261 C 315 -289 321 -311 321 -330 C 321 -341 318 -350 317 -360 C 314 -374 307 -399 300 -423 C 279 -397 253 -370 220 -334 C 150 -256 79 -232 56 -92 C 135 -92 220 -127 300 -261 Z M 315 -657 C 312 -668 312 -680 308 -690 C 307 -694 300 -698 292 -698 C 288 -698 284 -697 282 -693 C 261 -661 240 -636 216 -608 L 209 -600 C 147 -527 88 -495 56 -390 C 53 -380 60 -367 73 -367 C 189 -367 318 -505 318 -622 C 318 -634 317 -645 315 -657 Z",
};

// Bravura rest outlines copied from notebook-rest-engraving.ts (font units).
export const NOTEBOOK_REST_OUTLINES: Record<string, { width: number; top: number; bottom: number; path: string }> = {
  "rest-whole": { width: 406, top: 13, bottom: -194, path: "M 406 -157 L 406 -24 C 406 -3 389 13 369 13 L 37 13 C 16 13 0 -3 0 -24 L 0 -157 C 0 -177 16 -194 37 -194 L 369 -194 C 389 -194 406 -177 406 -157 Z" },
  "rest-half": { width: 406, top: 204, bottom: -3, path: "M 406 35 L 406 167 C 406 189 389 204 369 204 L 37 204 C 16 204 0 189 0 167 L 0 35 C 0 14 16 -3 37 -3 L 369 -3 C 389 -3 406 14 406 35 Z" },
  "rest-quarter": { width: 389, top: 537, bottom: -540, path: "M 112 -55 C 135 -84 156 -111 174 -141 C 177 -147 183 -158 183 -161 C 183 -163 183 -166 181 -167 C 179 -173 173 -174 166 -174 C 160 -174 148 -171 143 -170 C 141 -170 138 -170 137 -170 L 125 -166 C 50 -166 1 -233 1 -304 C 1 -376 63 -446 168 -527 C 180 -536 194 -540 206 -540 C 216 -540 226 -537 228 -531 C 229 -527 230 -524 230 -521 C 230 -508 219 -497 207 -487 C 189 -487 173 -448 170 -435 C 166 -423 164 -410 164 -397 C 164 -338 194 -292 255 -292 C 297 -292 344 -308 369 -317 L 370 -318 C 376 -320 379 -320 382 -320 C 386 -320 389 -318 389 -314 C 389 -297 351 -249 336 -232 C 281 -166 236 -112 236 -32 C 236 -30 236 -29 236 -27 L 238 -17 C 238 -16 238 -14 238 -13 C 243 71 295 140 333 199 C 337 206 338 213 338 220 C 338 235 333 248 333 248 C 333 248 120 501 95 526 C 88 533 78 537 69 537 C 55 537 40 527 40 507 C 40 500 42 492 46 484 C 52 468 134 395 134 291 C 134 238 112 176 48 108 C 33 94 27 78 27 66 C 27 46 42 32 42 32 Z" },
  "rest-eighth": { width: 356, top: 251, bottom: -361, path: "M 193 154 C 193 207 150 251 96 251 C 43 251 0 207 0 154 C 0 124 17 98 39 81 C 62 65 89 56 117 56 C 137 56 157 60 173 66 C 193 72 206 78 225 88 C 228 89 230 89 232 89 C 238 89 239 84 239 76 C 239 72 239 66 238 60 C 233 39 130 -248 104 -343 C 104 -360 137 -361 145 -361 C 161 -361 181 -359 196 -347 C 200 -344 341 161 341 161 C 347 187 354 210 356 217 C 356 232 341 239 338 240 C 336 240 331 240 323 235 C 312 226 240 140 193 140 Z" },
  "rest-sixteenth": { width: 461, top: 258, bottom: -720, path: "M 300 160 C 300 215 256 258 202 258 C 148 258 104 215 104 160 C 104 101 164 62 219 62 C 258 62 298 75 331 94 C 336 95 338 96 341 96 C 346 96 348 94 348 86 C 348 63 275 -151 265 -173 C 253 -200 215 -217 194 -217 C 196 -212 196 -207 196 -203 C 196 -148 151 -105 98 -105 C 43 -105 0 -148 0 -203 C 0 -262 60 -301 115 -301 C 153 -301 190 -288 223 -271 C 226 -271 229 -274 229 -279 L 228 -281 C 228 -282 228 -282 228 -282 L 91 -690 C 91 -690 91 -691 91 -691 L 89 -693 C 89 -706 102 -720 134 -720 C 176 -720 183 -703 189 -687 L 356 -138 C 393 -16 420 81 420 81 C 420 81 456 207 459 226 C 459 229 461 230 461 232 C 461 240 449 246 446 248 C 439 248 435 245 431 242 C 420 233 348 147 300 145 Z" },
  "rest-thirty_second": { width: 523, top: 613, bottom: -720, path: "M 508 603 C 501 603 497 600 492 598 C 482 590 410 503 361 503 L 361 516 C 361 570 318 613 264 613 C 210 613 166 570 166 516 C 166 487 183 461 206 444 C 217 433 232 428 246 423 C 258 420 269 418 284 418 C 321 418 360 432 393 449 C 395 451 397 451 399 451 C 409 451 415 436 415 426 L 413 423 C 413 423 413 422 413 422 L 357 192 C 350 168 302 140 279 140 C 281 144 281 148 281 153 C 281 207 236 251 183 251 C 128 251 85 207 85 153 C 85 124 102 98 125 81 C 137 71 150 65 164 60 C 176 58 189 55 203 55 C 240 55 278 69 311 86 C 312 88 314 88 315 88 C 323 88 325 76 325 69 L 268 -167 C 261 -197 216 -216 194 -217 C 196 -212 196 -207 196 -203 C 196 -148 153 -105 98 -105 C 45 -105 0 -148 0 -203 C 0 -262 60 -301 115 -301 C 154 -301 194 -288 228 -269 C 229 -268 230 -268 232 -268 C 236 -268 240 -272 240 -276 C 240 -282 141 -678 138 -688 C 137 -691 137 -694 137 -697 C 137 -708 145 -720 176 -720 C 222 -720 226 -706 232 -690 C 236 -672 484 436 484 436 C 484 436 518 564 521 582 C 521 585 523 586 523 588 C 523 600 511 603 508 603 Z" },
};

function NoteInk({ duration, role = "normal", dotted = false, size = 26 }: { duration: NotebookDuration; role?: NotebookRole; dotted?: boolean; size?: number }) {
  const open = duration === "whole" || duration === "half";
  // Preview SVGs use a fixed engraving viewBox and scale the viewport, as in
  // NotebookGlyphPreview(fit=true); the engraving itself remains nominal size.
  const scale = 1;
  const flag = duration === "eighth" ? "eighth" : duration === "sixteenth" ? "sixteenth" : duration === "thirty_second" ? "thirtySecond" : null;
  const top = duration === "whole" ? -28 : role === "strong" ? -56 : -45;
  const height = duration === "whole" ? 56 : 8 - top;
  const strongY = (duration === "whole" ? -5 : -42) - Math.min(3.5, 3.5 / scale);
  return <svg width={size} height={size} viewBox={`-20 ${top} 50 ${height}`} aria-hidden="true">
    <g transform={`scale(${scale})`}>
      {duration !== "whole" && <path d="M 4.8 0 L 4.8 -42" fill="none" stroke="#111" strokeWidth="1.55" strokeLinecap="round" />}
      {flag && <path d={BRAVURA_FLAG_OUTLINES[flag]} transform={`translate(4.8 ${-42 + (duration === "thirty_second" ? 5.375 : 0)}) scale(0.025 -0.025)`} fill="#111" stroke="#111" strokeWidth="0.35" strokeLinejoin="round" />}
      {duration === "whole"
        ? <path d={NOTEBOOK_WHOLE_NOTE_OUTLINE} fill="#111" fillRule="evenodd" />
        : <ellipse cx="0" cy="0" rx="5.8" ry="3.85" transform="rotate(-24 0 0)" fill={open ? "none" : "#111"} stroke="#111" strokeWidth={open ? 1.45 : 0} />}
      {role === "ghost" && <path d="M-12 -9 Q-18 0 -12 9 M12 -9 Q18 0 12 9" fill="none" stroke="#111" strokeWidth="1.4" />}
      {role === "strong" && <path d="M-7 -7 L7 -3.5 L-7 0" transform={`translate(0 ${strongY})`} fill="none" stroke="#111" strokeWidth="1.8" strokeLinejoin="round" />}
      {dotted && <circle cx={role === "ghost" ? 23 : 16} cy="-3" r="2.2" fill="#111" />}
    </g>
  </svg>;
}

function RestInk({ glyph, dotted = false, size = 26 }: { glyph: NotebookDuration; dotted?: boolean; size?: number }) {
  const outline = NOTEBOOK_REST_OUTLINES[`rest-${glyph}`];
  const scale = 12 / 360; // STAFF_GAP=12 from source notebook layout; viewport scales the preview.
  const left = -outline.width * scale / 2;
  const right = -left;
  const dot = dotted ? { x: right + 6, y: glyph === "whole" ? 6 : -6, r: 72 * scale } : undefined;
  const boundsTop = Math.min(-outline.top * scale, dot ? dot.y - dot.r : Infinity);
  const boundsBottom = Math.max(-outline.bottom * scale, dot ? dot.y + dot.r : -Infinity);
  const viewTop = boundsTop - 3;
  const viewHeight = Math.max(32, boundsBottom - boundsTop + 6);
  return <svg width={size} height={size} viewBox={`${left - 3} ${viewTop - (viewHeight - (boundsBottom - boundsTop) - 6) / 2} ${Math.max(30, (dot ? dot.x + dot.r : right) - left + 6)} ${viewHeight}`} aria-hidden="true">
    <path d={outline.path} fill="#111" transform={`translate(${left} 0) scale(${scale} ${-scale})`} />
    {dot && <circle cx={dot.x} cy={dot.y} r={dot.r} fill="#111" />}
  </svg>;
}

/** Source-equivalent NotebookGlyphPreview used in the swipe duration chips. */
export function NotebookGlyphPreview({ glyph, size = 26, role = "normal", dotted = false }: { glyph: string; size?: number; role?: NotebookRole; dotted?: boolean }) {
  const restMatch = /^rest-(whole|half|quarter|eighth|sixteenth|thirty_second)$/.exec(glyph);
  if (restMatch) return <RestInk glyph={restMatch[1] as NotebookDuration} size={size} dotted={dotted} />;
  return <NoteInk duration={glyph as NotebookDuration} size={size} role={role} dotted={dotted} />;
}

/** Reusable actual source-engraved note and rest previews for sibling designs. */
export function NotebookNoteGlyphPreview(props: { duration: NotebookDuration; size?: number; role?: NotebookRole; dotted?: boolean }) {
  return <NoteInk {...props} />;
}
export function NotebookRestGlyphPreview(props: { duration: NotebookDuration; size?: number; dotted?: boolean }) {
  return <RestInk glyph={props.duration} size={props.size} dotted={props.dotted} />;
}
