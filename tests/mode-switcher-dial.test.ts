/**
 * mode-switcher-dial.test.ts
 *
 * 새 모드 전환 방식(상단 텍스트 탭 → 팬 다이얼) 핵심 로직 검증.
 *
 * ModeSwitcherDial.tsx의 순수 기하 함수와 레이블 가시성 규칙을
 * React/렌더러 없이 JS 로직으로 검증한다.
 *
 * 검증 항목:
 *   1. 실제 다이얼 슬롯 기반 원형 스크롤·스냅
 *   2. safeT — 상/하단 벽 카메라 안전 구역 (t ∈ [0.28, 0.72] 이탈)
 *   3. hideHandle 앵커 — safeT 우회, 정확히 top-center(winW/2, topInset) 고정
 *   4. snapToWall — 드래그 해제 후 가장 가까운 벽으로 스냅
 *   5. 레이블 가시성 — 무대 모드 또는 악보 에디터 진입 시 숨김
 *   6. i18n switcher 네임스페이스 — 각 모드명과 openDial 키 존재 확인
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createT } from "../lib/i18n";
import {
  MODE_DIAL_SLOTS,
  MODE_DIAL_SWIPE_SIGN,
  createModeTransitionCoordinator,
  modeTransitionMayApply,
  stageExitRevealMode,
  modeDialTransitionDirection,
  nearestModeDialSnapTarget,
  shortestModeDialTarget,
  modeDialSessionForMode,
  shouldRenderModeSwitcherDial,
  snapModeDialPosition,
  wrapModeDialPosition,
} from "../lib/mode-dial-logic";

// ─── 1. 기하 순수 함수 ───────────────────────────────────────────────────────

type Wall = "top" | "right" | "bottom" | "left";

function safeT(wall: Wall, t: number): number {
  if (wall === "top" || wall === "bottom") {
    if (t > 0.28 && t < 0.72) return t < 0.5 ? 0.25 : 0.75;
  }
  return t;
}

function anchorPos(
  wall: Wall, t: number,
  winW: number, winH: number, topInset: number,
): { x: number; y: number } {
  const st = safeT(wall, t);
  switch (wall) {
    case "top":    return { x: Math.max(0, Math.min(winW, st * winW)), y: topInset };
    case "bottom": return { x: Math.max(0, Math.min(winW, st * winW)), y: winH };
    case "left":   return { x: 0,    y: Math.max(topInset, Math.min(winH, topInset + st * (winH - topInset))) };
    case "right":  return { x: winW, y: Math.max(topInset, Math.min(winH, topInset + st * (winH - topInset))) };
  }
}

/** hideHandle=true 시 앵커 계산 (safeT 완전 우회) */
function hideHandleAnchor(winW: number, topInset: number): { x: number; y: number } {
  return { x: winW / 2, y: topInset };
}

function snapToWall(
  tx: number, ty: number,
  winW: number, winH: number, topInset: number,
): { wall: Wall; t: number } {
  const dT = ty - topInset, dB = winH - ty, dL = tx, dR = winW - tx;
  const m  = Math.min(dT, dB, dL, dR);
  const cl = (v: number) => Math.min(1, Math.max(0, v));
  if (m === dT) { const wall: Wall = "top";    return { wall, t: safeT(wall, cl(tx / winW)) }; }
  if (m === dB) { const wall: Wall = "bottom"; return { wall, t: safeT(wall, cl(tx / winW)) }; }
  if (m === dL) return { wall: "left",  t: cl((ty - topInset) / (winH - topInset)) };
  return               { wall: "right", t: cl((ty - topInset) / (winH - topInset)) };
}

/** 레이블 가시성: stageModeActive=true 또는 scoreMode="editor" 이면 숨김 */
function isLabelVisible(stageModeActive: boolean, scoreMode: string | null): boolean {
  return !stageModeActive && scoreMode !== "editor";
}

// ─── 2. 테스트 ────────────────────────────────────────────────────────────────

describe("wrapModeDialPosition", () => {
  test("양수 범위 내 값은 그대로 반환", () => {
    assert.equal(wrapModeDialPosition(0), 0);
    assert.equal(wrapModeDialPosition(3), 3);
    assert.equal(wrapModeDialPosition(4), 4);
  });

  test("오선노트는 바와 노트 사이에 있으며 끝에서는 처음으로 랩핑", () => {
    assert.deepEqual(MODE_DIAL_SLOTS, ["beat", "bar", "notebook", "note", "practice", "menu"]);
    assert.equal(wrapModeDialPosition(6), 0);
    assert.equal(wrapModeDialPosition(12), 0);
  });

  test("음수 값 정상 랩핑", () => {
    assert.equal(wrapModeDialPosition(-1), 5);
    assert.equal(wrapModeDialPosition(-6), 0);
    assert.equal(wrapModeDialPosition(-7), 5);
  });

  test("소수점 스크롤 값 유지", () => {
    const v = wrapModeDialPosition(4.5);
    assert.ok(v > 4 && v < 5, `expected 4<v<5, got ${v}`);
  });
});

