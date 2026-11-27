import { createBarKeyboardHelpers, createBeatEditingKeyboardActions } from "@/hooks/metronome-keyboard-actions";

test("bar edits retain the moved selection, select the inserted bar and respect list bounds", () => {
  const selected = { current: 1 as number | null };
  const count = { current: 3 };
  const p = {
    barStartBeatRef: selected, beatsPerMeasureRef: count,
    barRepeats: { 1: { type: "count" as const, value: 3 } },
    draftRef: { current: { type: "count" as const, value: 1 } },
    setBarStartBeat: jest.fn(), handleBarRepeatChange: jest.fn(), handleDeleteBar: jest.fn(),
    handleInsertBarAfter: jest.fn(), handleReorderBar: jest.fn(),
  };
  const helpers = createBarKeyboardHelpers(p);
  helpers.structureActions.moveSelected(-1);
  expect(p.handleReorderBar).toHaveBeenCalledWith(1, 0);
  expect(selected.current).toBe(0);
  helpers.structureActions.moveSelected(-1);
  expect(p.handleReorderBar).toHaveBeenCalledTimes(1);
  helpers.structureActions.insertAfterSelected();
  expect(p.handleInsertBarAfter).toHaveBeenCalledWith(0);
  expect(selected.current).toBe(1);
  count.current = 16;
  helpers.structureActions.insertAfterSelected();
  expect(p.handleInsertBarAfter).toHaveBeenCalledTimes(1);
  helpers.structureActions.deleteSelected();
  expect(p.handleDeleteBar).toHaveBeenCalledWith(1);
  expect(selected.current).toBeNull();
  helpers.structureActions.deleteSelected();
  expect(p.handleDeleteBar).toHaveBeenCalledTimes(1);
  helpers.setRepeat({ type: "count", value: 5 });
  expect(helpers.getRepeat().value).toBe(5);
  helpers.setSelected(1);
  expect(helpers.getRepeat().value).toBe(3);
  helpers.setRepeat({ type: "count", value: 4 });
  expect(p.handleBarRepeatChange).toHaveBeenCalledWith(1, { type: "count", value: 4 });
});

test("denominator edits clamp at 2 and 8, update engine tempo and never change displayed BPM", () => {
  const p = {
    denominatorRef: { current: 4 as 2 | 4 | 8 }, bpmRef: { current: 120 },
    engineRef: { current: { setBpm: jest.fn() } },
    setDenominator: jest.fn(), persistSettings: jest.fn(), quickSave: jest.fn(), reset: jest.fn(),
  };
  const actions = createBeatEditingKeyboardActions(p as unknown as Parameters<typeof createBeatEditingKeyboardActions>[0]);
  actions.denominator(1);
  expect(p.denominatorRef.current).toBe(8);
  expect(p.engineRef.current.setBpm).toHaveBeenLastCalledWith(60);
  actions.denominator(1);
  expect(p.setDenominator).toHaveBeenCalledTimes(1);
  actions.denominator(-1);
  actions.denominator(-1);
  expect(p.denominatorRef.current).toBe(2);
  expect(p.engineRef.current.setBpm).toHaveBeenLastCalledWith(240);
  actions.denominator(-1);
  expect(p.setDenominator).toHaveBeenCalledTimes(3);
  expect(p.bpmRef.current).toBe(120);
  actions.quickSave();
  actions.reset();
  expect(p.quickSave).toHaveBeenCalledTimes(1);
  expect(p.reset).toHaveBeenCalledTimes(1);
});
