/**
 * 단일 활성 모달 상태 머신 — 순수 로직
 *
 * app/index.tsx 에서 인라인으로 선언되어 있던 ActiveModal 타입과 파생 플래그
 * 계산 로직을 순수 모듈로 분리한다. 컴포넌트 바깥에서 임포트하면 Node.js
 * 테스트 환경에서도 그대로 검증할 수 있다.
 */

export type ActiveModal =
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

/** activeModal 단일 값에서 각 모달의 visible 여부를 파생한다. */
export function deriveModalFlags(activeModal: ActiveModal) {
  return {
    showSettings:       activeModal === "settings",
    showMenu:           activeModal === "menu",
    showSignalGen:      activeModal === "signalGen",
    showTuningGuide:    activeModal === "tuningGuide",
    showPracticeBook:   activeModal === "practiceBook",
    showWorkUp:         activeModal === "workUp",
    showOnboarding:     activeModal === "onboarding",
    showMoreMenu:       activeModal === "moreMenu",
    showDrumKit:        activeModal === "drumKit",
    showScheduledStart: activeModal === "scheduledStart",
    showFadeOut:        activeModal === "fadeOut",
    showTempoQuiz:      activeModal === "tempoQuiz",
  };
}

/** 현재 visible=true 인 모달 수를 반환한다. */
export function countVisibleModals(
  flags: ReturnType<typeof deriveModalFlags>,
): number {
  return Object.values(flags).filter(Boolean).length;
}

/**
 * openExclusive: 이전 모달을 닫고 새 모달을 여는 단일 원자 전환.
 * React hook 없이 순수하게 다음 activeModal 값을 계산한다.
 */
export function openExclusive(_current: ActiveModal, next: ActiveModal): ActiveModal {
  return next;
}

// ──────────────────────────────────────────────────────────────────
// SignalGenerator → TuningGuide 전환 관련 순수 로직
// ──────────────────────────────────────────────────────────────────

/** SignalGenerator → TuningGuide 전환 상태 */
export interface SgTgState {
  activeModal: ActiveModal;
  /** TuningGuide 종료 후 SignalGenerator 를 자동 재오픈할지 여부 */
  reopenSignalGenAfterTuningGuide: boolean;
}

/**
 * SignalGenerator 내부에서 TuningGuide 버튼을 눌렀을 때의 상태 전환.
 * - activeModal: "tuningGuide" 로 교체 (SignalGen은 visible=false)
 * - reopenSignalGenAfterTuningGuide: true (종료 시 자동 재오픈)
 */
export function openTuningGuideFromSignalGen(state: SgTgState): SgTgState {
  return {
    activeModal: "tuningGuide",
    reopenSignalGenAfterTuningGuide: true,
  };
}

/**
 * TuningGuide 닫기.
 * - SignalGen 경로로 진입했으면 SignalGen 을 재오픈한다.
 * - 그 외 경로면 아무 모달도 열지 않는다.
 */
export function closeTuningGuide(state: SgTgState): SgTgState {
  if (state.reopenSignalGenAfterTuningGuide) {
    return { activeModal: "signalGen", reopenSignalGenAfterTuningGuide: false };
  }
  return { activeModal: null, reopenSignalGenAfterTuningGuide: false };
}
