import React, { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AnimatedModal } from "@/components/AnimatedModal";
import { BeatDisplaySlider } from "@/components/onboarding/BeatDisplaySlider";
import { RingPreview, StaffPreview, useDemoBeat } from "@/components/onboarding/BeatPreview";
import { LookStep } from "@/components/onboarding/LookStep";
import { MatchControls, MatchPlayer, type OnboardingMatch } from "@/components/onboarding/MatchStep";
import { SoundStep } from "@/components/onboarding/SoundStep";
import { TermWheel } from "@/components/onboarding/TermWheel";
import { Spacing } from "@/constants/tokens";
import { useLanguage } from "@/contexts/LanguageContext";
import { applyAppIcon } from "@/lib/app-icon";
import { useTheme } from "@/contexts/ThemeContext";
import type { PrepareTonePreview } from "@/hooks/useTonePreview";
import { onAccentColor } from "@/lib/color-contrast";
import { LANGUAGE_OPTIONS } from "@/lib/i18n";
import type { MetronomeEngine } from "@/lib/metronome-engine";
import { onboardingLayout, type OnboardingLayout } from "@/lib/onboarding-layout";
import type { SoundSet } from "@/lib/storage";

const STEPS = [
  { icon: "language-outline", title: "languageTitle", subtitle: "languageSubtitle" },
  { icon: "color-palette-outline", title: "lookTitle", subtitle: "lookSubtitle" },
  { icon: "volume-high-outline", title: "soundSetTitle", subtitle: "soundSetSubtitle" },
  { icon: "pulse-outline", title: "matchTitle", subtitle: "matchSubtitle" },
] as const;
const LAST_STEP = STEPS.length - 1;

interface OnboardingModalProps {
  visible: boolean;
  /** Every choice is applied and saved as it is made, so finishing carries nothing. */
  onComplete: () => void;
  beatStaffNotation: boolean;
  onBeatStaffNotationChange: (staff: boolean) => void;
  soundSet: SoundSet;
  onSoundSetChange: (set: SoundSet) => void;
  prepareTonePreview: PrepareTonePreview;
  match: OnboardingMatch;
  engineRef: React.MutableRefObject<MetronomeEngine | null>;
}

function LanguageStep({ layout }: { layout: OnboardingLayout }) {
  const { colors: C } = useTheme();
  const { language, setLanguage, t } = useLanguage();
  const { z } = layout;
  return <View accessibilityRole="radiogroup" accessibilityLabel={t("onboarding", "languageTitle")} style={{ gap: z(layout.bodyGap) }}>
    {LANGUAGE_OPTIONS.map((option) => {
      const on = option.value === language;
      return <Pressable key={option.value} testID={`onboarding-lang-${option.value}`} accessibilityRole="radio"
        accessibilityState={{ checked: on }} aria-checked={on} onPress={() => setLanguage(option.value)}
        style={[styles.language, { minHeight: z(60), paddingHorizontal: z(20), borderRadius: z(12), borderColor: on ? C.accent : C.border, backgroundColor: on ? C.accentDim : C.surface }]}>
        <Text style={[styles.semibold, { fontSize: z(16), color: on ? C.accent : C.text }]}>{option.label}</Text>
        {on && <Ionicons name="checkmark-circle" size={z(22)} color={C.accent} />}
      </Pressable>;
    })}
  </View>;
}

/** Roomy tablets keep the chosen beat display in view while sounds are picked. */
function ChosenDisplay({ staff, layout }: { staff: boolean; layout: OnboardingLayout }) {
  const beat = useDemoBeat(true);
  const size = layout.z(layout.soundPreview);
  return <View pointerEvents="none" style={styles.centered}>
    {staff ? <StaffPreview width={size * 1.2} beat={beat} /> : <RingPreview size={size} beat={beat} />}
  </View>;
}

