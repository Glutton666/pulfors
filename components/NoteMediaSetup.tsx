import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, TextInput, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useSetupDraft } from "@/hooks/useSetupDraft";
import { useMediaSetupPreview } from "@/hooks/useMediaSetupPreview";
import { activeStorageProfile } from "@/lib/profile-storage";
import { discardUncommittedNoteVideo, pickNoteMedia } from "@/lib/note-video-files";
import { formatVideoPosition, getNoteMediaVolume, INITIAL_VIDEO_READING, isNoteAudioSource, isNoteVideoAssetId,
  parseVideoPosition, parseYouTubeVideo, readNoteVideo, type NoteVideoAttachment, type NoteVideoSource, type VideoDriver, type VideoReading } from "@/lib/note-video";
import type { PracticeEntry } from "@/lib/storage";
import { SetupWizard } from "./setup/SetupWizard";
import { SettingsGroup } from "./setup/SettingsGroup";
import { Button, MediaVolumeControl, OpenYouTube, Timeline, useVideoText } from "./NoteVideoControls";
import { NoteVideoPlayer } from "./NoteVideoPlayer";
import { NoteMediaSpeedControls } from "./NoteMediaSpeedControls";
import { formatNoteMediaPercent, isNoteMediaRate, noteMediaRate, parseNoteMediaPercent } from "@/lib/note-media-speed";
import { MetronomeEngine } from "@/lib/metronome-engine";
import { applyEntryToEngine } from "@/lib/practice-entry-helpers";
import { getAdjacentCycleEnds, getCycleBoundaryDistances } from "@/lib/note-cycle-position";

