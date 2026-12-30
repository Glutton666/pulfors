/** What a queued beat or bar entry looks like while Note mode plays it: the same dial, bar rows
 * or staff it was saved with, read-only. Notebook and video entries have their own stages. */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useScale } from "@/lib/scale";
import { DialBeatDot } from "@/components/DialBeatDot";
import { SubdivisionCell } from "@/components/SubdivisionCell";
import { NoteStaffProgress } from "@/components/NoteStaffProgress";
import { SwipeableBarRow } from "@/components/bar-mode/SwipeableBarRow";
import { BAR_ROW_H, getSampleCellCoverage } from "@/components/bar-mode/BarModeTypes";
import type { LoopBlock } from "@/components/beat-indicator.types";
import { getResponsiveBeatDotLayout } from "@/lib/beat-indicator-layout";
import { getBarBlockRepeatText, getBarBlockSpans, getBarSymbolBadges } from "@/lib/bar-row-info";
import { getBarPlaybackInfo } from "@/lib/bar-playback-info";
import { buildBarRandomDisplayItems } from "@/lib/bar-random-session";
import { migrateLayerBlocks } from "@/lib/practice-entry-helpers";
import { noteQueueEntryRepeats } from "@/lib/note-queue-helpers";
import { pureGetSubPattern } from "@/lib/metronome-engine-pure";
import { getSubdivisionCellLayout } from "@/lib/subdivision-cell-layout";
import type { BeatType, ProgressInfo } from "@/lib/metronome-engine";
import type { PlaybackVisual } from "@/lib/playback-visual";
import type { PracticeEntry } from "@/lib/storage";

const MAX_DIAL = 460;
const STAFF_ROW_H = 72;

export interface NoteEntryStageProps {
  entry: PracticeEntry;
  /** Playing beat (beat entry) or bar (bar entry); -1 before the first one. */
  currentBeat: number;
  activeSubNote: number;
  denominator: 2 | 4 | 8;
  progressInfo?: ProgressInfo | null;
  playbackVisual?: PlaybackVisual | null;
  beatDirection?: "cw" | "ccw";
  barRowHeight?: number;
  barCellOpacity?: number;
  /** Tempo of a video entry played at another speed. */
  scaleBpm?: (bpm: number) => number;
}

const isBarEntry = (entry: PracticeEntry) => (entry.mode ?? "bar") === "bar";

function entryCells(entry: PracticeEntry, beat: number): BeatType[] {
  if (beat < 0) return [];
  const cells = entry.beatSubdivisions?.[String(beat)];
  // The same rule as the engine: a muted beat mutes its splits, an accented one raises the first.
  return pureGetSubPattern([entry.beatTypes?.[beat] ?? "normal"], new Map(cells && cells.length > 1 ? [[0, cells]] : []), 0);
}

function useBeatLabel(entry: PracticeEntry, currentBeat: number) {
  const { t } = useLanguage();
  const unit = isBarEntry(entry) ? t("noteMode", "filterBar") : t("noteMode", "beatUnit");
  return `${unit} ${currentBeat >= 0 ? currentBeat + 1 : "-"} / ${Math.max(1, entry.beatsPerMeasure)}`;
}

const splitColor = (C: ReturnType<typeof useTheme>["colors"], type: BeatType) =>
  type === "strong" ? C.accent : type === "accent" ? C.accentMuted : type === "mute" ? "transparent" : C.textSecondary;

function BeatDial({ entry, currentBeat, activeSubNote, playbackVisual, beatDirection, size, children }: Pick<NoteEntryStageProps,
  "entry" | "currentBeat" | "activeSubNote" | "playbackVisual" | "beatDirection"> & { size: number; children?: React.ReactNode }) {
  const total = Math.max(1, entry.beatsPerMeasure);
  const { dotSize, dotRadiusFromCenter } = getResponsiveBeatDotLayout(size * 0.125, size / 2, total);
  return (
    <View testID="note-beat-dial" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {Array.from({ length: total }, (_, beat) => (
        <DialBeatDot key={beat} index={beat} total={total} isActive={currentBeat === beat}
          beatType={entry.beatTypes?.[beat] ?? "normal"} onPress={() => {}} isDropTarget={false}
          subdivisionCount={size < 160 ? 0 : entry.beatSubdivisions?.[String(beat)]?.length ?? 0}
          playbackVisual={playbackVisual?.beat === beat ? playbackVisual : null} beatDirection={beatDirection}
          dDialRadius={size / 2} dDotRadiusFromCenter={dotRadiusFromCenter} dDotSize={dotSize} />
      ))}
      {children}
    </View>
  );
}

