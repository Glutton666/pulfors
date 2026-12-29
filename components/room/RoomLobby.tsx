import React, { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { decodeRoomCode, readRoomServiceName, showRoomCode } from "@/lib/room/code";
import type { RoomLinkNative } from "@/lib/room/link";
import { joinRoom, openRoom } from "@/lib/room/store";
import { RoomButton, RoomRow, RoomSection, roomStyles } from "./RoomParts";

/** Choosing a connection, then opening a room or finding one. */
export function RoomLobby({ link, name, onName, denominator, message }: {
  link: RoomLinkNative; name: string; onName: (name: string) => void;
  denominator: () => 2 | 4 | 8; message: string | null;
}) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const tr = (ko: string, en: string) => (language === "ko" ? ko : en);
  const [found, setFound] = useState<{ code: string; roomName: string }[]>([]);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const ownName = name.trim();

  useEffect(() => {
    const listeners = [
      link.addListener("found", (event) => {
        const room = readRoomServiceName(event.name);
        if (room) setFound((list) => [...list.filter((item) => item.code !== room.code), room]);
      }),
      link.addListener("lost", (event) => {
        const room = readRoomServiceName(event.name);
        if (room) setFound((list) => list.filter((item) => item.code !== room.code));
      }),
    ];
    void link.startBrowsing().catch(() => {});
    return () => {
      listeners.forEach((listener) => listener.remove());
      void link.stopBrowsing().catch(() => {});
    };
  }, [link]);

  const run = (action: () => Promise<unknown>) => { setBusy(true); void action().finally(() => setBusy(false)); };
  const input = [roomStyles.input, { color: C.text, borderColor: C.border, backgroundColor: C.surface }];
  const note = (text: string, color = C.textSecondary) => <Text style={[roomStyles.note, { color }]}>{text}</Text>;

  return (
    <>
      {!!message && note(message, C.danger)}
      <RoomSection title={tr("연결 방법", "Connection")}>
        <RoomRow marked title={tr("직접 연결", "Direct")}
          detail={tr("같은 Wi-Fi나 한 폰의 핫스팟에 모두 연결해 주세요. 인터넷은 없어도 돼요.",
            "Put every phone on the same Wi-Fi or one phone's hotspot. No internet is needed.")} />
        <View style={{ opacity: 0.45 }}>
          <RoomRow title={tr("서버 연결", "Server")} detail={tr("준비 중이에요.", "Not available yet.")} />
        </View>
      </RoomSection>

      <RoomSection title={tr("내 이름", "My name")}>
        <TextInput value={name} onChangeText={onName} maxLength={20} testID="room-name" style={input}
          placeholder={tr("다른 사람에게 보일 이름", "Shown to the others")} placeholderTextColor={C.textTertiary}
          accessibilityLabel={tr("내 이름", "My name")} />
      </RoomSection>

      <RoomSection title={tr("방 만들기", "Open a room")}>
        {note(tr("이 폰이 방장이자 소리의 기준이 돼요.", "This phone leads, and the others match its sound."))}
        <RoomButton primary testID="room-open" disabled={!ownName || busy} label={tr("방 만들기", "Open a room")}
          onPress={() => run(() => openRoom(tr(`${ownName}의 합주방`, `${ownName}'s room`), denominator))} />
      </RoomSection>

      <RoomSection title={tr("참여하기", "Join")}>
        {found.length === 0
          ? note(tr("가까운 방을 찾는 중이에요. 안 보이면 방장 화면의 코드를 입력해 주세요.",
            "Looking for rooms. If none shows up, enter the code on the leader's screen."))
          : found.map((room) => (
            <RoomRow key={room.code} title={room.roomName || tr("합주방", "Ensemble room")} detail={showRoomCode(room.code)}
              testID={`room-found-${room.code}`}
              onPress={!ownName || busy ? undefined : () => run(() => joinRoom(room.code, ownName))} />
          ))}
        <View style={roomStyles.line}>
          <TextInput value={code} onChangeText={setCode} maxLength={9} autoCapitalize="characters" autoCorrect={false}
            testID="room-code-input" placeholder="ABCD-EFGH" placeholderTextColor={C.textTertiary}
            accessibilityLabel={tr("방 코드", "Room code")} style={[...input, { flex: 1 }]} />
          <RoomButton testID="room-join" label={tr("참여", "Join")} disabled={!ownName || busy || !decodeRoomCode(code)}
            onPress={() => run(() => joinRoom(code, ownName))} />
        </View>
        {code.replace(/[\s-]/g, "").length >= 8 && !decodeRoomCode(code)
          && note(tr("코드가 맞지 않아요. 다시 확인해 주세요.", "That code is not right. Check it again."), C.danger)}
        {!ownName && note(tr("이름을 먼저 적어 주세요.", "Enter your name first."))}
      </RoomSection>
    </>
  );
}
