import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  loadSettings,
  saveSettings,
  clearAllAppStorage,
  saveSettingsDebounced,
  flushPendingSettings,
  loadCustomSoundSets,
  saveCustomSoundSets,
  loadPracticeBook,
  savePracticeBook,
  subscribePracticeBook,
  createPracticeEntry,
  loadTutorialState,
  saveTutorialState,
  resetTutorialState,
  updateTutorialMode,
  TUTORIAL_CONTENT_VERSION,
  type MetronomeSettings,
} from "../lib/storage";

const AsyncStorage = require("./_stubs/async-storage");

beforeEach(() => {
  AsyncStorage.__reset();
});

test("loadSettings: 기본값 반환", async () => {
  const s = await loadSettings();
  assert.equal(s.bpm, 120);
  assert.equal(s.beatsPerMeasure, 4);
  assert.equal(s.themeColor, "pulfors");
  assert.equal(s.circularSubdivisionEnabled, true);
});

test("legacy circular-writing preferences cannot disable the default gesture or delete patterns", async () => {
  const base = { bpm: 120, beatsPerMeasure: 4, subdivisions: 1,
    beatTypes: ["accent", "mute", "normal", "strong"], beatSubdivisions: { "1": ["mute", "normal"] } };
  await AsyncStorage.setItem("metronome_settings", JSON.stringify({ ...base, circularSubdivisionEnabled: true }));
  const loaded = await loadSettings();
  assert.equal(loaded.circularSubdivisionEnabled, true);
  assert.deepEqual(loaded.beatTypes, base.beatTypes);
  await AsyncStorage.setItem("metronome_settings", JSON.stringify({ ...base, circularSubdivisionEnabled: "true" }));
  const disabled = await loadSettings();
  assert.equal(disabled.circularSubdivisionEnabled, true);
  await AsyncStorage.setItem("metronome_settings", JSON.stringify({ ...base, circularSubdivisionEnabled: false }));
  const legacyOff = await loadSettings();
  assert.equal(legacyOff.circularSubdivisionEnabled, true);
  assert.deepEqual(legacyOff.beatTypes, base.beatTypes);
  assert.deepEqual(legacyOff.beatSubdivisions, base.beatSubdivisions);
  assert.deepEqual(disabled.beatSubdivisions, base.beatSubdivisions);
});

test("saveSettings + loadSettings: 라운드트립 + 기본값 병합", async () => {
  await saveSettings({
    bpm: 90,
    beatsPerMeasure: 3,
    subdivisions: 2,
  } as MetronomeSettings);
  const s = await loadSettings();
  assert.equal(s.bpm, 90);
  assert.equal(s.beatsPerMeasure, 3);
  assert.equal(s.themeColor, "pulfors");
  assert.equal(s.flashMode, "accent");
});

test("loadSettings sanitizes per-sound-set tone positions", async () => {
  await AsyncStorage.setItem("metronome_settings", JSON.stringify({
    bpm: 90,
    beatsPerMeasure: 4,
    subdivisions: 1,
    soundSetTonePositions: {
      classic: { x: 4, y: -3 },
      custom1: { x: Number.NaN, y: 0.4 },
      unknown: { x: 1, y: 1 },
    },
  }));
  const settings = await loadSettings();
  assert.deepEqual(settings.soundSetTonePositions?.classic, { x: 1, y: -1 });
  assert.deepEqual(settings.soundSetTonePositions?.custom1, { x: 0, y: 0.4 });
  assert.equal((settings.soundSetTonePositions as Record<string, unknown>).unknown, undefined);
});

test("loadSettings clamps main and per-mode volumes to 0-200%", async () => {
  await AsyncStorage.setItem("metronome_settings", JSON.stringify({
    volume: 7,
    modeSettings: {
      beat: { volume: 1.5 },
      bar: { volume: 0 },
      note: { volume: -0.5 },
    },
  }));

  const settings = await loadSettings();
  assert.equal(settings.volume, 2);
  assert.equal(settings.modeSettings?.beat?.volume, 1.5);
  assert.equal(settings.modeSettings?.bar?.volume, 0);
  assert.equal(settings.modeSettings?.note?.volume, 0);
});

test("saveSettings persists main and per-mode volumes within 0-200%", async () => {
  await saveSettings({
    volume: 1.5,
    modeSettings: {
      beat: { volume: 5 },
      bar: { volume: 0 },
    },
  } as MetronomeSettings);

  const persisted = JSON.parse(await AsyncStorage.getItem("metronome_settings"));
  assert.equal(persisted.volume, 1.5);
  assert.equal(persisted.modeSettings.beat.volume, 2);
  assert.equal(persisted.modeSettings.bar.volume, 0);
});

