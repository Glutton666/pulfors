import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { settleReceived, useReceivedItems } from "@/lib/room/store";
import { RoomButton, roomStyles } from "./RoomParts";

/** After a room ends, each member decides about the items their phone received. */
export function RoomReceivedPrompt({ username }: { username?: string | null }) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const tr = (ko: string, en: string) => (language === "ko" ? ko : en);
  const items = useReceivedItems();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [items]);
  if (!items) return null;

  const settle = async (keep: boolean) => {
    setBusy(true);
    setFailed(!await settleReceived(keep, username));
    setBusy(false);
  };

  return (
    <View style={[StyleSheet.absoluteFillObject, styles.cover]} testID="room-received-prompt" accessibilityViewIsModal>
      <View style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}>
        <Text style={[styles.title, { color: C.text }]} accessibilityRole="header">
          {tr("받은 연습장 항목을 지울까요?", "Delete the items you received?")}
        </Text>
        <Text style={[roomStyles.note, { color: C.textSecondary }]}>
          {tr(`합주방이 끝났어요. 받은 ${items.length}개를 남기면 내 연습장에 저장돼요.`,
            `The room has ended. Keeping them saves ${items.length} to your practice notebook.`)}
        </Text>
        <ScrollView style={styles.list}>
          {items.map(({ itemId, entry }) => (
            <Text key={itemId} style={[styles.item, { color: C.text }]} numberOfLines={1}>{entry.label || tr("이름 없음", "Untitled")}</Text>
          ))}
        </ScrollView>
        {failed && <Text style={[roomStyles.note, { color: C.danger }]}>
          {tr("저장하지 못했어요. 다시 시도해 주세요.", "Could not save them. Try again.")}
        </Text>}
        <View style={roomStyles.line}>
          <RoomButton testID="room-received-delete" label={tr("지우기", "Delete")} disabled={busy} onPress={() => void settle(false)} />
          <RoomButton primary testID="room-received-keep" label={tr("남기기", "Keep")} disabled={busy} onPress={() => void settle(true)} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { zIndex: 700, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 420, borderRadius: 18, borderWidth: 1, padding: 20, gap: 12 },
  title: { fontSize: 18, fontWeight: "700" },
  list: { maxHeight: 180, flexGrow: 0 },
  item: { fontSize: 15, lineHeight: 26 },
});
