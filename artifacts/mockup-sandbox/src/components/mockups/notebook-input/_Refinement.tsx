import React, { useState } from "react";
import { NotebookGlyphPreview } from "./_glyphs";
import type { NotebookDuration } from "./_glyphs";
import type { SwipeRole, SwipeStage } from "./_swipe-source";

type Props = { initialStage: SwipeStage; landscape?: boolean };
const durations: NotebookDuration[] = ["whole", "half", "quarter", "eighth", "sixteenth", "thirty_second"];
const durationNames: Record<NotebookDuration, string> = {
  whole: "온음표", half: "2분음표", quarter: "4분음표", eighth: "8분음표",
  sixteenth: "16분음표", thirty_second: "32분음표",
};
const durationDenominators: Record<NotebookDuration, number> = {
  whole: 1, half: 2, quarter: 4, eighth: 8, sixteenth: 16, thirty_second: 32,
};
const roles: { id: SwipeRole; letter: string; label: string; descriptor: string }[] = [
  { id: "strong", letter: "S", label: "스트롱", descriptor: "강하게" },
  { id: "normal", letter: "A", label: "노멀", descriptor: "기본" },
  { id: "ghost", letter: "N", label: "고스트", descriptor: "여리게" },
  { id: "rest", letter: "M", label: "쉼표", descriptor: "소리 없음" },
];

