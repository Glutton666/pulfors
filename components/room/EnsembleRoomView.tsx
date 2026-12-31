import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { confirmDestructive } from "@/lib/confirm";
import { showRoomCode } from "@/lib/room/code";
import { loadRoomName, saveRoomName } from "@/lib/room/items";
import { getRoomLink } from "@/lib/room/link";
import type { RoomItem, RoomMember } from "@/lib/room/protocol";
import { readPlannedStart, suggestPlannedStart } from "@/lib/room/planned-start";
import { membersPreparing, type HostRoom, type RoomState } from "@/lib/room/session";
import { getRoom, leaveRoom, useRoomState } from "@/lib/room/store";
import { onAccentColor } from "@/lib/color-contrast";
import { RoomButton, RoomIcon, RoomRow, RoomSection, roomStyles } from "./RoomParts";
import { RoomLobby } from "./RoomLobby";
import { RoomSoundMatch } from "./RoomSoundMatch";
import { RoomSourcePicker } from "./RoomSourcePicker";

type Tr = (ko: string, en: string) => string;
const useTr = (): Tr => {
  const { language } = useLanguage();
  return (ko, en) => (language === "ko" ? ko : en);
};

function itemDetail(item: RoomItem, tr: Tr) {
  return [
    `${item.bpm} BPM`, `${item.beats}${tr("박", " beats")}`,
    item.media === "file" ? tr("미디어", "Media") : item.media === "youtube" ? "YouTube"
      : item.media === "notebook" ? tr("오선 노트", "Staff notebook") : null,
    item.repeats ? tr("계속 반복", "Repeats") : null,
  ].filter(Boolean).join(" · ");
}

function memberDetail(member: RoomMember, pool: RoomItem[], preparing: number | null, tr: Tr) {
  if (!member.online) return tr("연결이 끊겼어요", "Disconnected");
  if (preparing !== null) {
    return member.prepared?.seq !== preparing ? tr("이 곡 로딩 중", "Loading this song")
      : member.prepared.ok ? tr("로딩 완료", "Loaded") : tr("이 곡을 불러오지 못했어요", "Could not load this song");
  }
  const have = pool.filter((item) => member.have.includes(item.id)).length;
  const parts = [
    member.failed.length ? tr(`${member.failed.length}곡을 못 받았어요`, `${member.failed.length} failed`)
      : have === pool.length ? tr("준비됨", "Ready") : tr(`${pool.length}곡 중 ${have}곡 받음`, `${have} of ${pool.length} received`),
    member.matched ? null : tr("소리 맞춤 전", "Sound not matched"),
  ];
  return parts.filter(Boolean).join(" · ");
}

function Countdown({ startAt, tr }: { startAt: number; tr: Tr }) {
  const { colors: C } = useTheme();
  const [left, setLeft] = useState(() => startAt - performance.now());
  useEffect(() => {
    const tick = () => setLeft(startAt - performance.now());
    tick();
    const timer = setInterval(tick, 100);
    return () => clearInterval(timer);
  }, [startAt]);
  return (
    <Text style={[styles.countdown, { color: C.accent }]} testID="room-countdown">
      {left > 0 ? tr(`${Math.ceil(left / 1000)}초 뒤 시작`, `Starts in ${Math.ceil(left / 1000)}`) : tr("재생 중", "Playing")}
    </Text>
  );
}