/** The splits of the beat being played, with the sounding one enlarged. */
function SubdivisionDots({ entry, currentBeat, activeSubNote, dot }: Pick<NoteEntryStageProps,
  "entry" | "currentBeat" | "activeSubNote"> & { dot: number }) {
  const { colors: C } = useTheme();
  return (
    <View testID="note-subdivision-progress" style={[styles.dots, { minHeight: dot * 1.5, gap: dot * 0.6 }]}>
      {entryCells(entry, currentBeat).map((type, index) => {
        const active = index === activeSubNote;
        const size = active ? dot * 1.5 : dot;
        return <View key={index} testID={`note-subdivision-${index}`} style={{
          width: size, height: size, borderRadius: size / 2, opacity: active ? 1 : 0.6,
          backgroundColor: splitColor(C, type),
          borderWidth: type === "mute" ? 1.5 : 0, borderColor: C.textSecondary,
        }} />;
      })}
    </View>
  );
}

const splitRowHeight = (S: ReturnType<typeof useScale>) => Math.min(30, S.ms(28, 0.5));

/** The same splits just under the dial, drawn like Beat mode's subdivision bar.
 * It keeps its height before the first beat, so the dial above doesn't move. */
function SubdivisionRow({ entry, currentBeat, activeSubNote, width }: Pick<NoteEntryStageProps,
  "entry" | "currentBeat" | "activeSubNote"> & { width: number }) {
  const S = useScale();
  const cells = entryCells(entry, currentBeat);
  const preferredCellSize = splitRowHeight(S);
  const { cellSize, radius } = getSubdivisionCellLayout({
    containerWidth: width, cellCount: cells.length, preferredCellSize, preferredGap: S.ms(3, 0.3),
  });
  return (
    <View testID="note-subdivision-progress" style={[styles.splitRow, { width, height: preferredCellSize }]}>
      {cells.map((type, index) => (
        <View key={index} testID={`note-subdivision-${index}`}>
          <SubdivisionCell type={type} size={cellSize} radius={radius} opacity={index === activeSubNote ? 1 : 0.5} />
        </View>
      ))}
    </View>
  );
}

function BeatCount({ entry, currentBeat, size }: Pick<NoteEntryStageProps, "entry" | "currentBeat"> & { size: number }) {
  const { colors: C } = useTheme();
  return (
    <View style={styles.count}>
      <Text testID="note-current-beat" allowFontScaling={false}
        style={[styles.bold, { color: C.accent, fontSize: size, lineHeight: size * 1.08 }]}>
        {currentBeat >= 0 ? currentBeat + 1 : "—"}
      </Text>
      <Text allowFontScaling={false} style={[styles.medium, { color: C.textTertiary, fontSize: Math.max(12, size * 0.28) }]}>
        {` / ${Math.max(1, entry.beatsPerMeasure)}`}
      </Text>
    </View>
  );
}

function useBarEntry(entry: PracticeEntry, denominator: 2 | 4 | 8, progressInfo?: ProgressInfo | null) {
  const model = useMemo(() => {
    const { barRepeats, loopBlocks } = migrateLayerBlocks((entry.loopBlocks ?? []) as LoopBlock[], { ...entry.barRepeats });
    const order = entry.blockPlayMode === "random" ? entry.randomBarOrder ?? [] : [];
    return {
      barRepeats, loopBlocks,
      spans: getBarBlockSpans(loopBlocks, entry.beatsPerMeasure),
      coverage: getSampleCellCoverage({
        bpm: entry.bpm, beatsPerMeasure: entry.beatsPerMeasure, beatSubdivisions: entry.beatSubdivisions ?? {}, barRepeats,
        noteSamples: entry.noteSamples, noteSampleSources: entry.noteSampleSources, beatDenominator: denominator,
      }),
      // A saved random run lists its bars in the order they are played.
      items: buildBarRandomDisplayItems(entry.beatsPerMeasure, order.length ? {
        order: order.filter((bar) => bar < entry.beatsPerMeasure), cursor: 0, sourceCount: entry.beatsPerMeasure,
        active: true, remainingShuffleBag: [],
      } : null, loopBlocks),
    };
  }, [entry, denominator]);
  const findActive = (currentBar: number) => {
    const sequence = progressInfo?.randomSequenceIndex;
    const exact = model.items.findIndex((item) => item.sourceBeat === currentBar &&
      (!item.isRandom || item.randomSequenceIndex === sequence));
    return exact >= 0 ? exact : model.items.findIndex((item) => item.sourceBeat === currentBar);
  };
  return { ...model, findActive };
}