test("loadSettings keeps legacy instrument IDs and directly entered instrument names", async () => {
  await AsyncStorage.setItem("metronome_settings", JSON.stringify({
    primaryInstrumentId: "guitar6",
  }));
  assert.equal((await loadSettings()).primaryInstrumentId, "guitar6");

  await AsyncStorage.setItem("metronome_settings", JSON.stringify({
    primaryInstrumentId: "전자 바이올린 / 커스텀",
  }));
  assert.equal((await loadSettings()).primaryInstrumentId, "전자 바이올린 / 커스텀");
  await AsyncStorage.setItem("metronome_settings", JSON.stringify({ primaryInstrumentId: 42 }));
  assert.equal((await loadSettings()).primaryInstrumentId, undefined);
});

test("전체 초기화는 진행 중인 이전 설정 저장 뒤에 실행되어 값을 되살리지 않는다", async () => {
  const originalSetItem = AsyncStorage.setItem;
  let releaseOldWrite!: () => void;
  let signalWriteStarted!: () => void;
  const oldWriteStarted = new Promise<void>((resolve) => {
    signalWriteStarted = resolve;
  });
  const waitForRelease = new Promise<void>((resolve) => {
    releaseOldWrite = resolve;
  });

  AsyncStorage.setItem = async (key: string, value: string) => {
    if (key === "metronome_settings") {
      signalWriteStarted();
      await waitForRelease;
    }
    return originalSetItem(key, value);
  };

  try {
    const oldSave = saveSettings({ bpm: 77 } as MetronomeSettings);
    await oldWriteStarted;
    const reset = clearAllAppStorage();

    releaseOldWrite();
    await oldSave;
    await reset;

    assert.equal(
      await AsyncStorage.getItem("metronome_settings"),
      null,
      "the clear must run after the earlier save completes",
    );
  } finally {
    AsyncStorage.setItem = originalSetItem;
  }
});

test("loadSettings: 손상된 JSON → 기본값", async () => {
  await AsyncStorage.setItem("metronome_settings", "}}}");
  const s = await loadSettings();
  assert.equal(s.bpm, 120);
});

test("loadSettings: 잘못된 형태(배열/숫자/null) → 기본값", async () => {
  await AsyncStorage.setItem("metronome_settings", "[1,2,3]");
  assert.equal((await loadSettings()).bpm, 120);
  await AsyncStorage.setItem("metronome_settings", "42");
  assert.equal((await loadSettings()).bpm, 120);
  await AsyncStorage.setItem("metronome_settings", "null");
  assert.equal((await loadSettings()).bpm, 120);
});

test("loadCustomSoundSets: 잘못된 형태 → {}", async () => {
  await AsyncStorage.setItem("metronome_custom_sound_sets", "[1,2]");
  assert.deepEqual(await loadCustomSoundSets(), {});
  await AsyncStorage.setItem("metronome_custom_sound_sets", "\"abc\"");
  assert.deepEqual(await loadCustomSoundSets(), {});
});

test("loadCustomSoundSets: 안전하지 않은 sampleUri는 제거되고 type=builtin으로 강등", async () => {
  await AsyncStorage.setItem("metronome_custom_sound_sets", JSON.stringify({
    custom1: {
      name: "Test",
      strong: { type: "custom", sampleUri: "https://evil.example.com/kick.mp3", sampleName: "evil", duration: 0.5 },
      accent: { type: "custom", sampleUri: "http://192.168.1.1:8080/probe", duration: 0.1 },
      normal: { type: "custom", sampleUri: "javascript:alert(1)", duration: 0 },
    },
  }));
  const result = await loadCustomSoundSets();
  assert.ok(result.custom1);
  assert.equal(result.custom1.strong.sampleUri, undefined);
  assert.equal(result.custom1.strong.sampleName, undefined);
  assert.equal(result.custom1.strong.type, "builtin");
  assert.equal(result.custom1.accent.sampleUri, undefined);
  assert.equal(result.custom1.accent.type, "builtin");
  assert.equal(result.custom1.normal.sampleUri, undefined);
  assert.equal(result.custom1.normal.type, "builtin");
});

test("loadCustomSoundSets: 안전한 sampleUri는 보존", async () => {
  await AsyncStorage.setItem("metronome_custom_sound_sets", JSON.stringify({
    custom1: {
      name: "Safe Set",
      strong: { type: "custom", sampleUri: "file:///local/kick.wav", sampleName: "kick", duration: 0.3 },
      accent: { type: "custom", sampleUri: "asset:///pkg/hi.wav", sampleName: "hi", duration: 0.2 },
      normal: { type: "custom", sampleUri: "blob:abc123", sampleName: "rim", duration: 0.1 },
    },
  }));
  const result = await loadCustomSoundSets();
  assert.equal(result.custom1.strong.sampleUri, "file:///local/kick.wav");
  assert.equal(result.custom1.accent.sampleUri, "asset:///pkg/hi.wav");
  assert.equal(result.custom1.normal.sampleUri, "blob:abc123");
});

