import React, { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { SoundMatchPanel } from "@/components/sync/SoundMatchPanel";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useSoundMatch } from "@/hooks/useSoundMatch";
import type { RoomLinkNative } from "@/lib/room/link";
import { roomToReference } from "@/lib/room/session";
import { refreshRoomMatch } from "@/lib/room/store";
import { FINE_LIMIT_MS, roomShiftMs } from "@/lib/sync/own-delay";
import { RoomButton, roomStyles } from "./RoomParts";

/** The connection already joins the clocks, so sound only has to settle each phone's delay. */
export function RoomSoundMatch({ link, role, soundKey, playing }: {
  link: RoomLinkNative; role: "host" | "member"; soundKey: string; playing: boolean;
}) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const tr = (ko: string, en: string) => (language === "ko" ? ko : en);
  const shift = useRef(0);
  const match = useSoundMatch({
    toReference: () => roomToReference(link, role),
    getShiftMs: () => shift.current,
    onMatched: (shiftMs, output) => match.updateDelays((value) => ({
      ...value, roomKey: soundKey,
      room: { ...(value.roomKey === soundKey ? value.room : {}), [output]: shiftMs },
    })),
  });
  const { delays, stop } = match;
  const matched = delays ? roomShiftMs(delays, soundKey) : null;
  const fine = delays?.fine[delays.output] ?? 0;
  shift.current = role === "member" ? (matched ?? 0) + fine : 0;

  useEffect(() => { if (playing) stop(); }, [playing, stop]);
  useEffect(() => { void refreshRoomMatch(); }, [delays]);

  const setFine = (next: number) => match.updateDelays((value) => ({
    ...value, fine: { ...value.fine, [value.output]: Math.max(-FINE_LIMIT_MS, Math.min(FINE_LIMIT_MS, Math.round(next))) },
  }));

  return (
    <View style={{ gap: 8 }}>
      {role === "member" && !roomToReference(link, role) ? (
        <Text style={[roomStyles.note, { color: C.textSecondary }]}>{tr("연결을 기다리는 중이에요.", "Waiting for the connection.")}</Text>
      ) : (
        <SoundMatchPanel match={match} role={role === "host" ? "reference" : "member"} matchedMs={matched} disabled={playing} />
      )}
      {role === "member" && delays && <>
        <Text style={[roomStyles.note, { color: C.text }]} testID="room-fine-value">
          {`${tr("직접 보정", "Fine adjustment")} ${fine > 0 ? "+" : ""}${fine} ms`}
        </Text>
        <View style={roomStyles.line}>
          {[-10, -1, 0, 1, 10].map((step) => (
            <RoomButton key={step} testID={`room-fine-${step}`} label={step > 0 ? `+${step}` : String(step)}
              onPress={() => setFine(step === 0 ? 0 : fine + step)} />
          ))}
        </View>
        <Text style={[roomStyles.note, { color: C.textSecondary }]}>
          {tr("내 소리가 늦으면 −, 빠르면 +로 맞춰요. 화면은 그대로예요. 재생 중에 바꾸면 다음 곡부터 적용돼요.",
            "Use − if your sound is late, + if early. The screen does not move. Changes while playing apply from the next song.")}
        </Text>
      </>}
    </View>
  );
}
