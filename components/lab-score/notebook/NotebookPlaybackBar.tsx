import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { NotebookSettings } from "@/lib/staff-notebook";
import { notebookAccentContrast, themeNotebookStyles } from "./notebook-theme";
import { measureInTouchSpace } from "@/lib/measure-in-touch-space";

type Props = {
  ko: boolean;
  settings: NotebookSettings;
  running: boolean;
  preparing: boolean;
  onSettings: (patch: Partial<NotebookSettings>) => void;
  onToggle: (mode?: "once" | "repeat" | "reshuffle") => void;
  pageIndex: number;
  pageCount: number;
  onPage: (index: number) => void;
  layoutKey?: number;
  pickerTop?: number;
  pickerBottom?: number;
  /** 랜덤 루디먼트 문제에서만: 출제 창을 다시 연다. 박자는 악보대로 세므로 박자 고르기 자리에 놓는다. */
  onNewExercise?: () => void;
  keyboardRef?: React.RefObject<((event: KeyboardEvent) => boolean) | null>;
};

const meters = Array.from({ length: 12 }, (_, index) => index + 1);

export function NotebookPlaybackBar({ ko, settings, running, preparing, onSettings, onToggle, pageIndex, pageCount, onPage, layoutKey, pickerTop, pickerBottom, keyboardRef, onNewExercise }: Props) {
  const { colors: C } = useTheme();
  const styles = React.useMemo(() => themeNotebookStyles(baseStyles, C), [C]);
  const { height: windowHeight } = useWindowDimensions();
  const [collapsed, setCollapsed] = useState(false);
  const [meterOpen, setMeterOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  useEffect(() => {
    if (!keyboardRef) return;
    keyboardRef.current = (event) => {
      if (!meterOpen) return false;
      if (event.key === "Escape") { event.preventDefault(); setMeterOpen(false); }
      return true;
    };
    return () => { keyboardRef.current = null; };
  }, [keyboardRef, meterOpen]);
  const [barBox, setBarBox] = useState({ y: 0, height: 54, width: 0 });
  const shellRef = useRef<View>(null);
  const [bpmDraft, setBpmDraft] = useState(String(settings.bpm));
  const compact = barBox.width > 0 && barBox.width < 410;
  const narrow = barBox.width > 0 && barBox.width < 300;
  const locked = Boolean(settings.source);
  const displayedBpm = settings.bpm;
  useEffect(() => setBpmDraft(String(displayedBpm)), [displayedBpm]);
  useEffect(() => {
    setMeterOpen(false);
    const frame = requestAnimationFrame(() => measureInTouchSpace(shellRef.current, (x, y, width, height) => setBarBox({ y, height, width })));
    return () => cancelAnimationFrame(frame);
  }, [layoutKey]);
  const displayedMeter = settings.source?.beatsPerMeasure ?? settings.beatsPerMeasure ?? 1;
  const topLimit = pickerTop ?? 8;
  const bottomLimit = pickerBottom ?? windowHeight - 8;
  const roomAbove = Math.max(0, barBox.y - topLimit - 8);
  const roomBelow = Math.max(0, bottomLimit - (barBox.y + barBox.height) - 8);
  const openAbove = roomBelow < Math.min(244, meters.length * 31 + 8) && roomAbove > roomBelow;
  const modeMenuAbove = roomBelow < 148 && roomAbove > roomBelow;
  const menuMaxHeight = Math.max(40, Math.min(244, openAbove ? roomAbove : roomBelow));

  const commitBpm = (text = bpmDraft) => {
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) {
      setBpmDraft(String(displayedBpm));
      return;
    }
    const next = Math.max(20, Math.min(300, Math.round(parsed)));
    setBpmDraft(String(next));
    onSettings({ bpm: next });
  };

  return (
    <View ref={shellRef} collapsable={false} style={styles.shell} onLayout={() => measureInTouchSpace(shellRef.current, (x, y, width, height) => setBarBox({ y, height, width }))}>
      <View style={[styles.row, compact && styles.compactRow]}>
        <Pressable
          testID="notebook-playback-collapse"
          accessibilityRole="button"
          accessibilityLabel={collapsed ? (ko ? "재생바 펼치기" : "Expand playback controls") : (ko ? "재생바 접기" : "Collapse playback controls")}
          accessibilityState={{ expanded: !collapsed }}
          onPress={() => { setCollapsed((value) => !value); setMeterOpen(false); }}
          style={[styles.collapse, compact && styles.compactCollapse, narrow && { width: 20 }]}
          hitSlop={4}
        >
          <Ionicons name={collapsed ? "chevron-down" : "chevron-up"} size={16} color={C.textSecondary} />
        </Pressable>
        {collapsed ? (
          <Text style={styles.collapsedText}>{running ? (ko ? "재생 중" : "Playing") : (ko ? "재생" : "Playback")}</Text>
        ) : (
          <>
            {onNewExercise && !locked ? <Pressable testID="notebook-rudiment-next" accessibilityRole="button"
              accessibilityLabel={ko ? "다른 랜덤 루디먼트 내기" : "New random rudiments"} onPress={onNewExercise} hitSlop={4} style={styles.control}>
              <Text style={styles.miniLabel}>{ko ? "루디먼트" : "RUDIMENTS"}</Text>
              <View style={[styles.meterButton, compact && styles.compactMeterButton]}>
                <Ionicons name="dice-outline" size={14} color={C.accent} /><Text style={styles.meterValue}>{ko ? "새 문제" : "New"}</Text>
              </View>
            </Pressable> : <View style={styles.control}>
              <Text style={styles.miniLabel}>{ko ? "박자" : "METER"}</Text>
              <Pressable
                testID="notebook-meter"
                accessibilityRole="button"
                accessibilityLabel={ko ? "박자 선택" : "Choose meter"}
                accessibilityState={{ expanded: meterOpen, disabled: locked }}
                disabled={locked}
                onPress={() => setMeterOpen((value) => !value)}
                style={[styles.meterButton, compact && styles.compactMeterButton, narrow && { minWidth: 38, paddingHorizontal: 1, gap: 1 }, locked && styles.locked]}
              >
                <Text style={styles.meterValue}>{displayedMeter}/4</Text>
                <Ionicons name={meterOpen ? "chevron-up" : "chevron-down"} size={13} color={C.textSecondary} />
              </Pressable>
            </View>}
            <View style={styles.divider} />
            <View style={styles.control}>
              <Text style={styles.miniLabel}>{ko ? "빠르기" : "BPM"}</Text>
              <View style={[styles.bpmBox, compact && styles.compactBpmBox, narrow && { width: 38, minWidth: 38, paddingHorizontal: 0 }, locked && styles.locked]}>
                <TextInput
                  testID="notebook-bpm"
                  accessibilityLabel={ko ? "분당 박자" : "Beats per minute"}
                  value={locked ? String(displayedBpm) : bpmDraft}
                  editable={!locked}
                  keyboardType="number-pad"
                  returnKeyType="done"
                  onChangeText={setBpmDraft}
              onBlur={() => commitBpm()}
              onSubmitEditing={(event) => commitBpm(event.nativeEvent.text)}
                  style={styles.bpmInput}
                />
                {!compact && <Text style={styles.bpmSuffix}>bpm</Text>}
              </View>
            </View>
            {locked && !compact ? <View style={styles.lockIcon}><Ionicons name="lock-closed-outline" size={13} color={C.textSecondary} /></View> : null}
          </>
        )}
        <View style={styles.rowSpacer} />
        <View style={styles.pageControls}>
          {([-1, 1] as const).map((direction) => {
            const disabled = direction < 0 ? pageIndex <= 0 : pageIndex >= pageCount - 1;
            return <Pressable key={direction}
              testID={direction < 0 ? "notebook-page-previous" : "notebook-page-next"}
              accessibilityRole="button"
              accessibilityLabel={direction < 0 ? (ko ? "이전 페이지" : "Previous page") : (ko ? "다음 페이지" : "Next page")}
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => onPage(pageIndex + direction)}
              style={[styles.pageButton, disabled && styles.locked]}
            >
              <Ionicons name={direction < 0 ? "chevron-back" : "chevron-forward"} size={17} color={disabled ? C.textTertiary : C.text} />
            </Pressable>;
          })}
        </View>
        {preparing ? <View style={styles.preparing}><View style={styles.pulse} />{!compact && <Text style={styles.preparingText}>{ko ? "준비 중" : "Preparing"}</Text>}</View> : null}
        <Pressable
          testID="notebook-playback-random"
          accessibilityRole="switch"
          accessibilityLabel={ko ? "무작위 재생" : "Random play"}
          accessibilityState={{ checked: Boolean(settings.random) }}
          aria-checked={Boolean(settings.random)}
          onPress={() => onSettings({ random: !settings.random })}
          style={[styles.randomButton, compact && styles.compactRandomButton, narrow && { width: 30, minWidth: 30, paddingHorizontal: 2 }, settings.random && styles.randomButtonActive]}
        >
          <Ionicons name="shuffle-outline" size={17} color={settings.random ? notebookAccentContrast(C) : C.textSecondary} />
          {!collapsed && !compact ? <Text style={[styles.randomText, settings.random && styles.randomTextActive]}>{ko ? "무작위" : "Random"}</Text> : null}
        </Pressable>
        <Pressable
          testID="notebook-play"
          accessibilityRole="button"
          accessibilityLabel={running || preparing ? (ko ? "정지" : "Stop") : (ko ? "재생" : "Play")}
          accessibilityState={{ selected: running, busy: preparing }}
          onLongPress={() => { if (!running && !preparing) { setMeterOpen(false); setModeMenuOpen(true); } }}
          onPress={() => { setModeMenuOpen(false); onToggle(); }}
          style={[styles.playButton, compact && styles.compactPlayButton, narrow && { minWidth: 32, paddingHorizontal: 3 }, (running || preparing) && styles.stopButton]}
        >
          <Ionicons name={running || preparing ? "stop" : "play"} size={15} color={notebookAccentContrast(C)} />
          {!collapsed && !compact ? <Text style={styles.playText}>{running || preparing ? (ko ? "정지" : "Stop") : (ko ? "재생" : "Play")}</Text> : null}
        </Pressable>
        {modeMenuOpen && !running && !preparing ? (
          <>
            <Pressable testID="notebook-playback-mode-dismiss" accessibilityRole="button"
              accessibilityLabel={ko ? "재생 방식 메뉴 닫기" : "Close playback mode menu"}
              onPress={() => setModeMenuOpen(false)} style={StyleSheet.absoluteFill} />
            <View testID="notebook-playback-mode-menu" accessibilityRole="menu"
              style={[styles.modeMenu, { [modeMenuAbove ? "bottom" : "top"]: barBox.height + 4,
                right: 0, backgroundColor: C.surface, borderColor: C.border }]}>
              {([
                ["once", ko ? "한 번 재생" : "Play once"],
                ["repeat", ko ? "현재 순서 반복" : "Repeat this order"],
                ["reshuffle", ko ? "매회 새 순서로 반복" : "Shuffle each pass"],
              ] as const).map(([mode, label]) => (
                <Pressable key={mode} testID={`notebook-play-mode-${mode}`} accessibilityRole="menuitem"
                  accessibilityState={{ selected: settings.playbackMode === mode }}
                  onPress={() => { setModeMenuOpen(false); onToggle(mode); }} style={styles.modeMenuOption}>
                  <Text style={[styles.modeMenuText, { color: C.text }]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
      </View>
      {!collapsed && meterOpen && !locked ? (
        <ScrollView
          style={[styles.meterMenu, { maxHeight: menuMaxHeight, [openAbove ? "bottom" : "top"]: openAbove ? barBox.height + 4 : barBox.height - 3 }]}
          keyboardShouldPersistTaps="handled"
        >
          {meters.map((meter) => (
            <Pressable
              key={meter}
              testID={`notebook-meter-${meter}`}
              accessibilityRole="button"
              accessibilityState={{ selected: displayedMeter === meter }}
              onPress={() => {
                onSettings({ beatsPerMeasure: meter });
                setMeterOpen(false);
              }}
              style={[styles.meterOption, displayedMeter === meter && styles.meterOptionActive]}
            >
              <Text style={[styles.meterOptionText, displayedMeter === meter && styles.meterOptionTextActive]}>{meter}/4</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  shell: { position: "relative", zIndex: 10, alignSelf: "center", width: "100%", maxWidth: 410, overflow: "visible" },
  row: { minHeight: 48, flexDirection: "row", alignItems: "center", paddingHorizontal: 5, gap: 8 },
  collapse: { width: 31, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#f6f1e8" },
  compactCollapse: { width: 28 },
  randomButton: { minWidth: 72, minHeight: 36, paddingHorizontal: 9, borderRadius: 10, borderWidth: 1, borderColor: "#e7ddce", backgroundColor: "#f7f2e9", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  compactRandomButton: { width: 44, minWidth: 44, height: 36, minHeight: 36, paddingHorizontal: 0 },
  randomButtonActive: { backgroundColor: "#826747", borderColor: "#826747" },
  randomText: { color: "#75654d", fontSize: 10, fontWeight: "700" },
  randomTextActive: { color: "#fffaf1" },
  rowSpacer: { flex: 1, minWidth: 0 },
  pageControls: { flexDirection: "row", alignItems: "center" },
  pageButton: { width: 28, height: 38, alignItems: "center", justifyContent: "center" },
  collapsedText: { color: "#6c604e", fontSize: 11, fontWeight: "700" },
  control: { alignItems: "center", justifyContent: "center", gap: 2 },
  miniLabel: { color: "#a0927d", fontSize: 8, fontWeight: "800", letterSpacing: 0.8 },
  meterButton: { minWidth: 58, minHeight: 29, paddingHorizontal: 7, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 8, backgroundColor: "#f5f0e7" },
  meterValue: { color: "#574a38", fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  divider: { height: 28, width: 1, backgroundColor: "#ece5da" },
  bpmBox: { height: 29, minWidth: 73, paddingHorizontal: 7, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 8, backgroundColor: "#f5f0e7" },
  bpmInput: { width: 38, minWidth: 34, padding: 0, textAlign: "right", color: "#554835", fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  bpmSuffix: { color: "#968974", fontSize: 9, fontWeight: "600" },
  locked: { opacity: 0.68 },
  lockIcon: { marginLeft: -5, marginTop: 11 },
  playButton: { minWidth: 73, minHeight: 38, paddingHorizontal: 11, borderRadius: 11, backgroundColor: "#806546", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  stopButton: { backgroundColor: "#635b50" },
  playText: { color: "#fffaf1", fontSize: 11, fontWeight: "700" },
  preparing: { flexDirection: "row", alignItems: "center", gap: 5, marginRight: 1 },
  pulse: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#b18a53" },
  preparingText: { color: "#968873", fontSize: 9 },
  meterMenu: { position: "absolute", left: 39, zIndex: 30, width: 76, minHeight: 42, padding: 4, borderRadius: 11, borderWidth: 1, borderColor: "#e4dbce", backgroundColor: "#fffdf8", shadowColor: "#403321", shadowOpacity: 0.15, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
  compactRow: { minHeight: 46, paddingHorizontal: 2, gap: 3 },
  compactMeterButton: { minWidth: 49, paddingHorizontal: 4 },
  compactBpmBox: { width: 57, minWidth: 57, paddingHorizontal: 3 },
  compactPlayButton: { minWidth: 44, paddingHorizontal: 7 },
  meterOption: { minHeight: 31, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  meterOptionActive: { backgroundColor: "#eee5d7" },
  meterOptionText: { color: "#776b58", fontSize: 11, fontWeight: "600" },
  meterOptionTextActive: { color: "#5b4830" },
  modeMenu: { position: "absolute", zIndex: 40, width: 214, borderWidth: 1, borderRadius: 12, padding: 5,
    shadowColor: "#403321", shadowOpacity: 0.17, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 9 },
  modeMenuOption: { minHeight: 42, justifyContent: "center", paddingHorizontal: 12, borderRadius: 8 },
  modeMenuText: { fontSize: 13, fontWeight: "600" },
});
