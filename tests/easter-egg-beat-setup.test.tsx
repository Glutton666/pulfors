/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { useEasterEggBeatSetup } from "../hooks/useEasterEggBeatSetup";

const TYPES = ["strong", "normal", "accent"] as any[];
const SUBS = { "1": ["normal", "normal"] } as any;

function mount() {
  const engine = { setBeatsPerMeasure: jest.fn(), setBeatTypes: jest.fn(), setAllBeatSubdivisions: jest.fn() };
  const barModeRef = { current: false };
  const dialConfigRef = { current: { beatsPerMeasure: 3, beatTypes: TYPES, beatSubdivisions: SUBS, noteSamples: { "0": "clap" } } as any };
  const view = renderHook(() => {
    const [beatsPerMeasure, setBeatsPerMeasure] = useState(3);
    const [beatTypes, setBeatTypes] = useState(TYPES);
    const [beatSubdivisions, setBeatSubdivisions] = useState(SUBS);
    const quiz = useEasterEggBeatSetup({
      engineRef: { current: engine as any }, dialConfigRef, barModeRef,
      beatsPerMeasure, beatTypes, beatSubdivisions, setBeatsPerMeasure, setBeatTypes, setBeatSubdivisions,
    });
    return { quiz, beatsPerMeasure, beatTypes, beatSubdivisions };
  });
  return { view, engine, barModeRef, dialConfigRef };
}

it("brings the user's beats back after the quiz, even if a round starts twice", () => {
  const { view, engine, dialConfigRef } = mount();
  act(() => view.result.current.quiz.showQuizBeat(["strong"] as any));
  expect(view.result.current.beatsPerMeasure).toBe(1);
  act(() => view.result.current.quiz.showQuizBeat(["strong"] as any));
  act(() => view.result.current.quiz.restoreBeats());
  expect(view.result.current).toMatchObject({ beatsPerMeasure: 3, beatTypes: TYPES, beatSubdivisions: SUBS });
  expect(engine.setBeatsPerMeasure).toHaveBeenLastCalledWith(3);
  expect(engine.setBeatTypes).toHaveBeenLastCalledWith(TYPES);
  expect(dialConfigRef.current).toMatchObject({ beatsPerMeasure: 3, noteSamples: { "0": "clap" } });
});

it("leaves the bars alone when the user moved to bar mode meanwhile", () => {
  const { view, engine, barModeRef, dialConfigRef } = mount();
  act(() => view.result.current.quiz.showQuizBeat(["strong"] as any));
  engine.setBeatsPerMeasure.mockClear();
  barModeRef.current = true;
  act(() => view.result.current.quiz.restoreBeats());
  expect(engine.setBeatsPerMeasure).not.toHaveBeenCalled();
  expect(dialConfigRef.current.beatsPerMeasure).toBe(3);
});
