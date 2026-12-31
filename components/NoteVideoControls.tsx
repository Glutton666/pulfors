import React, { useCallback, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatVideoPosition, getNoteMediaVolume, isNoteAudioSource, type NoteVideoSource, type VideoDriver, type VideoReading } from "@/lib/note-video";
import type { NoteVideoPlayback } from "@/hooks/useNoteVideoPlayback";
import { NoteVideoPlayer } from "./NoteVideoPlayer";
import { noteMediaRate } from "@/lib/note-media-speed";

export function useVideoText() {
  const { language } = useLanguage();
  return useCallback((ko: string, en: string) => language === "ko" ? ko : en, [language]);
}

export function Button({ text, onPress, selected, disabled, testID, label }: {
  text: string; onPress: () => void; selected?: boolean; disabled?: boolean; testID?: string; label?: string;
}) {
  const { colors: C } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected }} disabled={disabled}
    testID={testID} onPress={onPress} style={[s.button, { borderColor: selected ? C.accent : C.border,
      backgroundColor: selected ? `${C.accent}20` : C.surface, opacity: disabled ? 0.45 : 1 }]}>
    <Text style={{ color: selected ? C.accent : C.text, fontSize: 13, fontWeight: "600" }}>{text}</Text>
  </Pressable>;
}

export function MediaVolumeControl({ volume, onChange, metronome = false }: { volume: number; onChange: (volume: number) => void; metronome?: boolean }) {
  const tr = useVideoText();
  const { colors: C } = useTheme();
  const percent = Math.round(volume * 100);
  const [editingEmpty, setEditingEmpty] = useState(false);
  const label = metronome ? tr("메트로놈 볼륨", "Metronome volume") : tr("첨부 미디어 볼륨", "Attachment volume");
  const step = (delta: number) => {
    setEditingEmpty(false);
    onChange(Math.min(100, Math.max(0, percent + delta)) / 100);
  };
  return <View style={[s.row, { flexWrap: "wrap" }]}>
    <Text style={{ color: C.textSecondary }}>{label}</Text>
    <View style={s.row}>
      <Button text="−" label={metronome ? tr("메트로놈 볼륨 낮추기", "Decrease metronome volume") : tr("첨부 미디어 볼륨 낮추기", "Decrease attachment volume")} disabled={percent === 0} onPress={() => step(-10)} />
      <TextInput testID={metronome ? "note-metronome-volume" : "note-media-volume"} accessibilityLabel={label}
        value={editingEmpty ? "" : String(percent)} inputMode="numeric" maxLength={3} selectTextOnFocus
        onBlur={() => setEditingEmpty(false)}
        onChangeText={(text) => {
          if (!/^\d{0,3}$/.test(text)) return;
          setEditingEmpty(text === "");
          if (text !== "") onChange(Math.min(100, Number(text)) / 100);
        }}
        style={[s.input, { width: 58, minWidth: 58, textAlign: "center", color: C.text, borderColor: C.border, backgroundColor: C.background }]} />
      <Text style={{ color: C.textSecondary }}>%</Text>
      <Button text="+" label={metronome ? tr("메트로놈 볼륨 높이기", "Increase metronome volume") : tr("첨부 미디어 볼륨 높이기", "Increase attachment volume")} disabled={percent === 100} onPress={() => step(10)} />
    </View>
  </View>;
}

export function Timeline({ reading, seek, disabled }: { reading: VideoReading; seek: (seconds: number) => void; disabled?: boolean }) {
  const tr = useVideoText();
  const { colors: C } = useTheme();
  const width = useRef(1);
  const dur = reading.duration;
  return <View style={s.row}>
    <Button text="−5s" disabled={disabled || !dur} onPress={() => seek(reading.seconds - 5)} />
    <Pressable accessibilityRole="adjustable" accessibilityLabel={tr("영상 위치", "Video position")}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      accessibilityValue={{ min: 0, max: Math.round(dur), now: Math.round(reading.seconds) }}
      onAccessibilityAction={({ nativeEvent }) => seek(reading.seconds + (nativeEvent.actionName === "increment" ? 5 : -5))}
      disabled={disabled || !dur} onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; }}
      onPress={(e) => seek(Math.max(0, Math.min(1, e.nativeEvent.locationX / width.current)) * dur)}
      style={{ flex: 1, minWidth: 75, minHeight: 36, justifyContent: "center", gap: 3 }}>
      <View pointerEvents="none" style={{ height: 4, borderRadius: 3, backgroundColor: C.border }}>
        <View style={{ height: 4, borderRadius: 3, backgroundColor: C.accent,
          width: `${dur ? Math.min(100, reading.seconds / dur * 100) : 0}%` }} />
      </View>
      <Text pointerEvents="none" style={{ color: C.textSecondary, fontSize: 11, textAlign: "center", fontVariant: ["tabular-nums"] }}>
        {formatVideoPosition(reading.seconds)} / {dur ? formatVideoPosition(dur) : "—"}
      </Text>
    </Pressable>
    <Button text="+5s" disabled={disabled || !dur} onPress={() => seek(reading.seconds + 5)} />
  </View>;
}

