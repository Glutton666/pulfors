import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  View,
  Text,
  Pressable,
  PanResponder,
  useWindowDimensions,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from "react-native-reanimated";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useScale } from "@/lib/scale";

export type ModeSlot = "beat" | "bar" | "score" | "note" | "stage" | "menu";

const MODES: ModeSlot[] = ["beat", "bar", "score", "note", "stage", "menu"];
const POSITION_KEY = "metronome_dial_position_v1";

interface ModeSwitcherDialProps {
  currentMode: ModeSlot;
  onSelectMode: (mode: ModeSlot) => void;
  topInset: number;
  isLandscape: boolean;
}

function ModeIcon({ mode, size, color }: { mode: ModeSlot; size: number; color: string }) {
  switch (mode) {
    case "beat":
      return <Ionicons name="musical-note" size={size} color={color} />;
    case "bar":
      return <Ionicons name="reorder-three" size={size} color={color} />;
    case "score":
      return <Ionicons name="musical-notes" size={size} color={color} />;
    case "note":
      return <Ionicons name="list" size={size} color={color} />;
    case "stage":
      return <Ionicons name="mic-outline" size={size} color={color} />;
    case "menu":
      return <Ionicons name="menu" size={size} color={color} />;
  }
}

export function ModeSwitcherDial({
  currentMode,
  onSelectMode,
  topInset,
  isLandscape,
}: ModeSwitcherDialProps) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const S = useScale();
  const { width: winW, height: winH } = useWindowDimensions();

  const BTN_SIZE = S.ms(40, 0.5);
  const DIAL_HEIGHT = S.ms(72, 0.4);

  const defaultBtnRight = S.ms(20, 0.3);
  const defaultBtnTop = topInset + 12;

  const [isOpen, setIsOpen] = useState(false);
  const isOpenRef = useRef(false);
  useEffect(() => { isOpenRef.current = isOpen; }, [isOpen]);

  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);

  const [btnPos, setBtnPos] = useState<{ x: number; y: number } | null>(null);
  const btnPosRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { btnPosRef.current = btnPos; }, [btnPos]);

  const [highlightIndex, setHighlightIndex] = useState(
    Math.max(0, MODES.indexOf(currentMode))
  );
  const highlightIndexRef = useRef(highlightIndex);
  useEffect(() => { highlightIndexRef.current = highlightIndex; }, [highlightIndex]);

  const winWRef = useRef(winW);
  const winHRef = useRef(winH);
  useEffect(() => { winWRef.current = winW; }, [winW]);
  useEffect(() => { winHRef.current = winH; }, [winH]);
  const topInsetRef = useRef(topInset);
  useEffect(() => { topInsetRef.current = topInset; }, [topInset]);
  const isLandscapeRef = useRef(isLandscape);
  useEffect(() => { isLandscapeRef.current = isLandscape; }, [isLandscape]);
  const BTN_SIZE_REF = useRef(BTN_SIZE);
  useEffect(() => { BTN_SIZE_REF.current = BTN_SIZE; }, [BTN_SIZE]);

  useEffect(() => {
    AsyncStorage.getItem(POSITION_KEY).then((raw) => {
      if (!raw) return;
      try {
        const pos = JSON.parse(raw);
        if (typeof pos.x === "number" && typeof pos.y === "number") {
          setBtnPos(pos);
        }
      } catch {}
    });
  }, []);

  const overlayOpacity = useSharedValue(0);
  const dialTranslateY = useSharedValue(-60);
  const dialOpacity = useSharedValue(0);

  const openDial = useCallback(() => {
    setIsOpen(true);
    isOpenRef.current = true;
    overlayOpacity.value = withTiming(1, { duration: 200 });
    dialTranslateY.value = withTiming(0, {
      duration: 260,
      easing: Easing.out(Easing.cubic),
    });
    dialOpacity.value = withTiming(1, { duration: 200 });
  }, [overlayOpacity, dialTranslateY, dialOpacity]);

  const closeDial = useCallback(() => {
    overlayOpacity.value = withTiming(0, { duration: 180 });
    dialTranslateY.value = withTiming(-50, { duration: 200 });
    dialOpacity.value = withTiming(0, { duration: 180 });
    const timer = setTimeout(() => {
      setIsOpen(false);
      isOpenRef.current = false;
    }, 200);
    return () => clearTimeout(timer);
  }, [overlayOpacity, dialTranslateY, dialOpacity]);

  useEffect(() => {
    if (currentMode !== "menu") {
      const idx = MODES.indexOf(currentMode);
      if (idx >= 0) {
        setHighlightIndex(idx);
        highlightIndexRef.current = idx;
      }
    }
  }, [currentMode]);

  const slotWidth = winW / MODES.length;
  const swipeStartIdxRef = useRef(MODES.indexOf(currentMode));

  const dialPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gs) => Math.abs(gs.dx) > 5,
      onPanResponderGrant: () => {
        swipeStartIdxRef.current = highlightIndexRef.current;
      },
      onPanResponderMove: (_, gs) => {
        const slotDelta = -Math.round(gs.dx / slotWidth);
        const newIdx = Math.max(
          0,
          Math.min(MODES.length - 1, swipeStartIdxRef.current + slotDelta)
        );
        setHighlightIndex(newIdx);
        highlightIndexRef.current = newIdx;
      },
      onPanResponderRelease: (_, gs) => {
        const slotDelta = -Math.round(gs.dx / slotWidth);
        const newIdx = Math.max(
          0,
          Math.min(MODES.length - 1, swipeStartIdxRef.current + slotDelta)
        );
        setHighlightIndex(newIdx);
        highlightIndexRef.current = newIdx;
        setTimeout(() => {
          setIsOpen(false);
          isOpenRef.current = false;
          overlayOpacity.value = withTiming(0, { duration: 160 });
          dialOpacity.value = withTiming(0, { duration: 160 });
          dialTranslateY.value = withTiming(-50, { duration: 180 });
          setTimeout(() => onSelectMode(MODES[newIdx]), 160);
        }, 80);
      },
    })
  ).current;

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragBtnStartRef = useRef({ btnX: 0, btnY: 0, gx: 0, gy: 0 });
  const onSelectModeRef = useRef(onSelectMode);
  useEffect(() => { onSelectModeRef.current = onSelectMode; }, [onSelectMode]);

  const buttonPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: (_, gs) => {
        isDraggingRef.current = false;
        const curPos = btnPosRef.current;
        const curBtnX = curPos ? curPos.x : (winWRef.current - BTN_SIZE_REF.current - 20);
        const curBtnY = curPos ? curPos.y : (topInsetRef.current + 12);
        dragBtnStartRef.current = { btnX: curBtnX, btnY: curBtnY, gx: gs.x0, gy: gs.y0 };

        if (isLandscapeRef.current) {
          longPressTimerRef.current = setTimeout(() => {
            isDraggingRef.current = true;
            setIsDragging(true);
          }, 450);
        }
      },
      onMoveShouldSetPanResponder: (_, gs) =>
        isDraggingRef.current && (Math.abs(gs.dx) > 2 || Math.abs(gs.dy) > 2),
      onPanResponderMove: (_, gs) => {
        if (!isDraggingRef.current) return;
        const newX = dragBtnStartRef.current.btnX + gs.dx;
        const newY = dragBtnStartRef.current.btnY + gs.dy;
        setBtnPos({ x: newX, y: newY });
        btnPosRef.current = { x: newX, y: newY };
      },
      onPanResponderRelease: (_, gs) => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }

        if (isDraggingRef.current) {
          isDraggingRef.current = false;
          setIsDragging(false);
          const rawX = dragBtnStartRef.current.btnX + gs.dx;
          const rawY = dragBtnStartRef.current.btnY + gs.dy;
          const btnSz = BTN_SIZE_REF.current;
          const snapX = rawX + btnSz / 2 < winWRef.current / 2
            ? 16
            : winWRef.current - btnSz - 16;
          const clampedY = Math.max(
            topInsetRef.current + 4,
            Math.min(winHRef.current - btnSz - 20, rawY)
          );
          const snapped = { x: snapX, y: clampedY };
          setBtnPos(snapped);
          btnPosRef.current = snapped;
          AsyncStorage.setItem(POSITION_KEY, JSON.stringify(snapped));
        } else {
          if (isOpenRef.current) {
            isOpenRef.current = false;
            setIsOpen(false);
            overlayOpacity.value = withTiming(0, { duration: 180 });
            dialOpacity.value = withTiming(0, { duration: 180 });
            dialTranslateY.value = withTiming(-50, { duration: 200 });
          } else {
            setIsOpen(true);
            isOpenRef.current = true;
            overlayOpacity.value = withTiming(1, { duration: 200 });
            dialTranslateY.value = withTiming(0, {
              duration: 260,
              easing: Easing.out(Easing.cubic),
            });
            dialOpacity.value = withTiming(1, { duration: 200 });
          }
        }
      },
      onPanResponderTerminate: () => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        isDraggingRef.current = false;
        setIsDragging(false);
      },
    })
  ).current;

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  const dialAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dialTranslateY.value }],
    opacity: dialOpacity.value,
  }));

  const btnLeft = isLandscape && btnPos ? btnPos.x : undefined;
  const btnRight = isLandscape && btnPos ? undefined : defaultBtnRight;
  const btnTop = isLandscape && btnPos ? btnPos.y : defaultBtnTop;

  const dialTop = btnTop + BTN_SIZE + 8;

  return (
    <>
      {isOpen && (
        <Animated.View
          pointerEvents="box-none"
          style={[
            {
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 200,
              backgroundColor: "rgba(0,0,0,0.62)",
            },
            overlayStyle,
          ]}
        >
          <Pressable
            style={{ flex: 1 }}
            onPress={closeDial}
            testID="mode-dial-overlay"
          />
        </Animated.View>
      )}

      {isOpen && (
        <Animated.View
          style={[
            {
              position: "absolute",
              left: 0,
              right: 0,
              top: dialTop,
              height: DIAL_HEIGHT,
              backgroundColor: C.surface,
              borderTopWidth: 1,
              borderBottomWidth: 1,
              borderColor: C.border,
              zIndex: 210,
              flexDirection: "row",
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.25,
              shadowRadius: 8,
              elevation: 8,
            },
            dialAnimStyle,
          ]}
          {...dialPanResponder.panHandlers}
        >
          {MODES.map((mode, idx) => {
            const isHighlighted = idx === highlightIndex;
            const isCurrent = mode === currentMode;
            const labelColor =
              isHighlighted || isCurrent ? C.accent : C.textTertiary;
            const iconColor =
              isHighlighted || isCurrent ? C.accent : C.textSecondary;

            return (
              <Pressable
                key={mode}
                style={({ pressed }) => ({
                  flex: 1,
                  alignItems: "center" as const,
                  justifyContent: "center" as const,
                  gap: 3,
                  backgroundColor:
                    isHighlighted
                      ? C.accent + "1A"
                      : pressed
                      ? C.surfaceLight
                      : "transparent",
                  paddingVertical: 6,
                })}
                onPress={() => {
                  setHighlightIndex(idx);
                  highlightIndexRef.current = idx;
                  closeDial();
                  setTimeout(() => onSelectMode(mode), 160);
                }}
                testID={`mode-slot-${mode}`}
              >
                <ModeIcon mode={mode} size={S.ms(20, 0.4)} color={iconColor} />
                <Text
                  style={{
                    fontSize: S.ms(10, 0.3),
                    color: labelColor,
                    fontFamily: "SpaceGrotesk_500Medium",
                    letterSpacing: 0.2,
                  }}
                  numberOfLines={1}
                >
                  {t("switcher", mode as any)}
                </Text>
                {isCurrent && (
                  <View
                    style={{
                      position: "absolute",
                      bottom: 5,
                      width: 4,
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: C.accent,
                    }}
                  />
                )}
              </Pressable>
            );
          })}
        </Animated.View>
      )}

      <Animated.View
        style={{
          position: "absolute",
          zIndex: 220,
          left: btnLeft,
          right: btnRight,
          top: btnTop,
          width: BTN_SIZE,
          height: BTN_SIZE,
          opacity: isDragging ? 0.7 : 1,
        }}
        {...buttonPanResponder.panHandlers}
      >
        <View
          style={{
            width: BTN_SIZE,
            height: BTN_SIZE,
            borderRadius: BTN_SIZE / 2,
            backgroundColor: isOpen ? C.accent : C.surface,
            borderWidth: 1,
            borderColor: isOpen ? C.accent : C.border,
            alignItems: "center",
            justifyContent: "center",
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.2,
            shadowRadius: 4,
            elevation: 4,
          }}
          testID="mode-switcher-button"
        >
          <ModeIcon
            mode={currentMode === "menu" ? "beat" : currentMode}
            size={S.ms(20, 0.5)}
            color={isOpen ? "#fff" : C.textSecondary}
          />
        </View>
      </Animated.View>
    </>
  );
}
