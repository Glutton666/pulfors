/**
 * 주요 모달 진입 흐름 회귀 테스트
 *
 * 검증 대상:
 *   1. MoreMenu → 하위 모달(ScheduledStart/FadeOut/DrumKit/TempoQuiz) 전환 시
 *      한 시점에 하나의 모달만 visible해지는지
 *   2. SignalGenerator → TuningGuide 전환 시 두 모달이 동시에 visible=true가
 *      되지 않으며, TuningGuide 종료 후 SignalGenerator가 재오픈되는지
 *
 * 모든 테스트는 lib/modal-routing.ts 의 실제 프로덕션 함수를 직접 임포트해
 * 검증한다. 이 모듈은 app/index.tsx 에서도 동일하게 임포트되므로, 여기서
 * 검증하는 행동이 실제 앱의 행동과 동일함을 보장한다.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import {
  type ActiveModal,
  deriveModalFlags,
  countVisibleModals,
  openExclusive,
  openTuningGuideFromSignalGen,
  closeTuningGuide,
  type SgTgState,
} from "../lib/modal-routing";

// ────────────────────────────────────────────────────────────────
// 1. 공통 불변 조건: 단일 activeModal → visible 모달은 최대 1개
// ────────────────────────────────────────────────────────────────

test("modal-routing: 어떤 activeModal 값이든 visible 모달은 최대 1개", () => {
  const allValues: ActiveModal[] = [
    "settings", "menu", "signalGen", "tuningGuide", "practiceBook", "workUp",
    "onboarding", "moreMenu", "drumKit", "scheduledStart", "fadeOut", "tempoQuiz",
    null,
  ];
  for (const modal of allValues) {
    const flags = deriveModalFlags(modal);
    const count = countVisibleModals(flags);
    assert.ok(
      count <= 1,
      `activeModal="${modal}" 일 때 visible 모달 수가 ${count}개 — 최대 1개여야 한다`,
    );
  }
});

test("modal-routing: activeModal=null 이면 visible 모달이 0개", () => {
  assert.equal(countVisibleModals(deriveModalFlags(null)), 0);
});

test("modal-routing: 각 activeModal 값은 정확히 해당 show* 플래그만 true로 만든다", () => {
  const cases: Array<[ActiveModal, keyof ReturnType<typeof deriveModalFlags>]> = [
    ["settings",       "showSettings"],
    ["menu",           "showMenu"],
    ["signalGen",      "showSignalGen"],
    ["tuningGuide",    "showTuningGuide"],
    ["practiceBook",   "showPracticeBook"],
    ["workUp",         "showWorkUp"],
    ["onboarding",     "showOnboarding"],
    ["moreMenu",       "showMoreMenu"],
    ["drumKit",        "showDrumKit"],
    ["scheduledStart", "showScheduledStart"],
    ["fadeOut",        "showFadeOut"],
    ["tempoQuiz",      "showTempoQuiz"],
  ];
  for (const [modal, expectedKey] of cases) {
    const flags = deriveModalFlags(modal);
    assert.equal(flags[expectedKey], true, `${modal} → ${expectedKey} 가 true 여야 한다`);
    assert.equal(countVisibleModals(flags), 1, `${modal} 일 때 visible 모달은 정확히 1개여야 한다`);
  }
});

// ────────────────────────────────────────────────────────────────
// 2. MoreMenu → 하위 모달 전환
// ────────────────────────────────────────────────────────────────

const MORE_MENU_ITEMS: Array<[ActiveModal, keyof ReturnType<typeof deriveModalFlags>]> = [
  ["scheduledStart", "showScheduledStart"],
  ["fadeOut",        "showFadeOut"],
  ["drumKit",        "showDrumKit"],
  ["tempoQuiz",      "showTempoQuiz"],
];

for (const [item, flagKey] of MORE_MENU_ITEMS) {
  test(`modal-routing: MoreMenu → ${item} — MoreMenu가 닫히고 하위 모달만 열린다`, () => {
    const before: ActiveModal = "moreMenu";

    // 전환 전: MoreMenu만 visible
    const beforeFlags = deriveModalFlags(before);
    assert.equal(beforeFlags.showMoreMenu, true);
    assert.equal(countVisibleModals(beforeFlags), 1);

    // openExclusive 전환 (app/index.tsx 와 동일한 함수)
    const after = openExclusive(before, item);
    const afterFlags = deriveModalFlags(after);

    // MoreMenu 닫힘
    assert.equal(afterFlags.showMoreMenu, false, "MoreMenu가 아직 열려 있으면 안 된다");
    // 하위 모달만 visible
    assert.equal(afterFlags[flagKey], true, `${item} 모달이 열려야 한다`);
    assert.equal(countVisibleModals(afterFlags), 1, "전환 후 visible 모달은 정확히 1개여야 한다");
  });
}

test("modal-routing: MoreMenu 전환 중 두 모달이 동시에 visible=true인 경우 없음", () => {
  for (const [item] of MORE_MENU_ITEMS) {
    const before: ActiveModal = "moreMenu";
    const after = openExclusive(before, item);

    // before 와 after 의 show* 플래그가 동시에 true인 항목이 없어야 한다
    const beforeFlags = deriveModalFlags(before);
    const afterFlags  = deriveModalFlags(after);
    const keys = Object.keys(beforeFlags) as Array<keyof typeof beforeFlags>;
    const simultaneouslyVisible = keys.filter((k) => beforeFlags[k] && afterFlags[k]);
    assert.deepEqual(
      simultaneouslyVisible,
      [],
      `${item} 전환 중 동시에 두 모달이 visible이면 안 된다`,
    );
  }
});

// ────────────────────────────────────────────────────────────────
// 3. SignalGenerator → TuningGuide 전환 및 재오픈
// ────────────────────────────────────────────────────────────────

test("modal-routing: SignalGen → TuningGuide 전환 시 SignalGen이 visible=false, TuningGuide가 visible=true", () => {
  const initial: SgTgState = { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  const after = openTuningGuideFromSignalGen(initial);

  const flags = deriveModalFlags(after.activeModal);
  assert.equal(flags.showTuningGuide, true, "TuningGuide가 열려야 한다");
  assert.equal(flags.showSignalGen, false, "SignalGen은 visible=false여야 한다");
  assert.equal(countVisibleModals(flags), 1, "TuningGuide만 visible이어야 한다");
});

test("modal-routing: openTuningGuideFromSignalGen 은 reopenSignalGen 플래그를 true로 설정한다", () => {
  const initial: SgTgState = { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  const after = openTuningGuideFromSignalGen(initial);

  assert.equal(after.reopenSignalGenAfterTuningGuide, true);
});

test("modal-routing: TuningGuide 열린 상태에서 SignalGen과 동시 visible=true인 경우 없음", () => {
  const initial: SgTgState = { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  const tgOpen = openTuningGuideFromSignalGen(initial);

  const beforeFlags = deriveModalFlags(initial.activeModal);
  const afterFlags  = deriveModalFlags(tgOpen.activeModal);
  const keys = Object.keys(beforeFlags) as Array<keyof typeof beforeFlags>;
  const simultaneouslyVisible = keys.filter((k) => beforeFlags[k] && afterFlags[k]);
  assert.deepEqual(simultaneouslyVisible, [], "SignalGen → TuningGuide 전환 중 두 모달이 동시에 visible이면 안 된다");
});

test("modal-routing: TuningGuide 종료(SignalGen 경로) 시 SignalGen 재오픈", () => {
  const initial: SgTgState = { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  const tgOpen  = openTuningGuideFromSignalGen(initial);
  const tgClose = closeTuningGuide(tgOpen);

  assert.equal(tgClose.activeModal, "signalGen", "TuningGuide 닫힌 후 SignalGen이 재오픈되어야 한다");
  assert.equal(tgClose.reopenSignalGenAfterTuningGuide, false, "재오픈 플래그는 클리어되어야 한다");
  const flags = deriveModalFlags(tgClose.activeModal);
  assert.equal(flags.showSignalGen, true);
  assert.equal(countVisibleModals(flags), 1);
});

test("modal-routing: TuningGuide 종료(독립 경로) 시 아무 모달도 열리지 않음", () => {
  const state: SgTgState = { activeModal: "tuningGuide", reopenSignalGenAfterTuningGuide: false };
  const after = closeTuningGuide(state);

  assert.equal(after.activeModal, null);
  assert.equal(countVisibleModals(deriveModalFlags(null)), 0);
});

test("modal-routing: SignalGen → TG → TG닫기 전체 흐름 — 중간 상태 포함 visible 수 항상 1 이하", () => {
  const steps: ActiveModal[] = [];

  // 1) SignalGen open
  steps.push("signalGen");
  // 2) TuningGuide open (SignalGen → TuningGuide)
  steps.push("tuningGuide");
  // 3) TuningGuide close → SignalGen reopen
  steps.push("signalGen");
  // 4) SignalGen close
  steps.push(null);

  for (const modal of steps) {
    const count = countVisibleModals(deriveModalFlags(modal));
    assert.ok(count <= 1, `activeModal="${modal}" 일 때 visible 수가 ${count} — 최대 1이어야 한다`);
  }
});

// ────────────────────────────────────────────────────────────────
// 4. 소스 구조 검사 — app/index.tsx 가 lib/modal-routing 을 사용하는지 확인
// ────────────────────────────────────────────────────────────────

const src = fs.readFileSync("app/index.tsx", "utf8");

test("modal-routing [src]: app/index.tsx 가 lib/modal-routing 에서 deriveModalFlags 를 임포트한다", () => {
  assert.ok(
    src.includes("deriveModalFlags") && src.includes("modal-routing"),
    "app/index.tsx 는 lib/modal-routing 에서 deriveModalFlags 를 임포트해야 한다",
  );
});

test("modal-routing [src]: TuningGuideModal이 SignalGeneratorModal 종료 이후(형제 위치)에 렌더링된다", () => {
  const sgOpenPos  = src.indexOf("<SignalGeneratorModal");
  const tgPos      = src.indexOf("<TuningGuideModal");
  assert.ok(sgOpenPos !== -1, "<SignalGeneratorModal 렌더링이 존재해야 한다");
  assert.ok(tgPos     !== -1, "<TuningGuideModal 렌더링이 존재해야 한다");

  // SignalGeneratorModal 태그가 자기 닫힘 형태인 경우 첫 번째 `/>` 를 종료 위치로 사용
  const sgClosePos = src.indexOf("/>", sgOpenPos);
  assert.ok(sgClosePos !== -1, "SignalGeneratorModal 자기 닫힘 `/>` 가 존재해야 한다");
  assert.ok(
    tgPos > sgClosePos,
    "TuningGuideModal은 SignalGeneratorModal 종료 이후(형제 위치)에 렌더링되어야 한다 — 중첩 금지",
  );
});