test("loadPracticeBook: 손상/비배열 → []", async () => {
  await AsyncStorage.setItem("practice_book", "}}}");
  assert.deepEqual(await loadPracticeBook(), []);
  await AsyncStorage.setItem("practice_book", "{\"oops\":1}");
  assert.deepEqual(await loadPracticeBook(), []);
});

test("loadPracticeBook: 배열 안 비객체 항목은 필터링", async () => {
  await AsyncStorage.setItem("practice_book", JSON.stringify([
    { id: "ok", label: "x" },
    "junk",
    null,
    42,
  ]));
  const out = await loadPracticeBook();
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "ok");
});

test("saveSettingsDebounced: 디바운스 후 1회만 저장", async () => {
  saveSettingsDebounced({ bpm: 100 } as MetronomeSettings);
  saveSettingsDebounced({ bpm: 110 } as MetronomeSettings);
  saveSettingsDebounced({ bpm: 130 } as MetronomeSettings);
  await new Promise((r) => setTimeout(r, 500));
  const s = await loadSettings();
  assert.equal(s.bpm, 130);
});

test("flushPendingSettings: 즉시 플러시", async () => {
  saveSettingsDebounced({ bpm: 77 } as MetronomeSettings);
  await flushPendingSettings();
  const s = await loadSettings();
  assert.equal(s.bpm, 77);
});

test("flushPendingSettings: 보류 없음일 때 안전", async () => {
  await flushPendingSettings();
  assert.ok(true);
});

test("loadCustomSoundSets: 빈 storage → {}", async () => {
  assert.deepEqual(await loadCustomSoundSets(), {});
});

test("saveCustomSoundSets/loadCustomSoundSets: 라운드트립", async () => {
  const cfg = {
    custom1: {
      name: "내 사운드",
      strong: { type: "builtin" as const, sourceSet: "classic" as const, sourceRole: "strong" as const, duration: 0.1 },
      accent: { type: "builtin" as const, sourceSet: "classic" as const, sourceRole: "high" as const, duration: 0.1 },
      normal: { type: "builtin" as const, sourceSet: "classic" as const, sourceRole: "low" as const, duration: 0.1 },
    },
  };
  await saveCustomSoundSets(cfg);
  assert.deepEqual(await loadCustomSoundSets(), cfg);
});

test("loadPracticeBook: 빈 storage → []", async () => {
  assert.deepEqual(await loadPracticeBook(), []);
});

test("savePracticeBook/loadPracticeBook: 라운드트립", async () => {
  const entries = [
    {
      id: "x",
      label: "곡 1",
      createdAt: 1,
      bpm: 120,
      beatsPerMeasure: 4,
      beatTypes: ["strong", "normal", "normal", "normal"] as any,
      beatSubdivisions: {},
      barRepeats: {},
      barLoopMode: "loop" as const,
      subdivisionPattern: ["accent"] as any,
    },
  ];
  await savePracticeBook(entries);
  assert.deepEqual(await loadPracticeBook(), entries);
});

test("savePracticeBook: 저장 성공 뒤 구독자에게 최신 스냅샷 전달", async () => {
  const received: unknown[] = [];
  const unsubscribe = subscribePracticeBook((entries) => received.push(entries));
  const entries = [
    createPracticeEntry("Live", {
      bpm: 120,
      beatsPerMeasure: 4,
      beatTypes: ["strong", "normal", "normal", "normal"],
      beatSubdivisions: {},
      barRepeats: {},
      subdivisionPattern: ["strong"],
      barLoopMode: "loop",
    }),
  ];

  await savePracticeBook(entries);
  unsubscribe();
  entries[0]!.label = "Changed after save";
  entries[0]!.beatTypes[0] = "mute";

  assert.equal(received.length, 1);
  assert.equal((received[0] as typeof entries)[0]!.label, "Live");
  assert.equal((received[0] as typeof entries)[0]!.beatTypes[0], "strong");
});

test("savePracticeBook: 구독 해제 뒤에는 변경 알림을 보내지 않음", async () => {
  let notifications = 0;
  const unsubscribe = subscribePracticeBook(() => { notifications += 1; });
  unsubscribe();

  await savePracticeBook([]);

  assert.equal(notifications, 0);
});