function BarRows({ single = false, ...props }: NoteEntryStageProps & { single?: boolean }) {
  const { entry, currentBeat, activeSubNote, progressInfo, barRowHeight, barCellOpacity } = props;
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const S = useScale();
  const denominator = entry.staffNotation?.denominator ?? props.denominator;
  const { barRepeats, loopBlocks, spans, coverage, items, findActive } = useBarEntry(entry, denominator, progressInfo);
  const activeIndex = findActive(currentBeat);
  const staff = !!entry.staffNotation;
  const rowHeight = staff ? Math.max(STAFF_ROW_H, barRowHeight ?? BAR_ROW_H) : barRowHeight ?? BAR_ROW_H;
  const listRef = useRef<FlatList<(typeof items)[number]>>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    if (single || height <= 0) return;
    // Same follow rule as bar mode: keep the playing bar near the middle.
    const offset = Math.max(0, activeIndex * rowHeight - height / 2 + rowHeight / 2);
    listRef.current?.scrollToOffset?.({ offset, animated: false });
  }, [single, activeIndex, height, rowHeight]);

  const renderRow = (item: (typeof items)[number], index: number) => {
    const bar = item.sourceBeat;
    const isCurrent = index === activeIndex;
    const cells = entry.beatSubdivisions?.[String(bar)] ?? [];
    const repeat = barRepeats[bar] ?? null;
    const rowSpans = spans.get(bar) ?? [];
    const samples = Array.from({ length: cells.length || 1 }, (_, cell) => coverage.get(`${bar}-${cell}`));
    const progress = isCurrent && progressInfo?.beat === bar ? progressInfo : null;
    return (
      <SwipeableBarRow
        beat={item.displayBeat} beatType={entry.beatTypes?.[bar] ?? "normal"} subdivisions={cells} repeat={repeat}
        isCurrentBeat={isCurrent} activeSubNote={isCurrent ? activeSubNote : -1} isEditingBeat={false}
        blockDepth={rowSpans.reduce((depth, span) => Math.max(depth, span.depth), 0)}
        blockStart={rowSpans.some((span) => span.isStart)} blockEnd={rowSpans.some((span) => span.isEnd)}
        blockRepeatText={getBarBlockRepeatText(rowSpans, loopBlocks, progressInfo, true)}
        symbolBadges={getBarSymbolBadges(repeat, t("barModeView", "voltaBadge"))}
        isPlaying progressCurrent={progress?.barRepeatCurrent} progressTotal={progress?.barRepeatTotal}
        bpm={repeat?.bpm ?? entry.bpm} meterNumerator={repeat?.meterNumerator ?? (cells.length || 1)}
        meterDenominator={repeat?.meterDenominator ?? denominator} beatsPerMeasure={items.length}
        onPress={() => {}} onSwipeLeft={() => {}} onSwipeRight={() => {}} onLongPress={() => {}}
        colors={C} ms={S.ms} rowHeight={rowHeight} showStaffNotation={staff} cellOverlayOpacity={barCellOpacity}
        sampleCells={samples.map((sample) => sample?.kind === "direct")} sampleCellCoverage={samples}
      />
    );
  };

  if (single) {
    // Before the first tick show the bar that is about to start.
    const index = Math.max(0, activeIndex);
    return <View testID="note-bar-current" pointerEvents="none">{items[index] && renderRow(items[index], index)}</View>;
  }
  return (
    <FlatList
      ref={listRef} testID="note-bar-list" data={items} keyExtractor={(item) => item.key}
      renderItem={({ item, index }) => renderRow(item, index)}
      extraData={[activeIndex, activeSubNote, progressInfo, rowHeight, C]}
      getItemLayout={(_data, index) => ({ length: rowHeight, offset: rowHeight * index, index })}
      onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
      style={{ alignSelf: "stretch", flexGrow: 0, flexShrink: 1, minHeight: 0 }}
      showsVerticalScrollIndicator={false} scrollEnabled={false}
    />
  );
}

/** The tempo heard now: a bar entry can change it from bar to bar, a video can stretch it. */
function bpmText(entry: PracticeEntry, currentBeat: number, scaleBpm: (bpm: number) => number = (bpm) => bpm) {
  const bpm = isBarEntry(entry) ? getBarPlaybackInfo({
    currentBeat, beatsPerMeasure: entry.beatsPerMeasure, isPreparing: false, barRepeats: entry.barRepeats ?? {},
    beatSubdivisions: entry.beatSubdivisions ?? {}, bpm: entry.bpm, loopBlocks: (entry.loopBlocks ?? []) as LoopBlock[],
  }).bpm : entry.bpm;
  return String(Math.round(scaleBpm(bpm) * 10) / 10);
}