export function NotebookRefinement({ initialStage, landscape = false }: Props) {
  const [stage, setStage] = useState<SwipeStage>(initialStage);
  const [pitch, setPitch] = useState(0);
  const [role, setRole] = useState<SwipeRole>("normal");
  const [duration, setDuration] = useState<NotebookDuration>("sixteenth");
  const [dotted, setDotted] = useState(false);
  const [stack, setStack] = useState(false);
  const [chordPinned, setChordPinned] = useState(false);
  const [inserted, setInserted] = useState(false);
  const isRest = role === "rest";
  const activeRole = roles.find((item) => item.id === role)!;
  const noteHeadRatio = isRest ? 0.5 : duration === "whole" ? 0.5 : role === "strong" ? 0.875 : 45 / 53;
  const staffScale = landscape ? 72 / 176 : 0.5;
  const staffInset = landscape ? (104 - 224 * staffScale) / 2 : 0;
  const headY = isRest ? 152 : 152 - pitch * 6;

  const changePitch = (amount: number) => {
    setPitch((value) => Math.max(-8, Math.min(8, value + amount)));
    setInserted(false);
  };
  const chooseRole = (next: SwipeRole) => {
    setRole(next);
    setInserted(false);
  };
  const chooseDuration = (next: NotebookDuration) => {
    setDuration(next);
    setInserted(false);
  };
  const cancel = () => {
    setDotted(false);
    setStack(false);
    setChordPinned(false);
    setInserted(false);
    setStage("pitch");
  };

  return (
    <main className={`notebook-input refinement${landscape ? " refinement--landscape" : ""}`} aria-label="PulFors 노트 입력 미리보기">
      <header className="refine-header">
        <div className="refine-brand"><span className="brand-mark">P</span><span>PulFors</span></div>
        <div className="refine-score"><span className="score-kicker">악보</span><strong>노트 입력</strong><span className="score-index">01 <i>/</i> 01</span></div>
        <div className="refine-context"><span className="context-dot" />입력 미리보기</div>
      </header>

      <section className="refine-paper" aria-label="악보 용지">
        <div className="paper-heading"><span>악보</span><small> </small></div>
        <div className="paper-meta"><span>악보 미리보기</span></div>
        {[0, 1, 2].map((row) => (
          <div className={`score-staff${row === 0 ? " score-staff--active" : ""}`} key={row}>
            <div className="staff-clef" aria-hidden="true" />
            <div className="staff-lines"><i /><i /><i /><i /><i /></div>
            {row === 0 && <div className="authored-note" aria-label="악보의 기존 음표"><NotebookGlyphPreview glyph="quarter" size={27} /></div>}
            <span className="bar-number">{row + 1}</span>
          </div>
        ))}
        <div className="paper-footnote">악보 영역 · 입력 미리보기와 분리됨</div>
      </section>

      <section className="entry-anchor" aria-label="현재 입력 미리보기">
        <div className="anchor-topline"><span className="anchor-label">현재 입력</span><span className="anchor-position">악보에 추가할 항목</span></div>
        <div className="anchor-card">
          <div className="anchor-staff" aria-label={`음높이 ${pitch >= 0 ? "+" : ""}${pitch}`}>
            <div className="mini-staff">
              <svg className="staff-notation" viewBox="0 0 176 224" aria-hidden="true">
                {[128, 140, 152, 164, 176].map((y) => <line key={y} x1="8" x2="168" y1={y} y2={y} />)}
                {Array.from({ length: 12 }, (_, index) => {
                  const ledger = pitch > 0 ? 128 - (index + 1) * 12 : 176 + (index + 1) * 12;
                  return !isRest && ((pitch > 0 && headY <= ledger) || (pitch < 0 && headY >= ledger))
                    ? <line className="ledger-line" key={`ledger-${index}`} x1="68" x2="108" y1={ledger} y2={ledger} /> : null;
                })}
              </svg>
              <span className="pitch-note" style={{ left: `${(landscape ? 36 : 44) - (isRest ? 28 : 56 * 20 / 53)}px`, top: `${headY * staffScale + staffInset - (isRest ? 28 : noteHeadRatio * 56)}px` }}>
                <NotebookGlyphPreview glyph={isRest ? `rest-${duration}` : duration} size={56} role={isRest ? undefined : role === "strong" || role === "ghost" ? role : "normal"} dotted={dotted} />
              </span>
            </div>
            <span className="pitch-readout">{isRest ? "음높이 없음" : <>음높이 <b>{pitch >= 0 ? "+" : ""}{pitch}</b></>}{chordPinned && <i>화음</i>}</span>
          </div>
          <div className="anchor-divider" />
          <div className="anchor-detail">
            <div className="anchor-tags"><span className="stage-tag">{stage === "pitch" ? "음높이" : stage === "role" ? "세기" : "음가"}</span><span className="selected-name">{activeRole.label}</span></div>
            <strong>{isRest ? `쉼표 · 1/${durationDenominators[duration]}` : durationNames[duration]}</strong>
            <span className="anchor-sub">{isRest ? "음높이 없이 음가 선택" : `${activeRole.descriptor} · ${dotted ? "점음표" : "기본"}`}{stack && !isRest ? " · 쌓기" : ""}</span>
          </div>
        {inserted && <span className="insert-state" role="status">입력 동작 미리보기</span>}
        </div>
      </section>

      <section className="input-drawer" aria-label="노트 입력 조작">
        <div className="drawer-head">
          <div><span className="drawer-eyebrow">노트 입력</span><strong>{stage === "pitch" ? "음높이" : stage === "role" ? "세기 선택" : "음가 선택"}</strong></div>
          <div className="stage-steps" aria-label="입력 단계">
            {(["pitch", "role", "duration"] as const).map((item, index) => (
              <button type="button" key={item} className={stage === item ? "is-current" : ""}
                aria-pressed={stage === item} onClick={() => setStage(item)}>{["음높이", "세기", "음가"][index]}</button>
            ))}
          </div>
        </div>

        {stage === "pitch" && <div className="stage-content pitch-controls">
          <div className="pitch-copy"><span>음높이 단계</span><strong>음높이 조절</strong><small>화음 고정 · 세기 단계</small></div>
          <div className="pitch-stepper">
            <button type="button" aria-label="음높이 낮추기" onClick={() => changePitch(-1)}>−</button>
            <span>{pitch >= 0 ? "+" : ""}{pitch}<small>오선 음높이</small></span>
            <button type="button" aria-label="음높이 높이기" onClick={() => changePitch(1)}>+</button>
          </div>
          <button type="button" className={`compact-modifier${chordPinned ? " is-on" : ""}`} onClick={() => setChordPinned((value) => !value)} aria-pressed={chordPinned}><span className="chord-symbol">화</span><span>화음</span><small>{chordPinned ? "고정됨" : "고정 선택"}</small></button>
          <button type="button" className="continue-button" onClick={() => setStage("role")}>세기 선택 <span>→</span></button>
        </div>}

        {stage === "role" && <div className="stage-content role-controls">
          <div className="role-grid">
            {roles.map((item) => <button type="button" className={`role-choice${role === item.id ? " is-selected" : ""}${item.id === "rest" ? " role-choice--rest" : ""}`}
              key={item.id} onClick={() => chooseRole(item.id)} aria-pressed={role === item.id}>
              <span className="role-letter">{item.letter}</span><span className="role-text"><strong>{item.label}</strong><small>{item.descriptor}</small></span>
              {role === item.id && <span className="choice-check">선택</span>}
            </button>)}
          </div>
          <div className="role-footer"><button type="button" className="back-button" onClick={() => setStage("pitch")}>음높이로</button><span>세기 선택 후 음가 단계</span><button type="button" className="continue-button" onClick={() => setStage("duration")}>음가 선택 <span>→</span></button></div>
        </div>}

        {stage === "duration" && <div className="stage-content duration-controls">
          <div className="duration-list" role="group" aria-label="음가 선택">
            {durations.map((item) => <button type="button" key={item} className={`duration-choice${duration === item ? " is-selected" : ""}`}
              onClick={() => chooseDuration(item)} aria-pressed={duration === item}>
              <span className="duration-glyph"><NotebookGlyphPreview glyph={isRest ? `rest-${item}` : item} size={landscape ? 40 : 46} role={isRest ? undefined : role === "strong" || role === "ghost" ? role : "normal"} dotted={duration === item && dotted} /></span>
              <span className="duration-caption"><strong>{isRest ? "쉼표" : item === "whole" ? "온음표" : `${durationDenominators[item]}분`}</strong><small>1/{durationDenominators[item]}</small></span>
              {duration === item && <span className="duration-tick">●</span>}
            </button>)}
          </div>
          <div className="duration-actions">
            <button type="button" className={`action-chip${dotted ? " is-on" : ""}`} onClick={() => setDotted((value) => !value)} aria-pressed={dotted}><span className="action-dot">·</span><span>{dotted ? "점음표 적용" : "점음표"}</span></button>
            {!isRest && <button type="button" className={`action-chip${stack ? " is-on" : ""}`} onClick={() => setStack((value) => !value)} aria-pressed={stack}><span className="stack-mark"><i /><i /></span><span>{stack ? "쌓기 적용" : "쌓기"}</span></button>}
            <button type="button" className="cancel-chip" onClick={cancel}>취소</button>
            <button type="button" className="insert-button" onClick={() => setInserted(true)}>놓아 입력 <span>↵</span></button>
          </div>
        </div>}
      </section>
      <footer className="refine-toolbar" aria-label="보조 도구">
        <button type="button" className="tool-main" onClick={() => { setStage("pitch"); setInserted(false); }}><span className="tool-icon"><NotebookGlyphPreview glyph="quarter" size={29} /></span><span><strong>노트</strong><small>입력 도구</small></span><i>활성</i></button>
        <button type="button" className="tool-secondary" disabled><span className="tool-symbol">3</span><span>잇단음표</span></button>
        <button type="button" className="tool-secondary" disabled><span className="tool-symbol">+</span><span>기호</span></button>
        <button type="button" className="tool-more" aria-label="보조 도구 더 보기" disabled>•••</button>
      </footer>
    </main>
  );
}