export function OpenYouTube({ source }: { source: NoteVideoSource }) {
  const tr = useVideoText();
  const { colors: C } = useTheme();
  const [failed, setFailed] = useState(false);
  if (source.kind !== "youtube") return null;
  const url = `https://www.youtube.com/watch?v=${source.videoId}`;
  return <View><Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(url).catch(() => setFailed(true)); }}>
    <Text style={{ color: C.accent, fontSize: 13, paddingVertical: 6 }}>{tr("유튜브에서 열기 (동기화 없음)", "Open in YouTube (not synced)")}</Text>
  </Pressable>{failed && <Text selectable style={{ color: C.textSecondary }}>{url}</Text>}</View>;
}


export function NoteVideoStage({ session, driver, reading, seek, compact, children, companion, omitPlayer = false }: {
  session: NoteVideoPlayback;
  driver: (key: number, handle: VideoDriver | null) => void;
  reading: (key: number, state: VideoReading) => void;
  seek: (seconds: number) => void;
  compact: boolean;
  children?: React.ReactNode;
  companion?: React.ReactNode;
  omitPlayer?: boolean;
}) {
  const tr = useVideoText();
  const { colors: C } = useTheme();
  const key = session.key;
  const setDriver = useCallback((handle: VideoDriver | null) => driver(key, handle), [driver, key]);
  const setReading = useCallback((state: VideoReading) => reading(key, state), [reading, key]);
  const phase = session.reading.phase;
  const audioOnly = isNoteAudioSource(session.video.source);
  const status = session.countBeat !== null
    ? tr(`예비박 ${session.countBeat}`, `Count-in ${session.countBeat}`)
    : session.paused || phase === "paused" ? tr("일시정지", "Paused")
    : session.alignmentWaiting ? tr("사이클 끝에 맞춰 다시 시작할게요.", "Waiting for the cycle boundary to restart.")
    : phase === "blocked" ? tr("재생이 차단됐어요. 재생 버튼이나 영상의 ▶를 눌러 주세요.", "Playback was blocked. Press play here or in the video.")
    : phase === "error" ? tr("재생할 수 없어요. 첨부 파일·링크·시작 위치를 확인하세요.", "Could not play the attachment. Check the source and start time.")
    : phase === "loading" || phase === "buffering" || phase === "seeking" ? (audioOnly ? tr("음원 준비 중…", "Waiting for audio…") : tr("영상 준비 중…", "Waiting for video…"))
    : session.preparingBuffer ? (audioOnly ? tr("음원 시작 구간을 준비 중…", "Preparing the audio start…") : tr("영상 시작 구간을 미리 불러오는 중…", "Preloading the video start…"))
    : null;
  // Beside the timeline in landscape, so that pausing doesn't shrink the video.
  const inline = compact && omitPlayer && phase !== "error" && phase !== "blocked";
  const statusLabel = status && <Text testID="note-video-status" accessibilityLiveRegion="polite" numberOfLines={inline ? 2 : undefined}
    style={{ ...(inline && { fontSize: 12, maxWidth: "30%" }), color: phase === "error" ? C.danger : C.textSecondary }}>
    {status}
  </Text>;
  return <View style={omitPlayer ? [s.stageFooter, compact && s.compactFooter] : s.stage} testID="note-video-stage">
    {!omitPlayer && (companion ? <View style={{ flex: 1, minHeight: 0, flexDirection: compact ? "row" : "column", gap: 8 }}>
      <NoteVideoPlayer source={session.video.source} playbackRate={noteMediaRate(session.video.mediaRate)} volume={getNoteMediaVolume(session.video.volume)} onDriver={setDriver} onReading={setReading} />
      {companion}
    </View> : <NoteVideoPlayer source={session.video.source} playbackRate={noteMediaRate(session.video.mediaRate)} volume={getNoteMediaVolume(session.video.volume)} onDriver={setDriver} onReading={setReading} />)}
    {!inline && statusLabel}
    <View style={s.row}>
      {inline && statusLabel}
      <View style={{ flex: 1, minWidth: 0 }}><Timeline reading={session.reading} seek={seek} disabled={session.countBeat !== null || session.alignmentWaiting} /></View>
    </View>
    {children}
    {!compact && session.video.source.kind === "youtube" && <Text style={{ color: C.textSecondary, fontSize: 12 }}>
      {tr("유튜브 배속은 플레이어 설정에서 직접 조절하세요.", "Change YouTube speed directly in the player's settings.")}
    </Text>}
    {(phase === "error" || phase === "blocked") && <OpenYouTube source={session.video.source} />}
  </View>;
}

const s = StyleSheet.create({
  stage: { flex: 1, minHeight: 0, gap: 8, padding: 10 },
  stageFooter: { gap: 8, paddingHorizontal: 10, paddingBottom: 10, paddingTop: 8 },
  compactFooter: { paddingTop: 4, paddingBottom: 0 },
  overlay: { flex: 1, justifyContent: "center", alignItems: "center", padding: 12, backgroundColor: "#0009" },
  card: { width: "100%", maxWidth: 560, maxHeight: "94%", borderWidth: 1, borderRadius: 16, padding: 14, gap: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  button: { minHeight: 36, paddingHorizontal: 10, paddingVertical: 7, justifyContent: "center", alignItems: "center", borderWidth: 1, borderRadius: 8 },
  input: { minHeight: 38, minWidth: 64, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, fontSize: 14 },
});