type MediaDraft = {
  source?: NoteVideoSource; link: string; start: string; first: string; end: string;
  loopAlignment: "immediate" | "cycle";
  count: number; offset: string; volume: number; metronomeVolume: number; step: number; assets: string[];
  mediaPercent?: string; metronomePercent?: string; syncRates?: boolean;
};
function isDraft(value: unknown): value is MediaDraft {
  if (!value || typeof value !== "object") return false;
  const d = value as MediaDraft;
  const legacyEnd = (value as MediaDraft & { loopEnd?: unknown }).loopEnd;
  return [d.link, d.start, d.first, d.offset].every(s => typeof s === "string") &&
    (d.end === undefined || typeof d.end === "string") &&
    (legacyEnd === undefined || typeof legacyEnd === "string") &&
    (d.loopAlignment === undefined || d.loopAlignment === "immediate" || d.loopAlignment === "cycle") &&
    Number.isInteger(d.step) && d.step >= 0 && d.step <= 2 &&
    Number.isInteger(d.count) && d.count >= 0 && d.count <= 16 &&
    [d.volume, d.metronomeVolume].every(n => Number.isFinite(n) && n >= 0 && n <= 1) &&
    Array.isArray(d.assets) && d.assets.every(isNoteVideoAssetId) &&
    [d.mediaPercent, d.metronomePercent].every(v => v === undefined || typeof v === "string" && v.length <= 12) &&
    (d.syncRates === undefined || typeof d.syncRates === "boolean") &&
    (!d.source || !!readNoteVideo({ source: d.source, startSeconds: 0, firstBeatSeconds: 0, countInMeasures: 0, offsetMs: 0 }));
}
export function NoteMediaSetup({ label, video, entry, draftId, soundSet = "classic", masterVolume = 1, denominator = 4, onClose, onSave }: {
  label: string; video?: NoteVideoAttachment; entry: PracticeEntry; draftId: string;
  soundSet?: string; masterVolume?: number; denominator?: 2 | 4 | 8;
  onClose: () => void; onSave: (video?: NoteVideoAttachment) => void;
}) {
  const tr = useVideoText(), { colors: C } = useTheme();
  const { height } = useWindowDimensions();
  const [draft, setDraft] = useState<MediaDraft>(() => ({
    source: video?.source, link: video?.source.kind === "youtube" ? `https://www.youtube.com/watch?v=${video.source.videoId}` : "",
    start: formatVideoPosition(video?.startSeconds ?? 0), first: formatVideoPosition(video?.firstBeatSeconds ?? 0),
    end: video?.endSeconds === undefined ? "" : formatVideoPosition(video.endSeconds),
    loopAlignment: video?.loopAlignment ?? "cycle",
    count: 0, offset: String(video?.offsetMs ?? 0),
    volume: getNoteMediaVolume(video?.volume), metronomeVolume: getNoteMediaVolume(video?.metronomeVolume), step: 0, assets: [],
    mediaPercent: formatNoteMediaPercent(noteMediaRate(video?.mediaRate)),
    metronomePercent: formatNoteMediaPercent(video?.syncRates !== false ? noteMediaRate(video?.mediaRate) : noteMediaRate(video?.metronomeRate)),
    syncRates: video?.syncRates !== false,
  }));
  const [reading, setReading] = useState<VideoReading>(INITIAL_VIDEO_READING);
  const [picking, setPicking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const driver = useRef<VideoDriver | null>(null), mounted = useRef(true);
  const profile = useRef(activeStorageProfile());
  const persistence = useSetupDraft({ id: `note-media:${draftId}`, snapshot: draft,
    restore: value => {
      const legacyEnd = (value as MediaDraft & { loopEnd?: string }).loopEnd;
      setDraft({ ...value, end: value.end ?? legacyEnd ?? "", loopAlignment: value.loopAlignment ?? "cycle" });
    },
    validate: isDraft });
  const preview = useMediaSetupPreview(entry, soundSet, denominator, masterVolume, draft.metronomeVolume);
  const schedule = useMemo(() => {
    const engine = new MetronomeEngine();
    applyEntryToEngine(engine, entry, denominator);
    return engine.getScheduleInfo();
  }, [entry, denominator]);
  const { stop: stopPreview, onDriver: registerDriver, onReading: registerReading } = preview;
  const stop = useCallback(() => { stopPreview(); driver.current?.pause(); }, [stopPreview]);
  const onDriver = useCallback((handle: VideoDriver | null) => {
    driver.current = handle; registerDriver(handle);
  }, [registerDriver]);
  const onReading = useCallback((state: VideoReading) => {
    setReading(state); registerReading(state);
    if (isNoteMediaRate(state.rate) && !["loading", "error", "blocked"].includes(state.phase)) {
      const percent = formatNoteMediaPercent(state.rate);
      setDraft(d => d.source?.kind !== "youtube" ||
        (d.mediaPercent === percent && (d.syncRates === false || d.metronomePercent === percent))
        ? d : { ...d, mediaPercent: percent, ...(d.syncRates !== false ? { metronomePercent: percent } : {}) });
    }
  }, [registerReading]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; driver.current?.pause(); }; }, []);
  const change = (patch: Partial<MediaDraft>) => setDraft(d => ({ ...d, ...patch }));
  const source = draft.source;
  const mediaPercent = draft.mediaPercent ?? "100", metronomePercent = draft.metronomePercent ?? "100";
  const mediaRate = parseNoteMediaPercent(mediaPercent), metronomeRate = parseNoteMediaPercent(metronomePercent);
  const ratesValid = mediaRate !== null && metronomeRate !== null;
  const changeRate = (kind: "media" | "metronome", percent: string) => {
    stop();
    setDraft(d => ({ ...d,
      ...(d.syncRates !== false ? { mediaPercent: percent, metronomePercent: percent }
        : kind === "media" ? { mediaPercent: percent } : { metronomePercent: percent }) }));
  };
  const start = parseVideoPosition(draft.start), first = parseVideoPosition(draft.first);
  const chosenEnd = draft.end.trim() ? parseVideoPosition(draft.end) : undefined;
  const mediaEnd = chosenEnd ?? (draft.end.trim() ? null : reading.duration || undefined);
  const linkId = draft.link.trim() ? parseYouTubeVideo(draft.link) : null;
  const validSource = !!source && (!draft.link.trim() || source.kind === "youtube" && source.videoId === linkId);
  const positionValid = validSource && start !== null && first !== null &&
    (!reading.duration || start < reading.duration && first < reading.duration) &&
    (!draft.end.trim() || (chosenEnd !== null && chosenEnd !== undefined && start !== null &&
      chosenEnd > start && (!reading.duration || chosenEnd <= reading.duration)));
  const offsetValid = /^[+-]?\d{1,3}$/.test(draft.offset.trim()) && Math.abs(Number(draft.offset)) <= 500;
  const attachment = (): NoteVideoAttachment | undefined => positionValid && offsetValid && ratesValid ? readNoteVideo({
    source, startSeconds: start, firstBeatSeconds: first,
    ...(chosenEnd !== undefined && chosenEnd !== null ? { endSeconds: chosenEnd } : {}),
    loopAlignment: draft.loopAlignment, countInMeasures: 0,
    offsetMs: Number(draft.offset), volume: draft.volume, metronomeVolume: draft.metronomeVolume,
    mediaRate, metronomeRate, syncRates: draft.syncRates !== false,
  }) : undefined;
  const changeSource = (next: NoteVideoSource) => {
    stop(); setReading(INITIAL_VIDEO_READING); setError("");
    setDraft(d => ({ ...d, source: next, assets: next.kind === "file" && !d.assets.includes(next.assetId) ? [...d.assets, next.assetId] : d.assets }));
  };
  const pick = async (kind: "video" | "audio") => {
    stop(); setPicking(true);
    try {
      const file = await pickNoteMedia(kind);
      if (file) {
        if (!mounted.current) await discardUncommittedNoteVideo(file.assetId, profile.current);
        else { changeSource(file); change({ link: "" }); }
      }
    } catch { setError(tr("파일을 불러오지 못했어요. 지원 형식과 150 MB 제한을 확인하세요.", "Could not import. Check the file format and 150 MB limit.")); }
    finally { if (mounted.current) setPicking(false); }
  };
  const run = async (action: () => Promise<void>) => {
    stop(); setBusy(true); setError("");
    try { await action(); }
    catch { if (mounted.current) setError(tr("변경을 보관하지 못했어요. 다시 시도하세요.", "Could not retain your changes. Try again.")); }
    finally { if (mounted.current) setBusy(false); }
  };
  const close = () => { if (!picking && !busy) void run(async () => { await persistence.flush(); onClose(); }); };
  const clearUnused = async (keep?: string) => {
    for (const asset of draft.assets) if (asset !== keep && !(video?.source.kind === "file" && asset === video.source.assetId)) {
      await discardUncommittedNoteVideo(asset, profile.current);
    }
  };
  const commit = () => {
    const next = attachment();
    if (!next) { setError(tr("첨부와 위치·보정값을 확인하세요.", "Check the attachment, positions and offset.")); return; }
    void run(async () => {
      await clearUnused(next.source.kind === "file" ? next.source.assetId : undefined);
      await persistence.clear();
      onSave(next);
    });
  };
  const input = { color: C.text, borderColor: C.border, borderWidth: 1, borderRadius: 8,
    paddingHorizontal: 10, minHeight: 44, fontSize: 14 } as const;
  const field = (title: string, value: string, property: "start" | "first" | "end", id: string) => {
    const placeholder = property === "end"
      ? (reading.duration
        ? tr(`비우면 미디어 끝 (${formatVideoPosition(reading.duration)})`, `Empty = media end (${formatVideoPosition(reading.duration)})`)
        : tr("비우면 미디어 끝", "Empty = media end"))
      : "0:00";
    return <View style={{ gap: 5 }}>
      <Text style={{ color: C.textSecondary }}>{title}</Text>
      <TextInput testID={id} accessibilityLabel={title} value={value} editable={persistence.ready}
        onChangeText={value => { stop(); change({ [property]: value }); }} style={input} placeholder={placeholder} placeholderTextColor={C.textTertiary} />
      {property !== "end" && <Button text={property === "start" ? tr("현재 위치를 연습 시작으로", "Use current time as start") : tr("현재 위치를 첫 박으로", "Use current time as first beat")}
        disabled={!reading.duration} onPress={() => { stop(); change({ [property]: formatVideoPosition(reading.seconds) }); }} />}
      {property === "end" && <Button text={tr("현재 위치를 끝 지점으로", "Use current time as end")}
        disabled={!reading.duration || start === null || reading.seconds <= start} onPress={() => { stop(); change({ end: formatVideoPosition(reading.seconds) }); }} />}
    </View>;
  };
  const speedRatio = (draft.syncRates === false ? metronomeRate ?? 1 : mediaRate ?? 1) / (mediaRate ?? 1);
  const cyclePosition = (seconds: number | undefined) => {
    if (seconds === undefined || first === null || !schedule.durationMs) return null;
    if (seconds < first) return { beforeMs: (first - seconds) * 1000 * speedRatio };
    const elapsedMs = (seconds - first) * 1000 * speedRatio;
    const boundaries = getCycleBoundaryDistances(elapsedMs, schedule.durationMs);
    if (!boundaries) return null;
    const cycleIndex = Math.floor(elapsedMs / schedule.durationMs);
    const withinCycle = boundaries.positionMs;
    const mainBeats = schedule.ticks.filter(tick => tick.isMainBeat);
    let beat = 0;
    for (const tick of mainBeats) {
      if (tick.time > withinCycle) break;
      beat = tick.beat;
    }
    return { beforeMs: undefined, cycle: cycleIndex + 1, beat: beat + 1, withinCycle, duration: schedule.durationMs,
      previousBoundary: boundaries.previousMs, remaining: boundaries.nextMs, aligned: boundaries.aligned };
  };
  const startPosition = cyclePosition(start ?? undefined);
  const endPosition = cyclePosition(mediaEnd ?? undefined);
  const endCycleNeighbors = mediaEnd !== undefined && mediaEnd !== null && first !== null && schedule.durationMs
    ? getAdjacentCycleEnds({
      mediaSeconds: mediaEnd,
      firstBeatSeconds: first,
      cycleDurationMs: schedule.durationMs,
      speedRatio,
      startSeconds: start ?? undefined,
      maxSeconds: reading.duration || undefined,
    })
    : null;
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: "#0009", padding: 12, justifyContent: "center", alignItems: "center" }}>
      <View style={{ height: "96%", width: "100%", maxWidth: 560, minHeight: 0, backgroundColor: C.background,
        borderColor: C.border, borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontSize: 19, fontWeight: "700" }}>{tr("영상·음원 첨부", "Video and audio attachment")}</Text>
            <Text style={{ color: C.textSecondary }} numberOfLines={1}>{label}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={tr("닫기", "Close")} onPress={close}
            disabled={busy || picking} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" }}>
            <Ionicons name="close" size={24} color={C.textSecondary} />
          </Pressable>
        </View>
        {source?.kind === "file" && !isNoteAudioSource(source) && <Text numberOfLines={1} style={{ color: C.textSecondary }}>{source.name}</Text>}
        {source && <View style={{ height: isNoteAudioSource(source) ? 65 : Math.min(180, height * 0.22) }}>
          <NoteVideoPlayer source={source} volume={draft.volume} playbackRate={mediaRate ?? 1} onDriver={onDriver} onReading={onReading} />
        </View>}
        <SetupWizard testID="note-media-setup" step={draft.step}
          draftLoadFailed={persistence.error === "draft-load"}
          busy={!persistence.ready || picking || busy || preview.preparing}
          onStepChange={step => { stop(); change({ step }); setError(""); }}
          error={error || (persistence.error ? tr("임시 입력을 보관하지 못했어요. 다시 열거나 재시도하세요.", "Could not retain the draft. Reopen or retry.") :
            preview.failed ? tr("미리듣기 소리를 준비하지 못했어요. 다시 시도하세요.", "Could not prepare preview audio. Try again.") : "")}
          onComplete={commit} completeLabel={tr("큐에 적용", "Apply to queue")}
          onDiscard={() => { void run(async () => { await persistence.clear(); await clearUnused(); onClose(); }); }}
          review={video ? <Button text={tr("첨부 제거", "Remove attachment")} onPress={() => {
            void run(async () => { await persistence.clear(); await clearUnused(); onSave(undefined); });
          }} /> : undefined}
          steps={[
            { id: "positions", title: tr("미디어와 시작 위치", "Media and positions"), valid: positionValid,
               summary: `${source?.kind === "file" ? source.name : draft.link}\n${draft.start} → ${draft.first} · ${draft.end || tr("미디어 끝", "media end")}`, content: <>
                <TextInput testID="note-video-link" accessibilityLabel={tr("유튜브 링크", "YouTube link")} value={draft.link}
                  onChangeText={link => change({ link })} editable={persistence.ready} autoCapitalize="none" autoCorrect={false}
                  placeholder={tr("유튜브 링크", "YouTube link")} placeholderTextColor={C.textTertiary} style={input} />
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Button text={tr("링크 미리보기", "Preview link")} testID="note-video-preview-link" disabled={!persistence.ready}
                    onPress={() => {
                      if (linkId) {
                        const keepAudioOnly = source?.kind === "youtube" && source.audioOnly === true;
                        changeSource({ kind: "youtube", videoId: linkId, ...(keepAudioOnly ? { audioOnly: true } : {}) });
                      } else {
                        setError(tr("유효한 유튜브 링크를 입력하세요.", "Enter a valid YouTube link."));
                      }
                    }} />
                  <Button
                    text={tr("유튜브 음원만", "YouTube audio only")}
                    testID="note-video-youtube-audio-only"
                    selected={source?.kind === "youtube" && source.audioOnly === true}
                    disabled={!persistence.ready || (!linkId && source?.kind !== "youtube")}
                    onPress={() => {
                      const targetId = linkId ?? (source?.kind === "youtube" ? source.videoId : null);
                      if (!targetId) {
                        setError(tr("유효한 유튜브 링크를 입력하세요.", "Enter a valid YouTube link."));
                        return;
                      }
                      const nextAudioOnly = !(source?.kind === "youtube" && source.audioOnly === true);
                      changeSource({ kind: "youtube", videoId: targetId, ...(nextAudioOnly ? { audioOnly: true } : {}) });
                    }}
                  />
                  <Button text={tr("영상 파일 선택", "Choose video file")} testID="note-video-pick" disabled={!persistence.ready || picking} onPress={() => { void pick("video"); }} />
                  <Button text={tr("음원 파일 선택", "Choose audio file")} testID="note-audio-pick" disabled={!persistence.ready || picking} onPress={() => { void pick("audio"); }} />
                </View>
                {source && <>
                  <Button text={reading.phase === "playing" ? tr("미리듣기 일시정지", "Pause preview") : tr("미리듣기", "Preview sound")}
                    testID="note-media-preview" disabled={["loading", "buffering", "error"].includes(reading.phase)}
                    onPress={() => { if (reading.phase === "playing") driver.current?.pause(); else driver.current?.play(); }} />
                  <Timeline reading={reading} seek={sec => driver.current?.seek(sec)} />
                  {source.kind === "youtube" && <OpenYouTube source={source} />}
                  {source.kind === "file" && <Text style={{ color: C.textSecondary, fontSize: 12 }}>
                    {tr("이 파일은 이 기기에만 저장되며 백업에 포함되지 않아요.", "This file stays on this device and is not included in backups.")}</Text>}
                </>}
                {field(tr("연습 시작", "Practice start"), draft.start, "start", "note-video-start")}
                <Text style={{ color: C.textSecondary, fontSize: 12 }}>
                  {startPosition && startPosition.beforeMs === undefined
                    ? tr(`시작 지점: 사이클 ${startPosition.cycle} · ${startPosition.beat}박`, `Start point: cycle ${startPosition.cycle} · beat ${startPosition.beat}`)
                    : startPosition
                      ? tr(`첫 박보다 ${formatVideoPosition(startPosition.beforeMs / 1000)} 앞`, `${formatVideoPosition(startPosition.beforeMs / 1000)} before the first beat`)
                      : tr("사이클 위치 계산 중", "Calculating cycle position")}
                </Text>
                {field(tr("첫 박", "First beat"), draft.first, "first", "note-video-first-beat")}
                <Text style={{ color: C.textSecondary, fontSize: 12 }}>
                  {tr(`첫 박 지점: 사이클 1 · 1박 · ${formatVideoPosition(0)}`, `First beat: cycle 1 · beat 1 · ${formatVideoPosition(0)}`)}
                </Text>
                {field(tr("끝 지점 (선택)", "End point (optional)"), draft.end, "end", "note-video-end")}
                <View style={{ gap: 6, padding: 10, borderRadius: 8, backgroundColor: C.surface }}>
                  <Text style={{ color: C.text, fontWeight: "700" }}>{tr("끝 지점과 사이클", "End point and cycle")}</Text>
                  <Text style={{ color: C.textSecondary, fontSize: 12 }}>
                    {tr("이 지점에서 재생을 마쳐요. 반복 항목이면 사이클 정렬도 적용돼요. 비우면 미디어 끝을 사용해요.", "Playback ends here. Repeating items also use the selected cycle alignment. Leave empty to use the media end.")}
                  </Text>
                  {endPosition && endPosition.beforeMs === undefined ? <>
                    {endCycleNeighbors && <View testID="note-media-cycle-stepper" style={{ flexDirection: "row", alignItems: "stretch", gap: 6 }}>
                      <Pressable
                        testID="note-media-end-prev-cycle"
                        accessibilityRole="button"
                        accessibilityLabel={tr("전 사이클 끝으로 이동", "Move to previous cycle end")}
                        disabled={!persistence.ready || endCycleNeighbors.previousSeconds === null}
                        onPress={() => {
                          if (endCycleNeighbors.previousSeconds === null) return;
                          stop();
                          change({ end: formatVideoPosition(endCycleNeighbors.previousSeconds) });
                        }}
                        style={{
                          flex: 1, minHeight: 52, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8,
                          borderWidth: 1, borderColor: C.border, backgroundColor: C.background,
                          justifyContent: "center", alignItems: "center",
                          opacity: !persistence.ready || endCycleNeighbors.previousSeconds === null ? 0.4 : 1,
                        }}
                      >
                        <Text style={{ color: C.textSecondary, fontSize: 11 }}>{tr("전 사이클 끝", "Prev cycle")}</Text>
                        <Text style={{ color: C.text, fontWeight: "700", fontVariant: ["tabular-nums"], fontSize: 13 }}>
                          ‹ {endCycleNeighbors.previousSeconds !== null ? formatVideoPosition(endCycleNeighbors.previousSeconds) : "—"}
                        </Text>
                      </Pressable>
                      <View
                        testID="note-media-end-current-time"
                        style={{
                          flex: 1, minHeight: 52, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8,
                          borderWidth: 1, borderColor: C.accent, backgroundColor: C.background,
                          justifyContent: "center", alignItems: "center",
                        }}
                      >
                        <Text style={{ color: C.textSecondary, fontSize: 11 }}>
                          {draft.end.trim() ? tr("작성한 시간", "Selected time") : tr("미디어 끝", "Media end")}
                        </Text>
                        <Text style={{ color: C.accent, fontWeight: "700", fontVariant: ["tabular-nums"], fontSize: 13 }}>
                          {formatVideoPosition(mediaEnd ?? reading.duration)}
                        </Text>
                      </View>
                      <Pressable
                        testID="note-media-end-next-cycle"
                        accessibilityRole="button"
                        accessibilityLabel={tr("후 사이클 끝으로 이동", "Move to next cycle end")}
                        disabled={!persistence.ready || endCycleNeighbors.nextSeconds === null}
                        onPress={() => {
                          if (endCycleNeighbors.nextSeconds === null) return;
                          stop();
                          change({ end: formatVideoPosition(endCycleNeighbors.nextSeconds) });
                        }}
                        style={{
                          flex: 1, minHeight: 52, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8,
                          borderWidth: 1, borderColor: C.border, backgroundColor: C.background,
                          justifyContent: "center", alignItems: "center",
                          opacity: !persistence.ready || endCycleNeighbors.nextSeconds === null ? 0.4 : 1,
                        }}
                      >
                        <Text style={{ color: C.textSecondary, fontSize: 11 }}>{tr("후 사이클 끝", "Next cycle")}</Text>
                        <Text style={{ color: C.text, fontWeight: "700", fontVariant: ["tabular-nums"], fontSize: 13 }}>
                          {endCycleNeighbors.nextSeconds !== null ? formatVideoPosition(endCycleNeighbors.nextSeconds) : "—"} ›
                        </Text>
                      </Pressable>
                    </View>}
                    <Text style={{ color: C.textSecondary }}>
                      {formatVideoPosition(mediaEnd ?? reading.duration)} → {tr(`사이클 ${endPosition.cycle} · ${endPosition.beat}박`, `Cycle ${endPosition.cycle} · beat ${endPosition.beat}`)}
                    </Text>
                    <Text style={{ color: C.textSecondary, fontSize: 12 }}>
                      {tr("현재 사이클 진행", "Position in cycle")}: {formatVideoPosition(endPosition.withinCycle / 1000)} / {formatVideoPosition(endPosition.duration / 1000)}
                    </Text>
                    <Text testID="note-media-cycle-boundaries" style={{ color: C.text, fontVariant: ["tabular-nums"], fontSize: 13 }}>
                      {tr("사이클 경계 거리", "Distance to cycle boundaries")}: −{formatVideoPosition(endPosition.previousBoundary / 1000)} / +{formatVideoPosition(endPosition.remaining / 1000)}
                    </Text>
                    <Text style={{ color: endPosition.aligned ? C.accent : C.textSecondary, fontSize: 12 }}>
                      {endPosition.aligned
                        ? tr("끝 지점이 사이클 경계에 가까워요.", "The end point is close to a cycle boundary.")
                        : tr(`끝난 뒤 사이클을 맞추려면 약 ${formatVideoPosition(endPosition.remaining / 1000)} 더 기다립니다.`, `Wait about ${formatVideoPosition(endPosition.remaining / 1000)} to finish the cycle before restarting.`)}
                    </Text>
                  </> : endPosition ? <Text style={{ color: C.textSecondary, fontSize: 12 }}>
                    {tr(`끝 지점이 첫 박보다 ${formatVideoPosition(endPosition.beforeMs / 1000)} 앞이에요.`, `The end point is ${formatVideoPosition(endPosition.beforeMs / 1000)} before the first beat.`)}
                  </Text> : <Text style={{ color: C.textSecondary, fontSize: 12 }}>
                    {tr("첫 박 위치와 유효한 미디어 끝을 지정하면 사이클 위치를 보여줘요.", "Set a first-beat position and a valid media end to see its cycle position.")}
                  </Text>}
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    <Button text={tr("바로 처음부터", "Restart immediately")} selected={draft.loopAlignment === "immediate"}
                      onPress={() => change({ loopAlignment: "immediate" })} />
                    <Button text={tr("사이클을 마친 뒤", "Finish cycle first")} selected={draft.loopAlignment === "cycle"}
                      onPress={() => change({ loopAlignment: "cycle" })} />
                  </View>
                </View>
                {!positionValid && <Text style={{ color: C.textSecondary }}>{tr("미디어와 재생 길이 안의 두 위치를 지정하세요.", "Choose media and both positions within its duration.")}</Text>}
              </> },
            { id: "balance", title: tr("배속·소리 균형", "Speed and balance"), valid: offsetValid && ratesValid,
              summary: `${mediaPercent}% / ${metronomePercent}% · ${((metronomeRate ?? 1) * entry.bpm).toFixed(1)} BPM · ${draft.offset} ms`, content: <>
                <NoteMediaSpeedControls mediaPercent={mediaPercent} metronomePercent={metronomePercent}
                  syncRates={draft.syncRates !== false} youtube={source?.kind === "youtube"} bpm={entry.bpm} onRate={changeRate}
                  onSync={() => { stop(); setDraft(d => ({ ...d, syncRates: d.syncRates === false,
                    ...(d.syncRates === false ? { metronomePercent: d.mediaPercent ?? "100" } : {}) })); }} />
                <Text style={{ color: C.text }}>{tr("기준", "Base")} {entry.bpm} BPM · {tr("큐 항목의 리듬으로 미리 들어요.", "Preview uses this queue item's rhythm.")}</Text>
                <MediaVolumeControl volume={draft.volume} onChange={volume => change({ volume })} />
                <MediaVolumeControl metronome volume={draft.metronomeVolume} onChange={metronomeVolume => change({ metronomeVolume })} />
                <Button testID="note-media-mixed-preview" selected={!!preview.session}
                  text={preview.preparing ? tr("준비 중…", "Preparing…") : preview.session ? tr("미리듣기 정지", "Stop preview") : tr("메트로놈과 함께 미리듣기", "Preview with metronome")}
                  disabled={preview.preparing || !positionValid || !offsetValid || !ratesValid || ["loading", "error", "buffering"].includes(reading.phase)}
                  onPress={() => { if (preview.session) stop(); else { const config = attachment(); if (config) void preview.start(config); } }} />
                {(reading.phase === "blocked" || reading.phase === "error") && <Text accessibilityRole="alert" style={{ color: C.danger }}>
                  {tr("재생이 제한됐어요. 플레이어에서 재생하거나 다른 파일을 선택하세요.", "Playback is restricted. Play directly in the player or choose another file.")}</Text>}
                <SettingsGroup title={tr("클릭 보정", "Click offset")} summary={`${draft.offset} ms`} testID="note-media-advanced">
                  <Text style={{ color: C.textSecondary }}>{tr("음수는 앞당김, 양수는 늦춤 · −500~+500 ms", "Negative earlier, positive later · −500 to +500 ms")}</Text>
                  <TextInput testID="note-video-offset" accessibilityLabel={tr("클릭 보정", "Click offset")} value={draft.offset}
                    onChangeText={offset => { stop(); change({ offset }); }} keyboardType="numbers-and-punctuation" style={input} />
                </SettingsGroup>
              </> },
          ]} />
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
