import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { ensurePermission } from "@/lib/permissions";
import { soundShiftMs } from "@/lib/sync/match";
import { loadOwnDelays, saveOwnDelays, type OwnDelays, type SoundOutput } from "@/lib/sync/own-delay";
import {
  listenForTones, measureOwnRoundTrip, SoundMatchError, startTones, type ToReference,
} from "@/lib/sync/sync-audio";

export type SoundMatchStep = "idle" | "sounding" | "measuring" | "listening" | "checking";
export type SoundMatchProblem = "microphone" | "notHeard" | "failed" | null;

/**
 * Drives one phone's side of matching by sound. `toReference` turns this
 * phone's performance clock into the clock the tones are sent by.
 */
export function useSoundMatch({ toReference, getShiftMs, onMatched }: {
  toReference: () => ToReference | null;
  /** This phone's whole adjustment, read again for every tone. */
  getShiftMs: () => number;
  onMatched: (shiftMs: number, output: SoundOutput) => void;
}) {
  const { t } = useLanguage();
  const [step, setStep] = useState<SoundMatchStep>("idle");
  const [heard, setHeard] = useState(0);
  const [problem, setProblem] = useState<SoundMatchProblem>(null);
  const [delays, setDelays] = useState<OwnDelays | null>(null);
  const run = useRef(0);
  const stopSound = useRef<(() => void) | null>(null);
  const latest = useRef({ toReference, getShiftMs, onMatched });
  latest.current = { toReference, getShiftMs, onMatched };

  const stop = useCallback(() => {
    run.current += 1;
    stopSound.current?.();
    stopSound.current = null;
    setStep("idle");
    setHeard(0);
  }, []);

  useEffect(() => {
    let mounted = true;
    void loadOwnDelays().then((value) => { if (mounted) setDelays((current) => current ?? value); });
    return () => {
      mounted = false;
      run.current += 1;
      stopSound.current?.();
      stopSound.current = null;
    };
  }, []);

  const updateDelays = useCallback((change: (value: OwnDelays) => OwnDelays) => {
    setDelays((current) => {
      if (!current) return current;
      const next = change(current);
      void saveOwnDelays(next);
      return next;
    });
  }, []);

  const begin = (next: SoundMatchStep) => {
    run.current += 1;
    stopSound.current?.();
    stopSound.current = null;
    setProblem(null);
    setHeard(0);
    setStep(next);
    const id = run.current;
    return () => id !== run.current;
  };

  const fail = (cancelled: () => boolean, error: unknown) => {
    if (cancelled()) return;
    const reason = error instanceof SoundMatchError ? error.reason : "failed";
    setProblem(reason === "cancelled" ? null : reason);
    setStep("idle");
  };

  const sound = async (next: "sounding" | "checking") => {
    const clock = latest.current.toReference();
    if (!clock) return;
    const cancelled = begin(next);
    try {
      const end = await startTones(clock, () => latest.current.getShiftMs());
      if (cancelled()) end();
      else stopSound.current = end;
    } catch (error) { fail(cancelled, error); }
  };

  const allowMicrophone = async () => {
    if (!await ensurePermission("mic", t)) throw new SoundMatchError("microphone");
  };

  const measureOwn = async () => {
    const output = delays?.output;
    if (!output) return;
    const cancelled = begin("measuring");
    try {
      await allowMicrophone();
      if (cancelled()) return;
      const result = await measureOwnRoundTrip({ isCancelled: cancelled, onProgress: setHeard });
      if (cancelled()) return;
      if (result.lateMs < 0) throw new SoundMatchError("notHeard");
      updateDelays((value) => ({ ...value, delays: { ...value.delays, [output]: result.lateMs } }));
      setStep("idle");
    } catch (error) { fail(cancelled, error); }
  };

  const match = async () => {
    const own = delays?.delays[delays.output];
    const clock = latest.current.toReference();
    if (!delays || own === undefined || !clock) return;
    const cancelled = begin("listening");
    try {
      await allowMicrophone();
      if (cancelled()) return;
      const result = await listenForTones({ toReference: clock, isCancelled: cancelled, onProgress: setHeard });
      if (cancelled()) return;
      latest.current.onMatched(soundShiftMs(result.lateMs, own), delays.output);
      setStep("idle");
    } catch (error) { fail(cancelled, error); }
  };

  return {
    step, heard, problem, delays, stop, updateDelays, measureOwn, match,
    ownDelayMs: delays?.delays[delays.output],
    setOutput: (output: SoundOutput) => { stop(); updateDelays((value) => ({ ...value, output })); },
    soundAsReference: () => sound("sounding"),
    check: () => sound("checking"),
  };
}

export type SoundMatch = ReturnType<typeof useSoundMatch>;
