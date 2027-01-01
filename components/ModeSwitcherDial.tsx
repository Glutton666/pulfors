import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useImperativeHandle, forwardRef } from "react";
import {
  View,
  Text,
  Pressable,
  PanResponder,
  Platform,
  useWindowDimensions,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  withSequence,
  Easing,
  cancelAnimation,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import AsyncStorage from "@/lib/profile-storage";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useScale } from "@/lib/scale";
import { onAccentColor } from "@/lib/color-contrast";
import { motionDuration, useReducedMotion } from "@/hooks/useReducedMotion";
import {
  MODE_DIAL_SLOTS,
  MODE_DIAL_SWIPE_SIGN,
  nearestModeDialSnapTarget,
  modeDialTransitionDirection,
  shortestModeDialTarget,
  snapModeDialPosition,
  wrapModeDialPosition,
  modeDialSessionForMode,
  fixedModeDialAnchor,
  MODE_DIAL_FAN_RADIUS,
  MODE_DIAL_ICON_SIZE,
} from "@/lib/mode-dial-logic";
import type { ModeSlot } from "@/lib/mode-dial-logic";

export type { ModeSlot } from "@/lib/mode-dial-logic";

type Wall = "top" | "right" | "bottom" | "left";
type WallPos = { wall: Wall; t: number };
type DialSwipe = { startScroll: number; wall: Wall; moved: boolean; pageX: number; pageY: number };

const MODES = MODE_DIAL_SLOTS;
const WALL_KEY = "metronome_dial_wall_v2";

const Z_OVERLAY = 100000;
const Z_FAN     = 100001;
const Z_HANDLE  = 100002;

// ── Geometry ──────────────────────────────────────────────────────────────────
const HANDLE_R    = 48;   // collapsed D-tab half-circle radius (larger = more room for mini arc)
const HOLE_R      = HANDLE_R + 20; // donut inner-hole radius (between handle edge and icons)
const FAN_R       = MODE_DIAL_FAN_RADIUS * 2;
const ICON_R      = 104;  // expanded icon arc radius; outer edge = 104+26=130 ≤ 140 ✓
const ICON_S      = MODE_DIAL_ICON_SIZE;
const MINI_R        = 24;   // = HANDLE_R/2 → icon sits at D-tab visual centre
const MINI_DOT      = 6;    // mini arc neighbour dot size
const MINI_ICON_S   = 28;   // icon size for current-mode slot in mini arc
const MINI_A_STEP   = 55;   // wider step so dots clear the centre icon at MINI_R=24
const ANGLE_STEP    = 34;   // degrees between adjacent mode slots; arc dist=104×34°≈62px > ICON_S=52 ✓
const PX_PER_STEP = 36;   // pixels of swipe per one mode step
const N_MODES     = MODES.length;
const RIM_INSET   = 6;           // inner ring inset from rim edge

// Front-camera safe zone: top/bottom wall t must stay outside [0.28, 0.72].
// Covers iPhone Dynamic Island / notch and Galaxy punch-hole.
function safeT(wall: Wall, t: number): number {
  if (wall === "top" || wall === "bottom") {
    if (t > 0.28 && t < 0.72) return t < 0.5 ? 0.25 : 0.75;
  }
  return t;
}

// Hide the border on the side that hugs the screen edge (flat face of the D/fan)
function wallEdgeBorder(wall: Wall): object {
  return wall === "right"  ? { borderRightWidth:  0 }
       : wall === "left"   ? { borderLeftWidth:   0 }
       : wall === "top"    ? { borderTopWidth:    0 }
       :                     { borderBottomWidth: 0 };
}

// Inner ring inset: zero on the wall-facing side so the inner line reaches the edge
function innerRingInset(wall: Wall): object {
  return {
    top:    wall === "top"    ? 0 : RIM_INSET,
    bottom: wall === "bottom" ? 0 : RIM_INSET,
    left:   wall === "left"   ? 0 : RIM_INSET,
    right:  wall === "right"  ? 0 : RIM_INSET,
  };
}

// Inward direction for each wall (degrees: right=0°, down=90°, left=180°, up=270°)
const CENTER_ANGLE: Record<Wall, number> = {
  top: 90, right: 180, bottom: 270, left: 0,
};

// Diagonal target angle for each wall-end corner: [t=0 corner, t=1 corner]
const CORNER_DIAG: Record<Wall, [number, number]> = {
  top:    [45,  135],  // top-left → top-right
  right:  [135, 225],  // top-right → bottom-right
  bottom: [315, 225],  // bottom-left → bottom-right
  left:   [45,  315],  // top-left → bottom-left
};

// How far from each wall-end (0–1) the corner blend starts
const CORNER_THRESH = 0.20;

