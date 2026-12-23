import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { NOTE_NEXT_HOLD_MS } from "@/hooks/useNoteNextPress";

/** Shown above the queue, where the pressing finger does not cover it. */
export function NoteNextHoldGauge({ label }: { label: string }) {
  const { colors: C } = useTheme();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1, duration: NOTE_NEXT_HOLD_MS, easing: Easing.linear, useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [progress]);
  return (
    <View pointerEvents="none" testID="note-next-hold-gauge" style={styles.overlay}>
      <View style={[styles.card, { backgroundColor: C.backgroundSecondary, borderColor: C.border }]}>
        <Text style={{ color: C.text, fontWeight: "700", textAlign: "center" }}>{label}</Text>
        <View style={[styles.track, { backgroundColor: C.border }]}>
          <Animated.View style={[styles.fill, { backgroundColor: C.accent,
            width: progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: "absolute", top: 8, left: 0, right: 0, alignItems: "center", zIndex: 100, elevation: 100 },
  card: { width: 240, maxWidth: "90%", borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8 },
});
