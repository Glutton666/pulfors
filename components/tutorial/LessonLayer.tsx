import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text as RNText, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { onAccentColor } from "@/lib/color-contrast";
import { measureTarget, measureView, type TargetRect } from "@/lib/tutorial/bridge";
import type { LessonView, Spot, Text } from "@/lib/tutorial/lesson";
import { addLayer, nextLayerId, useIsTopLayer, useLessonScreen, type LessonScreen } from "@/lib/tutorial/lesson-store";
import { fingerFrames, placeCard, roundedPath, spotRect, unionRects, type FingerFrame, type Size } from "./lesson-layout";

const MEASURE_MS = 100;
/** The demonstration returns after this long without progress, and help is offered later. */
const DEMO_AGAIN_MS = 5000;
const HELP_MS = 9000;
const DEMO_LOOPS = 2;

type StepView = Extract<LessonView, { kind: "step" }>;
const sameRect = (a: TargetRect | null, b: TargetRect | null) => a === b || (!!a && !!b
  && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5
  && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5);

interface Area extends Size { spot: TargetRect | null; touch: TargetRect | null; from: TargetRect | null; to: TargetRect | null }
const NO_AREA: Area = { width: 0, height: 0, spot: null, touch: null, from: null, to: null };

/** Follows the current step's targets, in this layer's own coordinates. */
function useArea(rootRef: React.RefObject<View | null>, view: StepView | null): Area {
  const [area, setArea] = useState<Area>(NO_AREA);
  const viewRef = useRef(view);
  viewRef.current = view;
  const active = view !== null;
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const measure = async () => {
      const current = viewRef.current;
      const root = await measureView(rootRef.current as never);
      if (stopped) return;
      if (root && current) {
        const find = async (spot: Spot | undefined): Promise<TargetRect | null> => {
          if (!spot) return null;
          const ids = typeof spot.id === "string" ? [spot.id] : spot.id;
          const rects = (await Promise.all(ids.map(measureTarget))).filter((rect): rect is TargetRect => rect !== null);
          const joined = unionRects(rects.map((rect) => ({ ...rect, x: rect.x - root.x, y: rect.y - root.y })));
          return joined && spotRect(joined, spot, root);
        };
        const [spot, touch, from, to] = await Promise.all(
          [current.spot, current.touch, current.gesture?.from ?? current.touch, current.gesture?.to].map(find),
        );
        if (stopped) return;
        setArea((old) => old.width === root.width && old.height === root.height
          && sameRect(old.spot, spot) && sameRect(old.touch, touch) && sameRect(old.from, from) && sameRect(old.to, to)
          ? old : { width: root.width, height: root.height, spot, touch, from, to });
      }
      timer = setTimeout(() => void measure(), MEASURE_MS);
    };
    let timer = setTimeout(() => void measure(), 0);
    return () => { stopped = true; clearTimeout(timer); };
  }, [active, view?.beat, rootRef]);
  return area;
}

function Finger({ gesture, area }: { gesture: NonNullable<StepView["gesture"]>; area: Area }) {
  const progress = useRef(new Animated.Value(0)).current;
  const [visible, setVisible] = useState(true);
  const { from, to } = area;
  const demo = useMemo(() => (from ? fingerFrames(gesture.kind, from, to) : null),
    // Rounded, so a moving or shaking target does not restart the demonstration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gesture.kind, ...[from, to].flatMap((rect) => rect ? [Math.round(rect.x / 12), Math.round(rect.y / 12)] : [0, 0])]);
  useEffect(() => {
    if (!demo) return;
    const { ms } = demo;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const play = (left: number) => {
      if (stopped) return;
      setVisible(true);
      progress.setValue(0);
      Animated.timing(progress, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => {
        if (stopped || !finished) return;
        if (left > 1) { timer = setTimeout(() => play(left - 1), 350); return; }
        setVisible(false);
        timer = setTimeout(() => play(DEMO_LOOPS), DEMO_AGAIN_MS);
      });
    };
    play(DEMO_LOOPS);
    // The user's own finger takes over from the demonstration.
    const hide = () => {
      progress.stopAnimation();
      setVisible(false);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => play(DEMO_LOOPS), DEMO_AGAIN_MS);
    };
    if (Platform.OS === "web") document.addEventListener("pointerdown", hide, true);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      progress.stopAnimation();
      if (Platform.OS === "web") document.removeEventListener("pointerdown", hide, true);
    };
  }, [demo, progress]);
  if (!demo || !visible) return null;
  const inputRange = demo.frames.map((_, index) => index / (demo.frames.length - 1));
  const follow = (pick: (frame: FingerFrame) => number) =>
    progress.interpolate({ inputRange, outputRange: demo.frames.map(pick) });
  return (
    <Animated.View
      pointerEvents="none"
      testID="lesson-finger"
      style={[styles.finger, { transform: [{ translateX: follow((frame) => frame.x) }, { translateY: follow((frame) => frame.y) }] }]}
    >
      <Animated.View style={[styles.fingerPress, { opacity: follow((frame) => frame.press * 0.85) }]} />
      <Animated.View style={{ transform: [{ scale: follow((frame) => 1.12 - frame.press * 0.12) }] }}>
        <MaterialCommunityIcons name="hand-pointing-up" size={42} color="#fff" style={styles.fingerIcon} />
      </Animated.View>
    </Animated.View>
  );
}