/** Tempo, meter and repeat state of the entry being played. */
function StageStatus({ entry, currentBeat, denominator, scaleBpm, color }: Pick<NoteEntryStageProps,
  "entry" | "currentBeat" | "denominator" | "scaleBpm"> & { color: string }) {
  const { t } = useLanguage();
  const { colors: C } = useTheme();
  const bar = isBarEntry(entry);
  const details = [
    bar ? t("noteMode", "barCount").replace("{{n}}", String(entry.beatsPerMeasure)) : `${entry.beatsPerMeasure}/${entry.staffNotation?.denominator ?? denominator}`,
    noteQueueEntryRepeats(entry) ? t("noteMode", "repeatUntilNext") : t("noteMode", "playModeOnce"),
  ];
  return (
    <View testID="note-entry-status" style={styles.status}>
      <Text testID="note-entry-bpm" style={[styles.bold, { color: C.accent, fontSize: 22 }]}>{bpmText(entry, currentBeat, scaleBpm)}</Text>
      <Text style={[styles.medium, { color, fontSize: 13 }]}>{`BPM · ${details.join(" · ")}`}</Text>
    </View>
  );
}

/** Fills the stage when nothing else (photo, video, notebook) is there to look at. */
export function NoteEntryStage(props: NoteEntryStageProps) {
  const { entry, currentBeat, activeSubNote } = props;
  const { colors: C } = useTheme();
  const S = useScale();
  const [box, setBox] = useState({ width: 280, height: 280 });
  const label = useBeatLabel(entry, currentBeat);
  const bar = isBarEntry(entry);
  // The dial and its splits are centred together; the space around the row closes up when height is short.
  const splitGap = Math.max(10, Math.min(28, box.height * 0.05));
  const dial = Math.max(120, Math.min(box.width - 16, box.height - splitRowHeight(S) - splitGap * 2, MAX_DIAL));
  return (
    <View testID="note-entry-stage" style={styles.stage}>
      <View testID="note-current-entry" style={styles.heading}>
        <Text testID="note-playing-title" numberOfLines={1}
          style={[styles.semi, { color: C.text, fontSize: S.ms(17, 0.3) }]}>{entry.label}</Text>
        <StageStatus entry={entry} currentBeat={currentBeat} denominator={props.denominator} scaleBpm={props.scaleBpm} color={C.textSecondary} />
      </View>
      <View testID="note-beat-progress" accessible accessibilityRole="text" accessibilityLabel={label} style={styles.body}
        onLayout={({ nativeEvent: { layout } }) => setBox((previous) =>
          previous.width === layout.width && previous.height === layout.height ? previous : { width: layout.width, height: layout.height })}>
        {bar ? (
          <BarRows {...props} />
        ) : entry.staffNotation ? (
          <NoteStaffProgress entry={entry} currentBeat={currentBeat} activeSubNote={activeSubNote} label={label} maxHeight={box.height} />
        ) : (
          <View style={{ alignItems: "center", gap: splitGap, paddingBottom: splitGap }}>
            <BeatDial entry={entry} currentBeat={currentBeat} activeSubNote={activeSubNote} playbackVisual={props.playbackVisual} beatDirection={props.beatDirection} size={dial}>
              <BeatCount entry={entry} currentBeat={currentBeat} size={dial * 0.24} />
            </BeatDial>
            <SubdivisionRow entry={entry} currentBeat={currentBeat} activeSubNote={activeSubNote}
              width={Math.min(box.width, Math.max(280, dial * 0.8))} />
          </View>
        )}
      </View>
    </View>
  );
}

/** The unfolded metronome bar: a small dial, the playing bar or the staff. */
function NoteEntryStrip(props: NoteEntryStageProps) {
  const { entry, currentBeat, activeSubNote } = props;
  const { colors: C } = useTheme();
  const label = useBeatLabel(entry, currentBeat);
  const panel = [styles.strip, { backgroundColor: C.surface + "E6", borderColor: C.border }];
  const status = <StageStatus entry={entry} currentBeat={currentBeat} denominator={props.denominator} scaleBpm={props.scaleBpm} color={C.textSecondary} />;
  if (isBarEntry(entry)) {
    return <View testID="note-beat-progress" accessible accessibilityRole="text" accessibilityLabel={label} style={panel}>
      {status}<BarRows {...props} single />
    </View>;
  }
  if (entry.staffNotation) {
    return <View style={[panel, { padding: 6 }]}>{status}
      <NoteStaffProgress entry={entry} currentBeat={currentBeat} activeSubNote={activeSubNote} label={label} compact />
    </View>;
  }
  return (
    <View testID="note-beat-progress" accessible accessibilityRole="text" accessibilityLabel={label}
      style={[panel, styles.beatStrip]}>
      <BeatDial entry={entry} currentBeat={currentBeat} activeSubNote={activeSubNote} playbackVisual={props.playbackVisual} beatDirection={props.beatDirection} size={72} />
      <View style={{ flexShrink: 1, gap: 4 }}>
        {status}
        <View style={styles.beatStripCount}>
          <BeatCount entry={entry} currentBeat={currentBeat} size={24} />
          <SubdivisionDots entry={entry} currentBeat={currentBeat} activeSubNote={activeSubNote} dot={8} />
        </View>
      </View>
    </View>
  );
}

