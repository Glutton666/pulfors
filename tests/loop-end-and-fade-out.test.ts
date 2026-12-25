/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useFadeOutSession, type FadeOutAudio } from "@/hooks/useFadeOutSession";
import { MetronomeEngine } from "@/lib/metronome-engine";
import { muteAtPassEnd } from "@/lib/native-loop-end";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** A native player that loops a file with `fileSeconds` of audio and starts late. */
function loopingPlayer(fileSeconds: number, startDelay = 0) {
  const startedAt = performance.now();
  return () => Math.max(0, (performance.now() - startedAt) / 1000 - startDelay) % fileSeconds;
}

describe("looping native player", () => {
  it.each([
    ["on time", 0],
    ["120 ms late", 0.12],
  ])("goes silent just before the next pass when it started %s", (_name, startDelay) => {
    const readPosition = loopingPlayer(4, startDelay);
    jest.advanceTimersByTime(500);
    let mutedAt = 0;
    const requested = performance.now();
    muteAtPassEnd({
      readPosition, passSeconds: 2, remainingSeconds: 1.5,
      mute: () => { mutedAt = (performance.now() - requested) / 1000 + 0.5 - startDelay; },
    });
    jest.advanceTimersByTime(3000);
    expect(mutedAt).toBeGreaterThan(1.9);
    expect(mutedAt).toBeLessThan(2);
  });

  it("stays audible when the stop is withdrawn", () => {
    const mute = jest.fn();
    muteAtPassEnd({ readPosition: loopingPlayer(4), passSeconds: 2, remainingSeconds: 2, mute })();
    jest.advanceTimersByTime(5000);
    expect(mute).not.toHaveBeenCalled();
  });
});

it("plays, mutes and plays the chosen number of measures, then stops", () => {
  const engine = new MetronomeEngine();
  engine.setBpm(240);
  engine.setBeatsPerMeasure(4);
  const measureMs = 1000;
  let volume = 0.7;
  const audio = {
    engine,
    outputOwner: { active: () => ({ setVolume: (next: number) => { volume = next; } }) },
    volumeRef: { current: 0.7 },
  } as unknown as FadeOutAudio;
  const { result } = renderHook(() => useFadeOutSession(true, (_section, key) => String(key)));
  engine.setOnMeasureComplete(() => result.current.advanceFadeOut(audio));
  const heard: boolean[] = [];
  act(() => {
    engine.start();
    result.current.beginFadeOut({ enabled: true, audibleN: 2, mutedM: 3, audibleK: 1 }, audio);
    for (let measure = 0; measure < 8; measure += 1) {
      jest.advanceTimersByTime(measureMs / 2);
      heard.push(engine.getIsRunning() && volume > 0);
      jest.advanceTimersByTime(measureMs / 2);
    }
  });
  expect(heard).toEqual([true, true, false, false, false, true, false, false]);
  engine.stop();
});
