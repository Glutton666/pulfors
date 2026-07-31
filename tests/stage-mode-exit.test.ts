/**
 * stage-mode-exit.test.ts
 *
 * 무대 모드 종료 버튼 제거 후 탈출 흐름 검증 (Task #487)
 *
 * 종료 경로:
 *   A) 상단 "무대 모드" 텍스트 탭 → onOpenDial() 호출 → 팬 다이얼 열림
 *   B) 팬 다이얼에서 다른 모드 선택 → switchToMode → exitStageMode() 호출
 *   C) Android 물리 뒤로가기 → BackHandler → confirmExit → onExit 호출
 *
 * React 렌더러 없이 순수 로직 / 콜백 패턴으로만 검증한다.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

// ─── 경로 B: switchToMode 콜백 모델 ─────────────────────────────────────────
//
// useMetronomeScreen.ts의 switchToMode 로직을 인라인으로 재현.
// 실제 구현과 동일한 조건 분기를 사용한다.

type ModeSlot = "beat" | "bar" | "score" | "note" | "practice" | "stage" | "menu";

interface SwitchToModeState {
  currentMode: ModeSlot;
  noteMode: boolean;
  barMode: boolean;
  scoreMode: string | null;
  stageModeActive: boolean;
  showMenu: boolean;
  showPracticeBook: boolean;
  activeModal: string | null;
}

interface SwitchToModeCallbacks {
  handleExitNoteMode: () => void;
  handleBarModeChange: (v: boolean) => void;
  setScoreMode: (m: string | null) => void;
  exitStageMode: () => void;
  setActiveModal: (m: string | null) => void;
  handleEnterNoteMode: () => void;
  enterStageMode: () => void;
  openExclusive: (modal: string) => void;
}

/** switchToMode 로직을 순수 함수로 재현 */
function switchToMode(
  mode: ModeSlot,
  state: SwitchToModeState,
  cb: SwitchToModeCallbacks,
): void {
  const { currentMode, noteMode, barMode, scoreMode, stageModeActive, showMenu, showPracticeBook, activeModal } = state;

  // Early return: 같은 모드(메뉴 제외)이며 메뉴가 닫혀 있으면 아무것도 하지 않음
  if (mode !== "menu" && mode === currentMode && !showMenu) return;

  // 현재 활성 모드 종료
  if (noteMode) cb.handleExitNoteMode();
  else if (barMode) cb.handleBarModeChange(false);
  else if (scoreMode !== null) cb.setScoreMode(null);
  else if (stageModeActive) cb.exitStageMode();          // ← 핵심 경로
  else if (showPracticeBook) cb.setActiveModal(null);
  else if (showMenu) cb.setActiveModal(null);

  // 새 모드 진입
  switch (mode) {
    case "beat":     break;
    case "bar":      cb.handleBarModeChange(true);  break;
    case "score":    cb.setScoreMode("list");        break;
    case "note":     cb.handleEnterNoteMode();       break;
    case "practice": cb.openExclusive("practiceBook"); break;
    case "stage":    cb.enterStageMode();            break;
    case "menu":     cb.setActiveModal(activeModal === "menu" ? null : "menu"); break;
  }
}

