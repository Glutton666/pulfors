import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg from "react-native-svg";
import type { NoteHoldState } from "@/lib/notebook-note-hold";
import { flamOffset } from "@/lib/notebook-percussion";
import type { StaffStamp } from "@/lib/staff-notebook";
import { NotebookFlamGlyph } from "./NotebookPercussionGlyphs";
import { NotebookNoteGlyph, type NotebookNoteDuration } from "./NotebookNoteGlyph";

type Props = {
  state: NoteHoldState;
  stamp: StaffStamp;
  ko: boolean;
  width: number;
  height: number;
  onChoose: (state: NoteHoldState) => void;
  onApply: () => void;
  onCancel: () => void;
};

const ink = "#302d28";
const gold = "#a87932";
const softGold = "#f1e5c8";
const muted = "#777168";
const noteDuration = (glyph: string) => glyph as NotebookNoteDuration;

function HoldCell({
  rect,
  selected,
  label,
  onPress,
  children,
  testID,
}: {
  rect: { x: number; y: number; width: number; height: number };
  selected?: boolean;
  label: string;
  onPress: () => void;
  children?: React.ReactNode;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cell,
        {
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
        },
        selected && styles.cellSelected,
        pressed && styles.cellPressed,
      ]}
    >
      {children}
      <Text numberOfLines={1} style={[styles.cellLabel, selected && styles.cellLabelSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

function ChoiceNotation({
  stamp,
  count,
  kind,
}: {
  stamp: StaffStamp;
  count: 0 | 1 | 2 | 3;
  kind: "grace" | "tremolo";
}) {
  const proxy: StaffStamp = { ...stamp, x: 33, y: 42, size: 18 };
  const previewFlam = {
    ...(stamp.flam ?? { offset: -21 }),
    offset: -18,
    count: Math.max(1, count) as 1 | 2 | 3,
  };
  return (
    <Svg width={56} height={29} viewBox="0 0 66 47">
      <NotebookNoteGlyph
        duration={noteDuration(stamp.glyph)}
        x={33}
        y={41}
        size={18}
        tremolo={kind === "tremolo" && count > 0 ? count as 1 | 2 | 3 : undefined}
      />
      {kind === "grace" && count > 0 && (
        <NotebookFlamGlyph
          stamp={proxy}
          flam={previewFlam}
          width={66}
          pending={false}
          active={false}
        />
      )}
    </Svg>
  );
}

export function NotebookNoteHoldOverlay({
  state,
  stamp,
  ko,
  width,
  height,
  onChoose,
  onApply,
  onCancel,
}: Props) {
  const { layout } = state;
  const cancelLabel = ko ? "취소" : "Cancel";
  const proxyStamp: StaffStamp = {
    ...stamp,
    x: layout.anchor.x,
    y: layout.anchor.y,
  };
  const previewTremolo = state.stage === "tremolo" && state.count !== null ? state.count || undefined : stamp.tremolo;
  const previewFlam = state.stage === "position" ? state.flam
    : state.stage === "grace" && state.count !== null ? state.count ? { ...state.flam, count: state.count } : undefined : stamp.flam;

  const selectCategory = (stage: "grace" | "tremolo") => {
    onChoose({ ...state, stage, count: null });
  };

  const selectGrace = (count: 0 | 1 | 2 | 3) => {
    if (count === 0) {
      onChoose({ ...state, stage: "grace", count: 0 });
      onApply();
      return;
    }
    onChoose({
      ...state,
      stage: "position",
      count,
      flam: { ...state.flam, count },
      baseOffset: state.flam.offset,
      turn: state.point,
    });
  };

  const selectTremolo = (count: 0 | 1 | 2 | 3) => {
    onChoose({
      ...state,
      stage: "tremolo",
      count,
      tremolo: count === 0 ? undefined : count,
    });
    onApply();
  };

  const adjustSpacing = (direction: "closer" | "farther") => {
    const side = Math.sign(state.flam.offset) || 1;
    const step = direction === "closer" ? side * -4 : side * 4;
    const nextOffset = flamOffset(state.flam.offset + step, state.flam.offset);
    onChoose({
      ...state,
      baseOffset: nextOffset,
      turn: state.point,
      flam: { ...state.flam, offset: nextOffset },
    });
  };

  const stageCopy = state.stage === "category"
    ? (state.settling ? (ko ? "가운데 음표로 이동한 뒤 좌우로 고르세요" : "Move to the centre note, then left or right")
      : (ko ? "왼쪽 꾸밈음 · 오른쪽 트레몰로" : "Left: grace · Right: tremolo"))
    : state.stage === "grace"
      ? (ko
        ? `위로 개수 선택 · ${state.count ?? "—"}개 · 좌우로 꺾어 간격 조정`
        : `Up: count ${state.count ?? "—"} · turn sideways to space`)
      : state.stage === "tremolo"
        ? (ko
          ? `트레몰로 · 빗금 ${state.count ?? "—"}개 · 놓으면 적용`
          : `Tremolo on right · ${state.count === null ? "choose count" : `${state.count} selected`}`)
        : (ko
          ? `꾸밈음 ${state.count}개 · 간격 ${state.flam.offset} · 놓으면 적용`
          : `${state.count} grace notes · spacing ${state.flam.offset} · release to apply`);

  const noteY = layout.anchor.y;
  const previewTop = Math.max(0, Math.min(height - 104, noteY - 52));
  const previewLeft = Math.max(0, Math.min(width - 104, layout.anchor.x - 52));

  return (
    <View pointerEvents="box-none" style={styles.root} testID="notebook-note-hold-overlay">
      <View pointerEvents="none" style={styles.dim} />

      <View
        pointerEvents="none"
        testID="notebook-note-hold-target-preview"
        style={[
          styles.previewBacking,
          { left: previewLeft, top: previewTop },
        ]}
      />
      <Svg pointerEvents="none" width={width} height={height} style={StyleSheet.absoluteFill}>
        <NotebookNoteGlyph
          duration={noteDuration(stamp.glyph)}
          x={layout.anchor.x}
          y={layout.anchor.y}
          size={stamp.size}
          tremolo={previewTremolo}
        />
        {previewFlam && (
          <NotebookFlamGlyph
            stamp={proxyStamp}
            flam={previewFlam}
            width={width}
            pending={false}
            active={false}
          />
        )}
      </Svg>

      <View pointerEvents="none" style={[styles.instruction, { top: 12 }]}>
        <Text style={styles.instructionEyebrow}>
          {ko ? "악보 노트 · NOTE HOLD" : "SCORE NOTE · HOLD"}
        </Text>
        <Text numberOfLines={2} style={styles.instructionText}>{stageCopy}</Text>
      </View>

      <Pressable
        testID="notebook-note-hold-cancel"
        accessibilityRole="button"
        accessibilityLabel={cancelLabel}
        onPress={onCancel}
        style={({ pressed }) => [
          styles.cancel,
          {
            left: layout.cancel.x,
            top: layout.cancel.y,
            width: layout.cancel.width,
            height: layout.cancel.height,
          },
          pressed && styles.cellPressed,
        ]}
      >
        <Text style={styles.cancelText}>{cancelLabel}</Text>
      </Pressable>

      {state.stage === "category" && (
        <>
          <HoldCell
            testID="notebook-note-hold-category-grace"
            rect={layout.left}
            label={ko ? "꾸밈음" : "Grace"}
            onPress={() => selectCategory("grace")}
          >
            <Text style={styles.categoryMark}>‹</Text>
          </HoldCell>
          <HoldCell
            testID="notebook-note-hold-category-tremolo"
            rect={layout.right}
            label={ko ? "트레몰로" : "Tremolo"}
            onPress={() => selectCategory("tremolo")}
          >
            <Text style={styles.categoryMark}>≋</Text>
          </HoldCell>
        </>
      )}

      {state.stage === "grace" && layout.grace.map((rect, index) => {
        const count = index as 0 | 1 | 2 | 3;
        const label = count === 0
          ? (ko ? "없음" : "None")
          : (ko ? `${count}개` : `${count} grace`);
        return (
          <HoldCell
            key={`grace-${index}`}
            testID={`notebook-note-hold-grace-${index}`}
            rect={rect}
            selected={state.count === count}
            label={label}
            onPress={() => selectGrace(count)}
          >
            <ChoiceNotation stamp={stamp} count={count} kind="grace" />
          </HoldCell>
        );
      })}

      {state.stage === "tremolo" && layout.tremolo.map((rect, index) => {
        const count = index as 0 | 1 | 2 | 3;
        const label = count === 0
          ? (ko ? "없음" : "None")
          : (ko ? `빗금 ${count}개` : `${count} strokes`);
        return (
          <HoldCell
            key={`tremolo-${index}`}
            testID={`notebook-note-hold-tremolo-${index}`}
            rect={rect}
            selected={state.count === count}
            label={label}
            onPress={() => selectTremolo(count)}
          >
            <ChoiceNotation stamp={stamp} count={count} kind="tremolo" />
          </HoldCell>
        );
      })}

      {state.stage === "position" && (
        <>
          <HoldCell
            testID="notebook-note-hold-spacing-minus"
            rect={layout.left}
            label={ko ? "가까이" : "Closer"}
            onPress={() => adjustSpacing("closer")}
          >
            <Text style={styles.categoryMark}>−</Text>
          </HoldCell>
          <HoldCell
            testID="notebook-note-hold-spacing-plus"
            rect={layout.right}
            label={ko ? "멀리" : "Farther"}
            onPress={() => adjustSpacing("farther")}
          >
            <Text style={styles.categoryMark}>＋</Text>
          </HoldCell>
          <Pressable
            testID="notebook-note-hold-apply"
            accessibilityRole="button"
            accessibilityLabel={ko ? "간격 적용" : "Apply spacing"}
            onPress={onApply}
            style={({ pressed }) => [
              styles.apply,
              pressed && styles.applyPressed,
            ]}
          >
            <Text style={styles.applyText}>{ko ? "적용" : "Apply"}</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 100,
    overflow: "hidden",
  },
  dim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(39, 34, 27, 0.48)",
  },
  previewBacking: {
    position: "absolute",
    width: 104,
    height: 104,
    borderRadius: 18,
    backgroundColor: "#fffdf7",
    borderWidth: 1,
    borderColor: "#d8c7a2",
    shadowColor: "#201a12",
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  instruction: {
    position: "absolute",
    left: 14,
    maxWidth: 218,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "rgba(255, 252, 244, 0.96)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#d7c7a8",
  },
  instructionEyebrow: {
    color: gold,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.15,
    marginBottom: 3,
  },
  instructionText: {
    color: ink,
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
  },
  cancel: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.52)",
    backgroundColor: "rgba(57, 49, 38, 0.82)",
  },
  cancelText: {
    color: "#fff9ed",
    fontSize: 12,
    fontWeight: "700",
  },
  cell: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "rgba(255, 249, 235, 0.75)",
    backgroundColor: "rgba(255, 252, 245, 0.97)",
    shadowColor: "#261e11",
    shadowOpacity: 0.13,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  cellSelected: {
    backgroundColor: softGold,
    borderColor: gold,
    borderWidth: 1.5,
  },
  cellPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
  cellLabel: {
    color: muted,
    fontSize: 9,
    fontWeight: "700",
    lineHeight: 11,
    textAlign: "center",
    maxWidth: "96%",
  },
  cellLabelSelected: {
    color: ink,
  },
  categoryMark: {
    color: gold,
    fontSize: 22,
    fontWeight: "600",
    lineHeight: 25,
  },
  apply: {
    position: "absolute",
    left: "50%",
    bottom: 12,
    minWidth: 104,
    height: 42,
    marginLeft: -52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#a87932",
    backgroundColor: "#d4ad68",
    shadowColor: "#1d180f",
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  applyPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.97 }],
  },
  applyText: {
    color: "#30261a",
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
});
