import React, { useMemo, useState } from "react";
import { NotebookGlyphPreview } from "./_glyphs";
import "./pitchgrid.css";

type Duration = "whole" | "half" | "quarter" | "eighth" | "sixteenth" | "thirty_second";
type Entry = { id: number; pitch: number; duration: Duration; rest: boolean; dotted: boolean; dynamic: "p" | "mf" | "f" };

const durations: { id: Duration; label: string }[] = [
  { id: "whole", label: "온음표" }, { id: "half", label: "2분" }, { id: "quarter", label: "4분" },
  { id: "eighth", label: "8분" }, { id: "sixteenth", label: "16분" }, { id: "thirty_second", label: "32분" },
];
const pitchNames = ["도", "레", "미", "파", "솔", "라", "시"];
const pitchLabel = (pitch: number) => `${pitchNames[((pitch % 7) + 7) % 7]}${Math.floor(pitch / 7) + 4}`;

export function PitchGrid() {
  const [pitch, setPitch] = useState(4);
  const [duration, setDuration] = useState<Duration>("quarter");
  const [rest, setRest] = useState(false);
  const [dotted, setDotted] = useState(false);
  const [dynamic, setDynamic] = useState<"p" | "mf" | "f">("mf");
  const [entries, setEntries] = useState<Entry[]>([
    { id: 1, pitch: 2, duration: "quarter", rest: false, dotted: false, dynamic: "mf" },
    { id: 2, pitch: 4, duration: "eighth", rest: false, dotted: false, dynamic: "mf" },
    { id: 3, pitch: 5, duration: "eighth", rest: false, dotted: false, dynamic: "mf" },
  ]);
  const nextId = useMemo(() => Math.max(0, ...entries.map((entry) => entry.id)) + 1, [entries]);

  const addEntry = () => {
    setEntries((current) => [...current, { id: nextId, pitch, duration, rest, dotted, dynamic }]);
    setRest(false);
  };
  const removeEntry = (id: number) => setEntries((current) => current.filter((entry) => entry.id !== id));
  const undo = () => setEntries((current) => current.slice(0, -1));
  const changeOctave = (step: number) => setPitch((value) => Math.max(-7, Math.min(20, value + step * 7)));

  return (
    <main className="pitch-grid">
      <header className="pg-topbar">
        <button className="pg-back" type="button" aria-label="뒤로">←</button>
        <div className="pg-heading"><span className="pg-eyebrow">연습장 · 새 악보</span><h1>Untitled score</h1></div>
        <button className="pg-save" type="button" onClick={() => window.alert("악보가 연습장에 저장되었습니다.")}>저장</button>
      </header>

      <div className="pg-meta">
        <span className="pg-status"><i /> 자동 저장됨</span>
        <span>3 / 16 마디</span>
        <button type="button" onClick={undo} disabled={!entries.length}>실행 취소</button>
      </div>

      <section className="pg-paper" aria-label="악보 미리보기">
        <div className="pg-paper-head"><span>PIANO STUDY</span><span>♩ = 84&nbsp;&nbsp; 4/4</span></div>
        <div className="pg-scoreline">
          <div className="pg-clef" aria-hidden="true">𝄞</div>
          <div className="pg-staff" role="group" aria-label="음높이 선택">
            {[...Array(11)].map((_, index) => {
              const value = 10 - index;
              return <button
                key={value}
                type="button"
                className={`pg-pitch-target ${pitch === value ? "is-current" : ""}`}
                style={{ top: `${index * 9.2}%` }}
                aria-label={`${pitchLabel(value)} 음높이 선택`}
                aria-pressed={pitch === value}
                onClick={() => { setPitch(value); setRest(false); }}
              >
                <span>{pitchLabel(value)}</span>
              </button>;
            })}
            <div className="pg-note-run">
              {entries.map((entry) => (
                <button key={entry.id} type="button" className="pg-score-note" style={{ top: `${Math.max(0, Math.min(100, (10 - entry.pitch) * 9.2))}%` }} onClick={() => removeEntry(entry.id)} aria-label={`${pitchLabel(entry.pitch)} 삭제`}>
                  <NotebookGlyphPreview glyph={entry.rest ? `rest-${entry.duration}` : entry.duration} size={29} role={entry.rest ? undefined : entry.dynamic === "f" ? "strong" : entry.dynamic === "p" ? "ghost" : "normal"} dotted={entry.dotted} />
                </button>
              ))}
              <span className="pg-cursor" style={{ left: `${Math.min(entries.length * 14 + 8, 87)}%`, top: `${Math.max(0, Math.min(100, (10 - pitch) * 9.2))}%` }}>
                <NotebookGlyphPreview glyph={rest ? `rest-${duration}` : duration} size={29} role={rest ? undefined : dynamic === "f" ? "strong" : dynamic === "p" ? "ghost" : "normal"} dotted={dotted} />
              </span>
            </div>
          </div>
        </div>
        <div className="pg-paper-foot"><span>탭해서 음높이를 고르세요</span><span>{entries.length} notes</span></div>
      </section>

      <section className="pg-composer" aria-label="음표 만들기">
        <div className="pg-composer-head">
          <div><span className="pg-step">01 — 음높이</span><h2>어디에 놓을까요?</h2></div>
          <div className="pg-octave">
            <button type="button" onClick={() => changeOctave(-1)} aria-label="한 옥타브 낮게">−</button>
            <span>{pitchLabel(pitch)}</span>
            <button type="button" onClick={() => changeOctave(1)} aria-label="한 옥타브 높게">＋</button>
          </div>
        </div>

        <div className="pg-duration-label"><span className="pg-step">02 — 길이</span><span>음가를 선택하세요</span></div>
        <div className="pg-duration-grid">
          {durations.map((item) => (
            <button key={item.id} type="button" className={duration === item.id ? "selected" : ""} onClick={() => setDuration(item.id)} aria-pressed={duration === item.id}>
              <NotebookGlyphPreview glyph={rest ? `rest-${item.id}` : item.id} size={24} role={dynamic === "f" ? "strong" : dynamic === "p" ? "ghost" : "normal"} dotted={dotted && duration === item.id} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="pg-options">
          <div className="pg-option-group">
            <span className="pg-step">표현</span>
            <div className="pg-segmented">
              {(["p", "mf", "f"] as const).map((value) => <button key={value} type="button" onClick={() => setDynamic(value)} className={dynamic === value ? "active" : ""} aria-pressed={dynamic === value}>{value}</button>)}
            </div>
          </div>
          <button className={`pg-dot-toggle ${dotted ? "active" : ""}`} type="button" onClick={() => setDotted((value) => !value)} aria-pressed={dotted}>
            <i /> 점음표
          </button>
          <button className={`pg-rest-toggle ${rest ? "active" : ""}`} type="button" onClick={() => setRest((value) => !value)} aria-pressed={rest}>
            쉼표
          </button>
        </div>

        <button className="pg-add" type="button" onClick={addEntry}>
          <span>＋</span>{rest ? "쉼표 추가" : `${pitchLabel(pitch)} 추가`}
          <kbd>↵</kbd>
        </button>
      </section>
      <footer className="pg-footer"><span>NOTEBOOK</span><span>악보 입력 · 직접 선택 모드</span></footer>
    </main>
  );
}