export function OnboardingModal({
  visible, onComplete, beatStaffNotation, onBeatStaffNotationChange,
  soundSet, onSoundSetChange, prepareTonePreview, match, engineRef,
}: OnboardingModalProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [step, setStep] = useState(0);
  const layout = onboardingLayout(width - insets.left - insets.right, height - insets.top - insets.bottom);
  const { land, z } = layout;
  const last = step === LAST_STEP;
  const { icon, title, subtitle } = STEPS[step];

  // Runs when the screen closes, whether it is hidden or unmounted.
  useEffect(() => visible ? () => { void applyAppIcon("finished-choosing"); } : undefined, [visible]);

  // Leaving the last step stops its playback, which has to happen before a lesson opens.
  const { stop } = match;
  const finish = useCallback(() => { stop(); onComplete(); }, [onComplete, stop]);
  const back = () => setStep((old) => Math.max(0, old - 1));
  const next = () => { if (last) finish(); else setStep(step + 1); };

  const picture = step === 0 ? <TermWheel layout={layout} />
    : step === 1 ? <BeatDisplaySlider staff={beatStaffNotation} onChange={onBeatStaffNotationChange} layout={layout} />
      : step === 2 ? (layout.soundPreview ? <ChosenDisplay staff={beatStaffNotation} layout={layout} /> : null)
        : <MatchPlayer layout={layout} match={match} />;
  const controls = step === 0 ? <LanguageStep layout={layout} />
    : step === 1 ? <LookStep layout={layout} />
      : step === 2 ? <SoundStep layout={layout} soundSet={soundSet} onChange={onSoundSetChange} prepareTonePreview={prepareTonePreview} />
        : <MatchControls layout={layout} match={match} engineRef={engineRef} />;

  const heading = <View style={[styles.heading, { gap: z(layout.headGap), paddingTop: z(layout.headTop), paddingHorizontal: land ? Spacing.none : z(20) }]}>
    {layout.iconAbove && <Ionicons name={icon} size={z(40)} color={C.accent} />}
    <View style={[styles.titleRow, { gap: z(8) }]}>
      {!layout.iconAbove && <Ionicons name={icon} size={z(24)} color={C.accent} />}
      <Text accessibilityRole="header" style={[styles.title, { fontSize: z(layout.titleSize), lineHeight: z(layout.titleSize * 1.3), color: C.text }]}>{t("onboarding", title)}</Text>
    </View>
    {layout.showSubtitle && <Text style={[styles.subtitle, { fontSize: z(13), lineHeight: z(18), color: C.textSecondary }]}>
      {t("onboarding", last && Platform.OS === "web" ? "matchSubtitleWeb" : subtitle)}
    </Text>}
  </View>;

  const onAccent = onAccentColor(C.accent);
  const nextButton = <Pressable testID="onboarding-next" onPress={next} accessibilityRole="button"
    accessibilityLabel={t("onboarding", last ? "start" : "next")} accessibilityHint={t("onboarding", last ? "startHint" : "nextHint")}
    style={[styles.next, { height: z(layout.nextHeight), borderRadius: z(land ? 12 : 14), gap: z(8), backgroundColor: C.accent },
      land && { width: "85%", maxWidth: z(220) }]}>
    <Text style={[styles.nextText, { fontSize: z(land ? 15 : 16), color: onAccent }]}>{t("onboarding", last ? "start" : "next")}</Text>
    {!last && <Ionicons name="arrow-forward" size={z(18)} color={onAccent} />}
  </Pressable>;

  const bodyStyle = { gap: z(layout.bodyGap), paddingVertical: z(layout.bodyPadding) };
  return <AnimatedModal visible={visible} transparent={false} onRequestClose={back}>
    <View testID="onboarding" style={[styles.container, {
      backgroundColor: C.background,
      paddingTop: insets.top + z(layout.appPadding), paddingBottom: insets.bottom + z(layout.appPadding),
      paddingLeft: insets.left, paddingRight: insets.right,
    }]}>
      <View style={[styles.topBar, { paddingHorizontal: z(20) }]}>
        {step > 0 ? <Pressable testID="onboarding-back" onPress={back} hitSlop={10} style={[styles.corner, { minWidth: z(72), minHeight: z(44) }]}
          accessibilityRole="button" accessibilityLabel={t("onboarding", "back")} accessibilityHint={t("onboarding", "backHint")}>
          <Ionicons name="chevron-back" size={z(22)} color={C.textSecondary} />
        </Pressable> : <View style={{ minWidth: z(72), minHeight: z(44) }} />}
        <View accessible accessibilityRole="progressbar" accessibilityLabel={t("onboarding", "stepProgress")}
          accessibilityValue={{ min: 1, max: STEPS.length, now: step + 1, text: `${step + 1} / ${STEPS.length}` }} style={[styles.dots, { gap: z(6) }]}>
          {STEPS.map((item, index) => <View key={item.title} style={{
            width: z(index === step ? 24 : 6), height: z(6), borderRadius: z(3), backgroundColor: index === step ? C.accent : C.textTertiary,
          }} />)}
        </View>
        <Pressable testID="onboarding-skip" onPress={finish} hitSlop={10} style={[styles.corner, styles.skip, { minWidth: z(72), minHeight: z(44) }]}
          accessibilityRole="button" accessibilityLabel={t("onboarding", "skip")} accessibilityHint={t("onboarding", "skipHint")}>
          <Text style={[styles.medium, { fontSize: z(14), color: C.textSecondary }]}>{t("onboarding", "skip")}</Text>
        </Pressable>
      </View>

      {land ? <View key={step} style={[styles.columns, { gap: z(layout.sideGap), paddingHorizontal: z(layout.sideGap) }]}>
        <View style={{ flex: layout.headFlex }}>
          {heading}
          <View style={styles.picture}>{picture}</View>
          <View style={[styles.landNext, { paddingBottom: z(layout.tablet ? 26 : layout.headGap < 8 ? 6 : 12) }]}>{nextButton}</View>
        </View>
        <ScrollView testID="onboarding-scroll" style={styles.fill} contentContainerStyle={[styles.grow, bodyStyle]} showsVerticalScrollIndicator={false}>
          {controls}
        </ScrollView>
      </View> : <>
        {heading}
        <ScrollView key={step} testID="onboarding-scroll" style={styles.fill} showsVerticalScrollIndicator={false}
          contentContainerStyle={[layout.bodyCentered && styles.grow, styles.column, bodyStyle, { paddingHorizontal: z(20), maxWidth: layout.bodyMaxWidth }]}>
          {picture}
          {controls}
        </ScrollView>
        <View style={[styles.column, { paddingHorizontal: z(20), paddingVertical: z(layout.bottomPadding), maxWidth: layout.bodyMaxWidth }]}>{nextButton}</View>
      </>}
    </View>
  </AnimatedModal>;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  fill: { flex: 1 },
  grow: { flexGrow: 1, justifyContent: "center" },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  corner: { justifyContent: "center" },
  skip: { alignItems: "flex-end" },
  dots: { flexDirection: "row", alignItems: "center" },
  heading: { alignItems: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  title: { flexShrink: 1, textAlign: "center", fontFamily: "SpaceGrotesk_700Bold" },
  subtitle: { textAlign: "center", fontFamily: "SpaceGrotesk_400Regular" },
  columns: { flex: 1, flexDirection: "row" },
  column: { width: "100%", alignSelf: "center" },
  picture: { flex: 1, justifyContent: "center", overflow: "hidden" },
  landNext: { alignItems: "center" },
  centered: { alignItems: "center" },
  language: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 2 },
  medium: { fontFamily: "SpaceGrotesk_500Medium" },
  semibold: { fontFamily: "SpaceGrotesk_600SemiBold" },
  next: { flexDirection: "row", alignItems: "center", justifyContent: "center", alignSelf: "center", width: "100%" },
  nextText: { fontFamily: "SpaceGrotesk_700Bold" },
});
