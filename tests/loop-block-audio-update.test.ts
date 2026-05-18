import { test } from "node:test";
import assert from "node:assert/strict";

// 루프 블록 변경 후 오디오가 즉시 갱신되는지 검증하는 단위 테스트 (Task #168)
// 실행: npx tsx --require ./tests/_stubs/setup.cjs --test tests/loop-block-audio-update.test.ts
import { MetronomeEngine } from "../lib/metronome-engine";
import type { LoopBlock } from "../components/beat-indicator.types";

// ──────────────────────────────────────────────────────────────
// 헬퍼: handleLoopBlocksChange 의존성을 순수 함수로 재현
// (app/index.tsx의 useCallback 로직과 동일)
// ──────────────────────────────────────────────────────────────
function makeHandleLoopBlocksChange(
  engine: MetronomeEngine,
  barConfigRef: { current: { loopBlocks: LoopBlock[] } },
  scheduleReRender: () => void,
) {
  return (blocks: LoopBlock[]) => {
    engine.setLoopBlocks(blocks);
    barConfigRef.current.loopBlocks = [...blocks];
    scheduleReRender();
  };
}

// ──────────────────────────────────────────────────────────────
// MetronomeEngine.setLoopBlocks / getLoopBlocks 단위 테스트
// ──────────────────────────────────────────────────────────────

test("setLoopBlocks: BPM 오버라이드 포함 블록이 올바르게 저장된다", () => {
  const engine = new MetronomeEngine();
  const blocks: LoopBlock[] = [
    { startBeat: 0, endBeat: 3, type: "count", value: 2, bpm: 80 },
    { startBeat: 4, endBeat: 7, type: "count", value: 1 },
    { startBeat: 8, endBeat: 11, type: "count", value: 3, bpm: 140 },
  ];

  engine.setLoopBlocks(blocks);
  const stored = engine.getLoopBlocks();

  assert.equal(stored.length, 3);
  assert.equal(stored[0].bpm, 80, "첫 번째 블록 BPM 오버라이드가 보존되어야 한다");
  assert.equal(stored[1].bpm, undefined, "BPM 없는 블록은 undefined를 유지해야 한다");
  assert.equal(stored[2].bpm, 140, "세 번째 블록 BPM 오버라이드가 보존되어야 한다");
  assert.equal(stored[0].startBeat, 0);
  assert.equal(stored[2].endBeat, 11);
});

test("setLoopBlocks: BPM 오버라이드 변경 후 getLoopBlocks가 최신 값을 반환한다", () => {
  const engine = new MetronomeEngine();

  engine.setLoopBlocks([
    { startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 100 },
  ]);
  assert.equal(engine.getLoopBlocks()[0].bpm, 100);

  // BPM 오버라이드를 변경해 재설정
  engine.setLoopBlocks([
    { startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 160 },
  ]);
  const updated = engine.getLoopBlocks();
  assert.equal(updated[0].bpm, 160, "변경된 BPM 오버라이드가 즉시 반영되어야 한다");
});

test("setLoopBlocks: 반환된 블록은 내부 상태와 독립적인 복사본이다", () => {
  const engine = new MetronomeEngine();
  const original: LoopBlock[] = [
    { startBeat: 0, endBeat: 3, type: "count", value: 2, bpm: 90 },
  ];
  engine.setLoopBlocks(original);

  // getLoopBlocks 반환값을 변조해도 내부 상태에 영향 없어야 함
  const copy = engine.getLoopBlocks();
  copy[0].bpm = 999;

  const internal = engine.getLoopBlocks();
  assert.equal(internal[0].bpm, 90, "외부 변조가 내부 상태에 영향을 주지 않아야 한다");
});

test("setLoopBlocks: 입력 배열을 변조해도 내부 상태에 영향 없다", () => {
  const engine = new MetronomeEngine();
  const blocks: LoopBlock[] = [
    { startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 120 },
  ];
  engine.setLoopBlocks(blocks);

  // 원본 배열 변조
  blocks[0].bpm = 50;

  const stored = engine.getLoopBlocks();
  assert.equal(stored[0].bpm, 120, "입력 배열 변조가 내부 상태에 영향을 주지 않아야 한다");
});