function CueList({ state, host, tr }: { state: RoomState; host: HostRoom | null; tr: Tr }) {
  const { colors: C } = useTheme();
  if (!state.cues.length) {
    return <Text style={[roomStyles.note, { color: C.textSecondary }]}>
      {host ? tr("대기 곡의 +를 눌러 재생할 순서대로 넣어 주세요.", "Tap + on a song in the pool to line them up.")
        : tr("방장이 순서를 정하면 여기에 보여요.", "The order appears here once the leader sets it.")}
    </Text>;
  }
  return <>{state.cues.map((cue, index) => {
    const item = state.pool.find((value) => value.id === cue.itemId);
    if (!item) return null;
    const playing = cue.id === state.playingCueId;
    const next = cue.id === state.nextCueId;
    const near = (by: number) => state.cues[index + by] && state.cues[index + by].id !== state.playingCueId;
    return (
      <RoomRow key={cue.id} marked={playing} title={`${index + 1}. ${item.label}`} testID={`room-cue-${index}`}
        detail={[playing ? (state.preparing !== null ? tr("로딩 중", "Loading") : tr("재생 중", "Playing")) : next ? tr("다음", "Next") : null, itemDetail(item, tr)].filter(Boolean).join(" · ")}
        onPress={host && !state.playingCueId ? () => host.setNext(cue.id) : undefined}>
        {host && !playing && <>
          <RoomIcon name="chevron-up" label={tr("위로", "Move up")} disabled={!near(-1)} onPress={() => host.moveCue(cue.id, -1)} testID={`room-cue-up-${index}`} />
          <RoomIcon name="chevron-down" label={tr("아래로", "Move down")} disabled={!near(1)} onPress={() => host.moveCue(cue.id, 1)} testID={`room-cue-down-${index}`} />
          <RoomIcon name="close" label={tr("순서에서 빼기", "Remove from order")} onPress={() => host.removeCue(cue.id)} testID={`room-cue-remove-${index}`} />
        </>}
      </RoomRow>
    );
  })}</>;
}