describe("modeDialSessionForMode", () => {
  test("새로 열 때 현재 모드를 선택값과 스크롤 기준으로 함께 사용", () => {
    assert.deepEqual(modeDialSessionForMode("stage"), {
      selectedIndex: 0,
      scrollPosition: 0,
    });
  });

  test("반복 열기에서 이전 회전 위치가 아니라 현재 모드의 정규 인덱스로 시작", () => {
    const current = modeDialSessionForMode("bar");
    const reopened = modeDialSessionForMode("bar");
    assert.deepEqual(reopened, current);
    assert.equal(reopened.scrollPosition, MODE_DIAL_SLOTS.indexOf("bar"));
  });
});

describe("shouldRenderModeSwitcherDial", () => {
  test("오선노트에서는 보관된 악보 화면 상태와 무관하게 다이얼을 마운트한다", () => {
    assert.equal(shouldRenderModeSwitcherDial({
      practiceBookOpen: false,
      scoreMode: "editor",
      labScoreTab: "notebook",
    }), true);
    assert.equal(shouldRenderModeSwitcherDial({
      practiceBookOpen: false,
      scoreMode: "list",
      labScoreTab: "notebook",
    }), true);
  });

  test("일반 악보 화면에서는 기존처럼 다이얼을 숨긴다", () => {
    assert.equal(shouldRenderModeSwitcherDial({
      practiceBookOpen: false,
      scoreMode: "editor",
      labScoreTab: null,
    }), false);
    assert.equal(shouldRenderModeSwitcherDial({
      practiceBookOpen: false,
      scoreMode: null,
      labScoreTab: null,
    }), true);
  });

  test("연습장 모달이 열리면 현재 모드와 관계없이 다이얼을 유지한다", () => {
    assert.equal(shouldRenderModeSwitcherDial({
      practiceBookOpen: true,
      scoreMode: "editor",
      labScoreTab: "rhythm",
    }), true);
  });
});

describe("snapModeDialPosition", () => {
  test("가장 가까운 정수 인덱스로 스냅", () => {
    assert.equal(snapModeDialPosition(2.3), 2);
    assert.equal(snapModeDialPosition(2.7), 3);
  });

  test("경계 랩핑: 마지막 슬롯 뒤의 스냅은 첫 슬롯으로 돌아감", () => {
    assert.equal(snapModeDialPosition(5.6), 0);
  });

  test("음수 스크롤 스냅", () => {
    assert.equal(snapModeDialPosition(-0.4), 0);
    assert.equal(snapModeDialPosition(-0.6), 5);
  });
});

describe("nearestModeDialSnapTarget", () => {
  test("마지막 슬롯에서 첫 슬롯으로 넘어갈 때 가까운 다음 회전 위치로 스냅", () => {
    // 5.6 is logically slot 0, but the visual target must be 6 rather than
    // 0 so the spring finishes the short forward movement.
    assert.equal(nearestModeDialSnapTarget(5.6), 6);
  });

  test("첫 슬롯에서 마지막 슬롯으로 넘어갈 때 역방향으로 짧게 스냅", () => {
    // A negative drag from slot 0 is wrapped to 5.4. Slot 5 is the closest
    // visual target, rather than an unnecessary full turn to -1 or 11.
    assert.equal(nearestModeDialSnapTarget(5.4), 5);
  });

  test("일반 슬롯은 기존의 정수 스냅 위치를 유지", () => {
    assert.equal(nearestModeDialSnapTarget(2.7), 3);
    assert.equal(nearestModeDialSnapTarget(0.3), 0);
  });
});

