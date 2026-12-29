import { tutorialTarget } from "@/lib/tutorial/bridge";
import React, { useEffect, useRef } from "react";
import { View, Pressable, Platform, ActivityIndicator, PanResponder, Animated, type ViewStyle, type StyleProp } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Spacing } from "@/constants/tokens";
import { useMediaCountInBeat } from "@/lib/media-count-in";
import { CountInNumber } from "./CountInNumber";
import type { TranslationFn } from "@/lib/i18n";
import {
  createBarPlayGestureState,
  updateBarPlayGesture,
  type BarPlayGestureState,
} from "@/lib/bar-play-gesture";

export interface BarPlayButtonProps {
  isPlaying: boolean;
  isPreparing: boolean;
  /** Shows loading but stays pressable, so it can be called off. */
  loading?: boolean;
  barLoopMode: "loop" | "once";
  onTogglePlay: () => void;
  onBarLoopModeChange: (mode: "loop" | "once") => void;
  blockPlayMode?: "sequential" | "loop" | "random";
  onBlockPlayModeChange?: (mode: "sequential" | "loop" | "random") => void;
  onRandomPlayRequest?: () => void;
  disabled?: boolean;
  labels?: {
    once: string;
    loop: string;
    random: string;
    play: string;
    stop: string;
    switchToOnce: string;
    switchToLoop: string;
  };
  baseStyle: StyleProp<ViewStyle>;
  accentColor: string;
  dangerColor: string;
  backgroundColor: string;
  idleIconColor?: string;
  playingIconColor?: string;
  iconSize: number;
  badgeIconSize: number;
  sizeOverride?: { width: number; height: number; borderRadius: number };
  testID?: string;
  t: TranslationFn;
}

