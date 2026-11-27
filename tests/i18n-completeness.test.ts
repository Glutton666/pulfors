import { test } from "node:test";
import assert from "node:assert/strict";

import { createT } from "../lib/i18n";
import { translations, SUPPORTED_LANGUAGES, type TranslationLeaf } from "../lib/i18n.data";

test("모든 i18n leaf는 SUPPORTED_LANGUAGES의 모든 언어가 비어있지 않다", () => {
  const failures: string[] = [];
  for (const section of Object.keys(translations) as (keyof typeof translations)[]) {
    const ns = translations[section] as Record<string, TranslationLeaf>;
    for (const key of Object.keys(ns)) {
      const leaf = ns[key];
      if (!leaf || typeof leaf !== "object") {
        failures.push(`${String(section)}.${key} (not an object)`);
        continue;
      }
      for (const lang of SUPPORTED_LANGUAGES) {
        const v = (leaf as Record<string, unknown>)[lang];
        if (typeof v !== "string" || v.length === 0) {
          failures.push(`${String(section)}.${key} (${lang} empty)`);
        }
      }
    }
  }
  assert.equal(failures.length, 0, `누락된 번역:\n${failures.join("\n")}`);
});

test("모든 정의 키는 createT로 모든 지원 언어에서 조회된다", () => {
  for (const lang of SUPPORTED_LANGUAGES) {
    const t = createT(lang);
    for (const section of Object.keys(translations) as (keyof typeof translations)[]) {
      const ns = translations[section] as Record<string, TranslationLeaf>;
      for (const key of Object.keys(ns)) {
        const v = (t as unknown as (s: string, k: string) => string)(String(section), key);
        assert.ok(v.length > 0, `${lang} empty for ${String(section)}.${key}`);
      }
    }
  }
});

test("모든 번역은 같은 치환 변수를 유지한다", () => {
  const placeholders = (value: string) =>
    (value.match(/\{[a-zA-Z_]\w*\}|%[a-zA-Z]+/g) ?? []).sort();
  for (const [section, entries] of Object.entries(translations)) {
    for (const [key, leaf] of Object.entries(entries)) {
      assert.deepEqual(placeholders(leaf.ko), placeholders(leaf.en), `${section}.${key}`);
    }
  }
});

test("S·A·N 소리 이름은 스트롱·악센트·노멀로 통일한다", () => {
  assert.equal(translations.beatTypes.strong.ko, "스트롱");
  assert.equal(translations.beatTypes.accent.ko, "악센트");
  assert.equal(translations.beatTypes.normal.ko, "노멀");
  assert.equal(translations.customSoundSet.roleStrong.ko, "스트롱");
  assert.equal(translations.customSoundSet.roleAccent.ko, "악센트");
  assert.equal(translations.customSoundSet.roleNormal.ko, "노멀");
  assert.equal(translations.polygon.strong.ko, "스트롱");
});

test("정의되지 않은 키는 키 문자열로 fallback (회귀 가드)", () => {
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    const t = createT("ko");
    const out = (t as unknown as (s: string, k: string) => string)("settings", "__definitely_missing__");
    assert.equal(out, "__definitely_missing__");
  } finally {
    console.warn = originalWarn;
  }
});