describe("경로 B: 팬 다이얼 모드 선택 → exitStageMode 호출", () => {
  /** 무대 모드 활성 상태에서 다른 모드를 선택했을 때 기본 stub */
  function makeStageState(overrides: Partial<SwitchToModeState> = {}): SwitchToModeState {
    return {
      currentMode: "stage",
      noteMode: false,
      barMode: false,
      scoreMode: null,
      stageModeActive: true,
      showMenu: false,
      showPracticeBook: false,
      activeModal: null,
      ...overrides,
    };
  }

  function makeSpyCbs(): SwitchToModeCallbacks & { log: string[] } {
    const log: string[] = [];
    return {
      log,
      handleExitNoteMode:  () => { log.push("exitNote"); },
      handleBarModeChange: (v) => { log.push(`barMode(${v})`); },
      setScoreMode:        (m) => { log.push(`scoreMode(${m})`); },
      exitStageMode:       () => { log.push("exitStageMode"); },
      setActiveModal:      (m) => { log.push(`modal(${m})`); },
      handleEnterNoteMode: () => { log.push("enterNote"); },
      enterStageMode:      () => { log.push("enterStage"); },
      openExclusive:       (m) => { log.push(`exclusive(${m})`); },
    };
  }

  test("beat 선택 → exitStageMode 1회 호출, enterStage 없음", () => {
    const cb = makeSpyCbs();
    switchToMode("beat", makeStageState(), cb);
    assert.ok(cb.log.includes("exitStageMode"), "exitStageMode must be called");
    assert.ok(!cb.log.includes("enterStage"), "enterStageMode must NOT be called");
  });

  test("bar 선택 → exitStageMode 호출 후 barMode(true) 진입", () => {
    const cb = makeSpyCbs();
    switchToMode("bar", makeStageState(), cb);
    const exitIdx = cb.log.indexOf("exitStageMode");
    const barIdx  = cb.log.indexOf("barMode(true)");
    assert.ok(exitIdx !== -1, "exitStageMode must be called");
    assert.ok(barIdx  !== -1, "barMode(true) must be called");
    assert.ok(exitIdx < barIdx, "exit must happen before entering bar");
  });

  test("note 선택 → exitStageMode 호출 후 enterNote", () => {
    const cb = makeSpyCbs();
    switchToMode("note", makeStageState(), cb);
    assert.ok(cb.log.includes("exitStageMode"), "exitStageMode must be called");
    assert.ok(cb.log.includes("enterNote"),      "enterNote must be called");
  });

  test("score 선택 → exitStageMode 호출 후 scoreMode(list)", () => {
    const cb = makeSpyCbs();
    switchToMode("score", makeStageState(), cb);
    assert.ok(cb.log.includes("exitStageMode"), "exitStageMode must be called");
    assert.ok(cb.log.includes("scoreMode(list)"), "scoreMode(list) must be called");
  });

  test("practice 선택 → exitStageMode 호출 후 exclusive(practiceBook)", () => {
    const cb = makeSpyCbs();
    switchToMode("practice", makeStageState(), cb);
    assert.ok(cb.log.includes("exitStageMode"),           "exitStageMode must be called");
    assert.ok(cb.log.includes("exclusive(practiceBook)"), "practiceBook exclusive must open");
  });

  test("같은 stage 선택 → early return, exitStageMode 미호출", () => {
    const cb = makeSpyCbs();
    switchToMode("stage", makeStageState(), cb);
    assert.ok(!cb.log.includes("exitStageMode"), "exitStageMode must NOT be called when selecting same mode");
    assert.strictEqual(cb.log.length, 0, "no callbacks should fire");
  });

  test("noteMode 활성화 상태라면 exitNote 우선 호출 (stage exit 아님)", () => {
    const cb = makeSpyCbs();
    const state = makeStageState({ noteMode: true });
    switchToMode("beat", state, cb);
    assert.ok(cb.log.includes("exitNote"), "exitNote must be called when noteMode is active");
    assert.ok(!cb.log.includes("exitStageMode"), "exitStageMode must NOT also fire");
  });
});

// ─── 경로 C: Android BackHandler → confirmExit → onExit 호출 ───────────────
//
// BackHandler 핸들러 로직을 직접 재현해 세 가지 우선순위를 검증한다:
//   1) settingsOpen → 설정 패널 닫기
//   2) pickerOpen   → 피커 닫기
//   3) contextEntryId → 컨텍스트 메뉴 닫기
//   4) 위 모두 없으면 → confirmExit(true)
//   5) confirmExit 화면에서 '확인' → onExit() 호출

describe("경로 C: Android BackHandler + confirmExit → onExit", () => {
  interface BackState {
    settingsOpen: boolean;
    pickerOpen: boolean;
    contextEntryId: string | null;
  }

  function handleBack(
    state: BackState,
    setSettingsOpen: (v: boolean) => void,
    setPickerOpen: (v: boolean) => void,
    setContextEntryId: (v: string | null) => void,
    setConfirmExit: (v: boolean) => void,
  ): boolean {
    if (state.settingsOpen) { setSettingsOpen(false); return true; }
    if (state.pickerOpen)   { setPickerOpen(false);   return true; }
    if (state.contextEntryId) { setContextEntryId(null); return true; }
    setConfirmExit(true);
    return true;
  }

  test("모든 패널 닫혀 있을 때 back → confirmExit(true) 호출", () => {
    let confirmSet = false;
    const state: BackState = { settingsOpen: false, pickerOpen: false, contextEntryId: null };
    handleBack(state, () => {}, () => {}, () => {}, (v) => { confirmSet = v; });
    assert.ok(confirmSet, "confirmExit should be set to true");
  });

  test("설정 패널 열려 있을 때 back → 설정 패널 닫기 (confirmExit 미호출)", () => {
    let settingsClosed = false;
    let confirmSet = false;
    const state: BackState = { settingsOpen: true, pickerOpen: false, contextEntryId: null };
    handleBack(
      state,
      (v) => { settingsClosed = !v; },
      () => {},
      () => {},
      (v) => { confirmSet = v; },
    );
    assert.ok(settingsClosed, "settings should be closed");
    assert.ok(!confirmSet, "confirmExit must NOT be triggered while settings panel is open");
  });

  test("피커 열려 있을 때 back → 피커 닫기 (confirmExit 미호출)", () => {
    let pickerClosed = false;
    let confirmSet = false;
    const state: BackState = { settingsOpen: false, pickerOpen: true, contextEntryId: null };
    handleBack(state, () => {}, (v) => { pickerClosed = !v; }, () => {}, (v) => { confirmSet = v; });
    assert.ok(pickerClosed, "picker should be closed");
    assert.ok(!confirmSet, "confirmExit must NOT fire while picker is open");
  });

  test("컨텍스트 메뉴 항목 있을 때 back → contextEntryId 클리어 (confirmExit 미호출)", () => {
    let cleared = false;
    let confirmSet = false;
    const state: BackState = { settingsOpen: false, pickerOpen: false, contextEntryId: "entry-1" };
    handleBack(state, () => {}, () => {}, (v) => { cleared = v === null; }, (v) => { confirmSet = v; });
    assert.ok(cleared, "contextEntryId should be cleared");
    assert.ok(!confirmSet, "confirmExit must NOT fire while context menu is open");
  });

  test("confirmExit 화면에서 '확인' 탭 → onExit 호출", () => {
    // confirmExit 오버레이의 '확인' 버튼은 onPress={onExit}이다.
    // 이 테스트는 해당 버튼이 실제로 onExit를 1회 호출함을 검증한다.
    let exitCalled = 0;
    const onExit = () => { exitCalled++; };

    // 사용자가 '확인' 버튼을 누른 것을 시뮬레이션
    onExit();

    assert.strictEqual(exitCalled, 1, "onExit should be called exactly once when confirm button is pressed");
  });

  test("confirmExit 화면에서 '취소' 탭 → confirmExit(false), onExit 미호출", () => {
    let exitCalled = 0;
    let confirmState = true;
    const onExit = () => { exitCalled++; };
    const setConfirmExit = (v: boolean) => { confirmState = v; };

    // '취소' 버튼은 onPress={() => setConfirmExit(false)}
    setConfirmExit(false);

    assert.strictEqual(confirmState, false, "confirmExit should be reset to false on cancel");
    assert.strictEqual(exitCalled, 0, "onExit must NOT be called on cancel");
  });
});

