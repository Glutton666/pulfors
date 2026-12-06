import React from "react";
import { Text, TextInput, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { formatNoteMediaPercent, MAX_NOTE_MEDIA_RATE, MIN_NOTE_MEDIA_RATE, parseNoteMediaPercent } from "@/lib/note-media-speed";
import { Button, useVideoText } from "./NoteVideoControls";

export function NoteMediaSpeedControls({ mediaPercent, metronomePercent, syncRates, youtube, bpm, onRate, onSync }: {
  mediaPercent: string; metronomePercent: string; syncRates: boolean; youtube: boolean; bpm: number;
  onRate: (kind: "media" | "metronome", percent: string) => void;
  onSync: () => void;
}) {
  const { colors: C } = useTheme(), tr = useVideoText();
  const field = (kind: "media" | "metronome", title: string, percent: string, disabled = false) => {
    const rate = parseNoteMediaPercent(percent);
    const step = (amount: number) => onRate(kind, formatNoteMediaPercent(
      Math.max(MIN_NOTE_MEDIA_RATE, Math.min(MAX_NOTE_MEDIA_RATE, (rate ?? 1) + amount / 100))));
    return <View style={{ gap: 6 }}>
      <Text style={{ color: C.text, fontWeight: "600" }}>{title}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <Button text="−" label={`${title} −1%`} testID={`note-${kind}-rate-step--1`}
          disabled={disabled || rate !== null && rate <= MIN_NOTE_MEDIA_RATE} onPress={() => step(-1)} />
        <TextInput testID={`note-${kind}-rate-percent`} accessibilityLabel={title} value={percent}
          editable={!disabled} keyboardType="decimal-pad" maxLength={8}
          onChangeText={value => onRate(kind, value)}
          style={{ width: 88, minHeight: 44, borderRadius: 8, borderWidth: 1, borderColor: C.border,
            paddingHorizontal: 10, fontSize: 16, color: C.text, opacity: disabled ? 0.6 : 1 }} />
        <Text style={{ color: C.text }}>%</Text>
        <Button text="+" label={`${title} +1%`} testID={`note-${kind}-rate-step-1`}
          disabled={disabled || rate !== null && rate >= MAX_NOTE_MEDIA_RATE} onPress={() => step(1)} />
        {kind === "metronome" && <Text testID="note-metronome-effective-bpm" style={{ color: C.accent, fontWeight: "600" }}>
          {rate === null ? "—" : (bpm * rate).toFixed(1)} BPM
        </Text>}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <Button text="100%" disabled={disabled} testID={`note-${kind}-rate-reset`} onPress={() => onRate(kind, "100")} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {[-0.1, 0.1].map(amount => <Button key={amount} disabled={disabled}
          text={`${amount > 0 ? "+" : "−"}${Math.abs(amount)}%`}
          testID={`note-${kind}-rate-step-${amount}`} onPress={() => step(amount)} />)}
      </View>
      {disabled && <Text style={{ color: C.textSecondary, fontSize: 12 }}>
        {tr("직접 조절하려면 배속 동기화를 끄세요.", "Turn off speed sync to adjust this directly.")}
      </Text>}
      {rate === null && <Text accessibilityRole="alert" style={{ color: C.danger }}>
        {tr("25~400% 범위의 숫자를 입력하세요.", "Enter a number from 25 to 400%.")}
      </Text>}
    </View>;
  };
  return <View testID="note-media-speed-controls" style={{ gap: 14 }}>
    {youtube ? <View style={{ gap: 6 }}>
      <Text style={{ color: C.text, fontWeight: "600" }}>{tr("미디어 배속 조절", "Media playback speed")} · {mediaPercent}%</Text>
      <Text style={{ color: C.textSecondary }}>
        {tr("유튜브 배속은 위 미리보기 플레이어의 설정에서 직접 조절하세요. 현재 감지된 배속을 표시합니다. 큐 재생 시에도 플레이어에서 직접 설정해 주세요.",
          "Change YouTube speed directly in the preview player's settings above. The detected speed is shown here. Set it in the player again during queue playback.")}
      </Text>
    </View> : field("media", tr("미디어 배속 조절", "Media playback speed"), mediaPercent)}
    <Button testID="note-media-speed-sync" selected={syncRates}
      text={syncRates ? tr("배속 동기화 활성화", "Speed sync enabled") : tr("배속 동기화 비활성화", "Speed sync disabled")}
      onPress={onSync} />
    <Text style={{ color: C.textSecondary, fontSize: 12 }}>
      {syncRates ? youtube
        ? tr("유튜브에서 감지한 실제 배속에 메트로놈을 맞춥니다.", "The metronome follows YouTube's detected playback speed.")
        : tr("어느 배속을 조정해도 두 배속을 함께 변경합니다.", "Changing either speed updates both.")
        : tr("미디어와 메트로놈 배속을 각각 조절합니다.", "Adjust media and metronome speeds independently.")}
    </Text>
    {field("metronome", tr("현재 메트로놈 배속 조절", "Current metronome speed"), metronomePercent, youtube && syncRates)}
    <Text numberOfLines={1} style={{ color: C.textSecondary, fontSize: 12 }}>
      {tr("기준 BPM × 배속 비율 = 현재 BPM · 모든 마디에 적용", "Base BPM × speed ratio = current BPM · applies to every bar")}
    </Text>
  </View>;
}