// Shortest-path angle lerp
function interpolateAngle(a: number, b: number, t: number): number {
  const diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

// Returns centAng + halfSpan blended toward the nearest corner diagonal.
// halfSpan shrinks 60°→45° so the arc stays inside the available quadrant.
function effectiveArcParams(wall: Wall, t: number): { centAng: number; halfSpan: number } {
  const base = CENTER_ANGLE[wall];
  const [diagStart, diagEnd] = CORNER_DIAG[wall];
  const cStart   = Math.max(0, Math.min(1, (CORNER_THRESH - t) / CORNER_THRESH));
  const cEnd     = Math.max(0, Math.min(1, (t - (1 - CORNER_THRESH)) / CORNER_THRESH));
  const c        = Math.max(cStart, cEnd);
  const diagGoal = cStart >= cEnd ? diagStart : diagEnd;
  return {
    centAng:  interpolateAngle(base, diagGoal, c),
    halfSpan: 60 - c * 15,   // 60° at wall centre → 45° at exact corner
  };
}

// Swipe axis and sign — 아이콘이 손가락을 따라오는(끌어오는) 방향 (사용자 확정 2026-08).
// deg = centAng − offset×ANGLE_STEP 배치에서 scroll+1 시 아이콘은 +deg 방향으로 이동:
// top=왼쪽, right=위, bottom=오른쪽, left=아래. 그 방향 스와이프가 다음 모드.
const SWIPE_CFG: Record<Wall, { axis: "x" | "y"; sign: 1 | -1 }> = {
  top:    { axis: "x", sign: MODE_DIAL_SWIPE_SIGN.top },
  right:  { axis: "y", sign: MODE_DIAL_SWIPE_SIGN.right },
  bottom: { axis: "x", sign: MODE_DIAL_SWIPE_SIGN.bottom },
  left:   { axis: "y", sign: MODE_DIAL_SWIPE_SIGN.left },
};

// ── Anchor: exactly on the wall edge (camera-safe) ───────────────────────────
function anchorPos(wp: WallPos, winW: number, winH: number, topInset: number) {
  const t = safeT(wp.wall, wp.t);
  switch (wp.wall) {
    case "top":    return { x: Math.max(0, Math.min(winW, t * winW)), y: topInset };
    case "bottom": return { x: Math.max(0, Math.min(winW, t * winW)), y: winH };
    case "left":   return { x: 0,    y: Math.max(topInset, Math.min(winH, topInset + t * (winH - topInset))) };
    case "right":  return { x: winW, y: Math.max(topInset, Math.min(winH, topInset + t * (winH - topInset))) };
  }
}

// ── Collapsed D-tab: rect + corner radii relative to anchor ──────────────────
function handleLayout(wall: Wall) {
  const r = HANDLE_R;
  switch (wall) {
    case "top":    return { left: -r, top:  0, w: r*2, h: r, corners: { borderBottomLeftRadius: r, borderBottomRightRadius: r } };
    case "right":  return { left: -r, top: -r, w: r,   h: r*2, corners: { borderTopLeftRadius: r, borderBottomLeftRadius: r } };
    case "bottom": return { left: -r, top: -r, w: r*2, h: r, corners: { borderTopLeftRadius: r, borderTopRightRadius: r } };
    case "left":   return { left:  0, top: -r, w: r,   h: r*2, corners: { borderTopRightRadius: r, borderBottomRightRadius: r } };
  }
}

// ── Donut-hole clip: inward half-rect relative to anchor ─────────────────────
// Keeps the hole circle from rendering past the wall edge (camera/notch area).
function holeClipLayout(wall: Wall) {
  const r = HOLE_R + 3; // +3 so the border stroke isn't clipped on the inward side
  switch (wall) {
    case "top":    return { left: -r, top:  0, width: r * 2, height: r };
    case "right":  return { left: -r, top: -r, width: r,     height: r * 2 };
    case "bottom": return { left: -r, top: -r, width: r * 2, height: r };
    case "left":   return { left:  0, top: -r, width: r,     height: r * 2 };
  }
}
// Circle position inside the clip so its centre stays on the anchor point.
// clip origin differs per wall, so offset = (-HOLE_R) - clipOrigin per axis.
function holeCircleOffset(wall: Wall) {
  const pad = 3; // matches holeClipLayout's +3 border allowance
  switch (wall) {
    case "top":    return { left: pad,     top: -HOLE_R };
    case "right":  return { left: pad,     top: pad };
    case "bottom": return { left: pad,     top: pad };
    case "left":   return { left: -HOLE_R, top: pad };
  }
}

// ── Expanded fan background: semicircle relative to anchor ────────────────────
function fanBgLayout(wall: Wall) {
  const r = FAN_R / 2;
  switch (wall) {
    case "top":    return { left: -r, top:  0, w: FAN_R, h: r };
    case "right":  return { left: -r, top: -r, w: r,     h: FAN_R };
    case "bottom": return { left: -r, top: -r, w: FAN_R, h: r };
    case "left":   return { left:  0, top: -r, w: r,     h: FAN_R };
  }
}
function fanBgCorners(wall: Wall): object {
  const r = FAN_R / 2;
  switch (wall) {
    case "top":    return { borderBottomLeftRadius: r, borderBottomRightRadius: r };
    case "right":  return { borderTopLeftRadius:    r, borderBottomLeftRadius:  r };
    case "bottom": return { borderTopLeftRadius:    r, borderTopRightRadius:    r };
    case "left":   return { borderTopRightRadius:   r, borderBottomRightRadius: r };
  }
}

// ── Safe D-tab position per mode ─────────────────────────────────────────────
// Returns true if the current wallPos overlaps a known button cluster for that mode.
// "top-right" corner (wall=right, t≤0.25) is the most congested spot (menu, save, back buttons).
type ConflictZone = { wall: Wall; tMin: number; tMax: number };
const MODE_CONFLICT_ZONES: Record<ModeSlot, ConflictZone[]> = {
  notebook: [],
  beat:     [{ wall: "right", tMin: 0, tMax: 0.18 }],                        // top-right menu button
  bar:      [{ wall: "right", tMin: 0, tMax: 0.25 }],                        // top-right controls
  score:    [{ wall: "right", tMin: 0, tMax: 0.30 }, { wall: "right", tMin: 0.75, tMax: 1 }], // save + FAB
  note:     [{ wall: "right", tMin: 0, tMax: 0.30 }],                        // save/reset header
  practice: [{ wall: "right", tMin: 0, tMax: 0.20 }],                        // top-right header
  stage:    [{ wall: "right", tMin: 0, tMax: 0.20 }, { wall: "top", tMin: 0.7, tMax: 1 }],
  menu:     [],                                                               // full-screen overlay, no conflict
};
const SAFE_FALLBACK: WallPos = { wall: "top", t: 0.15 };

function hasConflict(wp: WallPos, mode: ModeSlot): boolean {
  return MODE_CONFLICT_ZONES[mode].some(
    z => z.wall === wp.wall && wp.t >= z.tMin && wp.t <= z.tMax,
  );
}

// ── Snap to nearest wall (camera-safe) ───────────────────────────────────────
function snapToWall(tx: number, ty: number, winW: number, winH: number, topInset: number): WallPos {
  const dT = ty - topInset, dB = winH - ty, dL = tx, dR = winW - tx;
  const m  = Math.min(dT, dB, dL, dR);
  const cl = (v: number) => Math.min(1, Math.max(0, v));
  if (m === dT) { const wall: Wall = "top";    return { wall, t: safeT(wall, cl(tx / winW)) }; }
  if (m === dB) { const wall: Wall = "bottom"; return { wall, t: safeT(wall, cl(tx / winW)) }; }
  if (m === dL) return { wall: "left",  t: cl((ty - topInset) / (winH - topInset)) };
  return               { wall: "right", t: cl((ty - topInset) / (winH - topInset)) };
}

// ── Mode icon ─────────────────────────────────────────────────────────────────
function ModeIcon({ mode, size, color }: { mode: ModeSlot; size: number; color: string }) {
  switch (mode) {
    case "beat":     return <Ionicons name="ellipse"       size={size} color={color} />;
    case "bar":      return <Ionicons name="reorder-three" size={size} color={color} />;
    case "score":    return <Ionicons name="musical-note"  size={size} color={color} />;
    case "notebook": return <Ionicons name="create-outline" size={size} color={color} />;
    case "note":     return <Ionicons name="journal-outline" size={size} color={color} />;
    case "practice": return <Ionicons name="book-outline"   size={size} color={color} />;
    case "stage":    return <Ionicons name="mic-outline"    size={size} color={color} />;
    case "menu":     return <Ionicons name="grid-outline"   size={size} color={color} />;
  }
}

interface DialIconSlotProps {
  mode: ModeSlot;
  index: number;
  slotCount: number;
  selectedIndex: number;
  scrollPosition: SharedValue<number>;
  selectionPulse: SharedValue<number>;
  centAng: number;
  halfSpan: number;
  fanLeft: number;
  fanTop: number;
  colors: ReturnType<typeof useTheme>["colors"];
  iconSize: number;
  label: string;
  locked?: boolean;
  disabled?: boolean;
}

/**
 * A dial slot animates on the UI thread between PanResponder updates. Keeping
 * its radial math here avoids a React render for every pointer-move event.
 */
function DialIconSlot({
  mode,
  index,
  slotCount,
  selectedIndex,
  scrollPosition,
  selectionPulse,
  centAng,
  halfSpan,
  fanLeft,
  fanTop,
  colors: C,
  iconSize,
  label,
  locked = false,
  disabled = false,
}: DialIconSlotProps) {
  const isSelected = selectedIndex === index;
  const motionStyle = useAnimatedStyle(() => {
    const rawOff = index - scrollPosition.value;
    const offset = rawOff - Math.round(rawOff / slotCount) * slotCount;
    const deg = centAng - offset * ANGLE_STEP;
    const rad = (deg * Math.PI) / 180;
    const distance = Math.abs(offset);
    const outOfArc = Math.abs(offset * ANGLE_STEP) > halfSpan;
    const opacity = outOfArc
      ? Math.max(0, 0.45 - distance * 0.15) // the slot opposite the selection is hidden
      : Math.max(0, 1 - distance * 0.28);
    const scale = Math.max(0.55, 1 - distance * 0.12);

    return {
      opacity,
      transform: [
        { translateX: Math.cos(rad) * ICON_R },
        { translateY: Math.sin(rad) * ICON_R },
        { scale },
      ],
    };
  }, [centAng, halfSpan, index]);

  const selectedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: isSelected ? 1 + selectionPulse.value * 0.09 : 1 }],
    shadowOpacity: isSelected ? 0.24 + selectionPulse.value * 0.32 : 0,
  }), [isSelected]);

  return (
    <Animated.View
      pointerEvents="none"
      testID={`mode-dial-slot-${mode}`}
      style={[
        {
          position: "absolute",
          left: -fanLeft - ICON_S / 2,
          top: -fanTop - ICON_S / 2,
          width: ICON_S,
          height: ICON_S,
        },
        motionStyle,
      ]}
    >
      <Animated.View
        style={[
          {
            width: ICON_S,
            height: ICON_S,
            borderRadius: ICON_S / 2,
            backgroundColor: isSelected ? C.accent : "transparent",
            alignItems: "center",
            justifyContent: "center",
            shadowColor: C.accent,
            shadowOffset: { width: 0, height: 2 },
            shadowRadius: 8,
            elevation: isSelected ? 5 : 0,
          },
          selectedStyle,
        ]}
      >
        <ModeIcon
          mode={mode}
          size={iconSize}
          color={disabled ? C.textTertiary : isSelected ? onAccentColor(C.accent) : C.textSecondary}
        />
        {isSelected && (
          <Text
            style={{
              fontSize: 9,
              lineHeight: 11,
              color: disabled ? C.textTertiary : onAccentColor(C.accent),
              fontFamily: "SpaceGrotesk_500Medium",
              letterSpacing: 0.3,
            }}
            numberOfLines={1}
          >
            {label}
          </Text>
        )}
        {(locked || disabled) && (
          <View
            testID={`mode-dial-lock-${mode}`}
            style={{
              position: "absolute",
              top: -4,
              right: -4,
              backgroundColor: C.surface,
              borderColor: disabled ? C.border : C.accent,
              borderWidth: 1,
              borderRadius: 9,
              width: 18,
              height: 18,
              alignItems: "center",
              justifyContent: "center",
              opacity: disabled ? 0.8 : 1,
            }}
          >
            <Ionicons name="lock-closed" size={10} color={disabled ? C.textTertiary : C.accent} />
          </View>
        )}
      </Animated.View>
    </Animated.View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

export interface ModeSwitcherDialHandle {
  open(): void;
  close(): void;
}

interface ModeSwitcherDialProps {
  currentMode: ModeSlot;
  onSelectMode: (mode: ModeSlot, direction: "left" | "right") => void | Promise<void>;
  topInset: number;
  /** Screen y the fixed fan attaches to: 0, or the bottom of a top ad banner. */
  topEdge?: number;
  isLandscape: boolean;
  isPlaying?: boolean;
  /** When true, hides the D-tab handle entirely and anchors the fan to top-center. */
  hideHandle?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  returnFocusRef?: React.RefObject<View | null>;
  lockedModes?: readonly ModeSlot[];
  disabledModes?: readonly ModeSlot[];
  hiddenModes?: readonly ModeSlot[];
}

export const ModeSwitcherDial = forwardRef(
function ModeSwitcherDial({
  currentMode,
  onSelectMode,
  topInset,
  topEdge = 0,
  isLandscape,
  isPlaying,
  hideHandle = false,
  onOpenChange,
  returnFocusRef,
  lockedModes,
  disabledModes,
  hiddenModes,
}: ModeSwitcherDialProps, ref: React.ForwardedRef<ModeSwitcherDialHandle>) {
  const { colors: C } = useTheme();
  // 테마 accent 색에서 림 색상 파생 — 외곽 테두리는 69%, 내부 링은 33% 불투명도
  const rimColor    = C.accent + "B0";
  const rimColorDim = C.accent + "55";
  const { t } = useLanguage();
  const S = useScale();
  const reduceMotion = useReducedMotion();
  const { width: winW, height: winH } = useWindowDimensions();
  const safeInsets = useSafeAreaInsets();

  // ── Wall position ────────────────────────────────────────────────────────
  // When hideHandle=true, always anchor to top-center (fan opens downward from text label).
  const TOP_CENTER: WallPos = { wall: "top", t: 0.5 };
  const defaultWP: WallPos = hideHandle ? TOP_CENTER : { wall: "right", t: 0.02 };
  const [wallPos, setWallPos] = useState<WallPos>(defaultWP);

  useEffect(() => {
    if (hideHandle) return;  // fixed position, no persistence needed
    AsyncStorage.getItem(WALL_KEY).then((raw) => {
      if (!raw) return;
      try {
        const p = JSON.parse(raw) as WallPos;
        if (["top","right","bottom","left"].includes(p.wall) && typeof p.t === "number") {
          setWallPos(p);
        }
      } catch {}
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Auto-relocation: move D-tab away from mode buttons on mode entry ─────
  // Per-mode override set: once the user manually drags in a mode, auto-move is suppressed for that mode.
  const userOverrodeRef = useRef<Set<ModeSlot>>(new Set());

  useEffect(() => {
    if (hideHandle) return;  // no D-tab to relocate
    if (userOverrodeRef.current.has(currentMode)) return;
    setWallPos(prev => {
      if (!hasConflict(prev, currentMode)) return prev;
      AsyncStorage.setItem(WALL_KEY, JSON.stringify(SAFE_FALLBACK));
      return SAFE_FALLBACK;
    });

  }, [currentMode, hideHandle]);

  // ── Animation shared values ───────────────────────────────────────────────
  const fanScale   = useSharedValue(0.05);
  const fanOpacity = useSharedValue(0);
  const overlayOp  = useSharedValue(0);

  // ── Open / close ─────────────────────────────────────────────────────────
  const [isOpen, setIsOpen] = useState(false);
  const fanAccessibilityRef = useRef<View>(null);
  const isOpenRef = useRef(false);
  useEffect(() => { isOpenRef.current = isOpen; }, [isOpen]);
  // Before paint: once the dial is visible, its host must already ignore shortcut keys.
  useLayoutEffect(() => { onOpenChange?.(isOpen); }, [isOpen, onOpenChange]);
  useEffect(() => {
    if (Platform.OS !== "web" || !isOpen) return;
    const frame = requestAnimationFrame(() => {
      const fan = fanAccessibilityRef.current as (View & { focus?: () => void }) | null;
      fan?.focus?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  const visibleModes = React.useMemo(
    () => (hiddenModes?.length ? MODES.filter((m) => !hiddenModes.includes(m)) : MODES),
    [hiddenModes],
  );
  const visibleCount = visibleModes.length;
  const visibleModesRef = useRef(visibleModes);
  visibleModesRef.current = visibleModes;

  // ── Rotary scroll position ───────────────────────────────────────────────
  const initIdx = Math.max(0, visibleModes.indexOf(currentMode));
  const scrollPosRef = useRef<number>(initIdx);
  const scrollPosition = useSharedValue(initIdx);
  const [selectedIndex, setSelectedIndex] = useState(initIdx);
  const selectedIndexRef = useRef(initIdx);
  const selectionPulse = useSharedValue(0);
  const isConfirmingRef = useRef(false);
  const animationGenerationRef = useRef(0);
  const selectionGenerationRef = useRef(0);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const swipeStart = useRef<DialSwipe | null>(null);
  const webPointerIdRef = useRef<number | null>(null);

  // Refs for PanResponder tap-detection (updated each render)
  const anchorRef    = useRef({ x: 0, y: 0 });
  const iconSlotsRef = useRef<{ i: number; dx: number; dy: number }[]>([]);

  const highlightPosition = useCallback((position: number, pulse = true) => {
    const nextIndex = snapModeDialPosition(position, visibleModesRef.current.length);
    if (selectedIndexRef.current === nextIndex) return;
    selectedIndexRef.current = nextIndex;
    setSelectedIndex(nextIndex);
    if (pulse && !reduceMotion) {
      selectionPulse.value = withSequence(
        withTiming(1, { duration: 80, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) }),
      );
    }
  }, [selectionPulse, reduceMotion]);

  const settleToPosition = useCallback((position: number) => {
    const count = visibleModesRef.current.length;
    const animationGeneration = ++animationGenerationRef.current;
    const snapped = snapModeDialPosition(position, count);
    const visualTarget = nearestModeDialSnapTarget(position, count);
    cancelAnimation(scrollPosition);
    scrollPosRef.current = snapped;
    highlightPosition(snapped);
    // Keep the logical index canonical, but spring to its closest visual
    // equivalent so wrapping 5.6 → 0 moves a fraction forward to 6, not
    // backwards through the entire fan.
     if (reduceMotion) scrollPosition.value = visualTarget;
     else scrollPosition.value = withSpring(visualTarget, {
      damping: 18,
      stiffness: 210,
      mass: 0.7,
     });
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      if (animationGeneration !== animationGenerationRef.current) return;
      settleTimerRef.current = null;
    }, 220);
  }, [highlightPosition, scrollPosition, reduceMotion]);

  const resetDialSession = useCallback((mode: ModeSlot) => {
    const session = modeDialSessionForMode(mode, visibleModesRef.current);
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    ++animationGenerationRef.current;
    cancelAnimation(scrollPosition);
    scrollPosRef.current = session.scrollPosition;
    selectedIndexRef.current = session.selectedIndex;
    setSelectedIndex(session.selectedIndex);
    scrollPosition.value = session.scrollPosition;
    selectionPulse.value = 0;
    swipeStart.current = null;
    webPointerIdRef.current = null;
  }, [scrollPosition, selectionPulse]);

  // A mode can change while the fan is closed (for example, from the menu or
  // a practice-book shortcut). Keep the collapsed/next-open state aligned with
  // that mode, but never interrupt an active gesture or confirmation.
  useEffect(() => {
    if (isOpenRef.current || isConfirmingRef.current) return;
    resetDialSession(currentMode);
  }, [currentMode, resetDialSession]);

  const highlightPositionRef = useRef(highlightPosition);
  const settleToPositionRef = useRef(settleToPosition);
  useEffect(() => { highlightPositionRef.current = highlightPosition; }, [highlightPosition]);
  useEffect(() => { settleToPositionRef.current = settleToPosition; }, [settleToPosition]);
  useEffect(() => () => {
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    ++selectionGenerationRef.current;
    ++animationGenerationRef.current;
    cancelAnimation(scrollPosition);
    cancelAnimation(fanScale);
    cancelAnimation(fanOpacity);
    cancelAnimation(overlayOp);
  }, []);

  const doOpen = useCallback(() => {
    // The prior confirmation has not handed off the selected mode yet. Reopening
    // here would allow a second stale confirmation to be queued.
    if (isConfirmingRef.current) return;
    // currentModeRef는 렌더 중 동기 갱신되므로 항상 최신값
    resetDialSession(currentModeRef.current);
    isConfirmingRef.current = false;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    cancelAnimation(fanScale);
    cancelAnimation(fanOpacity);
    cancelAnimation(overlayOp);
    setIsOpen(true);
    isOpenRef.current = true;
    fanScale.value   = withTiming(1,   { duration: motionDuration(220, reduceMotion), easing: Easing.out(Easing.cubic) });
    fanOpacity.value = withTiming(1,   { duration: motionDuration(180, reduceMotion) });
    overlayOp.value  = withTiming(0.5, { duration: motionDuration(200, reduceMotion) });
  // currentMode 제거 — ref로 읽으므로 deps 불필요, React Compiler 재생성 방지

  }, [fanScale, fanOpacity, overlayOp, resetDialSession, reduceMotion]);

  const doClose = useCallback(() => {
    swipeStart.current = null;
    webPointerIdRef.current = null;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    cancelAnimation(fanScale);
    cancelAnimation(fanOpacity);
    cancelAnimation(overlayOp);
    fanScale.value   = withTiming(0.05, { duration: motionDuration(180, reduceMotion), easing: Easing.in(Easing.cubic) });
    fanOpacity.value = withTiming(0,    { duration: motionDuration(150, reduceMotion) });
    overlayOp.value  = withTiming(0,    { duration: motionDuration(160, reduceMotion) });
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setIsOpen(false);
      isOpenRef.current = false;
    }, motionDuration(185, reduceMotion));
  }, [fanScale, fanOpacity, overlayOp, reduceMotion]);

  // Expose open/close to parent via ref.
  // Always call through doOpenRef/doCloseRef so React Compiler memoization
  // can't accidentally capture a stale closure.
  useImperativeHandle(ref, () => ({
    open:  () => doOpenRef.current(),
    close: () => doCloseRef.current(),

  }), []);

  // Sync refs so stale PanResponder closures always call the latest version
  useEffect(() => { doOpenRef.current  = doOpen;  }, [doOpen]);
  useEffect(() => { doCloseRef.current = doClose; }, [doClose]);

  const onSelectModeRef = useRef(onSelectMode);
  useEffect(() => { onSelectModeRef.current = onSelectMode; }, [onSelectMode]);

  // Keep latest doOpen/doClose accessible from stale PanResponder closures
  const doOpenRef  = useRef<() => void>(() => {});
  const doCloseRef = useRef<() => void>(() => {});

  // ── Drag state ───────────────────────────────────────────────────────────
  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);

  // ── Live refs for PanResponder stale-closure safety ──────────────────────
  const winWRef       = useRef(winW);
  const winHRef       = useRef(winH);
  const topInRef      = useRef(topInset);
  const wallRef       = useRef<Wall>(wallPos.wall);
  const currentModeRef = useRef<ModeSlot>(currentMode);
  // 렌더 중 동기적으로 갱신 — effect로 갱신하면 모드 변경 직후 탭 시 구버전이 읽힘
  currentModeRef.current = currentMode;
  winWRef.current  = winW;
  winHRef.current  = winH;
  topInRef.current = topInset;
  wallRef.current  = wallPos.wall;

  // ── Handle PanResponder (tap = toggle; drag = reposition) ─────────────────
  const longRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handlePR = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        isDraggingRef.current = false;
        longRef.current = setTimeout(() => {
          isDraggingRef.current = true;
          setIsDragging(true);
        }, 420);
      },
      onMoveShouldSetPanResponder: (_, gs) =>
        Math.abs(gs.dx) > 8 || Math.abs(gs.dy) > 8,
      onPanResponderMove: (_, gs) => {
        if (!isDraggingRef.current && (Math.abs(gs.dx) > 8 || Math.abs(gs.dy) > 8)) {
          isDraggingRef.current = true;
          setIsDragging(true);
          if (longRef.current) { clearTimeout(longRef.current); longRef.current = null; }
        }
      },
      onPanResponderRelease: (e) => {
        if (longRef.current) { clearTimeout(longRef.current); longRef.current = null; }
        if (isDraggingRef.current) {
          isDraggingRef.current = false;
          setIsDragging(false);
          const newWP = snapToWall(
            e.nativeEvent.pageX, e.nativeEvent.pageY,
            winWRef.current, winHRef.current, topInRef.current,
          );
          setWallPos(newWP);
          AsyncStorage.setItem(WALL_KEY, JSON.stringify(newWP));
          // User manually placed the dial — suppress auto-move for this mode
          userOverrodeRef.current.add(currentModeRef.current);
        } else {
          // Toggle open / close (use refs to avoid stale closure)
          if (isOpenRef.current) doCloseRef.current(); else doOpenRef.current();
        }
      },
      onPanResponderTerminate: () => {
        if (longRef.current) { clearTimeout(longRef.current); longRef.current = null; }
        isDraggingRef.current = false;
        setIsDragging(false);
      },
    })
  ).current;

  const beginFanSwipe = useCallback((pageX: number, pageY: number) => {
    if (!isOpenRef.current || isConfirmingRef.current || closeTimerRef.current !== null) return false;
    ++animationGenerationRef.current;
    cancelAnimation(scrollPosition);
    // New input starts from the logical position, not a spring's intermediate value.
    scrollPosition.value = scrollPosRef.current;
    swipeStart.current = { pageX, pageY, startScroll: scrollPosRef.current, wall: wallRef.current, moved: false };
    return true;
  }, [scrollPosition]);

  const moveFanSwipe = useCallback((pageX: number, pageY: number) => {
    const swipe = swipeStart.current;
    if (!swipe) return;
    const dx = pageX - swipe.pageX;
    const dy = pageY - swipe.pageY;
    if (!swipe.moved && Math.max(Math.abs(dx), Math.abs(dy)) <= 5) return;
    swipe.moved = true;
    const { axis, sign } = SWIPE_CFG[swipe.wall];
    const next = wrapModeDialPosition(
      swipe.startScroll + (axis === "x" ? dx : dy) / PX_PER_STEP * sign,
      visibleModesRef.current.length,
    );
    scrollPosRef.current = next;
    scrollPosition.value = next;
    highlightPositionRef.current(next);
  }, [scrollPosition]);

  const finishFanSwipe = useCallback((point?: { pageX: number; pageY: number }) => {
    const swipe = swipeStart.current;
    if (!swipe) return;
    if (point) moveFanSwipe(point.pageX, point.pageY);
    swipeStart.current = null;
    if (!point || swipe.moved) {
      // Snap without closing when a drag ends or the OS interrupts it.
      settleToPositionRef.current(scrollPosRef.current);
      return;
    }
    const ax = point.pageX - anchorRef.current.x;
    const ay = point.pageY - anchorRef.current.y;
    let best = -1, bestDist = Infinity;
    for (const { i, dx, dy } of iconSlotsRef.current) {
      const distance = Math.hypot(dx - ax, dy - ay);
      if (distance < bestDist) { bestDist = distance; best = i; }
    }
    if (best >= 0 && bestDist <= ICON_S) {
      settleToPositionRef.current(
        shortestModeDialTarget(scrollPosRef.current, best, visibleModesRef.current.length),
      );
    }
  }, [moveFanSwipe]);

  const [fanSwipePR] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: ({ nativeEvent }) => { beginFanSwipe(nativeEvent.pageX, nativeEvent.pageY); },
    onPanResponderMove: ({ nativeEvent }) => moveFanSwipe(nativeEvent.pageX, nativeEvent.pageY),
    onPanResponderRelease: ({ nativeEvent }) => finishFanSwipe(nativeEvent),
    onPanResponderTerminationRequest: () => false,
    onPanResponderTerminate: () => finishFanSwipe(),
  }));

  // RN Web's document-wide touch/mouse responder can ignore the first real
  // mouse press after an unclaimed touch is cancelled. Own one pointer here.
  const cancelWebSwipe = useCallback(() => {
    if (webPointerIdRef.current === null) return;
    webPointerIdRef.current = null;
    finishFanSwipe();
  }, [finishFanSwipe]);
  useEffect(() => {
    if (Platform.OS !== "web" || !isOpen) return;
    window.addEventListener("blur", cancelWebSwipe);
    return () => window.removeEventListener("blur", cancelWebSwipe);
  }, [isOpen, cancelWebSwipe]);

  const webSwipeHandlers = {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0 || webPointerIdRef.current !== null) return;
      if (!beginFanSwipe(event.pageX, event.pageY)) return;
      webPointerIdRef.current = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      if (webPointerIdRef.current === event.pointerId) moveFanSwipe(event.pageX, event.pageY);
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      if (webPointerIdRef.current !== event.pointerId) return;
      webPointerIdRef.current = null;
      finishFanSwipe(event);
    },
    onPointerCancel: (event: React.PointerEvent<HTMLElement>) => {
      if (webPointerIdRef.current === event.pointerId) cancelWebSwipe();
    },
    onLostPointerCapture: (event: React.PointerEvent<HTMLElement>) => {
      if (webPointerIdRef.current === event.pointerId) cancelWebSwipe();
    },
  };

  // ── Animated styles ───────────────────────────────────────────────────────
  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlayOp.value }));
  const fanStyle     = useAnimatedStyle(() => ({
    opacity:   fanOpacity.value,
    transform: [{ scale: fanScale.value }],
  }));

  // Confirm the highlighted mode and close the fan
  const confirmSelection = useCallback(() => {
    if (!isOpenRef.current || isConfirmingRef.current) return;
    isConfirmingRef.current = true;
    const selectionGeneration = ++selectionGenerationRef.current;
    const modes = visibleModesRef.current;
    const snapped = snapModeDialPosition(scrollPosRef.current, modes.length);
    // 탭/스와이프 애니메이션과 같은 최단 경로 기준으로 전환 방향 결정
    const currentIdx = Math.max(0, modes.indexOf(currentModeRef.current));
    const direction = modeDialTransitionDirection(currentIdx, snapped, modes.length);
    if (!reduceMotion) selectionPulse.value = withSequence(
      withTiming(1, { duration: 70, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: 130, easing: Easing.in(Easing.quad) }),
    );
    doClose();
    confirmTimerRef.current = setTimeout(() => {
      confirmTimerRef.current = null;
      if (selectionGeneration !== selectionGenerationRef.current) return;
      try {
        // Keep the confirmation lock until an async mode transition (notably
        // note-mode setup) has handed control back. Releasing it on a fixed
        // animation timeout lets rapid native taps queue a second transition.
        Promise.resolve(
          onSelectModeRef.current(modes[snapped], direction),
        ).then(
          () => {
            if (selectionGeneration === selectionGenerationRef.current) {
              isConfirmingRef.current = false;
            }
          },
          () => {
            if (selectionGeneration === selectionGenerationRef.current) {
              isConfirmingRef.current = false;
            }
          },
        );
      } catch {
        if (selectionGeneration === selectionGenerationRef.current) {
          isConfirmingRef.current = false;
        }
      }
    }, motionDuration(200, reduceMotion));
  }, [doClose, selectionPulse, reduceMotion]);

  const moveKeyboardSelection = useCallback((delta: -1 | 1) => {
    if (!isOpenRef.current || isConfirmingRef.current) return;
    const target = scrollPosRef.current + delta;
    settleToPosition(target);
  }, [settleToPosition]);

  const restoreTriggerFocus = useCallback(() => {
    const target = returnFocusRef?.current as (View & { focus?: () => void }) | null | undefined;
    target?.focus?.();
  }, [returnFocusRef]);

  // RN Web's Modal closes on Escape keyup. Consume the matching release even
  // after keydown has dismissed this dial, so it cannot also close its host.
  const escapeHandledRef = useRef(false);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !escapeHandledRef.current) return;
      escapeHandledRef.current = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keyup", onKeyUp, true);
    return () => window.removeEventListener("keyup", onKeyUp, true);
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web" || !isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Enter", " ", "Spacebar", "Escape"].includes(event.key)) return;
      // The open dial owns navigation keys, ahead of app-wide shortcuts.
      event.stopImmediatePropagation();
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        moveKeyboardSelection(1);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        moveKeyboardSelection(-1);
      } else if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
        event.preventDefault();
        confirmSelection();
      } else if (event.key === "Escape") {
        event.preventDefault();
        escapeHandledRef.current = true;
        doClose();
        requestAnimationFrame(restoreTriggerFocus);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [confirmSelection, doClose, isOpen, moveKeyboardSelection, restoreTriggerFocus]);

  const handleDialAccessibilityAction = useCallback((event: {
    nativeEvent: { actionName: string };
  }) => {
    switch (event.nativeEvent.actionName) {
      case "increment":
        moveKeyboardSelection(1);
        break;
      case "decrement":
        moveKeyboardSelection(-1);
        break;
      case "activate":
        confirmSelection();
        break;
      case "dismiss":
        doClose();
        restoreTriggerFocus();
        break;
    }
  }, [confirmSelection, doClose, moveKeyboardSelection, restoreTriggerFocus]);

  // ── Geometry (sync refs synchronously in render) ──────────────────────────
  // When hideHandle=true, all geometry is pinned to top-center regardless of stored wallPos.
  const TOP_CENTER_WP: WallPos = { wall: "top", t: 0.5 };
  const activeWP               = hideHandle ? TOP_CENTER_WP : wallPos;
  // hideHandle: bypass anchorPos — its safeT camera-safe zone shoves t=0.5 to 0.75.
  // Resting icons stay below the hardware cutout; the fan is a full circle
  // around the anchor, cut by topEdge, so no gap is left above it. Web's topInset is a body-layout reserve, not a hardware inset.
  const anchor = hideHandle
    ? fixedModeDialAnchor(winW, topInset, Platform.OS === "web", safeInsets)
    : anchorPos(activeWP, winW, winH, topInset);
  wallRef.current    = activeWP.wall;
  anchorRef.current  = anchor;

  const wall                   = activeWP.wall;
  const { centAng, halfSpan }  = effectiveArcParams(wall, activeWP.t);
  const bgLayout               = fanBgLayout(wall);
  const bgCorner               = fanBgCorners(wall);
  const hLayout                = handleLayout(wall);
  // Give the fixed fan real native hit-test bounds, from topEdge down.
  const frameLeft = hideHandle ? bgLayout.left : 0;
  const frameTop = hideHandle ? topEdge - anchor.y : 0;
  // How much of the circle shows above its centre before topEdge cuts it.
  const aboveCentre = Math.max(0, -frameTop);
  const holeLayout = holeClipLayout(wall);

  // Inner ring corner radii (rim inset by RIM_INSET)
  const innerHCorners  = Object.fromEntries(
    Object.entries(hLayout.corners).map(([k, v]) => [k, Math.max(0, (v as number) - RIM_INSET)]),
  );
  const innerBgCorners = Object.fromEntries(
    Object.entries(bgCorner).map(([k, v]) => [k, Math.max(0, (v as number) - RIM_INSET)]),
  );

  // Keep a JS geometry snapshot only for tap hit-testing. Rendering itself is
  // driven by the UI-thread shared scroll position in DialIconSlot.
  const iconSlots = visibleModes.map((mode, i) => {
    // Circular shortest-path offset so wrapping works smoothly
    const rawOff         = i - scrollPosRef.current;
    const offset         = rawOff - Math.round(rawOff / visibleCount) * visibleCount;
    // 부호를 빼기로: 배열 순서(비트→바→…)가 사용자가 읽는 방향과 일치하도록
    // (top 벽: 다음 모드가 오른쪽, right 벽: 다음 모드가 아래쪽)
    const deg            = centAng - offset * ANGLE_STEP;
    const rad            = (deg * Math.PI) / 180;
    const dist           = Math.abs(offset);
    const outOfArc       = Math.abs(offset * ANGLE_STEP) > halfSpan;
    return {
      mode, i,
      dx:      Math.cos(rad) * ICON_R,
      dy:      Math.sin(rad) * ICON_R,
    };
  });
  // Keep ref in sync for PanResponder tap-detection (runs synchronously in render)
  iconSlotsRef.current = iconSlots.map(({ i, dx, dy }) => ({ i, dx, dy }));

  // Collapsed mini-arc: current mode (icon) centred, ±1 neighbour dots
  const currentIdx = Math.max(0, visibleModes.indexOf(currentMode));
  const miniSlots = [-1, 0, 1].map((offset) => {
    const idx  = currentIdx + offset;
    const mode = visibleModes[idx] as ModeSlot | undefined;
    const deg  = centAng - offset * MINI_A_STEP;  // 확장 부채꼴과 같은 방향
    const rad  = (deg * Math.PI) / 180;
    return {
      mode, offset,
      dx:        Math.cos(rad) * MINI_R,
      dy:        Math.sin(rad) * MINI_R,
      isCurrent: offset === 0,
      opacity:   mode === undefined ? 0 : offset === 0 ? 1 : 0.5,
    };
  });

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <>
      {/* Dim overlay — tap to CONFIRM the highlighted mode.
          Clipped to the side the fan opens into so the area behind the
          dial handle (e.g. above the circle on a top-wall position) stays clean. */}
      {isOpen && (
            <Animated.View
              testID="mode-dial-fan"
          style={[
            {
              position: "absolute",
              top:    hideHandle ? topEdge : wall === "top" ? anchor.y : 0,
              bottom: wall === "bottom" ? winH - anchor.y : 0,
              left:   wall === "left"   ? anchor.x : 0,
              right:  wall === "right"  ? winW - anchor.x : 0,
              zIndex: Z_OVERLAY, backgroundColor: "#000",
              pointerEvents: "box-none" as const,
            },
            overlayStyle,
          ]}
        >
          <Pressable style={{ flex: 1 }} onPress={confirmSelection} />
        </Animated.View>
      )}

      {/* Expanded fan — anchor at wall edge, grows inward */}
      {isOpen && (
        <Animated.View
          testID="mode-dial-touch-frame"
          ref={fanAccessibilityRef}
          {...(Platform.OS === "web"
            ? ({
                tabIndex: -1,
                // RN Web/Reanimated can omit the legacy accessibilityValue
                // object. A slider needs its actual range/value in the DOM.
                "aria-valuemin": 1,
                "aria-valuemax": visibleCount,
                "aria-valuenow": selectedIndex + 1,
                "aria-valuetext": t("switcher", visibleModes[selectedIndex] ?? visibleModes[0]),
              } as unknown as React.ComponentProps<typeof Animated.View>)
            : {})}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t("switcher", "dialLabel")}
          accessibilityHint={t("switcher", "dialHint")}
          accessibilityState={{ expanded: true }}
          accessibilityValue={{
            min: 1,
            max: visibleCount,
            now: selectedIndex + 1,
            text: t("switcher", visibleModes[selectedIndex] ?? visibleModes[0]),
          }}
          accessibilityActions={[
            { name: "increment", label: t("switcher", "nextMode") },
            { name: "decrement", label: t("switcher", "previousMode") },
            { name: "activate", label: t("switcher", "selectMode") },
            { name: "dismiss", label: t("switcher", "closeDial") },
          ]}
          onAccessibilityAction={handleDialAccessibilityAction}
          style={{
            position: "absolute",
            zIndex: Z_FAN,
            left: anchor.x + frameLeft, top: anchor.y + frameTop,
            width: hideHandle ? bgLayout.w : 0,
            height: hideHandle ? bgLayout.h - frameTop : 0,
            overflow: hideHandle ? "hidden" : "visible",
            pointerEvents: "box-none",
          }}
        >
          {/* Animate only the visuals. Scaling the responder would hand a
              quick first drag to the backdrop before the fan finishes opening. */}
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
                transformOrigin: hideHandle ? `${-frameLeft}px 0px` : "center",
              },
              fanStyle,
            ]}
          >
          {/* Fan background — double rim */}
          <View
            style={{
              position: "absolute",
              left: bgLayout.left - frameLeft,
              top: (hideHandle ? -FAN_R / 2 : bgLayout.top) - frameTop,
              width: bgLayout.w,   height: hideHandle ? FAN_R : bgLayout.h,
              backgroundColor: C.surface,
              ...(hideHandle ? { borderRadius: FAN_R / 2 } : bgCorner),
              borderWidth: 3,
              borderColor: rimColor,
              ...(hideHandle ? null : wallEdgeBorder(wall)),
              overflow: "hidden" as const,
              pointerEvents: "none" as const,
            }}
          >
            {/* Inner ring */}
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                ...(hideHandle
                  ? { top: RIM_INSET, right: RIM_INSET, bottom: RIM_INSET, left: RIM_INSET, borderRadius: FAN_R / 2 - RIM_INSET }
                  : { ...innerRingInset(wall), ...innerBgCorners }),
                borderWidth: 1.5,
                borderColor: rimColorDim,
                ...(hideHandle ? null : wallEdgeBorder(wall)),
              }}
            />
          </View>

          {/* Donut hole — background circle that punches the centre out of the fan.
              Clipped to the inward half so it never pokes past the wall edge
              (e.g. up into the camera / Dynamic Island area on a top-wall dial). */}
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              ...holeLayout,
              left: holeLayout.left - frameLeft,
              top: holeLayout.top - aboveCentre - frameTop,
              height: holeLayout.height + aboveCentre,
              overflow: "hidden" as const,
            }}
          >
            <View
              style={{
                position: "absolute",
                ...holeCircleOffset(wall),
                ...(hideHandle ? { top: aboveCentre - HOLE_R } : null),
                width: HOLE_R * 2, height: HOLE_R * 2,
                borderRadius: HOLE_R,
                backgroundColor: C.background,
                borderWidth: 2.5,
                borderColor: rimColor,
              }}
            />
          </View>

            {/* Rotary dial icons — visual only; gesture handled in the stable overlay below. */}
            {visibleModes.map((mode, index) => (
              <DialIconSlot
                key={mode}
                mode={mode}
                index={index}
                slotCount={visibleCount}
                selectedIndex={selectedIndex}
                scrollPosition={scrollPosition}
                selectionPulse={selectionPulse}
                centAng={centAng}
                halfSpan={halfSpan}
                fanLeft={frameLeft}
                fanTop={frameTop}
                colors={C}
                iconSize={S.ms(25, 0.3)}
                label={t("switcher", mode)}
                locked={Boolean(lockedModes?.includes(mode))}
                disabled={Boolean(disabledModes?.includes(mode))}
              />
            ))}
          </Animated.View>
          <View
            {...(Platform.OS === "web"
              ? webSwipeHandlers as unknown as React.ComponentProps<typeof View>
              : fanSwipePR.panHandlers)}
            testID="mode-dial-swipe-area"
            style={{
              position: "absolute",
              left: hideHandle ? 0 : bgLayout.left,
              top: hideHandle ? 0 : bgLayout.top,
              width: bgLayout.w, height: hideHandle ? bgLayout.h - frameTop : bgLayout.h,
              ...(Platform.OS === "web" ? { touchAction: "none" as const, userSelect: "none" as const } : {}),
            }}
          />
        </Animated.View>
      )}

      {/* Handle — hidden when hideHandle=true (fan is triggered externally via ref.open()) */}
      {!hideHandle && (
      <View
        {...handlePR.panHandlers}
        accessible
        accessibilityRole="button"
        accessibilityLabel={t("switcher", "openDial")}
        accessibilityState={{ expanded: isOpen }}
        accessibilityValue={{ text: t("switcher", currentMode) }}
        accessibilityActions={[{ name: "activate", label: t("switcher", "openDial") }]}
        onAccessibilityAction={() => {
          if (isOpenRef.current) doCloseRef.current(); else doOpenRef.current();
        }}
        onAccessibilityTap={() => {
          if (isOpenRef.current) doCloseRef.current(); else doOpenRef.current();
        }}
        style={{
          position: "absolute",
          zIndex: Z_HANDLE,
          left: anchor.x, top: anchor.y,
          width: 0, height: 0,
          overflow: "visible" as const,
          opacity: isOpen ? 0 : (isDragging ? 0.5 : 1),
        }}
      >
        {/* D-tab background + double rim */}
        <View
          style={{
            position: "absolute",
            left: hLayout.left, top: hLayout.top,
            width: hLayout.w,   height: hLayout.h,
            backgroundColor: C.surface,
            ...hLayout.corners,
            borderWidth: 3,
            borderColor: rimColor,
            ...wallEdgeBorder(wall),
            overflow: "hidden" as const,
          }}
          testID="mode-switcher-button"
        >
          {/* Inner ring */}
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              ...innerRingInset(wall),
              ...innerHCorners,
              borderWidth: 1.5,
              borderColor: rimColorDim,
              ...wallEdgeBorder(wall),
            }}
          />
        </View>

        {/* Mini arc: current mode = icon, neighbours = dots */}
        {miniSlots.map(({ mode, offset, dx, dy, isCurrent, opacity: op }) =>
          isCurrent && mode !== undefined ? (
            // Current mode: icon circle at arc centre
            <View
              key={offset}
              pointerEvents="none"
              style={{
                position: "absolute",
                left: dx - MINI_ICON_S / 2,
                top:  dy - MINI_ICON_S / 2,
                width: MINI_ICON_S, height: MINI_ICON_S,
                borderRadius: MINI_ICON_S / 2,
                backgroundColor: C.accent,
                alignItems: "center", justifyContent: "center",
                opacity: op,
              }}
            >
              <ModeIcon mode={mode} size={MINI_ICON_S - 4} color={onAccentColor(C.accent)} />
            </View>
          ) : (
            // Neighbour: plain dot
            <View
              key={offset}
              pointerEvents="none"
              style={{
                position: "absolute",
                left: dx - MINI_DOT / 2,
                top:  dy - MINI_DOT / 2,
                width: MINI_DOT, height: MINI_DOT,
                borderRadius: 99,
                opacity: op,
                backgroundColor: C.textTertiary + "88",
              }}
            />
          )
        )}

      </View>
      )}
    </>
  );
});
ModeSwitcherDial.displayName = "ModeSwitcherDial";