describe("shortestModeDialTarget", () => {
  test("오른쪽에 표시된 1~2칸 대상은 정방향으로 이동", () => {
    assert.equal(shortestModeDialTarget(0, 1), 1);
    assert.equal(shortestModeDialTarget(0, 2), 2);
  });

  test("왼쪽에 표시된 3~5칸 대상은 역방향으로 이동", () => {
    // 3칸 떨어진 슬롯은 팬에서 왼쪽에 그려진다. 거리 동률일 때도
    // 항상 정방향으로 강제하지 않고 실제 버튼이 보이는 쪽을 따른다.
    assert.equal(shortestModeDialTarget(0, 3), -3);
    assert.equal(shortestModeDialTarget(0, 4), -2);
    assert.equal(shortestModeDialTarget(0, 5), -1);
  });

  test("마지막 슬롯에서 첫 슬롯은 정방향 한 칸으로 이동", () => {
    assert.equal(shortestModeDialTarget(5, 0), 6);
  });

  test("반대 방향에서도 최단 경로를 유지", () => {
    assert.equal(shortestModeDialTarget(4, 0), 6);
    // A target index outside the canonical range is wrapped before selecting
    // the shortest visual path.
    assert.equal(shortestModeDialTarget(2, 6), 0);
  });

  test("랩 경계 근처에서도 현재 보이는 위치에서 가장 가까운 등가 슬롯을 택한다", () => {
    // Snapping to 6 must not jump backward to the canonical index 0.
    assert.equal(shortestModeDialTarget(5.6, 0), 6);
  });
});

describe("모드 다이얼 방향 계약", () => {
  test("각 벽의 물리 입력 부호가 논리 스크롤 부호와 일치한다", () => {
    assert.deepEqual(MODE_DIAL_SWIPE_SIGN, {
      top: -1,
      right: -1,
      bottom: 1,
      left: 1,
    });
  });

  test("일반 다음/이전 선택은 콘텐츠 진입 방향을 뒤집지 않는다", () => {
    assert.equal(modeDialTransitionDirection(0, 1), "right");
    assert.equal(modeDialTransitionDirection(1, 0), "left");
  });

  test("순환 경계에서도 마지막→처음은 오른쪽, 처음→마지막은 왼쪽으로 유지한다", () => {
    const last = MODE_DIAL_SLOTS.length - 1;
    assert.equal(modeDialTransitionDirection(last, 0), "right");
    assert.equal(modeDialTransitionDirection(0, last), "left");
  });
});

describe("비동기 모드 전환 최신성", () => {
  test("무대 종료는 무대 표시 상태와 무관하게 실제 core mode를 다시 표시한다", () => {
    assert.equal(stageExitRevealMode("beat"), "beat");
    assert.equal(stageExitRevealMode("bar"), "bar");
    assert.equal(stageExitRevealMode("note"), "note");
    assert.equal(stageExitRevealMode("score"), "score");
  });

  test("다이얼 밖에서 직접 노트 모드에 들어갈 때 선택적 guard가 없으면 적용된다", () => {
    assert.ok(modeTransitionMayApply());
  });

  test("최신 guard는 비동기 결과를 적용한다", () => {
    assert.ok(modeTransitionMayApply(() => true));
  });

  test("오래된 guard만 비동기 결과를 차단한다", () => {
    assert.ok(!modeTransitionMayApply(() => false));
  });

  test("빠른 재선택 시 오래된 전환 토큰은 결과를 적용할 수 없다", () => {
    const coordinator = createModeTransitionCoordinator();
    const first = coordinator.begin();
    const latest = coordinator.begin();

    assert.ok(!coordinator.isCurrent(first));
    assert.ok(coordinator.isCurrent(latest));
  });

  test("바를 떠날 때의 중간 비트 커밋이 최신 노트 전환을 취소하지 않는다", () => {
    const coordinator = createModeTransitionCoordinator();
    const note = coordinator.begin();
    coordinator.expectModeCommit("beat", note);

    assert.ok(coordinator.acknowledgeModeCommit("beat"));
    assert.ok(coordinator.isCurrent(note));
    coordinator.expectModeCommit("note", note);
    assert.ok(coordinator.acknowledgeModeCommit("note"));
    coordinator.finish(note);
  });

  test("이전 무대 전환의 커밋 뒤에도 최신 노트 선택이 유지된다", () => {
    const coordinator = createModeTransitionCoordinator();
    const stage = coordinator.begin();
    coordinator.expectModeCommit("stage", stage);
    const note = coordinator.begin();

    // The older stage state was already scheduled before note was selected.
    assert.ok(coordinator.acknowledgeModeCommit("stage"));
    assert.ok(!coordinator.isCurrent(stage));
    assert.ok(coordinator.isCurrent(note));

    // Exiting the just-committed stage briefly shows beat before note loads.
    coordinator.expectModeCommit("beat", note);
    assert.ok(coordinator.acknowledgeModeCommit("beat"));
    assert.ok(coordinator.isCurrent(note));
    coordinator.finish(stage);
    coordinator.finish(note);
  });

  test("무대와 악보를 떠날 때의 중간 비트 커밋도 노트 로딩을 유지한다", () => {
    for (const fromMode of ["stage", "score"] as const) {
      const coordinator = createModeTransitionCoordinator();
      const note = coordinator.begin();
      coordinator.expectModeCommit("beat", note);
      assert.ok(coordinator.acknowledgeModeCommit("beat"), `${fromMode} departure should be owned`);
      assert.ok(coordinator.isCurrent(note), `${fromMode}→note must stay current`);
      coordinator.finish(note);
    }
  });

  test("바·노트·악보 위의 무대를 닫아도 최신 노트 전환이 유지된다", () => {
    for (const underlyingMode of ["bar", "note", "score"] as const) {
      const coordinator = createModeTransitionCoordinator();
      const note = coordinator.begin();

      // Stage is an overlay and reveals the underlying core mode on exit.
      coordinator.expectModeCommit(underlyingMode, note);
      assert.ok(coordinator.acknowledgeModeCommit(underlyingMode));
      assert.ok(coordinator.isCurrent(note), `stage-over-${underlyingMode} should keep note current`);
      coordinator.finish(note);
    }
  });

  test("외부 모드 변경은 커밋 뒤에도 아직 로딩 중인 무대 전환을 무효화한다", () => {
    const coordinator = createModeTransitionCoordinator();
    const pendingStageLoad = coordinator.begin();
    coordinator.expectModeCommit("stage", pendingStageLoad);
    assert.ok(coordinator.acknowledgeModeCommit("stage"));

    // Stage UI has committed, but its practice-book request remains active.
    // A menu/back/shortcut mode update must still win over that late result.
    assert.ok(!coordinator.acknowledgeModeCommit("bar"));
    assert.ok(!coordinator.isCurrent(pendingStageLoad));
  });

  test("외부 비트 선택은 내부 탈출 비트와 같은 값이어도 최신 노트 로딩을 무효화한다", () => {
    const coordinator = createModeTransitionCoordinator();
    const note = coordinator.begin();
    coordinator.expectModeCommit("beat", note);

    // The central non-dial setter invalidates before it schedules its own
    // same-value beat write, so the later commit cannot be mistaken as owned.
    coordinator.invalidateForExternalModeChange();
    assert.ok(!coordinator.isCurrent(note));
    assert.ok(coordinator.acknowledgeModeCommit("beat"));
  });
});