export function BarPlayButton({
  isPlaying,
  isPreparing,
  loading = false,
  barLoopMode,
  onTogglePlay,
  onBarLoopModeChange,
  blockPlayMode,
  onRandomPlayRequest,
  disabled = false,
  labels,
  baseStyle,
  accentColor,
  dangerColor,
  backgroundColor,
  idleIconColor = accentColor,
  playingIconColor = dangerColor,
  iconSize,
  badgeIconSize,
  sizeOverride,
  testID = "bar-play-button",
  t,
}: BarPlayButtonProps) {
  const countInBeat = useMediaCountInBeat();
  // A running count-in can be cancelled with the same button.
  const startBusy = isPreparing && countInBeat === null;
  const gestureStateRef = useRef<BarPlayGestureState>(
    createBarPlayGestureState(),
  );
  const gestureTriggeredRef = useRef(false);
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const resetGesture = () => {
    gestureStateRef.current = createBarPlayGestureState();
    gestureTriggeredRef.current = false;
  };

  const playEntryFeedback = () => {
    shakeAnim.stopAnimation();
    scaleAnim.stopAnimation();
    Animated.parallel([
      Animated.sequence([
        Animated.timing(shakeAnim, { toValue: -7, duration: 55, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 7, duration: 110, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: -4, duration: 75, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 0, duration: 55, useNativeDriver: true }),
      ]),
      Animated.sequence([
        Animated.timing(scaleAnim, { toValue: 1.06, duration: 110, useNativeDriver: true }),
        Animated.timing(scaleAnim, { toValue: 1, duration: 220, useNativeDriver: true }),
      ]),
    ]).start();
  };

  useEffect(() => {
    if (isPlaying || isPreparing) resetGesture();
  }, [isPlaying, isPreparing]);

  useEffect(() => {
    return () => {
      resetGesture();
      shakeAnim.stopAnimation();
      scaleAnim.stopAnimation();
    };
  }, [scaleAnim, shakeAnim]);

  const shakePanel = PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_e, g) =>
      !disabled &&
      !isPlaying &&
      !isPreparing &&
      !gestureTriggeredRef.current &&
      !!onRandomPlayRequest &&
      Math.abs(g.dx) > 8 &&
      Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
    onPanResponderGrant: () => {
      gestureStateRef.current = createBarPlayGestureState();
      gestureTriggeredRef.current = false;
    },
    onPanResponderMove: (_e, g) => {
      if (disabled || isPlaying || isPreparing || gestureTriggeredRef.current) return;
      const result = updateBarPlayGesture(gestureStateRef.current, g.dx);
      gestureStateRef.current = result.state;
      if (result.triggered) {
        gestureTriggeredRef.current = true;
        playEntryFeedback();
        if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        onRandomPlayRequest?.();
      }
    },
    onPanResponderRelease: () => {
      resetGesture();
    },
    onPanResponderTerminate: () => {
      resetGesture();
    },
  });

  const handleLongPress = () => {
    const next = barLoopMode === "loop" ? "once" : "loop";
    onBarLoopModeChange(next);
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  };

  const isRandom = blockPlayMode === "random";

  const barLoopModeLabel = barLoopMode === "loop"
    ? labels?.loop ?? t("barModeView", "loopModeLoop")
    : labels?.once ?? t("barModeView", "loopModeOnce");

  const blockPlayModeLabel = blockPlayMode === "sequential"
    ? t("barModeView", "blockModeSequential")
    : blockPlayMode === "loop"
    ? t("barModeView", "blockModeLoop")
    : blockPlayMode === "random"
    ? labels?.random ?? t("barModeView", "blockModeRandom")
    : undefined;

  const accessibilityValueText = blockPlayModeLabel
    ? `${barLoopModeLabel}, ${blockPlayModeLabel}`
    : barLoopModeLabel;

  return (
    <Animated.View style={{ transform: [{ translateX: shakeAnim }, { scale: scaleAnim }] }} {...shakePanel.panHandlers}>
      <Pressable
        ref={tutorialTarget(testID)}
        onPress={onTogglePlay}
        onLongPress={handleLongPress}
        delayLongPress={400}
        style={({ pressed }) => [
          baseStyle,
          sizeOverride,
          pressed && { opacity: 0.7 },
          (startBusy || disabled) && { opacity: 0.5 },
          barLoopMode === "loop" && { borderWidth: 1.5, borderColor: accentColor },
        ]}
        testID={testID}
        disabled={startBusy || disabled}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? labels?.stop ?? t("barModeView", "stopLabel") : labels?.play ?? t("barModeView", "playLabel")}
        accessibilityValue={{ text: accessibilityValueText }}
        accessibilityState={{ busy: isPreparing || loading, disabled: startBusy || disabled }}
        accessibilityHint={
          barLoopMode === "loop"
            ? labels?.switchToOnce ?? t("barModeView", "hintSwitchToOnce")
            : labels?.switchToLoop ?? t("barModeView", "hintSwitchToLoop")
        }
      >
        {countInBeat !== null ? (
          <CountInNumber beat={countInBeat} size={iconSize} color={accentColor} />
        ) : isPreparing || loading ? (
          <ActivityIndicator size="small" color={loading ? idleIconColor : accentColor} />
        ) : (
          <Ionicons
            name={isPlaying ? "stop" : "play"}
            size={iconSize}
            color={isPlaying ? playingIconColor : idleIconColor}
            style={!isPlaying ? { marginLeft: Spacing.xxs } : undefined}
          />
        )}
      </Pressable>
      {barLoopMode === "loop" && (
        <View
          accessible
          accessibilityLabel={labels?.loop ?? t("barModeView", "loopModeLoop")}
          style={{
            position: "absolute",
            top: -6,
            right: -6,
            backgroundColor: accentColor,
            borderRadius: 7,
            width: 14,
            height: 14,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Ionicons name="repeat" size={badgeIconSize} color={backgroundColor} />
        </View>
      )}
      {isRandom && !isPlaying && (
        <View
          accessible
          accessibilityLabel={labels?.random ?? t("barModeView", "blockModeRandom")}
          style={{
            position: "absolute",
            bottom: -6,
            right: -6,
            backgroundColor: accentColor + "CC",
            borderRadius: 7,
            width: 14,
            height: 14,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Ionicons name="shuffle" size={badgeIconSize} color={backgroundColor} />
        </View>
      )}
    </Animated.View>
  );
}
