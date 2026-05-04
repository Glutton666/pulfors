/**
 * 주요 모달 진입 흐름 회귀 테스트
 *
 * 검증 대상:
 *   1. MoreMenu → 하위 모달(ScheduledStart/FadeOut/DrumKit/TempoQuiz) 전환 시
 *      한 시점에 하나의 모달만 visible해지는지
 *   2. SignalGenerator → TuningGuide 전환 시 두 모달이 동시에 visible=true가
 *      되지 않으며, TuningGuide 종료 후 SignalGenerator가 재오픈되는지
 *
 * 테스트 전략: 두 레이어로 구성한다.
 *   A) 순수 상태 머신 — 앱 내부 로직을 동일한 규칙으로 모델링한 후 전환 결과를 검증
 *   B) 소스 코드 구조 검사 — app/index.tsx 에 실제 openExclusive 호출과
 *      TuningGuide 렌더링 패턴이 존재하는지 grep으로 확인
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";

// ────────────────────────────────────────────────────────────────
// A. 순수 상태 머신 모델
// app/index.tsx 의 activeModal 상태 머신과 완전히 동일한 규칙을 적용한다.
// ────────────────────────────────────────────────────────────────

type ActiveModal =
  | "settings"
  | "menu"
  | "signalGen"
  | "tuningGuide"
  | "practiceBook"
  | "workUp"
  | "onboarding"
  | "moreMenu"
  | "drumKit"
  | "scheduledStart"
  | "fadeOut"
  | "tempoQuiz"
  | null;

/** app/index.tsx 의 파생 Boolean 플래그를 동일한 방식으로 계산 */
function deriveFlags(activeModal: ActiveModal) {
  return {
    showSettings:      activeModal === "settings",
    showMenu:          activeModal === "menu",
    showSignalGen:     activeModal === "signalGen",
    showTuningGuide:   activeModal === "tuningGuide",
    showPracticeBook:  activeModal === "practiceBook",
    showWorkUp:        activeModal === "workUp",
    showOnboarding:    activeModal === "onboarding",
    showMoreMenu:      activeModal === "moreMenu",
    showDrumKit:       activeModal === "drumKit",
    showScheduledStart:activeModal === "scheduledStart",
    showFadeOut:       activeModal === "fadeOut",
    showTempoQuiz:     activeModal === "tempoQuiz",
  };
}

/** 현재 visible=true인 모달 수를 반환 */
function visibleCount(flags: ReturnType<typeof deriveFlags>): number {
  return Object.values(flags).filter(Boolean).length;
}

/** openExclusive: 이전 모달을 닫고 새 모달을 여는 단일 원자 전환 */
function openExclusive(current: ActiveModal, next: ActiveModal): ActiveModal {
  return next;
}

/** SignalGenerator → TuningGuide 전환에 쓰이는 상태 */
interface SgTgState {
  activeModal: ActiveModal;
  reopenSignalGenAfterTuningGuide: boolean;
}

function openTuningGuideFromSignalGen(state: SgTgState): SgTgState {
  return {
    activeModal: "tuningGuide",
    reopenSignalGenAfterTuningGuide: true,
  };
}

