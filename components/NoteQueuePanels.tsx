/** The two lists beside a playing queue: loaded practice items (left) and the play queue (right).
 * Both start folded. Landscape opens them from the edges, portrait one at a time above the controls. */
import React, { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useScale, type ScaleValues } from "@/lib/scale";
import type { PracticeEntry } from "@/lib/storage";

type Side = "waiting" | "queue";

export const noteQueueTabsHeight = (S: ScaleValues, landscape: boolean) => landscape ? 0 : S.ms(42, 0.3);

export function NoteQueuePanels({ landscape, width, height, bottom, waiting, queue, currentIndex, onAdd, onReorder }: {
  landscape: boolean; width: number; height: number; bottom: number;
  waiting: PracticeEntry[]; queue: PracticeEntry[]; currentIndex: number;
  onAdd: (entry: PracticeEntry) => void; onReorder: (from: number, to: number) => void;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const S = useScale();
  const [open, setOpen] = useState<Side[]>([]);
  const [added, setAdded] = useState<{ from: string; at: number } | null>(null);
  const toggle = (side: Side) => setOpen((now) => now.includes(side) ? now.filter((s) => s !== side) : landscape ? [...now, side] : [side]);
  const name = { waiting: t("noteMode", "waitingQueue"), queue: t("noteMode", "queueList") };
  const count = { waiting: String(waiting.length), queue: `${currentIndex + 1}/${queue.length}` };
  const icon = { waiting: "library-outline", queue: "list" } as const;
  // The playing item keeps its place: a move steps over it, swapping the items on either side.
  const target = (from: number, step: 1 | -1) => {
    const to = from + step === currentIndex ? from + step * 2 : from + step;
    return to >= 0 && to < queue.length ? to : -1;
  };
  const move = (from: number, step: 1 | -1) => {
    const to = target(from, step);
    if (to < 0) return;
    setAdded(null);
    onReorder(from, to);
    if (to !== from + step) onReorder(to - step, from);
  };
  const font = (size: number) => ({ fontFamily: "SpaceGrotesk_600SemiBold", fontSize: S.ms(size, 0.3) });

  const row = (entry: PracticeEntry, index: number, side: Side) => {
    const playing = side === "queue" && index === currentIndex;
    const fresh = side === "queue" ? added?.at === index : added?.from === entry.id;
    const body = <>
      {side === "queue" && <Text style={[font(11), { color: playing ? C.accent : C.textTertiary, width: S.ms(16, 0.3) }]}>{index + 1}</Text>}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[font(13), { color: playing ? C.accent : C.text }]}>{entry.label}</Text>
        <Text numberOfLines={1} style={{ fontSize: S.ms(10, 0.3), color: fresh || playing ? C.accent : C.textSecondary }}>
          {playing ? t("noteMode", "playingLocked")
            : fresh ? (side === "queue" ? t("noteMode", "justAdded") : t("noteMode", "addedToEnd")) : `${entry.bpm} BPM`}
        </Text>
      </View>
    </>;
    const frame = { flexDirection: "row" as const, alignItems: "center" as const, gap: 6, minHeight: S.ms(44, 0.3), paddingHorizontal: 8,
      borderRadius: 9, borderWidth: 1, borderColor: playing || fresh ? C.accent : C.border, backgroundColor: playing ? C.accent + "18" : C.surface };
    if (side === "waiting") return (
      <Pressable key={`${entry.id}-${index}`} testID={`note-waiting-${index}`} accessibilityRole="button" accessibilityLabel={`${entry.label}, ${t("noteMode", "addToQueue")}`} style={frame}
        onPress={() => { onAdd(entry); setAdded({ from: entry.id, at: queue.length }); }}>
        {body}<Ionicons name={fresh ? "checkmark-circle" : "add-circle-outline"} size={S.ms(22, 0.3)} color={C.accent} />
      </Pressable>
    );
    return (
      <View key={`${entry.id}-${index}`} testID={`note-queued-${index}`} style={frame}>
        {body}
        {playing ? <Ionicons name="lock-closed" size={S.ms(15, 0.3)} color={C.accent} style={{ paddingHorizontal: 10 }} />
          : ([-1, 1] as const).map((step) => (
            <Pressable key={step} testID={`note-queued-${step < 0 ? "up" : "down"}-${index}`} accessibilityRole="button"
              accessibilityLabel={`${entry.label}, ${t("noteMode", step < 0 ? "queueMoveUp" : "queueMoveDown")}`} disabled={target(index, step) < 0} hitSlop={6}
              onPress={() => move(index, step)} style={{ padding: 5, opacity: target(index, step) >= 0 ? 1 : 0.25 }}>
              <Ionicons name={step < 0 ? "chevron-up" : "chevron-down"} size={S.ms(18, 0.3)} color={C.textSecondary} />
            </Pressable>
          ))}
      </View>
    );
  };

  // `place` is the most a list may cover. The panel is only as tall as its items and scrolls beyond that.
  const panel = (side: Side, place: object) => (
    <View key={side} pointerEvents="box-none" style={[{ position: "absolute", zIndex: 5, justifyContent: landscape ? "flex-start" : "flex-end" }, place]}>
    <View testID={`note-panel-${side}`} style={{ flexShrink: 1, minHeight: 0, padding: 8, gap: 6, borderWidth: 1,
      borderColor: C.border, borderRadius: 14, backgroundColor: C.background }}>
      <Pressable onPress={() => toggle(side)} accessibilityRole="button" accessibilityState={{ expanded: true }} testID={`note-panel-close-${side}`}
        style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 }}>
        <Ionicons name={icon[side]} size={S.ms(15, 0.3)} color={C.accent} />
        <Text style={[font(13), { color: C.text }]}>{name[side]}</Text>
        <Text style={[font(11), { color: C.textTertiary, flex: 1 }]}>{count[side]}</Text>
        <Ionicons name={!landscape ? "chevron-down" : side === "waiting" ? "chevron-back" : "chevron-forward"} size={S.ms(18, 0.3)} color={C.textSecondary} />
      </Pressable>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1, minHeight: 0 }} contentContainerStyle={{ gap: 5 }} showsVerticalScrollIndicator={false}>
        {side === "waiting" && !waiting.length && (
          <Text testID="note-waiting-empty" style={{ color: C.textSecondary, fontSize: S.ms(12, 0.3), padding: 6 }}>{t("noteMode", "waitingEmpty")}</Text>
        )}
        {(side === "waiting" ? waiting : queue).map((entry, index) => row(entry, index, side))}
      </ScrollView>
    </View>
    </View>
  );

  if (landscape) return <>
    {(["waiting", "queue"] as const).map((side) => {
      const edge = side === "waiting" ? { left: 0 } : { right: 0 };
      if (open.includes(side)) return panel(side, { ...edge, top: 0, bottom, width });
      return (
        <Pressable key={side} testID={`note-panel-open-${side}`} accessibilityRole="button" accessibilityLabel={name[side]} onPress={() => toggle(side)}
          style={[{ position: "absolute", zIndex: 4, top: "28%", width: S.ms(40, 0.3), paddingVertical: 10, gap: 4, alignItems: "center",
            backgroundColor: C.surface + "E6", borderWidth: 1, borderColor: C.border }, edge,
            side === "waiting" ? { borderTopRightRadius: 12, borderBottomRightRadius: 12, borderLeftWidth: 0 }
              : { borderTopLeftRadius: 12, borderBottomLeftRadius: 12, borderRightWidth: 0 }]}>
          <Ionicons name={icon[side]} size={S.ms(18, 0.3)} color={C.accent} />
          <Text style={[font(9), { color: C.text, textAlign: "center" }]}>{name[side].replace(" ", "\n")}</Text>
          <Text style={[font(10), { color: C.textSecondary }]}>{count[side]}</Text>
        </Pressable>
      );
    })}
  </>;
  return <>
    {open[0] && panel(open[0], { left: 0, right: 0, bottom: bottom + noteQueueTabsHeight(S, landscape), height: Math.min(300, height * 0.42) })}
    <View style={{ position: "absolute", zIndex: 4, left: 8, right: 8, bottom, height: S.ms(38, 0.3), flexDirection: "row", gap: 8 }}>
      {(["waiting", "queue"] as const).map((side) => {
        const on = open.includes(side);
        return (
          <Pressable key={side} testID={`note-panel-open-${side}`} accessibilityRole="button" onPress={() => toggle(side)}
            style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 10, borderWidth: 1,
              borderColor: on ? C.accent : C.border, backgroundColor: C.surface + "E6" }}>
            <Ionicons name={icon[side]} size={S.ms(15, 0.3)} color={C.accent} />
            <Text style={[font(12), { color: C.text }]}>{name[side]}</Text>
            <Text style={[font(11), { color: C.textSecondary }]}>{count[side]}</Text>
            <Ionicons name={on ? "chevron-down" : "chevron-up"} size={S.ms(14, 0.3)} color={C.textSecondary} />
          </Pressable>
        );
      })}
    </View>
  </>;
}