describe("safeT — 카메라 안전 구역", () => {
  test("top/bottom 벽: 중앙 구역(0.28~0.72) 이탈 — t<0.5는 0.25, t≥0.5는 0.75", () => {
    // t < 0.5 in the unsafe zone → clamped to 0.25
    assert.equal(safeT("top",    0.4),  0.25);
    assert.equal(safeT("bottom", 0.4),  0.25);
    assert.equal(safeT("top",    0.35), 0.25);
    // t >= 0.5 in the unsafe zone → clamped to 0.75
    assert.equal(safeT("top",    0.5),  0.75);
    assert.equal(safeT("bottom", 0.5),  0.75);
    assert.equal(safeT("top",    0.6),  0.75);
    assert.equal(safeT("bottom", 0.65), 0.75);
  });

  test("top/bottom 벽: 안전 구역 바깥(≤0.28, ≥0.72)은 그대로", () => {
    assert.equal(safeT("top", 0.1), 0.1);
    assert.equal(safeT("top", 0.28), 0.28);
    assert.equal(safeT("top", 0.72), 0.72);
    assert.equal(safeT("top", 0.9), 0.9);
  });

  test("left/right 벽: safeT 영향 없음", () => {
    assert.equal(safeT("left",  0.5), 0.5);
    assert.equal(safeT("right", 0.5), 0.5);
    assert.equal(safeT("right", 0.4), 0.4);
  });
});

