/** Stop/pause and next for a playing queue: one bar of its own, the same for every kind of entry.
 * It is pinned to the bottom of the playing area, which leaves `noteControlsHeight` free for it.
 * While the queue plays it fades. A tap works right away and also brings it back. */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useScale, type ScaleValues } from "@/lib/scale";
import { tutorialTarget } from "@/lib/tutorial/bridge";
import type { NoteNextButtonProps } from "@/hooks/useNoteNextPress";

const FADE_AFTER_MS = 3000;
const FADED_OPACITY = 0.45;
// Dark enough for white icons over a white score page.
const GLASS = "rgba(8,11,16,0.62)";

const buttonSize = (S: ScaleValues, landscape: boolean) => S.ms(landscape ? 52 : 64, 0.4);
const barPadding = (S: ScaleValues) => S.ms(8, 0.3);
export const noteControlsHeight = (S: ScaleValues, landscape: boolean) => buttonSize(S, landscape) + barPadding(S) * 2;

export function NotePlaybackControls({ state, label, onToggle, disabled = false, hasNext, nextButtonProps, onClose, closeLabel, overMedia = false, landscape = false, right = 0 }: {
  state: "stop" | "pause" | "play" | "loading";
  label: string;
  onToggle: () => void;
  disabled?: boolean;
  hasNext: boolean;
  nextButtonProps?: NoteNextButtonProps & { accessibilityHint: string };
  /** Leaves a video or audio entry, whose main button only pauses. */
  onClose?: () => void;
  closeLabel?: string;
  /** Floats over a photo: fades to dark glass instead of letting the page show through. */
  overMedia?: boolean;
  landscape?: boolean;
  /** Width of the panel to its right. */
  right?: number;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const S = useScale();
  const s = useMemo(() => makeStyles(S, landscape), [S, landscape]);
  // Paused, stopped by an error or still loading: the buttons are what the person needs next.
  const canFade = (state === "stop" || state === "pause") && !disabled;
  const [touches, setTouches] = useState(0);
  const [faded, setFaded] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    setFaded(false);
    if (!canFade) return;
    const timer = setTimeout(() => setFaded(true), FADE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [canFade, touches]);
  useEffect(() => {
    const animation = Animated.timing(opacity, {
      toValue: faded && !overMedia ? FADED_OPACITY : 1, duration: faded ? 400 : 80, useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
  }, [faded, overMedia, opacity]);
  const glass = faded && overMedia;
  const ink = (color: string) => glass ? "#fff" : color;
  // Seen before the buttons handle the same touch, and never taken from them.
  const wake = () => { setTouches((count) => count + 1); return false; };

  return (
    <Animated.View testID="note-playback-controls" dataSet={{ faded }} style={[s.bar, { opacity, right }]} pointerEvents="box-none"
      onStartShouldSetResponderCapture={wake}>
      <Pressable testID="note-play-button" accessibilityRole="button" accessibilityLabel={label}
        disabled={disabled} onPress={onToggle}
        style={[s.main, { backgroundColor: glass ? GLASS : state === "stop" ? C.danger : C.accent, opacity: disabled ? 0.5 : 1 }]}>
        {state === "loading" ? <ActivityIndicator size="small" color={C.background} />
          : <Ionicons name={state} size={S.ms(32, 0.4)} color={ink(state === "stop" ? "#fff" : C.background)} />}
      </Pressable>
      {hasNext && (
        <Pressable ref={tutorialTarget("note-next")} testID="note-next-entry" {...nextButtonProps}
          accessibilityRole="button" accessibilityLabel={t("noteMode", "nextBeat")}
          style={[s.next, { borderColor: C.accent + "55", backgroundColor: glass ? GLASS : overMedia ? C.surface + "E6" : C.accent + "15" }]}>
          <Ionicons name="play-skip-forward" size={S.ms(22, 0.4)} color={ink(C.accent)} />
          <Text numberOfLines={1} style={[s.nextText, { color: ink(C.accent) }]}>{t("noteMode", "nextBeat")}</Text>
        </Pressable>
      )}
      {onClose && (
        <Pressable testID="note-video-close" accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose}
          style={[s.close, { borderColor: C.border, backgroundColor: C.surface }]}>
          <Ionicons name="close" size={S.ms(24, 0.4)} color={C.textSecondary} />
        </Pressable>
      )}
    </Animated.View>
  );
}

const makeStyles = (S: ScaleValues, landscape: boolean) => {
  const size = buttonSize(S, landscape);
  return StyleSheet.create({
    bar: { position: "absolute", left: 0, bottom: 0, zIndex: 3, height: noteControlsHeight(S, landscape), paddingHorizontal: S.ms(8, 0.3),
      flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.ms(10, 0.3) },
    main: { width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center" },
    next: { flex: 1, minWidth: 0, maxWidth: S.ms(landscape ? 200 : 280, 0.4), height: size, borderRadius: S.ms(14, 0.3), borderWidth: 1,
      flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S.ms(4, 0.3) },
    nextText: { fontSize: S.ms(15, 0.3), fontWeight: "600" },
    close: { width: S.ms(48, 0.4), height: size, borderRadius: S.ms(14, 0.3), borderWidth: 1, alignItems: "center", justifyContent: "center" },
  });
};
