import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePlaybackVisual } from "@/contexts/PlaybackVisualContext";
import type { MetronomeEngine } from "@/lib/metronome-engine";
import type { OnboardingLayout } from "@/lib/onboarding-layout";
import { RingPreview } from "./BeatPreview";
import { SectionLabel } from "./SectionLabel";

const LIMIT_MS = 200;
const HOLD_DELAY_MS = 400;
const HOLD_REPEAT_MS = 60;
const FLASH_MS = 110;

export interface OnboardingMatch {
  playing: boolean;
  preparing: boolean;
  beat: number;
  start: () => Promise<boolean>;
  stop: () => void;
  audioOffsetMs: number;
  hapticOffsetMs: number;
  onAudioOffsetChange: (value: number) => void;
  onHapticOffsetChange: (value: number) => void;
}

const formatMs = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}ms`;

/** Plays while the step is on screen; the light is the reference for the ear. */
export function MatchPlayer({ layout, match }: { layout: OnboardingLayout; match: OnboardingMatch }) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const { z } = layout;
  const visual = usePlaybackVisual(true);
  const running = match.playing || match.preparing;
  const beat = match.playing ? visual?.beat ?? match.beat : -1;
  const [lit, setLit] = useState(false);
  useLayoutEffect(() => {
    setLit(beat >= 0);
    if (beat < 0) return;
    const id = setTimeout(() => setLit(false), FLASH_MS);
    return () => clearTimeout(id);
  }, [beat]);

  const controls = useRef(match);
  controls.current = match;
  useEffect(() => {
    void controls.current.start();
    const stop = () => controls.current.stop();
    const subscription = AppState.addEventListener("change", (state) => { if (state === "background") stop(); });
    return () => { subscription.remove(); stop(); };
  }, []);

  return <View style={[
    styles.player,
    { gap: z(12), padding: z(16), borderRadius: z(14), backgroundColor: C.surface, borderColor: C.border },
    layout.matchRow && { flexDirection: "row", justifyContent: "space-evenly", gap: z(4), paddingVertical: z(8) },
    layout.land && !layout.tablet && { width: layout.headFlex < 1 ? "100%" : "85%", maxWidth: 300, paddingHorizontal: z(6) },
    layout.matchPlain && styles.plain,
  ]}>
    <View pointerEvents="none" testID="onboarding-match-ring">
      <RingPreview size={z(layout.ring)} beat={beat} dot={6} label={false} core={lit ? C.accent : C.surfaceLight} />
    </View>
    <Pressable testID="onboarding-match-play" accessibilityRole="button"
      onPress={() => { if (running) match.stop(); else void match.start(); }}
      style={[styles.play, { height: z(44), gap: z(6), paddingHorizontal: z(layout.land && !layout.tablet ? 14 : 24), borderRadius: z(10), backgroundColor: C.surfaceLight, borderColor: C.border }]}>
      <Ionicons name={running ? "stop" : "play"} size={z(16)} color={C.text} />
      <Text style={[styles.semibold, { fontSize: z(13), color: C.text }]}>{t("onboarding", running ? "matchStop" : "matchPlay")}</Text>
    </Pressable>
  </View>;
}

/** −5 −1 0 +1 +5. Holding a button repeats it, since phones can be off by 100 ms and more. */
function OffsetRow({ layout, icon, label, value, onLive, onCommit, testID }: {
  layout: OnboardingLayout; icon: React.ComponentProps<typeof SectionLabel>["icon"]; label: string; value: number;
  /** Heard at once. */
  onLive: (value: number) => void;
  /** Saved once the finger lifts. */
  onCommit: (value: number) => void;
  testID: string;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const { z } = layout;
  const [shown, setShown] = useState(value);
  const current = useRef(value);
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callbacks = useRef({ onLive, onCommit });
  callbacks.current = { onLive, onCommit };
  useEffect(() => {
    if (timer.current) return;
    current.current = value;
    setShown(value);
  }, [value]);

  const step = useCallback((delta: number) => {
    const next = delta ? Math.max(-LIMIT_MS, Math.min(LIMIT_MS, current.current + delta)) : 0;
    current.current = next;
    setShown(next);
    callbacks.current.onLive(next);
  }, []);
  const release = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (held.current) callbacks.current.onCommit(current.current);
  }, []);
  useEffect(() => release, [release]);
  const hold = (delta: number) => {
    held.current = false;
    if (timer.current) clearTimeout(timer.current);
    if (!delta) return;
    const repeat = () => {
      held.current = true;
      step(delta);
      timer.current = setTimeout(repeat, HOLD_REPEAT_MS);
    };
    timer.current = setTimeout(repeat, HOLD_DELAY_MS);
  };

  return <View style={{ gap: z(layout.bodyGap < 8 ? 4 : 8) }}>
    <SectionLabel layout={layout} icon={icon} text={label}>
      <Text numberOfLines={1} style={[styles.rowHint, { fontSize: z(12), color: C.textSecondary }]}>{t("onboarding", "matchHint")}</Text>
      <Text testID={`${testID}-value`} accessibilityLiveRegion="polite"
        style={[styles.semibold, styles.value, { minWidth: z(52), fontSize: z(14), color: C.accent }]}>{formatMs(shown)}</Text>
    </SectionLabel>
    <View style={[styles.buttons, { gap: z(8) }]}>
      {[-5, -1, 0, 1, 5].map((delta) => {
        const text = delta ? `${delta > 0 ? "+" : "−"}${Math.abs(delta)}` : "0";
        return <Pressable key={delta} testID={`${testID}${delta > 0 ? "+" : ""}${delta || "-reset"}`}
          accessibilityRole="button" accessibilityLabel={`${label} ${text} ms`}
          onPressIn={() => hold(delta)} onPressOut={release}
          onPress={() => {
            if (held.current) { held.current = false; return; }
            step(delta);
            onCommit(current.current);
          }}
          style={({ pressed }) => [styles.offset, {
            height: z(layout.offsetHeight), borderRadius: z(10), opacity: pressed ? 0.7 : 1,
            borderColor: delta ? C.border : C.accentMuted, backgroundColor: delta ? C.surfaceLight : C.accentDim,
          }, layout.tablet ? styles.wide : { width: delta ? 48 : 52 }]}>
          <Text style={[delta ? styles.medium : styles.semibold, { fontSize: z(layout.tablet ? 15 : delta ? 13 : 14), color: delta ? C.text : C.accent }]}>{text}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

export function MatchControls({ layout, match, engineRef }: {
  layout: OnboardingLayout; match: OnboardingMatch; engineRef: React.MutableRefObject<MetronomeEngine | null>;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  return <>
    <OffsetRow layout={layout} testID="onboarding-audio-offset" icon="volume-high-outline" label={t("onboarding", "matchSound")}
      value={match.audioOffsetMs} onLive={(value) => engineRef.current?.setAudioOffsetMs(value)} onCommit={match.onAudioOffsetChange} />
    {Platform.OS !== "web" && <OffsetRow layout={layout} testID="onboarding-haptic-offset" icon="phone-portrait-outline" label={t("onboarding", "matchVibration")}
      value={match.hapticOffsetMs} onLive={(value) => engineRef.current?.setHapticOffsetMs(value)} onCommit={match.onHapticOffsetChange} />}
    <Text style={[styles.footer, { fontSize: layout.z(12), lineHeight: layout.z(17), color: C.textSecondary }]}>{t("onboarding", "matchLater")}</Text>
  </>;
}

const styles = StyleSheet.create({
  player: { alignSelf: "center", width: "100%", alignItems: "center", borderWidth: 1 },
  plain: { borderWidth: 0, backgroundColor: "transparent" },
  play: { flexDirection: "row", alignItems: "center", justifyContent: "center", borderWidth: 1 },
  medium: { fontFamily: "SpaceGrotesk_500Medium" },
  semibold: { fontFamily: "SpaceGrotesk_600SemiBold" },
  rowHint: { flex: 1, textAlign: "right", fontFamily: "SpaceGrotesk_400Regular" },
  value: { textAlign: "right", fontVariant: ["tabular-nums"] },
  buttons: { flexDirection: "row", justifyContent: "center" },
  offset: { alignItems: "center", justifyContent: "center", borderWidth: 1 },
  wide: { flex: 1 },
  footer: { textAlign: "center", fontFamily: "SpaceGrotesk_400Regular" },
});
