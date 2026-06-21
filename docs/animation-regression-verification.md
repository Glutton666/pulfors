# Animation Regression Verification — worklets 0.7.1 → 0.5.1

## Versions under test
| Package | Version |
|---|---|
| `react-native-reanimated` | 4.1.6 |
| `react-native-worklets` | 0.5.1 (downgraded from 0.7.1) |
| `babel-preset-expo` | 54.0.11 (restored — was missing after downgrade) |
| Expo SDK | 54 |

---

## Build verification ✅

**Issue found & fixed:** `babel-preset-expo` was missing from `node_modules` after the
worklets downgrade, causing Metro web bundler to fail:

```
Error: Cannot find module 'babel-preset-expo'
```

**Fix:** Installed `babel-preset-expo@54.0.11` (within the `~54.0.10` range required by
Expo SDK 54). Metro bundler now starts cleanly with no errors.

---

## Static API compatibility review ✅

All animation files were reviewed for worklets-version-sensitive API usage.

### `components/Pendulum.tsx`
- Uses: `useSharedValue`, `useAnimatedStyle`, `withTiming`, `withRepeat`, `withSequence`, `cancelAnimation`, `Easing`
- One `"worklet"` directive (line 54) — inline in a `withTiming` completion callback (standard Reanimated pattern, not a worklets-internal API)
- **Assessment:** Compatible with worklets 0.5.1 ✅

### `components/BeatIndicator.tsx`
- Uses: `useAnimatedStyle`, `useAnimatedReaction`, `withTiming`, `withSequence`, `withSpring`, `useSharedValue`, `cancelAnimation`, `Easing`
- **Assessment:** Compatible with worklets 0.5.1 ✅

### `components/AnimatedModal.tsx`
- Uses: `Easing`, `useSharedValue`, `useAnimatedStyle`, `withTiming`, `runOnJS`
- **Assessment:** Compatible with worklets 0.5.1 ✅

### `contexts/ThemeContext.tsx`
- Uses: `useSharedValue`, `useAnimatedStyle`, `withTiming`, `Easing`, `runOnJS`
- **Assessment:** Compatible with worklets 0.5.1 ✅

### `lib/animation-lifecycle.ts`
- Pure TypeScript — no Reanimated imports
- Exports: `computePendulumAnim`, `pendulumPlan`, `computeGlowParams`, `glowPlan`
- **Assessment:** No worklets dependency ✅

**Summary:** No API in the codebase directly calls worklets-internal functions.
All usage goes through the public `react-native-reanimated` surface, which internally
adapts to the installed worklets version. Reanimated 4.1.6 requires `worklets >=0.5.0`;
0.5.1 satisfies this constraint.

---

## Physical device verification — PENDING human QA

The following checks require running the app on a real device via Expo Go.
Static analysis cannot substitute for runtime rendering verification.

| Check | Platform | Status |
|---|---|---|
| Pendulum animation renders smoothly during playback | iOS (Expo Go) | ⏳ Needs QA |
| Pendulum animation renders smoothly during playback | Android (Expo Go) | ⏳ Needs QA |
| Beat indicator dots (strong/weak/subdivision) animate without stutter | iOS | ⏳ Needs QA |
| Beat indicator dots (strong/weak/subdivision) animate without stutter | Android | ⏳ Needs QA |
| `AnimatedModal` open/close transition plays correctly (runOnJS callback fires) | iOS | ⏳ Needs QA |
| `AnimatedModal` open/close transition plays correctly (runOnJS callback fires) | Android | ⏳ Needs QA |
| Theme color transition animates on theme switch | iOS | ⏳ Needs QA |
| Theme color transition animates on theme switch | Android | ⏳ Needs QA |

### How to run QA
1. Scan the QR code shown in the Expo dev server output with Expo Go.
2. Start the metronome at ~120 BPM and verify the pendulum swings smoothly.
3. Watch all beat-dot types cycle during playback; confirm no jitter or dropped frames.
4. Open and close any modal (e.g. Settings); confirm fade/slide transition plays cleanly.
5. Switch theme color in Settings; confirm the accent color transitions smoothly.
