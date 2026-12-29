import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import type { SoundMatch } from "@/hooks/useSoundMatch";
import { onAccentColor } from "@/lib/color-contrast";
import { MATCH_READINGS } from "@/lib/sync/match";
import { SOUND_OUTPUTS } from "@/lib/sync/own-delay";

export type MatchRole = "reference" | "member";

function Action({ label, onPress, testID, primary, disabled, selected }: {
  label: string; onPress: () => void; testID: string; primary?: boolean; disabled?: boolean; selected?: boolean;
}) {
  const { colors: C } = useTheme();
  const filled = primary || selected;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!selected }}
      style={({ pressed }) => [styles.action, {
        borderColor: filled ? C.accent : C.border,
        backgroundColor: filled ? C.accent : "transparent",
        opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
      }]}
    >
      <Text style={[styles.actionText, { color: filled ? onAccentColor(C.accent) : C.text }]}>{label}</Text>
    </Pressable>
  );
}

/** One phone's controls for matching by sound, shared by TOT and the ensemble room. */
export function SoundMatchPanel({ match, role, onRole, matchedMs, stale, disabled }: {
  match: SoundMatch;
  role: MatchRole | null;
  /** Absent when the role is fixed, as in a room. */
  onRole?: (role: MatchRole) => void;
  matchedMs: number | null;
  stale?: boolean;
  disabled?: boolean;
}) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const tr = (ko: string, en: string) => (language === "ko" ? ko : en);
  const busy = match.step !== "idle";
  const note = (text: string, testID?: string, color = C.textSecondary) => (
    <Text style={[styles.note, { color }]} testID={testID}>{text}</Text>
  );
  const signed = (ms: number) => `${ms > 0 ? "+" : ""}${Math.round(ms)} ms`;
  const progress = `${match.heard}/${MATCH_READINGS}`;

  return (
    <View style={styles.panel} testID="sound-match-panel">
      {onRole && (
        <View style={styles.row}>
          <Action label={tr("이 폰이 기준", "This phone leads")} testID="sound-match-reference"
            selected={role === "reference"} disabled={disabled} onPress={() => { match.stop(); onRole("reference"); }} />
          <Action label={tr("기준에 맞추기", "Match another phone")} testID="sound-match-member"
            selected={role === "member"} disabled={disabled} onPress={() => { match.stop(); onRole("member"); }} />
        </View>
      )}

      {role === "reference" && <>
        {note(match.step === "sounding"
          ? tr("신호음을 내고 있어요. 다른 폰을 가까이 두고 맞춰 주세요.", "Sounding. Hold the other phones close and match them.")
          : tr("이 폰만 신호음을 내요. 모두 맞춘 뒤 멈춰 주세요.", "Only this phone sounds. Stop it once everyone has matched."))}
        <Action primary label={match.step === "sounding" ? tr("신호음 멈추기", "Stop tones") : tr("신호음 내기", "Sound tones")}
          testID="sound-match-sound" disabled={disabled}
          onPress={() => { if (match.step === "sounding") match.stop(); else void match.soundAsReference(); }} />
      </>}

      {role === "member" && match.delays && <>
        <View style={styles.row}>
          {SOUND_OUTPUTS.map((output) => (
            <Action key={output} testID={`sound-match-output-${output}`} disabled={disabled}
              label={output === "speaker" ? tr("스피커", "Speaker") : tr("유선 이어폰", "Wired earphones")}
              selected={match.delays!.output === output} onPress={() => match.setOutput(output)} />
          ))}
        </View>

        {match.step === "measuring" ? <>
          {note(`${tr("내 폰의 소리 지연을 재는 중", "Measuring this phone's delay")} ${progress}`, "sound-match-progress")}
          <Action label={tr("취소", "Cancel")} testID="sound-match-cancel" onPress={match.stop} />
        </> : match.ownDelayMs === undefined ? <>
          {note(match.delays.output === "speaker"
            ? tr("먼저 내 폰의 소리 지연을 재요. 조용한 곳에서 소리를 키우고, 다른 폰은 신호음을 멈춰 주세요.",
              "Measure this phone's delay first. Turn the volume up somewhere quiet, with other phones silent.")
            : tr("먼저 이어폰의 소리 지연을 재요. 이어폰을 폰의 마이크에 바짝 대고, 다른 폰은 신호음을 멈춰 주세요.",
              "Measure the earphones' delay first. Hold one against the phone's microphone, with other phones silent."))}
          <Action primary label={tr("내 폰 지연 재기", "Measure this phone")} testID="sound-match-measure"
            disabled={disabled || busy} onPress={() => void match.measureOwn()} />
        </> : <>
          {match.step === "listening" ? <>
            {note(`${tr("기준 폰의 신호음을 듣는 중", "Listening to the leading phone")} ${progress}`, "sound-match-progress")}
            <Action label={tr("취소", "Cancel")} testID="sound-match-cancel" onPress={match.stop} />
          </> : (
            <Action primary={matchedMs === null || stale} label={matchedMs === null
              ? tr("듣고 자동으로 맞추기", "Listen and match") : tr("다시 맞추기", "Match again")}
              testID="sound-match-listen" disabled={disabled || match.step === "checking"} onPress={() => void match.match()} />
          )}
          {matchedMs !== null && match.step !== "listening" && <>
            {note(`${tr("자동 맞춤", "Matched")} ${signed(matchedMs)}`, "sound-match-result", C.text)}
            {stale && note(tr("폰 시계가 바뀌었어요. 다시 맞춰 주세요.", "The phone's clock changed. Match again."), "sound-match-stale", C.danger)}
            <Action label={match.step === "checking" ? tr("내 신호음 끄기", "Mute my tones") : tr("내 신호음도 켜고 들어 보기", "Sound mine too and listen")}
              testID="sound-match-check" disabled={disabled}
              onPress={() => { if (match.step === "checking") match.stop(); else void match.check(); }} />
            {match.step === "checking" && note(tr("두 소리가 하나로 들릴 때까지 1ms씩 조절하세요.", "Adjust by 1 ms until the two sounds become one."))}
          </>}
          {!busy && (
            <Pressable onPress={() => void match.measureOwn()} disabled={disabled} accessibilityRole="button"
              testID="sound-match-remeasure" style={styles.link}>
              <Text style={[styles.note, { color: C.textSecondary, textDecorationLine: "underline" }]}>
                {tr(`내 폰 지연 ${Math.round(match.ownDelayMs)} ms · 다시 재기`, `This phone's delay ${Math.round(match.ownDelayMs)} ms · Measure again`)}
              </Text>
            </Pressable>
          )}
        </>}
        {match.delays.output === "earphones" && note(tr("블루투스 이어폰은 지연이 계속 달라져서 맞출 수 없어요.", "Bluetooth earphones keep changing their delay, so they cannot be matched."))}
      </>}

      {match.problem && note(
        match.problem === "microphone"
          ? tr("마이크를 쓸 수 없어요. 마이크 권한을 확인해 주세요.", "The microphone is unavailable. Check its permission.")
          : match.problem === "notHeard"
            ? tr("신호음을 듣지 못했어요. 폰을 더 가까이 두고 소리를 키워 주세요.", "No tones were heard. Move closer and turn the volume up.")
            : tr("소리를 시작하지 못했어요. 다시 시도해 주세요.", "The sound could not start. Try again."),
        "sound-match-problem", C.danger)}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 8 },
  row: { flexDirection: "row", gap: 8 },
  action: {
    flexGrow: 1, flexShrink: 1, minHeight: 44, borderRadius: 10, borderWidth: 1,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 10, paddingVertical: 8,
  },
  actionText: { fontSize: 14, fontWeight: "600", textAlign: "center" },
  note: { fontSize: 13, lineHeight: 18 },
  link: { minHeight: 44, justifyContent: "center" },
});