test("setLoopBlocks: clearLoopBlocks 후 빈 배열을 반환한다", () => {
  const engine = new MetronomeEngine();
  engine.setLoopBlocks([
    { startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 120 },
  ]);
  assert.equal(engine.getLoopBlocks().length, 1);

  engine.clearLoopBlocks();
  assert.equal(engine.getLoopBlocks().length, 0, "clearLoopBlocks 후 블록이 없어야 한다");
});

test("setLoopBlocks: 스케줄 캐시가 무효화되어 buildScheduleOnly가 새 블록을 반영한다", () => {
  const engine = new MetronomeEngine();
  engine.setBpm(120);
  engine.setBeatsPerMeasure(8);
  engine.setBeatTypes(["accent", "normal", "normal", "normal", "normal", "normal", "normal", "normal"]);

  engine.setLoopBlocks([
    { startBeat: 0, endBeat: 3, type: "count", value: 2 },
  ]);
  engine.buildScheduleOnly();
  const schedule1 = (engine as any).schedule as { blockIndex: number }[];
  const blockIndices1 = new Set(schedule1.map((t: { blockIndex: number }) => t.blockIndex));

  // 블록을 변경하면 스케줄이 새로 빌드되어야 함
  engine.setLoopBlocks([
    { startBeat: 0, endBeat: 3, type: "count", value: 1 },
    { startBeat: 4, endBeat: 7, type: "count", value: 1, bpm: 60 },
  ]);
  engine.buildScheduleOnly();
  const schedule2 = (engine as any).schedule as { blockIndex: number }[];
  const blockIndices2 = new Set(schedule2.map((t: { blockIndex: number }) => t.blockIndex));

  // 두 번째 스케줄에는 블록 인덱스 1(bpm=60)도 포함되어야 함
  assert.ok(blockIndices2.has(1), "BPM 오버라이드가 있는 두 번째 블록이 스케줄에 포함되어야 한다");
  // 첫 번째 스케줄은 블록 하나였으므로 두 개를 가질 수 없음
  assert.equal(blockIndices1.has(1), false, "이전 스케줄은 블록 인덱스 1을 포함하지 않았어야 한다");
});

// ──────────────────────────────────────────────────────────────
// handleLoopBlocksChange 패턴 테스트
// ──────────────────────────────────────────────────────────────

test("handleLoopBlocksChange: scheduleReRender가 정확히 한 번 호출된다", () => {
  const engine = new MetronomeEngine();
  const barConfigRef = { current: { loopBlocks: [] as LoopBlock[] } };
  let reRenderCount = 0;
  const scheduleReRender = () => { reRenderCount += 1; };

  const handleLoopBlocksChange = makeHandleLoopBlocksChange(engine, barConfigRef, scheduleReRender);

  handleLoopBlocksChange([
    { startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 100 },
  ]);

  assert.equal(reRenderCount, 1, "루프 블록 변경 후 scheduleReRender가 한 번 호출되어야 한다");
});

test("handleLoopBlocksChange: 여러 번 호출 시 scheduleReRender가 매번 호출된다", () => {
  const engine = new MetronomeEngine();
  const barConfigRef = { current: { loopBlocks: [] as LoopBlock[] } };
  let reRenderCount = 0;
  const scheduleReRender = () => { reRenderCount += 1; };

  const handleLoopBlocksChange = makeHandleLoopBlocksChange(engine, barConfigRef, scheduleReRender);

  handleLoopBlocksChange([{ startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 80 }]);
  handleLoopBlocksChange([{ startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 120 }]);
  handleLoopBlocksChange([{ startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 160 }]);

  assert.equal(reRenderCount, 3, "호출마다 scheduleReRender가 트리거되어야 한다");
});

