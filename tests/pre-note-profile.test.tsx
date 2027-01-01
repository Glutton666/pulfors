/** @jest-environment jsdom */
import { renderHook } from "@testing-library/react";
import { usePreNoteProfile } from "@/hooks/usePreNoteProfile";

function setup() {
  const bpmRef = { current: 96 };
  const barConfigRef = { current: { beatsPerMeasure: 2, beatTypes: ["accent", "normal"], barLoopMode: "once" } as any };
  const updateBpmRef = { current: jest.fn((bpm: number) => { bpmRef.current = bpm; }) };
  const { result } = renderHook(() => usePreNoteProfile({ barConfigRef, bpmRef, updateBpmRef }));
  const playItem = (beats: number, bpm: number) => {
    result.current.keep();
    barConfigRef.current.barLoopMode = "loop";
    barConfigRef.current = { ...barConfigRef.current, beatsPerMeasure: beats };
    bpmRef.current = bpm;
  };
  return { profile: result.current, barConfigRef, bpmRef, updateBpmRef, playItem };
}

it("gives back the bars and tempo from before the first of several queue items", () => {
  const t = setup();
  t.playItem(4, 80);
  t.playItem(5, 119);
  expect(t.profile.restore()).toBe(true);
  expect(t.barConfigRef.current).toEqual({ beatsPerMeasure: 2, beatTypes: ["accent", "normal"], barLoopMode: "once" });
  expect(t.bpmRef.current).toBe(96);
});

it("changes nothing when no item was played, and restores only once", () => {
  const t = setup();
  expect(t.profile.restore()).toBe(false);
  expect(t.updateBpmRef.current).not.toHaveBeenCalled();
  t.playItem(4, 80);
  t.profile.restore();
  t.barConfigRef.current = { beatsPerMeasure: 7 } as any;
  t.profile.restore();
  expect(t.barConfigRef.current.beatsPerMeasure).toBe(7);
});