/** The ensemble room: one phone leads, the rest play the same songs at the same moment. */
export function EnsembleRoomView({ username, onClose, denominator }: {
  username?: string | null; onClose: () => void; denominator: () => 2 | 4 | 8;
}) {
  const { colors: C } = useTheme();
  const insets = useSafeAreaInsets();
  const tr = useTr();
  const state = useRoomState();
  const [link] = useState(getRoomLink);
  const [name, setName] = useState("");
  const [picking, setPicking] = useState(false);
  const named = useRef(false);
  /** The clock time typed for the next start, or null to start as soon as everyone is ready. */
  const [plan, setPlan] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void loadRoomName().then((saved) => { if (mounted && !named.current) setName(saved || username?.slice(0, 20) || ""); });
    return () => { mounted = false; };
  }, [username]);

  // A video, and any advert before it, must be seen while it loads, not lie under this page.
  const loadingMedia = state?.preparing != null
    ? state.pool.find((item) => item.id === state.cues.find((cue) => cue.id === state.playingCueId)?.itemId)?.media : undefined;
  const uncover = loadingMedia === "youtube" || loadingMedia === "file" ? state?.preparing : null;
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => { if (uncover != null) close.current(); }, [uncover]);

  const room = getRoom();
  const host = room?.role === "host" ? room.session : null;
  const member = room?.role === "member" ? room.session : null;
  const ended = state?.phase === "ended";
  const inRoom = !!state && !ended;
  // An ended room is cleared, keeping only the reason.
  const [message, setMessage] = useState<string | null>(null);
  const reason = ended ? state.endReason : null;
  useEffect(() => {
    if (!ended) return;
    setMessage(reason === "closed" ? tr("방장이 방을 닫았어요.", "The leader closed the room.")
      : reason === "version" ? tr("방장과 앱 버전이 달라요. 모두 같은 버전으로 업데이트해 주세요.", "The app versions differ. Update every phone.")
      : reason === "full" ? tr("방이 가득 찼어요.", "The room is full.")
      : reason === "failed" ? tr("연결하지 못했어요. 같은 Wi-Fi나 핫스팟인지, 로컬 네트워크 권한이 켜져 있는지 확인해 주세요.",
        "Could not connect. Check that the phones share a Wi-Fi or hotspot and that local network access is allowed.") : null);
    void leaveRoom();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only the end of a room matters, not the language.
  }, [ended, reason]);

  const leave = () => confirmDestructive(host
    ? tr("모든 폰의 재생이 멈추고 방이 사라져요.", "Playback stops on every phone and the room is gone.")
    : tr("받은 곡을 지울지 연습장에 남길지는 나간 뒤에 물어볼게요.", "You will be asked whether to delete the songs you received."), {
    title: host ? tr("방을 닫을까요?", "Close the room?") : tr("방에서 나갈까요?", "Leave the room?"),
    confirmText: host ? tr("방 닫기", "Close") : tr("나가기", "Leave"),
    cancelText: tr("취소", "Cancel"),
    onConfirm: () => { setMessage(null); void leaveRoom(); },
  });

  const note = (text: string, color = C.textSecondary, testID?: string) => (
    <Text style={[roomStyles.note, { color }]} testID={testID}>{text}</Text>
  );
  const notice = state?.notice;
  const noticeText = notice === "itemFailed" ? tr("일부 항목을 넣지 못했어요. 파일이 없거나 너무 커요.", "Some items could not be added: a file is missing or too large.")
    : notice === "waitingForMembers" ? tr("다음 곡을 아직 못 받은 폰이 있어 기다리고 있어요.", "Waiting for a phone that has not received the next song.")
    : notice === "missingItem" ? tr("이 곡을 아직 못 받아서 이번에는 쉬어요. 다음 곡부터 함께해요.", "This song has not arrived yet. You will join from the next one.")
    : notice === "joinedLate" ? tr("이미 시작한 곡이에요. 다음 곡부터 함께해요.", "This song already started. You will join from the next one.")
    : notice === "prepareFailed" ? tr("이 폰에서 이 곡을 불러오지 못했어요.", "This phone could not load the song.")
    : notice === "notReadyInTime" ? tr("정한 시각까지 로딩이 끝나지 않은 폰이 있어 시작하지 않았어요. 시각을 다시 정해 주세요.",
      "A phone was still loading at the set time, so nothing started. Set a new time.") : null;

  const preparing = state?.preparing != null;
  const blockers = host && state ? (preparing ? membersPreparing(state) : state.nextCueId ? host.blockers(state.nextCueId) : []) : [];
  const allLoaded = preparing && !!state?.selfPrepared && blockers.length === 0;

  const play = () => {
    setPlanError(null);
    if (plan === null) { host?.play(); return; }
    const at = readPlannedStart(plan);
    if (typeof at === "string") {
      setPlanError(at === "past" ? tr("이미 지난 시각이에요.", "That time has passed.") : tr("21:30:00처럼 적어 주세요.", "Write it like 21:30:00."));
      return;
    }
    host?.play(performance.now() + at - Date.now());
    setPlan(null);
  };

  return (
    <View style={[StyleSheet.absoluteFillObject, styles.page, { backgroundColor: C.background, paddingTop: insets.top }]} testID="ensemble-room">
      <View style={styles.header}>
        <RoomIcon name="chevron-back" label={tr("뒤로", "Back")} testID="room-back" onPress={picking ? () => setPicking(false) : onClose} />
        <Text style={[styles.title, { color: C.text }]} numberOfLines={1} accessibilityRole="header">
          {picking ? tr("연습장에서 고르기", "Practice notebook") : inRoom && state.roomName ? state.roomName : tr("합주방", "Ensemble Room")}
        </Text>
        {inRoom && !picking
          ? <RoomIcon name="exit-outline" label={host ? tr("방 닫기", "Close room") : tr("나가기", "Leave")} testID="room-leave" onPress={leave} />
          : <View style={{ width: 44 }} />}
      </View>

      {picking && host ? (
        <View style={[styles.body, { flex: 1, paddingBottom: insets.bottom + 12 }]}>
          <RoomSourcePicker onDone={(entries) => { setPicking(false); if (entries.length) void host.addToPool(entries); }} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
          {!link ? note(tr("합주방은 새로 설치한 휴대폰 앱에서만 쓸 수 있어요.", "The ensemble room needs the newest phone app."))
            : !inRoom ? (
              <RoomLobby link={link} name={name} denominator={denominator} message={message}
                onName={(next) => { named.current = true; setName(next); saveRoomName(next); }} />
            ) : <>
              {state.phase === "joining" && note(tr("방에 연결하는 중이에요.", "Connecting to the room."))}
              {state.phase === "reconnecting" && note(tr("연결이 끊겨 다시 연결하는 중이에요. 재생 중인 곡은 이어져요.",
                "Connection lost, trying again. The current song keeps playing."), C.danger, "room-reconnecting")}

              {host && (
                <RoomSection title={tr("방 코드", "Room code")}>
                  {state.codes.length
                    ? state.codes.map((code) => <Text key={code} selectable style={[styles.code, { color: C.accent }]} testID="room-code">{showRoomCode(code)}</Text>)
                    : note(tr("Wi-Fi에 연결하거나 핫스팟을 켜면 코드가 나와요.", "Connect to Wi-Fi or turn the hotspot on to get a code."), C.danger)}
                </RoomSection>
              )}

              <RoomSection title={tr(`참여한 폰 ${state.members.length}대`, `${state.members.length} phones joined`)}>
                {state.members.length === 0 && note(tr("아직 아무도 없어요.", "Nobody yet."))}
                {state.members.map((item) => (
                  <RoomRow key={item.id} title={item.id === state.selfId ? `${item.name} (${tr("나", "me")})` : item.name}
                    detail={item.excluded ? tr("빼고 시작해요", "Not waited for") : memberDetail(item, state.pool, state.preparing, tr)}
                    detailColor={!item.excluded && (!item.online || item.failed.length || (state.preparing !== null && item.prepared?.seq === state.preparing && !item.prepared.ok)) ? C.danger : undefined}>
                    {host && <View style={{ width: 112 }}>
                      <RoomButton testID={`room-exclude-${item.id}`} label={item.excluded ? tr("다시 넣기", "Include") : tr("빼고 시작", "Skip")}
                        onPress={() => host.setExcluded(item.id, !item.excluded)} />
                    </View>}
                  </RoomRow>
                ))}
              </RoomSection>

              <RoomSection title={tr("소리 맞추기", "Match the sound")}>
                <RoomSoundMatch link={link} role={state.role} soundKey={state.soundKey} playing={state.playingCueId !== null} />
              </RoomSection>

              <RoomSection title={tr("재생 순서", "Play order")}>
                <CueList state={state} host={host} tr={tr} />
              </RoomSection>

              <RoomSection title={tr("대기 곡", "Pool")} aside={state.adding > 0 ? note(tr("준비 중…", "Preparing…")) : undefined}>
                {state.pool.map((item) => {
                  const receiving = state.receiving?.itemId === item.id ? state.receiving : null;
                  const mine = !member ? null : state.have.includes(item.id) ? tr("받음", "Received")
                    : state.failed.includes(item.id) ? tr("못 받았어요", "Failed")
                    : receiving ? tr(`받는 중 ${Math.floor((receiving.received / Math.max(1, receiving.total)) * 100)}%`,
                      `Receiving ${Math.floor((receiving.received / Math.max(1, receiving.total)) * 100)}%`) : tr("기다리는 중", "Waiting");
                  const used = state.cues.some((cue) => cue.itemId === item.id);
                  return (
                    <RoomRow key={item.id} title={item.label} detail={[mine, itemDetail(item, tr)].filter(Boolean).join(" · ")}
                      detailColor={state.failed.includes(item.id) ? C.danger : undefined}>
                      {host && <>
                        <RoomIcon name="add" label={tr("재생 순서에 넣기", "Add to order")} testID={`room-pool-add-${item.id}`} onPress={() => host.addCue(item.id)} />
                        <RoomIcon name="close" label={tr("대기 곡에서 빼기", "Remove from pool")} disabled={used} onPress={() => host.removeFromPool(item.id)} />
                      </>}
                    </RoomRow>
                  );
                })}
                {state.pool.length === 0 && !host && note(tr("방장이 곡을 고르면 자동으로 받아요.", "Songs arrive by themselves once the leader picks them."))}
                {host && <RoomButton testID="room-pick" label={tr("연습장에서 고르기", "Choose from the notebook")} onPress={() => setPicking(true)} />}
                {member && state.failed.length > 0 && <RoomButton testID="room-retry" label={tr("다시 받기", "Try again")} onPress={member.retryFailed} />}
              </RoomSection>
            </>}
        </ScrollView>
      )}

      {inRoom && !picking && (host || preparing || state.startAt !== null || noticeText) && (
        <View style={[styles.footer, { borderTopColor: C.border, paddingBottom: insets.bottom + 10 }]}>
          {!!noticeText && note(noticeText, C.text, "room-notice")}
          {state.startAt !== null && <Countdown startAt={state.startAt} tr={tr} />}
          {host && blockers.length > 0 && note(tr(`기다리는 폰: ${blockers.map((item) => item.name).join(", ")}`,
            `Waiting for: ${blockers.map((item) => item.name).join(", ")}`), C.textSecondary, "room-blockers")}
          {!host && preparing && note(tr("로딩 중이에요. 모두 끝나면 함께 시작해요.", "Loading. Everyone starts together once all are done."), C.text, "room-loading")}
          {host && preparing && state.plannedAt !== null && <Countdown startAt={state.plannedAt} tr={tr} />}
          {host && !preparing && plan !== null && (
            <View style={roomStyles.line}>
              <Text style={[roomStyles.note, { color: C.text, flexShrink: 0 }]}>{tr("시작 시각", "Start time")}</Text>
              <TextInput value={plan} onChangeText={(text) => { setPlan(text); setPlanError(null); }} testID="room-plan-input"
                accessibilityLabel={tr("시작 시각", "Start time")} keyboardType="numbers-and-punctuation" maxLength={8}
                style={[roomStyles.input, { flex: 1, minWidth: 0, color: C.text, borderColor: C.border }]} />
              <RoomIcon name="close" label={tr("시작 시각 지우기", "Clear the start time")} testID="room-plan-clear"
                onPress={() => { setPlan(null); setPlanError(null); }} />
            </View>
          )}
          {!!planError && note(planError, C.danger, "room-plan-error")}
          {host && (
            <View style={roomStyles.line}>
              {!state.playingCueId && plan === null
                && <RoomButton testID="room-plan" label={tr("시작 시각 정하기", "Set a start time")} onPress={() => setPlan(suggestPlannedStart())} />}
              {(state.playingCueId || notice === "waitingForMembers")
                && <RoomButton testID="room-stop" label={tr("모두 멈추기", "Stop all")} onPress={() => host.stop()} />}
              <RoomButton primary testID="room-play" disabled={!host.canPlay()} busy={preparing && !allLoaded} onPress={play}
                label={preparing ? (allLoaded ? tr("로딩 완료", "Loaded") : tr("로딩 중", "Loading")) : state.playingCueId ? tr("다음 곡으로", "Next song") : tr("모두 함께 재생", "Play together")} />
            </View>
          )}
        </View>
      )}
    </View>
  );
}

