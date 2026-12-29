import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translations } from "../lib/i18n.data";

const readSource = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

test("first run: language, look, sound set, and matching are the only steps", () => {
  const source = readSource("components/OnboardingModal.tsx");
  const titles = [...source.matchAll(/icon: "[^"]+", title: "(\w+)"/g)].map((match) => match[1]);
  assert.deepEqual(titles, ["languageTitle", "lookTitle", "soundSetTitle", "matchTitle"]);
  // Skipping and finishing leave the same way: playback stops, then the app opens.
  assert.match(source, /const finish = useCallback\(\(\) => \{ stop\(\); onComplete\(\); \}/);
  assert.match(source, /testID="onboarding-skip" onPress=\{finish\}/);
  assert.match(source, /if \(last\) finish\(\);/);
});

test("first run: controls expose progress, navigation, and every choice by role", () => {
  const modal = readSource("components/OnboardingModal.tsx");
  for (const expected of [
    'accessibilityRole="progressbar"', 'testID="onboarding-back"', 'testID="onboarding-skip"',
    'testID="onboarding-next"', 'accessibilityRole="radio"', 'accessibilityRole="header"',
  ]) assert.ok(modal.includes(expected), `missing accessible onboarding control: ${expected}`);

  for (const [file, expected] of [
    ["BeatDisplaySlider", 'accessibilityRole="radio"'],
    ["LookStep", 'accessibilityRole="radio"'],
    ["SoundStep", 'accessibilityRole="radio"'],
    ["HueBar", 'accessibilityRole="adjustable"'],
    ["MatchStep", 'accessibilityLiveRegion="polite"'],
  ] as const) {
    assert.ok(readSource(`components/onboarding/${file}.tsx`).includes(expected), `${file} misses ${expected}`);
  }
});

test("first run translations: each label is available in Korean and English", () => {
  for (const group of [translations.onboarding, translations.onboardingTerms]) {
    for (const [key, label] of Object.entries(group)) {
      assert.ok(label.ko.length > 0, `missing Korean onboarding translation: ${key}`);
      assert.ok(label.en.length > 0, `missing English onboarding translation: ${key}`);
    }
  }
});

test("error fallback: localized retry, home, and data-safety actions stay available", () => {
  const source = readSource("components/ErrorFallback.tsx");

  for (const expected of [
    't("errorFallback", "title")',
    't("errorFallback", "retry")',
    't("errorFallback", "home")',
    't("errorFallback", "dataSafe")',
    'testID="error-fallback-retry"',
    'testID="error-fallback-home"',
    "const handleGoHome",
    "resetError();",
    'router.replace("/")',
  ]) {
    assert.ok(source.includes(expected), `missing error fallback recovery behavior: ${expected}`);
  }

  for (const key of ["title", "message", "dataSafe", "retry", "home", "details"] as const) {
    assert.ok(translations.errorFallback[key].ko.length > 0, `missing Korean error translation: ${key}`);
    assert.ok(translations.errorFallback[key].en.length > 0, `missing English error translation: ${key}`);
  }
});