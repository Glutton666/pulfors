import React, { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import type { useRhythmCalibration } from "@/hooks/useRhythmCalibration";
import { RhythmInputSurface } from "./RhythmInputSurface";
import { SetupWizard, type SetupStep } from "@/components/setup/SetupWizard";
import { useSetupDraft } from "@/hooks/useSetupDraft";

export function RhythmCalibrationPanel({ ko, calibration, offset, onOffset, onStart, onTap, disabled }: {
  ko: boolean; calibration: ReturnType<typeof useRhythmCalibration>; offset: string;
  onOffset: (value: string) => void; onReset: () => void; onStart: () => void; onTap: () => void; disabled: boolean;
}) {
  const { colors: C } = useTheme();
  const initialOffset = useRef(offset);
  const handledResult = useRef("");
  const [proposal, setProposal] = useState(offset);
  const [step, setStep] = useState(0);
  const [commitError, setCommitError] = useState("");
  const cancelRef = useRef(calibration.cancel);
  cancelRef.current = calibration.cancel;
  const proposalDraft = useSetupDraft<{ proposal: string; step: number }>({
    id: "rhythm-calibration",
    snapshot: { proposal, step },
    restore: value => { setProposal(value.proposal); setStep(Math.max(0, Math.min(3, value.step))); },
    validate: (value): value is { proposal: string; step: number } => !!value && typeof value === "object" &&
      typeof (value as {proposal?: unknown}).proposal === "string" && Number.isInteger((value as {step?: unknown}).step) &&
      (value as {step: number}).step >= 0 && (value as {step: number}).step <= 3,
  });
  const measuring = calibration.phase === "preparing" || calibration.phase === "playing";
  const countingIn = calibration.message.startsWith("count-in:");
  useEffect(() => {
    if (calibration.phase !== "done" || handledResult.current === calibration.message) return;
    handledResult.current = calibration.message;
    const measured = calibration.message.match(/[-+]?\d+/)?.[0];
    if (measured) setProposal(String(Number(measured)));
    setStep(2);
  }, [calibration.phase, calibration.message]);
  useEffect(() => {
    if (measuring) setStep(1);
  }, [measuring]);
  useEffect(() => () => { cancelRef.current(); }, []);
  useEffect(() => {
    if (disabled && measuring) cancelRef.current();
  }, [disabled, measuring]);
  const saveProposal = async () => {
    if (step !== 3 || !Number.isFinite(Number(proposal)) || !proposalDraft.ready) return;
    setCommitError("");
    try {
      await proposalDraft.clear();
      const applied = String(Math.max(-2000, Math.min(2000, Math.round(Number(proposal)))));
      onOffset(applied);
      initialOffset.current = applied;
      setProposal(applied);
    } catch (e) { setCommitError((ko ? "보정값을 저장하지 못했습니다. " : "Could not save calibration. ") + String(e)); }
  };
  const resultText = calibration.phase === "done"
    ? (ko ? `측정 제안: ${calibration.message}` : `Measured proposal: ${calibration.message}`)
    : calibration.phase === "error"
      ? calibration.message === "reference-failed"
        ? (ko ? "기준음을 재생하지 못했습니다. 기존 보정은 유지됩니다." : "Reference playback failed. Existing calibration is preserved.")
        : (ko ? `탭 ${calibration.count}/16 · 안정적인 결과가 아닙니다. 다시 측정하세요.` : `Taps ${calibration.count}/16 · the result was unstable. Please retry.`)
      : measuring
        ? countingIn ? `${ko ? "예비박" : "Count-in"} ${calibration.message.split(":")[1] ?? ""}`
          : `${ko ? "측정 탭" : "Measurement taps"} ${Math.min(calibration.count, 16)}/16`
        : (ko ? "현재 적용값은 저장 전까지 바뀌지 않습니다." : "The applied offset stays unchanged until you save.");
  const steps: SetupStep[] = [
    { id: "guide", title: ko ? "안내" : "Guide", summary: ko ? "예비박 4회, 기준에 맞춰 16회 탭" : "4 count-in beats, then 16 taps", content:
      <View style={{ gap: 12 }}>
        <Text style={{ color: C.text, fontSize: 15, lineHeight: 23 }}>
          {ko ? "기준음 준비가 끝나면 4회 예비박을 듣고, 이어지는 16박을 편한 손가락으로 탭하세요. 예비박에는 입력을 받지 않습니다." : "After the reference is ready, listen to four count-in beats, then tap along for 16 beats. Taps during count-in are ignored."}
        </Text>
        <Text style={{ color: C.textSecondary, lineHeight: 20 }}>
          {ko ? "이 값은 청취·입력 오차를 보정합니다. 물리적 출력 지연을 측정하는 값은 아니며 원본 시각은 유지됩니다." : "This estimates personal listening and input offset, not physical output latency. Original event times remain intact."}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <TextInput testID="rhythm-offset-input" accessibilityLabel={ko ? "제안 오프셋 ms" : "Proposed offset ms"}
            value={proposal} editable={!disabled && proposalDraft.ready}
            onChangeText={setProposal} onBlur={() => {
              const normalized = String(Number.isFinite(Number(proposal)) ? Math.max(-2000, Math.min(2000, Number(proposal))) : 0);
              if (normalized !== proposal) setProposal(normalized);
            }} keyboardType="numbers-and-punctuation"
            style={{ color: C.text, borderColor: C.border, borderWidth: 1, borderRadius: 8, padding: 10, minWidth: 92 }} />
          <Text style={{ color: C.textSecondary }}>{ko ? "ms · 저장 전 제안값" : "ms · unsaved proposal"}</Text>
        </View>
        <Pressable testID="rhythm-calibration-reference" accessibilityRole="button" disabled={disabled || measuring}
          onPress={() => { setStep(1); onStart(); }} style={{ minHeight: 48, padding: 12, justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: C.accent }}>
          <Text style={{ color: C.accent, fontWeight: "700" }}>{ko ? "기준음 듣기 시작" : "Start reference"}</Text>
        </Pressable>
        <Pressable testID="rhythm-calibration-manual" accessibilityRole="button" disabled={disabled || measuring}
          onPress={() => setStep(2)} style={{ minHeight: 44, justifyContent: "center", padding: 10 }}>
          <Text style={{ color: C.textSecondary }}>{ko ? "측정 없이 수동 조정" : "Adjust manually without measurement"}</Text>
        </Pressable>
        <RhythmInputSurface testID="rhythm-calibration-tap" label={ko ? "눌러서 기준음 시작" : "Tap to start reference"}
          disabled={disabled || measuring} onDown={onStart} onUp={() => {}}
          style={{ backgroundColor: C.accent, borderRadius: 12, minHeight: 64, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: C.background, fontWeight: "700" }}>{ko ? "측정 시작" : "Start calibration"}</Text>
        </RhythmInputSurface>
      </View> },
    { id: "measure", title: ko ? "예비박과 탭 측정" : "Count-in & tap", summary: `${Math.min(calibration.count, 16)}/16`, content:
      <View style={{ gap: 9 }}>
        <TextInput testID="rhythm-offset-input" accessibilityLabel={ko ? "제안 오프셋 ms" : "Proposed offset ms"}
          value={proposal} editable={!disabled && proposalDraft.ready} onChangeText={setProposal}
          onBlur={() => {
            const normalized = String(Number.isFinite(Number(proposal)) ? Math.max(-2000, Math.min(2000, Number(proposal))) : 0);
            if (normalized !== proposal) setProposal(normalized);
          }} keyboardType="numbers-and-punctuation"
          style={{ color: C.text, borderColor: C.border, borderWidth: 1, borderRadius: 8, padding: 10, minWidth: 92 }} />
        <Text testID="rhythm-calibration-status" accessibilityLiveRegion="polite" style={{ color: C.textSecondary, fontSize: 12 }}>{resultText}</Text>
        <RhythmInputSurface testID="rhythm-calibration-tap" label={countingIn
          ? (ko ? "예비박을 듣고 기다리세요" : "Listen to the count-in")
          : (ko ? "기준음에 맞춰 탭" : "Tap with the reference")}
          disabled={disabled || !measuring || countingIn || calibration.count >= 16}
          onDown={measuring && !countingIn ? onTap : () => {}}
          onUp={() => {}}
          style={{ backgroundColor: C.accent, borderRadius: 12, minHeight: 72, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: C.background, fontWeight: "700" }}>
            {countingIn ? (ko ? "예비박 듣기" : "Listen to count-in") : `${ko ? "탭" : "Tap"} · ${Math.min(calibration.count, 16)}/16`}
          </Text>
        </RhythmInputSurface>
        {(calibration.phase === "error" || calibration.phase === "idle") && <Pressable accessibilityRole="button" disabled={disabled}
          onPress={() => { setStep(0); onStart(); setStep(1); }} style={{ minHeight: 44, justifyContent: "center", padding: 10 }}>
          <Text style={{ color: C.accent }}>{ko ? "다시 측정" : "Measure again"}</Text>
        </Pressable>}
      </View> },
    { id: "result", title: ko ? "결과와 수동 조정" : "Result & manual adjustment", summary: `${proposal} ms`, content:
      <View style={{ gap: 12 }}>
        <Text testID="rhythm-calibration-status" accessibilityLiveRegion="polite" style={{ color: C.textSecondary }}>{resultText}</Text>
        <Text testID="rhythm-calibration-current-offset" style={{ color: C.textSecondary }}>
          {ko ? `현재 적용값 ${offset} ms` : `Currently applied: ${offset} ms`}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <TextInput testID="rhythm-offset-input" accessibilityLabel={ko ? "제안 오프셋 ms" : "Proposed offset ms"}
            value={proposal} editable={!disabled && proposalDraft.ready} onChangeText={setProposal} keyboardType="numbers-and-punctuation"
            style={{ color: C.text, borderColor: C.border, borderWidth: 1, borderRadius: 8, padding: 10, minWidth: 92 }} />
          <Text style={{ color: C.textSecondary }}>{ko ? "ms · 저장 전 제안값" : "ms · unsaved proposal"}</Text>
          <Pressable testID="rhythm-calibration-reset" accessibilityRole="button" disabled={disabled}
            onPress={() => setProposal("0")} style={{ padding: 10 }}><Text style={{ color: C.text }}>{ko ? "0으로" : "Reset proposal"}</Text></Pressable>
        </View>
      </View> },
  ];
  return <SetupWizard testID="rhythm-calibration-wizard" steps={steps} step={step} onStepChange={next => {
    if (!measuring) {
      proposalDraft.resume();
      setStep(next);
      if (step === 0 && next === 1 && calibration.phase !== "done") onStart();
    }
  }} onComplete={() => {
    if (step === 0) { setStep(1); onStart(); }
    else if (step === 1 && calibration.phase === "done") setStep(2);
    else void saveProposal();
  }} onDiscard={() => {
    void proposalDraft.clear({ resume: true }).then(() => { setProposal(initialOffset.current); setStep(0); setCommitError(""); })
      .catch(e => setCommitError((ko ? "임시본을 버리지 못했습니다. " : "Could not discard draft. ") + String(e)));
  }} completeLabel={step === 0 ? (ko ? "측정 시작" : "Begin measurement") : step === 1 ? (ko ? "결과 보기" : "Review result") : (ko ? "저장" : "Save")}
    busy={disabled || !proposalDraft.ready || !!proposalDraft.error || measuring} error={commitError || (proposalDraft.error ? (ko ? "임시 보정값을 저장하지 못했습니다." : "Could not save calibration draft.") : calibration.phase === "error" ? resultText : undefined)}
    draftLoadFailed={proposalDraft.error === "draft-load"}
    review={<View testID="rhythm-calibration-wizard-review" style={{ gap: 8 }}>
      <Text style={{ color: C.textSecondary }}>{ko ? `현재 보정 ${initialOffset.current} ms → 제안 ${proposal} ms` : `Current ${initialOffset.current} ms → proposed ${proposal} ms`}</Text>
      <Text style={{ color: C.textSecondary }}>{ko ? "완료를 누르면 이 제안값을 적용합니다." : "Finish applies this proposed value."}</Text>
    </View>} />;
}
