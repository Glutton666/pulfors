import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { listRoomSources } from "@/lib/room/items";
import { loadPracticeBook, type PracticeEntry } from "@/lib/storage";
import { RoomButton, RoomRow, roomStyles } from "./RoomParts";
import { Ionicons } from "@expo/vector-icons";

/** Practice notebook items to put in the pool, in the order they are tapped. */
export function RoomSourcePicker({ onDone }: { onDone: (entries: PracticeEntry[]) => void }) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const tr = (ko: string, en: string) => (language === "ko" ? ko : en);
  const [book, setBook] = useState<PracticeEntry[] | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const sources = useMemo(() => listRoomSources(book ?? []), [book]);

  useEffect(() => {
    let mounted = true;
    void loadPracticeBook().then((entries) => { if (mounted) setBook(entries); }, () => { if (mounted) setBook([]); });
    return () => { mounted = false; };
  }, []);

  return (
    <View style={{ flex: 1, gap: 8 }} testID="room-source-picker">
      <ScrollView style={{ flex: 1 }}>
        {book && sources.length === 0 && (
          <Text style={[roomStyles.note, { color: C.textSecondary }]}>
            {tr("연습장에 저장한 비트, 마디, 노트 항목이 없어요.", "No beat, bar or note items are saved in the practice notebook.")}
          </Text>
        )}
        {sources.map(({ entry, group }, index) => {
          const at = chosen.indexOf(index);
          return (
            <RoomRow key={`${group ?? ""}-${entry.id}-${index}`} marked={at >= 0} title={entry.label || tr("이름 없음", "Untitled")}
              detail={[`${entry.bpm} BPM`, `${entry.beatsPerMeasure}${tr("박", " beats")}`, group].filter(Boolean).join(" · ")}
              testID={`room-source-${index}`}
              onPress={() => setChosen((list) => at >= 0 ? list.filter((value) => value !== index) : [...list, index])}>
              {at >= 0 && <Ionicons name="checkmark" size={20} color={C.accent} style={{ padding: 12 }} />}
            </RoomRow>
          );
        })}
      </ScrollView>
      <View style={roomStyles.line}>
        <RoomButton testID="room-source-cancel" label={tr("취소", "Cancel")} onPress={() => onDone([])} />
        <RoomButton primary testID="room-source-add" disabled={!chosen.length}
          label={tr(`대기 곡에 ${chosen.length}개 넣기`, `Add ${chosen.length} to pool`)}
          onPress={() => onDone(chosen.map((index) => sources[index].entry))} />
      </View>
    </View>
  );
}