/** Way back to a room that is still open behind the metronome. */
export function EnsembleRoomPill({ onOpen, position }: { onOpen: () => void; position: { top: number } | { bottom: number } }) {
  const { colors: C } = useTheme();
  const tr = useTr();
  const state = useRoomState();
  if (!state || state.phase === "ended") return null;
  const room = getRoom();
  const host = room?.role === "host" ? room.session : null;
  const label = state.phase === "reconnecting" ? tr("합주방 다시 연결 중", "Reconnecting")
    : tr(`합주방 · ${state.members.length + 1}명`, `Room · ${state.members.length + 1}`);
  const waiting = state.preparing !== null ? membersPreparing(state).map((item) => item.name) : [];
  const starting = state.startAt !== null && state.startAt > performance.now() ? state.startAt : null;
  return (
    <View style={[styles.pillLine, position]} pointerEvents="box-none">
      <Pressable onPress={onOpen} hitSlop={4} accessibilityRole="button" accessibilityLabel={label} testID="room-pill"
        style={[styles.pill, { backgroundColor: C.surface, borderColor: C.border }]}>
        <Text style={{ color: C.text, fontWeight: "600" }}>{label}</Text>
        {state.preparing !== null && <Text style={{ color: C.accent, fontWeight: "600", flexShrink: 1 }} numberOfLines={1} testID="room-pill-loading">
          {host && state.selfPrepared && waiting.length ? tr(`로딩 중: ${waiting.join(", ")}`, `Loading: ${waiting.join(", ")}`) : tr("로딩 중", "Loading")}
        </Text>}
        {starting !== null && <Countdown startAt={starting} tr={tr} />}
      </Pressable>
      {host && state.playingCueId && state.nextCueId && state.preparing === null && (
        <Pressable onPress={() => host.play()} hitSlop={4} disabled={!host.canPlay()} accessibilityRole="button" testID="room-pill-next"
          style={[styles.pill, { backgroundColor: C.accent, borderColor: C.accent, opacity: host.canPlay() ? 1 : 0.5 }]}>
          <Text style={{ color: onAccentColor(C.accent), fontWeight: "600" }}>{tr("다음 곡", "Next")}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { zIndex: 600 },
  header: { flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 6 },
  title: { flex: 1, fontSize: 18, fontWeight: "700", textAlign: "center" },
  body: { paddingHorizontal: 16, width: "100%", maxWidth: 640, alignSelf: "center" },
  code: { fontSize: 32, fontWeight: "700", letterSpacing: 2 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 10, gap: 8 },
  countdown: { fontSize: 15, fontWeight: "700" },
  pillLine: { position: "absolute", left: 0, right: 0, zIndex: 350, flexDirection: "row", justifyContent: "center", gap: 8 },
  pill: { minHeight: 36, borderRadius: 18, borderWidth: 1, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8 },
});