describe("hideHandle 앵커 — safeT 완전 우회", () => {
  const WIN_W = 390, TOP_INSET = 47;

  test("앵커가 정확히 (winW/2, topInset)에 고정", () => {
    const a = hideHandleAnchor(WIN_W, TOP_INSET);
    assert.equal(a.x, WIN_W / 2);
    assert.equal(a.y, TOP_INSET);
  });

  test("safeT를 거치면 t=0.5 top-center가 0.25로 밀림 → hideHandle이 이를 우회해야 함", () => {
    // safeT를 거치는 일반 앵커: t=0.5 top 벽은 카메라 안전 구역에 의해 0.25로 이동
    const normalAnchor = anchorPos("top", 0.5, WIN_W, 800, TOP_INSET);
    assert.notEqual(normalAnchor.x, WIN_W / 2, "일반 앵커는 중앙이 아님(safeT가 밀어냄)");

    // hideHandle 앵커: 항상 정중앙
    const hiddenAnchor = hideHandleAnchor(WIN_W, TOP_INSET);
    assert.equal(hiddenAnchor.x, WIN_W / 2, "hideHandle 앵커는 항상 정중앙");
  });

  test("다양한 화면 너비에서 정중앙 보장", () => {
    for (const w of [320, 390, 428, 768, 1024]) {
      const a = hideHandleAnchor(w, TOP_INSET);
      assert.equal(a.x, w / 2, `winW=${w}에서 정중앙 아님`);
    }
  });
});

describe("anchorPos — 일반 D-탭 모드", () => {
  const W = 390, H = 844, T = 44;

  test("top 벽: y=topInset, x는 safeT 적용 결과", () => {
    const a = anchorPos("top", 0.1, W, H, T);
    assert.equal(a.y, T);
    assert.equal(a.x, 0.1 * W);
  });

  test("right 벽: x=winW", () => {
    const a = anchorPos("right", 0.5, W, H, T);
    assert.equal(a.x, W);
  });

  test("left 벽: x=0", () => {
    const a = anchorPos("left", 0.5, W, H, T);
    assert.equal(a.x, 0);
  });

  test("bottom 벽: y=winH", () => {
    const a = anchorPos("bottom", 0.1, W, H, T);
    assert.equal(a.y, H);
  });
});

describe("snapToWall", () => {
  const W = 390, H = 844, T = 44;

  test("화면 상단 중앙 → top 벽", () => {
    const r = snapToWall(W / 2, T + 5, W, H, T);
    assert.equal(r.wall, "top");
  });

  test("화면 우측 중앙 → right 벽", () => {
    const r = snapToWall(W - 5, H / 2, W, H, T);
    assert.equal(r.wall, "right");
  });

  test("화면 좌측 중앙 → left 벽", () => {
    const r = snapToWall(5, H / 2, W, H, T);
    assert.equal(r.wall, "left");
  });

  test("화면 하단 중앙 → bottom 벽", () => {
    const r = snapToWall(W / 2, H - 5, W, H, T);
    assert.equal(r.wall, "bottom");
  });

  test("top 벽 스냅 시 t ∈ [0,1]", () => {
    const r = snapToWall(100, T + 2, W, H, T);
    assert.ok(r.t >= 0 && r.t <= 1);
  });

  test("top 벽 중앙 근처 t가 safeT에 의해 0.75로 이동 (t=0.5는 ≥0.5이므로 0.75)", () => {
    const r = snapToWall(W / 2, T + 2, W, H, T);
    // t = 0.5 → safeT: 0.5 is NOT < 0.5 → clamped to 0.75
    assert.equal(r.t, 0.75);
  });
});

describe("레이블 가시성 규칙", () => {
  test("기본 상태(비트/바/악보/노트/연습장 모드): 레이블 표시", () => {
    assert.ok(isLabelVisible(false, null));
    assert.ok(isLabelVisible(false, "list"));
    assert.ok(isLabelVisible(false, "beat"));
  });

  test("무대 모드 진입 시 레이블 숨김", () => {
    assert.ok(!isLabelVisible(true, null));
    assert.ok(!isLabelVisible(true, "list"));
  });

  test("악보 에디터 모드 진입 시 레이블 숨김", () => {
    assert.ok(!isLabelVisible(false, "editor"));
  });

  test("무대 모드 해제 + 악보 목록 = 레이블 복귀", () => {
    assert.ok(isLabelVisible(false, "list"));
  });

  test("무대 모드 중 악보 에디터도 숨김", () => {
    assert.ok(!isLabelVisible(true, "editor"));
  });
});

describe("i18n switcher 네임스페이스", () => {
  const MODES = ["beat", "bar", "score", "notebook", "note", "practice", "stage", "menu"] as const;

  for (const lang of ["ko", "en"] as const) {
    test(`[${lang}] 각 모드 이름 키가 비어있지 않음`, () => {
      const t = createT(lang);
      for (const mode of MODES) {
        const v = t("switcher", mode);
        assert.ok(typeof v === "string" && v.length > 0, `${lang} switcher.${mode} 누락`);
      }
    });

    test(`[${lang}] openDial 키 존재`, () => {
      const t = createT(lang);
      const v = t("switcher", "openDial");
      assert.ok(typeof v === "string" && v.length > 0);
    });
  }
});
