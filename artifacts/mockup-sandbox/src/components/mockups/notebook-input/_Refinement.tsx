import React, { PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { NotebookGlyphPreview } from "./_glyphs";
import type { NotebookDuration } from "./_glyphs";
import {
  moveSwipeEntry, startSwipeEntry, swipeDurations, swipePreviewLayout,
  swipeRoleLetter, swipeRoles, swipeCancelPoint as getCancelPoint, SWIPE,
} from "./_swipe-source";
import type { SwipeRole, SwipeStage, SwipeState } from "./_swipe-source";

type Props = { initialStage: SwipeStage; landscape?: boolean };
type InsertedNote = { id: number; glyph: string; role: SwipeRole; pitches: number[]; dotted: boolean };
const roleName: Record<SwipeRole, string> = {
  strong: "강하게", normal: "보통", ghost: "고스트", rest: "쉼표",
};
const durationName: Record<NotebookDuration, string> = {
  whole: "온음표", half: "2분음표", quarter: "4분음표", eighth: "8분음표",
  sixteenth: "16분음표", thirty_second: "32분음표",
};
const durationValue: Record<NotebookDuration, string> = {
  whole: "1/1", half: "1/2", quarter: "1/4", eighth: "1/8",
  sixteenth: "1/16", thirty_second: "1/32",
};
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function referenceState(stage: SwipeStage, width: number, height: number): SwipeState {
  const bounds = { top: 52, bottom: height, width };
  let state = startSwipeEntry("quarter", "normal", false, 4, { x: width / 2, y: height - 42 }, bounds);
  if (stage === "pitch") return state;
  state = moveSwipeEntry(state, { x: state.last.x + SWIPE.enter + 10, y: state.last.y });
  if (stage === "role") return state;
  if (state.settling) state = moveSwipeEntry(state, state.origin);
  state = moveSwipeEntry(state, { x: state.origin.x + SWIPE.roleSlot, y: state.origin.y });
  state = moveSwipeEntry(state, { x: state.last.x, y: state.last.y - SWIPE.enter - 10 });
  if (state.settling) state = moveSwipeEntry(state, state.origin);
  return state;
}

export function NotebookRefinement({ initialStage, landscape = false }: Props) {
  const frameRef = useRef<HTMLElement>(null);
  const stateRef = useRef<SwipeState | null>(null);
  const pointerRef = useRef<number | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const edgeDirectionRef = useRef<-1 | 0 | 1>(0);
  const [gesture, setGesture] = useState<SwipeState | null>(null);
  const [inserted, setInserted] = useState<InsertedNote[]>([]);
  const [cancelled, setCancelled] = useState(false);
  const remembered = useMemo(() => inserted.reduce(
    (previous, note) => ({
      glyph: note.glyph.replace(/^rest-/, "") as SwipeState["glyph"],
      role: note.role === "rest" ? previous.role : note.role,
      dotted: note.dotted,
    }),
    { glyph: "quarter" as SwipeState["glyph"], role: "normal" as Exclude<SwipeRole, "rest">, dotted: false },
  ), [inserted]);
  const stage = gesture?.stage ?? initialStage;
  const width = landscape ? 844 : 390;
  const height = landscape ? 390 : 844;
  const reference = useMemo(() => referenceState(initialStage, width, height), [initialStage, width, height]);
  const lastInserted = inserted[inserted.length - 1];
  const display = gesture ?? (lastInserted ? {
    ...reference,
    glyph: lastInserted.glyph.replace(/^rest-/, "") as SwipeState["glyph"],
    role: lastInserted.role,
    pitch: lastInserted.pitches[0] ?? reference.pitch,
    pinned: lastInserted.pitches.slice(1),
    dotted: lastInserted.dotted,
  } : reference);
  const isRest = display.role === "rest";
  const shownPitch = display.pitch;
  const currentGlyph = isRest ? `rest-${display.glyph}` : display.glyph;
  const rootBounds = { top: 52, bottom: height, width };
  const pitchY = clamp(24 + (4 - shownPitch) * 2.6, 8, 40);
  const pitchStaffSvgY = clamp(52 + (4 - shownPitch) * 5.6, 18, 86);

  const pointFromEvent = (event: PointerEvent | ReactPointerEvent<HTMLElement>) => {
    const bounds = frameRef.current?.getBoundingClientRect();
    return {
      x: event.clientX - (bounds?.left ?? 0),
      y: event.clientY - (bounds?.top ?? 0),
    };
  };

  const updateGesture = (next: SwipeState) => {
    stateRef.current = next;
    setGesture({ ...next, pinned: [...next.pinned] });
  };

  const beginGesture = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary || pointerRef.current !== null) return;
    event.preventDefault();
    const point = pointFromEvent(event);
    const next = startSwipeEntry(remembered.glyph, remembered.role, remembered.dotted, display.pitch, point, rootBounds);
    pointerRef.current = event.pointerId;
    lastPointerRef.current = point;
    edgeDirectionRef.current = 0;
    setCancelled(false);
    updateGesture(next);
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Global pointer listeners remain available. */ }
  };

  const cancelGesture = () => {
    pointerRef.current = null;
    stateRef.current = null;
    lastPointerRef.current = null;
    edgeDirectionRef.current = 0;
    setGesture(null);
    setCancelled(true);
  };

  const finishGesture = () => {
    const state = stateRef.current;
    if (!state) return;
    if (state.cancelHovered) {
      cancelGesture();
      return;
    }
    const rest = state.role === "rest";
    setInserted((items) => [...items, {
      id: Date.now(),
      glyph: rest ? `rest-${state.glyph}` : state.glyph,
      role: state.role,
      pitches: rest ? [] : [state.pitch, ...state.pinned.filter((pitch) => pitch !== state.pitch)],
      dotted: state.dotted,
    }]);
    pointerRef.current = null;
    stateRef.current = null;
    lastPointerRef.current = null;
    edgeDirectionRef.current = 0;
    setGesture(null);
  };

  useEffect(() => {
    if (!gesture) return;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerRef.current || !stateRef.current) return;
      const point = pointFromEvent(event);
      const previous = lastPointerRef.current;
      if (stateRef.current.stage === "pitch" && previous) {
        const dy = point.y - previous.y;
        if (point.y <= rootBounds.top + SWIPE.edgeZone && dy < 0) edgeDirectionRef.current = -1;
        else if (point.y >= rootBounds.bottom - SWIPE.edgeZone && dy > 0) edgeDirectionRef.current = 1;
        else if (point.y > rootBounds.top + SWIPE.edgeZone && point.y < rootBounds.bottom - SWIPE.edgeZone) edgeDirectionRef.current = 0;
      } else edgeDirectionRef.current = 0;
      lastPointerRef.current = point;
      updateGesture(moveSwipeEntry(stateRef.current, point));
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId === pointerRef.current) finishGesture();
    };
    const cancel = (event: PointerEvent) => {
      if (event.pointerId === pointerRef.current) cancelGesture();
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("blur", cancelGesture);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("blur", cancelGesture);
    };
  }, [gesture, rootBounds.bottom, rootBounds.top]);

  useEffect(() => {
    if (!gesture) return;
    const timer = window.setInterval(() => {
      const state = stateRef.current;
      const point = lastPointerRef.current;
      const direction = edgeDirectionRef.current;
      if (!state || !point || !direction || state.stage !== "pitch") return;
      // The extracted helper predates the production edge timer. Advance through
      // its pitch transition using a one-step virtual move, then restore the
      // actual pointer coordinate so the next physical move remains continuous.
      const moved = moveSwipeEntry(state, { x: point.x, y: state.last.y + direction * SWIPE.pitchStep });
      updateGesture({ ...moved, last: point });
    }, 180);
    return () => window.clearInterval(timer);
  }, [gesture]);

  const overlayLayout = swipePreviewLayout(width, rootBounds.top, height, {
    x: display.start.x,
    y: height - 86,
  });
  const summaryWidth = overlayLayout.summaryWidth;
  const summaryX = clamp(display.start.x - summaryWidth / 2, 8, width - summaryWidth - 8);
  const pointerX = display.last.x;
  const pointerY = display.last.y;
  const durationIndex = swipeDurations.indexOf(display.glyph);
  const durationChip = Math.min(48, display.durationStep - 4);
  const cancelPoint = getCancelPoint(display);

  return (
    <main ref={frameRef} className={`notebook-input refinement${landscape ? " refinement--landscape" : ""}`} aria-label="PulFors 노트 입력 미리보기">
      <header className="refine-header">
        <div className="refine-brand"><span className="brand-mark">P</span><span>PulFors</span></div>
        <div className="refine-score"><span className="score-kicker">악보</span><strong>노트 입력</strong><span className="score-index">01 <i>/</i> 01</span></div>
        <span className="refine-context"><i />한 번의 드래그로 입력</span>
      </header>

      <section className="refine-paper" aria-label="악보 용지">
        <div className="paper-heading"><span>악보</span><small>NOTEBOOK · 01</small></div>
        {[0, 1, 2].map((row) => (
          <div className={`score-staff${row === 0 ? " score-staff--active" : ""}`} key={row}>
            <div className="staff-lines"><i /><i /><i /><i /><i /></div>
            {row === 0 && <span className="bar-number">1</span>}
          </div>
        ))}
        <div className="authored-note"><NotebookGlyphPreview glyph="quarter" size={30} /></div>
        {inserted.map((note, index) => (
          <span className="score-added-note" key={note.id} style={{
            left: `${Math.min(87, 27 + index * 10)}%`,
            top: `${118 + (note.pitches.length ? clamp(4 - note.pitches[0], -5, 5) * 5 : 0)}px`,
          }}>
            <NotebookGlyphPreview glyph={note.glyph} size={30} role={note.role === "strong" || note.role === "ghost" ? note.role : "normal"} dotted={note.dotted} />
          </span>
        ))}
      </section>

      <section className="entry-anchor" aria-label="입력 중인 음표 미리보기">
        <div className="anchor-heading">
          <span>현재 입력</span>
          <span>{gesture ? ({ pitch: "음높이", role: "세기", duration: "음가" })[gesture.stage] : "음높이"}</span>
        </div>
        <div className="anchor-card">
          <div className="anchor-staff">
            <div className="mini-staff">
              <svg className="staff-notation" viewBox="0 0 176 104" aria-hidden="true">
                {[30, 41, 52, 63, 74].map((y) => <line key={y} x1="8" x2="168" y1={y} y2={y} />)}
                {!isRest && Math.abs(shownPitch - 4) > 2 && <line className="ledger-line" x1="65" x2="111" y1={shownPitch < 2 ? pitchStaffSvgY - 11 : pitchStaffSvgY + 11} y2={shownPitch < 2 ? pitchStaffSvgY - 11 : pitchStaffSvgY + 11} />}
              </svg>
              <span className="pitch-preview" style={{ top: `${pitchY - 28}px` }}>
                <NotebookGlyphPreview glyph={currentGlyph} size={48} role={isRest ? undefined : display.role === "strong" || display.role === "ghost" ? display.role : "normal"} dotted={display.dotted} />
              </span>
            </div>
            <span className="pitch-readout">{isRest ? "음높이 없음" : <>음높이 <b>{shownPitch >= 0 ? "+" : ""}{shownPitch}</b></>}{display.pinned.length > 0 && <i>화음 {display.pinned.length}</i>}</span>
          </div>
          <span className="anchor-divider" />
          <div className="anchor-detail">
            <span className="anchor-overline">{gesture ? ({ pitch: "음높이", role: "세기", duration: "음가" })[gesture.stage] : initialStage === "pitch" ? "음높이" : initialStage === "role" ? "세기" : "음가"} 미리보기</span>
            <strong>{isRest ? "쉼표" : durationName[display.glyph]}</strong>
            <span>{roleName[display.role]}{display.dotted ? " · 점음표" : ""}{display.stack && !isRest ? " · 쌓기" : ""}</span>
          </div>
          {cancelled && <span className="cancel-state" role="status">입력 취소</span>}
        </div>
      </section>

      {gesture && (
        <div className="gesture-overlay" data-stage={gesture.stage} aria-hidden="true">
          <div className={`gesture-summary${gesture.stage === "duration" ? " gesture-summary--duration" : ""}`} style={{ left: summaryX, top: gesture.stage === "pitch" ? Math.max(rootBounds.top + 6, overlayLayout.summaryY - 76) : rootBounds.top + 4, width: summaryWidth }}>
            {gesture.stage === "duration" && <span className="summary-glyph"><NotebookGlyphPreview glyph={currentGlyph} size={42} role={isRest ? undefined : gesture.role === "strong" || gesture.role === "ghost" ? gesture.role : "normal"} dotted={gesture.dotted} /></span>}
            <span className="summary-copy">
              <b>{isRest ? "" : `음높이 ${gesture.pitchBase - gesture.pitch >= 0 ? "+" : ""}${gesture.pitchBase - gesture.pitch} · `}{gesture.stage !== "pitch" ? `${swipeRoleLetter[gesture.role]} ${roleName[gesture.role]} · ` : ""}{durationValue[gesture.glyph]}{isRest ? " 쉼표" : " 음표"}{gesture.dotted ? " · 점" : ""}{gesture.stack ? " · 쌓기" : ""}</b>
              <small>{gesture.settling ? "표시된 항목으로 손을 옮겨 계속하세요" : gesture.stage === "pitch" ? "↕ 음높이 · 끝에 머물기 · ← 화음 · → 세기" : gesture.stage === "role" ? "←→ S · A · N · M · ↑ 음가" : isRest ? "↕ 음가 · ← 점 · 놓으면 입력" : "↕ 음가 · ← 점 · → 쌓기 · 놓으면 입력"}</small>
            </span>
          </div>
          {gesture.stage === "role" && swipeRoles.map((role, index) => (
            <div className={`gesture-chip${role === gesture.role ? " is-selected" : ""}`} key={role} style={{ left: gesture.origin.x + index * SWIPE.roleSlot - 18, top: gesture.origin.y - 18 }}>
              <b>{swipeRoleLetter[role]}</b><small>{role === "strong" ? "강" : role === "normal" ? "보통" : role === "ghost" ? "여리게" : "쉼표"}</small>
            </div>
          ))}
          {gesture.stage === "duration" && <>
            {swipeDurations.map((duration, index) => (
              <div className={`gesture-chip gesture-chip--duration${duration === gesture.glyph ? " is-selected" : ""}`} key={duration}
                style={{ width: durationChip, height: durationChip, left: gesture.origin.x - durationChip / 2, top: gesture.origin.y - (index - gesture.durationBase) * gesture.durationStep - durationChip / 2 }}>
                <NotebookGlyphPreview glyph={isRest ? `rest-${duration}` : duration} size={durationChip - 6} role={isRest ? undefined : gesture.role === "strong" || gesture.role === "ghost" ? gesture.role : "normal"} dotted={duration === gesture.glyph && gesture.dotted} />
              </div>
            ))}
            <div className={`gesture-zone${gesture.dotted ? " is-on" : ""}`} style={{ left: gesture.origin.x - SWIPE.dot - 44, top: gesture.origin.y - (durationIndex - gesture.durationBase) * gesture.durationStep - 13 }}>점{gesture.dotted ? " ✓" : ""}</div>
            {!isRest && <div className={`gesture-zone${gesture.stack ? " is-on" : ""}`} style={{ left: gesture.origin.x + SWIPE.stack, top: gesture.origin.y - (durationIndex - gesture.durationBase) * gesture.durationStep - 13 }}>쌓기</div>}
          </>}
          {gesture.stage !== "pitch" && <div className={`gesture-cancel${gesture.cancelHovered ? " is-on" : ""}`} style={{ left: cancelPoint.x - 58, top: cancelPoint.y - 11 }}>여기서 놓으면 취소</div>}
          <span className="gesture-finger" style={{ left: pointerX, top: pointerY }} />
        </div>
      )}

      <section className="input-drawer" aria-label="노트 입력 도구">
        <div className="drawer-row">
          <button className="drawer-note" type="button" onPointerDown={beginGesture} aria-label="음표를 누르고 끌어 한 번의 동작으로 입력">
            <span className="drawer-icon"><NotebookGlyphPreview glyph="quarter" size={39} /></span>
            <span className="drawer-label">음표</span>
          </button>
          <div className="drawer-category" aria-hidden="true"><b className="tuplet-mark">3</b><span>잇단음표</span></div>
          <div className="drawer-category" aria-hidden="true"><b className="marks-mark"><i /><i /><i /></b><span>기호</span></div>
          <div className="drawer-more" aria-hidden="true">•••</div>
        </div>
        <span className="drawer-footnote">길게 누른 채 움직이고, 놓으면 입력됩니다</span>
      </section>
    </main>
  );
}