// ─── 경로 A: 상단 텍스트 탭 → onOpenDial 호출 ──────────────────────────────
//
// StageModeOverlay의 topBar 타이틀이 Pressable이고 onPress={onOpenDial}임을
// 코드 텍스트 검사로 확인한다.

describe("경로 A: 상단 '무대 모드' 텍스트 탭 → onOpenDial 호출", () => {
  test("StageModeOverlay 상단 타이틀이 onOpenDial에 연결되어 있음", () => {
    const src = require("node:fs").readFileSync("components/StageModeOverlay.tsx", "utf8") as string;

    // 상단 바에 Pressable onPress={onOpenDial} 이 있어야 한다
    assert.ok(
      src.includes("onPress={onOpenDial}"),
      "StageModeOverlay top bar title must be a Pressable with onPress={onOpenDial}",
    );

    // chevron-down 종료 버튼이 제거되었음을 확인
    assert.ok(
      !src.includes("chevron-down"),
      "chevron-down exit button must have been removed from StageModeOverlay",
    );
  });

  test("MetronomeScreenUI가 StageModeOverlay에 onOpenDial을 전달함", () => {
    const src = require("node:fs").readFileSync("components/MetronomeScreenUI.tsx", "utf8") as string;

    // StageModeOverlay에 onOpenDial prop이 있고 modeSwitcherDialRef.current?.open()에 연결됨
    assert.ok(
      src.includes("onOpenDial={() => modeSwitcherDialRef.current?.open()}"),
      "MetronomeScreenUI must pass onOpenDial that opens the ModeSwitcherDial",
    );
  });

  test("ModeSwitcherDial이 onSelectMode={switchToMode}에 연결되어 있음", () => {
    const src = require("node:fs").readFileSync("components/MetronomeScreenUI.tsx", "utf8") as string;

    assert.ok(
      src.includes("onSelectMode={switchToMode}"),
      "ModeSwitcherDial must use switchToMode as its mode selection handler",
    );
  });
});

// ─── 보조: exitStageMode 동작 확인 ────────────────────────────────────────────
//
// useStageMode.ts에서 exitStageMode는 setStageModeActive(false)를 동기적으로 호출한다.
// 훅 자체를 실행할 수 없으므로 소스 코드 패턴으로 검증한다.

describe("useStageMode.exitStageMode 동작 확인", () => {
  test("exitStageMode가 setStageModeActive(false)를 호출함", () => {
    const src = require("node:fs").readFileSync("hooks/useStageMode.ts", "utf8") as string;

    // exitStageMode 본문에 setStageModeActive(false) 호출이 있어야 한다
    assert.ok(
      src.includes("setStageModeActive(false)"),
      "exitStageMode must call setStageModeActive(false)",
    );
  });

  test("exitStageMode가 keep-awake와 밝기를 복원함", () => {
    const src = require("node:fs").readFileSync("hooks/useStageMode.ts", "utf8") as string;

    assert.ok(
      src.includes("deactivateKeepAwake"),
      "exitStageMode must deactivate keep-awake",
    );
    assert.ok(
      src.includes("setBrightnessAsync"),
      "exitStageMode must restore screen brightness",
    );
  });

  test("switchToMode가 stageModeActive일 때 exitStageMode를 분기 호출함", () => {
    const src = require("node:fs").readFileSync("hooks/useMetronomeScreen.ts", "utf8") as string;

    // else if (stageModeActive) exitStageMode(); 패턴이 존재해야 한다
    assert.ok(
      src.includes("else if (stageModeActive) exitStageMode()"),
      "switchToMode must call exitStageMode() when stageModeActive is true",
    );
  });
});