function closeTuningGuide(state: SgTgState): SgTgState {
  if (state.reopenSignalGenAfterTuningGuide) {
    return { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  }
  return { activeModal: null, reopenSignalGenAfterTuningGuide: false };
}

// ────────────────────────────────────────────────────────────────
// A-1. 공통 불변 조건: activeModal 이 단일 문자열이므로 최대 1개만 visible
// ────────────────────────────────────────────────────────────────

test("modal-routing: 어떤 activeModal 값이든 visible 모달은 최대 1개", () => {
  const allValues: ActiveModal[] = [
    "settings", "menu", "signalGen", "tuningGuide", "practiceBook", "workUp",
    "onboarding", "moreMenu", "drumKit", "scheduledStart", "fadeOut", "tempoQuiz",
    null,
  ];
  for (const modal of allValues) {
    const flags = deriveFlags(modal);
    const count = visibleCount(flags);
    assert.ok(
      count <= 1,
      `activeModal="${modal}" 일 때 visible 모달이 ${count}개 — 최대 1개여야 한다`,
    );
  }
});

test("modal-routing: activeModal=null 이면 어떤 모달도 visible 아님", () => {
  const flags = deriveFlags(null);
  assert.equal(visibleCount(flags), 0);
});

// ────────────────────────────────────────────────────────────────
// A-2. MoreMenu → 하위 모달 전환
// ────────────────────────────────────────────────────────────────

const moreMenuItems = ["scheduledStart", "fadeOut", "drumKit", "tempoQuiz"] as const;

for (const item of moreMenuItems) {
  test(`modal-routing: MoreMenu → ${item} — MoreMenu 닫힌 뒤 하위 모달만 열린다`, () => {
    const before: ActiveModal = "moreMenu";
    const after = openExclusive(before, item);

    const beforeFlags = deriveFlags(before);
    const afterFlags  = deriveFlags(after);

    // 전환 전: MoreMenu만 visible
    assert.equal(beforeFlags.showMoreMenu, true);
    assert.equal(visibleCount(beforeFlags), 1);

    // 전환 후: MoreMenu 닫힘, 하위 모달만 visible
    assert.equal(afterFlags.showMoreMenu, false, "MoreMenu가 아직 열려 있으면 안 된다");
    assert.equal(afterFlags[`show${item.charAt(0).toUpperCase()}${item.slice(1)}` as keyof typeof afterFlags], true);
    assert.equal(visibleCount(afterFlags), 1, "전환 후에도 visible 모달은 정확히 1개여야 한다");
  });
}

test("modal-routing: MoreMenu 전환 시 두 모달이 동시에 visible=true인 시점이 없다", () => {
  // openExclusive는 단일 setState 호출이므로 중간 상태가 없다.
  // 이를 전환 전/후 스냅샷으로 검증한다.
  for (const item of moreMenuItems) {
    const before: ActiveModal = "moreMenu";
    const after = openExclusive(before, item);

    const beforeFlags = deriveFlags(before);
    const afterFlags  = deriveFlags(after);

    // 중간 상태(동시에 두 모달 visible)는 발생하지 않아야 한다.
    const combined = Object.fromEntries(
      Object.entries(beforeFlags).map(([k, v]) => [k, v && (afterFlags as any)[k]]),
    );
    const simultaneouslyVisible = Object.values(combined).filter(Boolean).length;
    assert.equal(
      simultaneouslyVisible,
      0,
      `${item} 전환 중 동시에 두 모달이 visible이면 안 된다`,
    );
  }
});

// ────────────────────────────────────────────────────────────────
// A-3. SignalGenerator → TuningGuide 전환 및 재오픈
// ────────────────────────────────────────────────────────────────

test("modal-routing: SignalGen → TuningGuide 전환 시 SignalGen이 visible=false가 된다", () => {
  const initial: SgTgState = { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  const after = openTuningGuideFromSignalGen(initial);

  const afterFlags = deriveFlags(after.activeModal);
  assert.equal(afterFlags.showTuningGuide, true, "TuningGuide가 열려야 한다");
  assert.equal(afterFlags.showSignalGen, false, "SignalGen은 visible=false여야 한다");
  assert.equal(visibleCount(afterFlags), 1, "TuningGuide만 visible이어야 한다");
});

test("modal-routing: TuningGuide 열린 상태에서 SignalGen과 동시에 visible=true인 경우 없음", () => {
  const initial: SgTgState = { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  const tgOpen = openTuningGuideFromSignalGen(initial);

  const tgFlags = deriveFlags(tgOpen.activeModal);
  // TuningGuide visible, SignalGen NOT visible
  assert.equal(tgFlags.showTuningGuide, true);
  assert.equal(tgFlags.showSignalGen,   false);
  assert.equal(visibleCount(tgFlags), 1);
});

test("modal-routing: TuningGuide 종료(SignalGen 진입 경로) 시 SignalGen 재오픈", () => {
  // SignalGen → TuningGuide → TuningGuide 닫기 → SignalGen 재오픈
  const initial: SgTgState = { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  const tgOpen  = openTuningGuideFromSignalGen(initial);
  const tgClose = closeTuningGuide(tgOpen);

  assert.equal(tgClose.activeModal, "signalGen", "TuningGuide 닫힌 후 SignalGen이 재오픈되어야 한다");
  assert.equal(tgClose.reopenSignalGenAfterTuningGuide, false, "재오픈 플래그는 클리어되어야 한다");

  const finalFlags = deriveFlags(tgClose.activeModal);
  assert.equal(finalFlags.showSignalGen, true);
  assert.equal(visibleCount(finalFlags), 1);
});

test("modal-routing: TuningGuide 종료(독립 진입 경로) 시 아무 모달도 열리지 않음", () => {
  // reopenSignalGen 플래그 없이 TuningGuide를 닫는 경우
  const state: SgTgState = { activeModal: "tuningGuide", reopenSignalGenAfterTuningGuide: false };
  const after = closeTuningGuide(state);

  assert.equal(after.activeModal, null);
  assert.equal(visibleCount(deriveFlags(null)), 0);
});

test("modal-routing: SignalGen → TuningGuide 전환 시 reopenSignalGen 플래그가 설정된다", () => {
  const initial: SgTgState = { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  const after = openTuningGuideFromSignalGen(initial);

  assert.equal(after.reopenSignalGenAfterTuningGuide, true);
});

// ────────────────────────────────────────────────────────────────
// B. 소스 코드 구조 검사
// app/index.tsx 의 실제 구현이 위 상태 머신과 일치하는지 확인한다.
// ────────────────────────────────────────────────────────────────

const src = fs.readFileSync("app/index.tsx", "utf8");

test("modal-routing [src]: activeModal 단일 상태 변수가 사용된다", () => {
  assert.ok(
    src.includes("useState<ActiveModal>(null)"),
    "단일 activeModal 상태 변수 선언이 존재해야 한다",
  );
});

test("modal-routing [src]: openExclusive가 MoreMenu 하위 항목마다 호출된다", () => {
  for (const item of moreMenuItems) {
    const pattern = `openExclusive("${item}")`;
    assert.ok(
      src.includes(pattern),
      `MoreMenu → ${item}: '${pattern}' 호출이 app/index.tsx에 존재해야 한다`,
    );
  }
});

test("modal-routing [src]: MoreMenuModal의 onScheduledStart가 openExclusive를 직접 호출한다", () => {
  assert.ok(
    /onScheduledStart\s*=\s*\{\s*\(\)\s*=>\s*openExclusive\("scheduledStart"\)/.test(src),
    "onScheduledStart prop은 openExclusive(\"scheduledStart\") 를 직접 호출해야 한다",
  );
});

test("modal-routing [src]: MoreMenuModal의 onFadeOut이 openExclusive를 직접 호출한다", () => {
  assert.ok(
    /onFadeOut\s*=\s*\{\s*\(\)\s*=>\s*openExclusive\("fadeOut"\)/.test(src),
    "onFadeOut prop은 openExclusive(\"fadeOut\") 를 직접 호출해야 한다",
  );
});

test("modal-routing [src]: TuningGuideModal이 SignalGeneratorModal 외부에서 단독 렌더링된다", () => {
  // SignalGeneratorModal은 자기 닫힘(self-closing) JSX 태그이므로
  // 닫는 `/>` 패턴으로 요소 끝 위치를 찾는다.
  const sgOpenPos = src.indexOf("<SignalGeneratorModal");
  const tgPos     = src.indexOf("<TuningGuideModal");
  assert.ok(sgOpenPos !== -1, "SignalGeneratorModal 렌더링이 존재해야 한다");
  assert.ok(tgPos     !== -1, "TuningGuideModal 렌더링이 존재해야 한다");

  // SignalGeneratorModal 태그 오프닝 이후 첫 번째 `/>` 를 요소 종료 위치로 사용
  const sgClosePos = src.indexOf("/>", sgOpenPos);
  assert.ok(sgClosePos !== -1, "SignalGeneratorModal 태그의 자기 닫힘 `/>` 가 존재해야 한다");

  assert.ok(
    tgPos > sgClosePos,
    "TuningGuideModal은 SignalGeneratorModal 종료 이후(형제 위치)에 렌더링되어야 한다",
  );
});

test("modal-routing [src]: SignalGen → TuningGuide 전환 시 setActiveModal(\"tuningGuide\") 를 호출한다", () => {
  assert.ok(
    src.includes('setActiveModal("tuningGuide")'),
    "onOpenTuningGuide 핸들러에서 setActiveModal(\"tuningGuide\") 를 호출해야 한다",
  );
});

test("modal-routing [src]: reopenSignalGenAfterTuningGuideRef 플래그가 존재한다", () => {
  assert.ok(
    src.includes("reopenSignalGenAfterTuningGuideRef"),
    "reopenSignalGenAfterTuningGuideRef ref가 선언되어야 한다",
  );
});

test("modal-routing [src]: TuningGuide 종료 시 reopenSignalGenAfterTuningGuide 플래그를 확인해 SignalGen을 재오픈한다", () => {
  assert.ok(
    src.includes("reopenSignalGenAfterTuningGuideRef.current") &&
    src.includes('setActiveModal("signalGen")'),
    "TuningGuide onClose에서 재오픈 플래그를 확인하고 setActiveModal(\"signalGen\")을 호출해야 한다",
  );
});