test("handleLoopBlocksChange: 엔진 루프 블록이 BPM 오버라이드와 함께 즉시 갱신된다", () => {
  const engine = new MetronomeEngine();
  const barConfigRef = { current: { loopBlocks: [] as LoopBlock[] } };
  const scheduleReRender = () => {};

  const handleLoopBlocksChange = makeHandleLoopBlocksChange(engine, barConfigRef, scheduleReRender);

  handleLoopBlocksChange([
    { startBeat: 0, endBeat: 3, type: "count", value: 2, bpm: 75 },
    { startBeat: 4, endBeat: 7, type: "count", value: 1 },
  ]);

  const engineBlocks = engine.getLoopBlocks();
  assert.equal(engineBlocks.length, 2);
  assert.equal(engineBlocks[0].bpm, 75, "BPM 오버라이드가 엔진에 즉시 반영되어야 한다");
  assert.equal(engineBlocks[1].bpm, undefined, "BPM 없는 블록은 undefined여야 한다");
});

test("handleLoopBlocksChange: barConfigRef가 새 블록으로 즉시 갱신된다", () => {
  const engine = new MetronomeEngine();
  const barConfigRef = { current: { loopBlocks: [] as LoopBlock[] } };
  const scheduleReRender = () => {};

  const handleLoopBlocksChange = makeHandleLoopBlocksChange(engine, barConfigRef, scheduleReRender);

  const newBlocks: LoopBlock[] = [
    { startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 110 },
  ];
  handleLoopBlocksChange(newBlocks);

  assert.equal(barConfigRef.current.loopBlocks.length, 1);
  assert.equal(barConfigRef.current.loopBlocks[0].bpm, 110, "barConfigRef에 BPM 오버라이드가 반영되어야 한다");
});

test("handleLoopBlocksChange: barConfigRef.loopBlocks는 입력 배열과 다른 참조(얕은 복사)이다", () => {
  // app/index.tsx의 handleLoopBlocksChange는 [...blocks]로 얕은 배열 복사를 수행한다.
  // 배열 컨테이너는 새 참조이므로, 원본 배열에 요소를 추가/제거해도 barConfigRef에 영향 없다.
  const engine = new MetronomeEngine();
  const barConfigRef = { current: { loopBlocks: [] as LoopBlock[] } };
  const scheduleReRender = () => {};

  const handleLoopBlocksChange = makeHandleLoopBlocksChange(engine, barConfigRef, scheduleReRender);

  const blocks: LoopBlock[] = [
    { startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 100 },
  ];
  handleLoopBlocksChange(blocks);

  // 배열 자체는 새 참조여야 한다
  assert.notEqual(
    barConfigRef.current.loopBlocks,
    blocks,
    "barConfigRef.loopBlocks는 입력 배열과 다른 배열 참조여야 한다",
  );

  // 원본 배열에 요소 추가해도 barConfigRef는 영향 없음
  blocks.push({ startBeat: 4, endBeat: 7, type: "count", value: 1 });
  assert.equal(
    barConfigRef.current.loopBlocks.length,
    1,
    "원본 배열 push가 barConfigRef에 영향을 주지 않아야 한다 (WAV buffer stale 방지)",
  );
});

test("handleLoopBlocksChange: BPM 오버라이드 제거 후 엔진과 barConfigRef 모두 갱신된다", () => {
  const engine = new MetronomeEngine();
  const barConfigRef = { current: { loopBlocks: [] as LoopBlock[] } };
  let reRenderCount = 0;
  const scheduleReRender = () => { reRenderCount += 1; };

  const handleLoopBlocksChange = makeHandleLoopBlocksChange(engine, barConfigRef, scheduleReRender);

  // 처음에는 BPM 오버라이드 있음
  handleLoopBlocksChange([
    { startBeat: 0, endBeat: 3, type: "count", value: 1, bpm: 80 },
  ]);
  assert.equal(engine.getLoopBlocks()[0].bpm, 80);
  assert.equal(reRenderCount, 1);

  // BPM 오버라이드 제거 (bpm 필드 없음)
  handleLoopBlocksChange([
    { startBeat: 0, endBeat: 3, type: "count", value: 1 },
  ]);
  assert.equal(engine.getLoopBlocks()[0].bpm, undefined, "BPM 오버라이드 제거가 엔진에 반영되어야 한다");
  assert.equal(barConfigRef.current.loopBlocks[0].bpm, undefined, "BPM 오버라이드 제거가 barConfigRef에 반영되어야 한다");
  assert.equal(reRenderCount, 2, "BPM 오버라이드 제거 후에도 scheduleReRender가 호출되어야 한다");
});