/** One thin line above a photo, video or notebook with the tempo and the beat; a tap unfolds it. */
export function NoteMetronomeBar({ notice, ...props }: NoteEntryStageProps & { notice?: string }) {
  const { entry, currentBeat, activeSubNote } = props;
  const { colors: C } = useTheme();
  const label = useBeatLabel(entry, currentBeat);
  const [open, setOpen] = useState(false);
  const total = Math.max(1, entry.beatsPerMeasure);
  const bar = isBarEntry(entry);
  // A notebook that plays its own source has no beats to show.
  const hasBeats = !!entry.beatTypes?.length && !notice;
  const unfolded = open && hasBeats;
  return (
    <Pressable testID="note-metronome-bar" accessibilityRole="button" accessibilityState={{ expanded: unfolded }}
      accessibilityLabel={`${entry.label}, ${bpmText(entry, currentBeat, props.scaleBpm)} BPM${hasBeats ? `, ${label}` : ""}`}
      disabled={!hasBeats} onPress={() => setOpen(!open)} style={styles.barFrame}>
      <View style={[styles.barLine, { backgroundColor: C.surface + "E6", borderColor: C.border }]}>
        <Text style={[styles.bold, { color: C.accent, fontSize: 17 }]}>
          {bpmText(entry, currentBeat, props.scaleBpm)}<Text style={[styles.medium, { color: C.textSecondary, fontSize: 11 }]}> BPM</Text>
        </Text>
        <Text testID="note-current-entry" numberOfLines={1} style={[styles.semi, { color: C.text, fontSize: 13, flex: 1, textAlign: "left" }]}>{entry.label}</Text>
        {!!notice && <Text style={[styles.medium, { color: C.textSecondary, fontSize: 12 }]}>{notice}</Text>}
        {hasBeats && !unfolded && <>
          {!bar && total <= 8 && <View style={[styles.dots, { gap: 5 }]}>{Array.from({ length: total }, (_, beat) => {
            const type = entry.beatTypes?.[beat] ?? "normal";
            const active = beat === currentBeat;
            const size = active ? 14 : 9;
            return <View key={beat} style={{ width: size, height: size, borderRadius: size / 2, opacity: active ? 1 : 0.6,
              backgroundColor: active && type !== "mute" ? C.accent : splitColor(C, type),
              borderWidth: type === "mute" ? 1.5 : 0, borderColor: C.textSecondary }} />;
          })}</View>}
          <BeatCount entry={entry} currentBeat={currentBeat} size={18} />
          {bar && <SubdivisionDots entry={entry} currentBeat={currentBeat} activeSubNote={activeSubNote} dot={7} />}
        </>}
        {hasBeats && <Ionicons name={unfolded ? "chevron-up" : "chevron-down"} size={14} color={C.textSecondary} />}
      </View>
      {unfolded && <NoteEntryStrip {...props} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, minHeight: 0, alignSelf: "stretch", gap: 8 },
  heading: { alignItems: "center", gap: 2, paddingHorizontal: 12 },
  body: { flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center" },
  status: { flexDirection: "row", alignItems: "baseline", gap: 5 },
  count: { flexDirection: "row", alignItems: "baseline" },
  dots: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  splitRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-evenly", paddingHorizontal: 16 },
  // Above the photo's edge shading, which would dim it.
  barFrame: { zIndex: 2, gap: 4 },
  barLine: { minHeight: 34, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1 },
  strip: { alignSelf: "stretch", borderWidth: 1, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 4 },
  beatStrip: { flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 14, maxWidth: "100%" },
  beatStripCount: { flexDirection: "row", alignItems: "center", gap: 10 },
  bold: { fontFamily: "SpaceGrotesk_700Bold", includeFontPadding: false },
  semi: { fontFamily: "SpaceGrotesk_600SemiBold", textAlign: "center" },
  medium: { fontFamily: "SpaceGrotesk_500Medium" },
});