function StepOverlay({ screen, view, area, passThrough }: { screen: LessonScreen; view: StepView; area: Area; passThrough: boolean }) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const insets = useSafeAreaInsets();
  const say = (text: Text) => text[language === "ko" ? 0 : 1];
  const [card, setCard] = useState<Size>({ width: 0, height: 0 });
  const [helpDue, setHelpDue] = useState(false);
  const { lesson, step, stepIndex, gesture } = view;
  const asking = gesture !== undefined;
  // Without a measured place to touch, the step must still be passable.
  const lost = asking && area.width > 0 && !area.touch;

  useEffect(() => {
    setHelpDue(false);
    if (!asking) return;
    const timer = setTimeout(() => setHelpDue(true), HELP_MS);
    return () => clearTimeout(timer);
  }, [view.beat, asking]);

  const { spot, touch, width, height } = area;
  const radius = view.spot?.round && spot ? Math.max(spot.width, spot.height) / 2 : 18;
  const cardWidth = Math.min(380, Math.max(0, width - 24));
  const position = placeCard(spot, { width: cardWidth, height: card.height }, area, {
    top: insets.top + 8, bottom: insets.bottom + 8, left: insets.left + 12, right: insets.right + 12,
  }, area.from ?? spot);
  const inChapter = lesson.steps.filter((other) => other.chapter === step.chapter);
  const chapterPosition = inChapter.indexOf(step);
  const blockers = asking && touch ? [
    { left: 0, right: 0, top: 0, height: touch.y },
    { left: 0, right: 0, top: touch.y + touch.height, bottom: 0 },
    { left: 0, width: touch.x, top: touch.y, height: touch.height },
    { left: touch.x + touch.width, right: 0, top: touch.y, height: touch.height },
  ] : lost ? [] : [{ left: 0, right: 0, top: 0, bottom: 0 }];

  return (
    <>
      {width > 0 && (
        <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width={width} height={height}>
          <Path
            d={`M0 0H${width}V${height}H0Z${spot ? roundedPath(spot, radius) : ""}`}
            fill="#04070b" fillOpacity={spot || !asking ? 0.74 : 0.2} fillRule="evenodd"
          />
          {spot && <Path d={roundedPath(spot, radius)} fill="none" stroke={C.accent} strokeWidth={asking ? 3 : 1.5} />}
        </Svg>
      )}
      {blockers.map((style, index) => (
        <View key={index} pointerEvents={passThrough ? "none" : "auto"} style={[styles.blocker, style]} onStartShouldSetResponder={() => true} testID={`lesson-blocker-${index}`} />
      ))}
      {asking && area.from && <Finger key={view.beat} gesture={gesture} area={area} />}
      <View
        testID="lesson-card"
        pointerEvents={passThrough ? "none" : "auto"}
        accessibilityLiveRegion="polite"
        onLayout={({ nativeEvent: { layout } }) => setCard({ width: layout.width, height: layout.height })}
        style={[styles.card, {
          left: position.left, top: position.top, width: cardWidth, maxHeight: Math.max(120, height - insets.top - insets.bottom - 16),
          backgroundColor: C.surface, borderColor: C.border, opacity: card.height > 0 && width > 0 ? 1 : 0,
        }]}
      >
        <View style={styles.header}>
          <RNText style={[styles.chapter, { color: C.accent }]} numberOfLines={1}>
            {say(lesson.chapters[step.chapter].name)} {chapterPosition + 1}/{inChapter.length}
          </RNText>
          <Pressable testID="lesson-skip" onPress={screen.onSkip} hitSlop={12} accessibilityRole="button">
            <RNText style={[styles.skip, { color: C.textTertiary }]}>{say(["건너뛰기", "Skip"])}</RNText>
          </Pressable>
        </View>
        <View style={styles.progress} accessible accessibilityLabel={`${stepIndex + 1}/${lesson.steps.length}`}>
          {lesson.chapters.map((_, index) => {
            const all = lesson.steps.filter((other) => other.chapter === index).length;
            const done = index < step.chapter ? all : index > step.chapter ? 0 : chapterPosition;
            return (
              <View key={index} style={[styles.segment, { flex: all, backgroundColor: C.border }]}>
                <View style={{ width: `${(done / all) * 100}%`, height: "100%", backgroundColor: C.accent }} />
              </View>
            );
          })}
        </View>
        <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} bounces={false}>
          <RNText testID="lesson-title" accessibilityRole="header" style={[styles.title, { color: C.text }]}>{say(view.title)}</RNText>
          {view.body && <RNText testID="lesson-body" style={[styles.body, { color: C.textSecondary }]}>{say(view.body)}</RNText>}
          {view.info && (
            <View style={styles.info}>
              {view.info.map(([term, meaning]) => (
                <View key={term[1]} style={styles.infoRow}>
                  <RNText style={[styles.infoTerm, { color: C.accent }]}>{say(term)}</RNText>
                  <RNText style={[styles.infoText, { color: C.textSecondary }]}>{say(meaning)}</RNText>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
        {(view.next || (asking && (helpDue || lost))) && (
          <View style={styles.actions}>
            {asking ? (
              <Pressable testID="lesson-help" accessibilityRole="button" onPress={screen.onHelp} style={[styles.button, { borderColor: C.border, borderWidth: 1 }]}>
                <RNText style={[styles.buttonText, { color: C.text }]}>{say(["대신 해주기", "Do it for me"])}</RNText>
              </Pressable>
            ) : (
              <Pressable testID="lesson-next" accessibilityRole="button" onPress={screen.onNext} style={[styles.button, { backgroundColor: C.accent }]}>
                <RNText style={[styles.buttonText, { color: onAccentColor(C.accent) }]}>{say(view.next!)}</RNText>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </>
  );
}

function CoverCard({ screen, view }: { screen: LessonScreen; view: Exclude<LessonView, StepView> }) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const say = (text: Text) => text[language === "ko" ? 0 : 1];
  const { lesson } = view;
  const button = (id: string, label: Text, onPress: () => void, primary: boolean) => (
    <Pressable key={id} testID={id} accessibilityRole="button" onPress={onPress}
      style={[styles.coverButton, primary ? { backgroundColor: C.accent } : { borderWidth: 1, borderColor: C.border }]}>
      <RNText style={[styles.buttonText, { color: primary ? onAccentColor(C.accent) : C.text }]}>{say(label)}</RNText>
    </Pressable>
  );
  const nextName: Text = lesson.mode === "beat" ? ["바 모드 배우기", "Learn bar mode"] : ["노트 모드 배우기", "Learn note mode"];
  const replay: Text = ["다시 보려면 메뉴의 설정에서 앱 관리를 여세요.", "To see it again, open App management in the menu's settings."];
  const [title, body, buttons] = view.kind === "intro"
    ? [lesson.title, lesson.intro, view.resumable
        ? [button("lesson-resume", ["이어서 하기", "Continue"], () => screen.onStart(true), true),
           button("lesson-start", ["처음부터", "Start over"], () => screen.onStart(false), false),
           button("lesson-skip", ["건너뛰기", "Skip"], screen.onSkip, false)]
        : [button("lesson-start", ["시작하기", "Start"], () => screen.onStart(false), true),
           button("lesson-skip", ["건너뛰기", "Skip"], screen.onSkip, false)]] as const
    : view.skipped
      ? [["레슨을 건너뛰었어요", "Lesson skipped"] as Text, replay,
          [button("lesson-close", ["알겠어요", "OK"], screen.onFinish, true)]] as const
      : [["레슨을 마쳤어요!", "Lesson complete!"] as Text,
          [`${lesson.outro[0]} ${replay[0]}`, `${lesson.outro[1]} ${replay[1]}`] as Text,
          [screen.onNextLesson && button("lesson-next-mode", nextName, screen.onNextLesson, true),
           button("lesson-close", ["끝내기", "Done"], screen.onFinish, !screen.onNextLesson)]] as const;
  return (
    <View style={styles.cover} onStartShouldSetResponder={() => true}>
      <View testID="lesson-cover" accessibilityViewIsModal style={[styles.coverCard, { backgroundColor: C.surface, borderColor: C.border }]}>
        <RNText testID="lesson-title" accessibilityRole="header" style={[styles.coverTitle, { color: C.text }]}>{say(title)}</RNText>
        <RNText style={[styles.body, styles.coverBody, { color: C.textSecondary }]}>{say(body)}</RNText>
        {buttons}
      </View>
    </View>
  );
}

/**
 * On the web a mouse drag that leaves the lit area would land on this layer, so
 * the layer lets everything through until the press that began below it ends.
 */
function usePressBelow(active: boolean): boolean {
  const [below, setBelow] = useState(false);
  useEffect(() => {
    if (!active || Platform.OS !== "web") return;
    const down = (event: PointerEvent) =>
      setBelow(!(event.target as Element | null)?.closest?.('[data-testid="lesson-layer"]'));
    const up = () => setBelow(false);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      setBelow(false);
    };
  }, [active]);
  return below;
}

/** Draws the running lesson. Also mounted inside the modals a lesson passes through. */
export function LessonLayer() {
  const screen = useLessonScreen();
  const [id] = useState(nextLayerId);
  useEffect(() => addLayer(id), [id]);
  const top = useIsTopLayer(id);
  const rootRef = useRef<View>(null);
  const view = screen && top ? screen.view : null;
  const stepView = view?.kind === "step" ? view : null;
  const area = useArea(rootRef, stepView);
  const pressBelow = usePressBelow(stepView !== null);
  if (!screen || !view) return null;
  return (
    <View ref={rootRef} collapsable={false} pointerEvents="box-none" style={styles.root} testID="lesson-layer">
      {stepView ? <StepOverlay screen={screen} view={stepView} area={area} passThrough={pressBelow} />
        : <CoverCard screen={screen} view={view as Exclude<LessonView, StepView>} />}
    </View>
  );
}

const styles = StyleSheet.create({
  // Above the mode header, which sits at 99999.
  root: { ...StyleSheet.absoluteFillObject, zIndex: 100000, elevation: 100 },
  blocker: { position: "absolute", ...(Platform.OS === "web" ? ({ cursor: "default", touchAction: "none" } as object) : {}) },
  finger: { position: "absolute", left: -20, top: -6, width: 42, height: 48 },
  fingerPress: { position: "absolute", left: 2, top: -12, width: 34, height: 34, borderRadius: 17, borderWidth: 3, borderColor: "#fff", backgroundColor: "#ffffff40" },
  fingerIcon: { textShadowColor: "#000", textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
  card: {
    position: "absolute", borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14,
    shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 12,
  },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  chapter: { flexShrink: 1, fontFamily: "SpaceGrotesk_600SemiBold", fontSize: 12 },
  skip: { fontFamily: "Inter_500Medium", fontSize: 13 },
  progress: { flexDirection: "row", gap: 4, marginTop: 9, marginBottom: 11 },
  segment: { height: 3, borderRadius: 2, overflow: "hidden" },
  title: { fontFamily: "Inter_700Bold", fontSize: 18, lineHeight: 25 },
  body: { fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 21, marginTop: 3 },
  info: { marginTop: 9, gap: 5 },
  infoRow: { flexDirection: "row", gap: 10 },
  infoTerm: { width: 92, fontFamily: "Inter_600SemiBold", fontSize: 13, lineHeight: 19 },
  infoText: { flex: 1, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: "row", justifyContent: "flex-end", marginTop: 12 },
  button: { minHeight: 44, borderRadius: 12, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  buttonText: { fontFamily: "Inter_600SemiBold", fontSize: 15 },
  cover: { ...StyleSheet.absoluteFillObject, backgroundColor: "#04070bd9", alignItems: "center", justifyContent: "center", padding: 24 },
  coverCard: { width: "100%", maxWidth: 360, borderWidth: 1, borderRadius: 22, padding: 22, gap: 10 },
  coverTitle: { fontFamily: "Inter_700Bold", fontSize: 22, lineHeight: 30 },
  coverBody: { marginTop: 0, marginBottom: 8 },
  coverButton: { minHeight: 48, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
});
