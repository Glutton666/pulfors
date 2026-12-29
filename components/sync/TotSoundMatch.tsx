import React, { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useSoundMatch } from "@/hooks/useSoundMatch";
import { readWallOffsetMs } from "@/lib/sync/clock-map";
import { getTotMatch, isTotMatchStale, setTotMatch } from "@/lib/sync/matched-start";
import { SoundMatchPanel, type MatchRole } from "./SoundMatchPanel";

/** Matching phones by sound before a TOT start. No connection: it covers the clocks too. */
export function TotSoundMatch({ soundOffset }: { soundOffset: number }) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const ko = language === "ko";
  const [open, setOpen] = useState(() => getTotMatch() !== null);
  const [role, setRole] = useState<MatchRole | null>(() => getTotMatch()?.role ?? null);
  const [matched, setMatched] = useState(getTotMatch);
  const wallOffset = useRef(0);
  const offset = useRef(soundOffset);
  offset.current = soundOffset;

  const keep = (next: ReturnType<typeof getTotMatch>) => { setTotMatch(next); setMatched(next); };
  const match = useSoundMatch({
    toReference: () => {
      const current = getTotMatch();
      // Checking by ear must use the very clock reading that was matched.
      const wall = current && !isTotMatchStale(current) ? current.wallOffsetMs : readWallOffsetMs();
      wallOffset.current = wall;
      if (role === "reference") keep({ role: "reference", shiftMs: 0, wallOffsetMs: wall });
      return (ms) => ms + wall;
    },
    getShiftMs: () => (role === "member" ? getTotMatch()?.shiftMs ?? 0 : 0) + offset.current,
    onMatched: (shiftMs) => keep({ role: "member", shiftMs, wallOffsetMs: wallOffset.current }),
  });

  return (
    <View style={styles.box}>
      <Pressable
        onPress={() => { if (open) match.stop(); setOpen(!open); }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        testID="tot-sound-match"
        style={[styles.header, { borderColor: C.border }]}
      >
        <Text style={[styles.title, { color: C.text }]}>{ko ? "다른 폰과 소리로 맞추기" : "Match other phones by sound"}</Text>
        <Text style={{ color: C.textSecondary }}>{open ? "▴" : "▾"}</Text>
      </Pressable>
      {open && <>
        <SoundMatchPanel
          match={match}
          role={role}
          onRole={(next) => { if (next !== role) keep(null); setRole(next); }}
          matchedMs={matched?.role === "member" ? matched.shiftMs : null}
          stale={isTotMatchStale(matched)}
        />
        {matched && (
          <Pressable onPress={() => { match.stop(); keep(null); setRole(null); }} accessibilityRole="button"
            testID="tot-sound-match-clear" style={styles.clear}>
            <Text style={{ color: C.textSecondary, textDecorationLine: "underline" }}>{ko ? "맞춤 해제" : "Clear match"}</Text>
          </Pressable>
        )}
      </>}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  header: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 14, fontWeight: "600" },
  clear: { minHeight: 44, justifyContent: "center" },
});