test("savePracticeBook/loadPracticeBook: 노트 큐 항목별 사진 URI 라운드트립", async () => {
  const entries = [
    {
      id: "note-parent",
      label: "사진 큐",
      createdAt: 1,
      mode: "note" as const,
      bpm: 100,
      beatsPerMeasure: 4,
      beatTypes: ["strong", "normal", "normal", "normal"] as any,
      beatSubdivisions: {},
      barRepeats: {},
      barLoopMode: "once" as const,
      subdivisionPattern: ["accent"] as any,
      notePlayMode: "once" as const,
      noteQueueEntries: [
        {
          id: "queue-a",
          label: "첫 번째",
          createdAt: 2,
          mode: "bar" as const,
          bpm: 100,
          beatsPerMeasure: 4,
          beatTypes: ["strong", "normal", "normal", "normal"] as any,
          beatSubdivisions: {},
          barRepeats: {},
          barLoopMode: "once" as const,
          subdivisionPattern: ["accent"] as any,
          imageUri: "file:///practice-first.jpg",
        },
        {
          id: "queue-b",
          label: "두 번째",
          createdAt: 3,
          mode: "bar" as const,
          bpm: 100,
          beatsPerMeasure: 4,
          beatTypes: ["strong", "normal", "normal", "normal"] as any,
          beatSubdivisions: {},
          barRepeats: {},
          barLoopMode: "once" as const,
          subdivisionPattern: ["accent"] as any,
          imageUri: "file:///practice-second.jpg",
        },
      ],
    },
  ];

  await savePracticeBook(entries);
  const restored = await loadPracticeBook();
  assert.equal(restored[0]?.noteQueueEntries?.[0]?.imageUri, "file:///practice-first.jpg");
  assert.equal(restored[0]?.noteQueueEntries?.[1]?.imageUri, "file:///practice-second.jpg");
});

test("createPracticeEntry: id/createdAt 자동 생성", () => {
  const e = createPracticeEntry("곡", {
    bpm: 100,
    beatsPerMeasure: 4,
    beatTypes: [],
    beatSubdivisions: {},
    barRepeats: {},
    barLoopMode: "once",
    subdivisionPattern: [],
  });
  assert.ok(e.id);
  assert.ok(e.createdAt > 0);
  assert.equal(e.label, "곡");
  assert.equal(e.bpm, 100);
  assert.equal(e.createdBy, undefined);
});

test("createPracticeEntry: createdBy 옵션 보존", () => {
  const e = createPracticeEntry("t", {
    bpm: 90,
    beatsPerMeasure: 3,
    beatTypes: [],
    beatSubdivisions: {},
    barRepeats: {},
    barLoopMode: "loop",
    subdivisionPattern: [],
  }, "alice");
  assert.equal(e.createdBy, "alice");
});

test("createPracticeEntry: 매번 다른 id", () => {
  const a = createPracticeEntry("a", {
    bpm: 1, beatsPerMeasure: 1, beatTypes: [], beatSubdivisions: {},
    barRepeats: {}, barLoopMode: "once", subdivisionPattern: [],
  });
  const b = createPracticeEntry("b", {
    bpm: 1, beatsPerMeasure: 1, beatTypes: [], beatSubdivisions: {},
    barRepeats: {}, barLoopMode: "once", subdivisionPattern: [],
  });
  assert.notEqual(a.id, b.id);
});

test("tutorial state: modes start independently and persist progress", async () => {
  const initial = await loadTutorialState();
  assert.equal(initial.beat.status, "new");
  assert.equal(initial.bar.status, "new");
  assert.deepEqual(initial.note.completedSteps, []);

  const progressed = await updateTutorialMode("beat", {
    status: "in_progress",
    contentVersion: TUTORIAL_CONTENT_VERSION,
    completedSteps: ["bpm"],
  });
  assert.equal(progressed.beat.status, "in_progress");
  assert.deepEqual(progressed.beat.completedSteps, ["bpm"]);
  assert.equal(progressed.bar.status, "new");

  const restored = await loadTutorialState();
  assert.equal(restored.beat.contentVersion, TUTORIAL_CONTENT_VERSION);
  assert.deepEqual(restored.beat.completedSteps, ["bpm"]);
});

test("tutorial state: malformed records are sanitized and resettable", async () => {
  await AsyncStorage.setItem("metronome_tutorial_state_v1", JSON.stringify({
    beat: { status: "completed", contentVersion: 1, completedSteps: ["bpm", "bpm", 42] },
    bar: { status: "unknown", contentVersion: -2, completedSteps: "bad" },
  }));
  const sanitized = await loadTutorialState();
  assert.deepEqual(sanitized.beat.completedSteps, ["bpm"]);
  assert.equal(sanitized.bar.status, "new");
  assert.equal(sanitized.bar.contentVersion, 0);
  assert.deepEqual(sanitized.note.completedSteps, []);

  const reset = await resetTutorialState("beat");
  assert.equal(reset.beat.status, "new");
  assert.deepEqual(reset.beat.completedSteps, []);
  assert.equal(reset.bar.status, "new");
});
