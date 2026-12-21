import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";
import {
  syncStereoArtifact,
  releaseAll,
  releaseStereoArtifacts,
  _resetCacheForTests,
} from "@/lib/sample-cache";
import { collectUnusedNoteTtsFiles } from "@/lib/note-tts-storage";
import { noteTtsNative } from "@/lib/note-tts-runtime";
import { renderMeasure, renderMeasureAbortable } from "@/lib/audio-renderer";
import {
  encodeWavMonoChunkedAbortable,
  concatFloat32Abortable,
} from "@/lib/audio-export-pure";
import { restoreImageFiles } from "@/lib/backup/shared";
import { prepareScoreAudio, prepareDrumAudio } from "@/lib/score-audio";
import {
  createScoreDocument,
  saveScore,
  loadScoreList,
  deleteScore,
} from "@/lib/score-storage";
import { bindProfileStorage, PROFILE_REGISTRY_KEY } from "@/lib/profile-storage";

jest.mock("@/lib/note-tts-runtime", () => ({
  noteTtsNative: {
    discard: jest.fn(),
    listFiles: jest.fn(),
  },
}));

const nativeTts = noteTtsNative as unknown as {
  discard: jest.Mock;
  listFiles: jest.Mock;
};

const fsStub = require("./_stubs/expo-file-system") as {
  File: { new (dir: string, name: string): { uri: string; exists?: boolean; size?: number; write(d: Uint8Array): void } };
  _mockState: { writeCount: number; writtenUris: string[]; reset(): void };
};

beforeEach(async () => {
  await (AsyncStorage as unknown as { __reset: () => void }).__reset();
  await AsyncStorage.setItem(
    PROFILE_REGISTRY_KEY,
    JSON.stringify({ profiles: [{ id: "default", storage: "legacy" }] }),
  );
  try {
    bindProfileStorage("default", true);
  } catch {
    // Already bound in this worker.
  }
  _resetCacheForTests();
  fsStub._mockState.reset();
  jest.clearAllMocks();
});

describe("Item 1: batched artifact release and coalesced TTS sweeps", () => {
  it("releaseAll reads RawStorage once for multiple cached artifacts", async () => {
    const originalOS = Platform.OS;
    (Platform as { OS: string }).OS = "web";
    const originalURL = (globalThis as { URL?: unknown }).URL;
    const revoked: string[] = [];
    (globalThis as { URL?: unknown }).URL = { revokeObjectURL: (u: string) => revoked.push(u) };
    const getAllKeysSpy = jest.spyOn(AsyncStorage, "getAllKeys");
    const multiGetSpy = jest.spyOn(AsyncStorage, "multiGet");

    try {
      const makeDeps = (idx: number) => ({
        decode: async () => new Float32Array([0.1, 0.2]),
        save: async () => `blob:http://localhost/stereo-${idx}`,
        now: () => 1000 + idx,
      });
      await syncStereoArtifact("0-0", "file:///a.wav", "left", makeDeps(1));
      await syncStereoArtifact("1-0", "file:///b.wav", "right", makeDeps(2));
      await syncStereoArtifact("2-0", "file:///c.wav", "left", makeDeps(3));

      getAllKeysSpy.mockClear();
      multiGetSpy.mockClear();
      await releaseAll();

      expect(getAllKeysSpy).toHaveBeenCalledTimes(1);
      expect(multiGetSpy).toHaveBeenCalledTimes(1);
      expect(revoked).toHaveLength(3);
    } finally {
      (Platform as { OS: string }).OS = originalOS;
      (globalThis as { URL?: unknown }).URL = originalURL;
      getAllKeysSpy.mockRestore();
      multiGetSpy.mockRestore();
    }
  });

  it("releaseStereoArtifacts batches multiple keys into one storage snapshot", async () => {
    const originalOS = Platform.OS;
    (Platform as { OS: string }).OS = "web";
    const originalURL = (globalThis as { URL?: unknown }).URL;
    const revoked: string[] = [];
    (globalThis as { URL?: unknown }).URL = { revokeObjectURL: (u: string) => revoked.push(u) };
    const getAllKeysSpy = jest.spyOn(AsyncStorage, "getAllKeys");

    try {
      const makeDeps = (idx: number) => ({
        decode: async () => new Float32Array([0.1]),
        save: async () => `blob:http://localhost/batch-${idx}`,
        now: () => 2000 + idx,
      });
      await syncStereoArtifact("k1", "file:///1.wav", "left", makeDeps(1));
      await syncStereoArtifact("k2", "file:///2.wav", "right", makeDeps(2));

      getAllKeysSpy.mockClear();
      await releaseStereoArtifacts(["k1", "k2"]);

      expect(getAllKeysSpy).toHaveBeenCalledTimes(1);
      expect(revoked).toHaveLength(2);
    } finally {
      (Platform as { OS: string }).OS = originalOS;
      (globalThis as { URL?: unknown }).URL = originalURL;
      getAllKeysSpy.mockRestore();
    }
  });

  it("collectUnusedNoteTtsFiles coalesces burst calls into 1 sweep and mid-sweep calls into 1 follow-up", async () => {
    let releaseFirstList!: () => void;
    let listCalls = 0;
    nativeTts.listFiles.mockImplementation(async () => {
      listCalls += 1;
      if (listCalls === 1) {
        await new Promise<void>((resolve) => { releaseFirstList = resolve; });
      }
      return [];
    });

    // Burst before snapshot starts -> should coalesce to 1 sweep.
    const burst = Promise.all([
      collectUnusedNoteTtsFiles(),
      collectUnusedNoteTtsFiles(),
      collectUnusedNoteTtsFiles(),
    ]);

    // Wait for sweep 1 to enter native.listFiles().
    await new Promise((r) => setTimeout(r, 10));
    expect(listCalls).toBe(1);

    // Multiple requests arriving while sweep 1 is mid-flight -> coalesce into 1 follow-up.
    const followUp = Promise.all([
      collectUnusedNoteTtsFiles(),
      collectUnusedNoteTtsFiles(),
      collectUnusedNoteTtsFiles(),
    ]);

    releaseFirstList();
    await Promise.all([burst, followUp]);

    expect(listCalls).toBe(2);
  });
});

describe("Item 3 & 5: budgeted timer yields in renderer and export encoders", () => {
  it("renderMeasureAbortable matches renderMeasure while scheduling far fewer timers than ticks", async () => {
    const schedule = Array.from({ length: 64 }, (_, i) => ({
      beat: Math.floor(i / 4),
      subBeat: i % 4,
      time: i * 125,
      type: (i % 4 === 0 ? "accent" : "normal") as "accent" | "normal",
      repeatIteration: 0,
      barRepeatIteration: 0,
    }));
    const clickPCMs = {
      strong: new Float32Array(512).fill(0.4),
      high: new Float32Array(512).fill(0.3),
      low: new Float32Array(512).fill(0.2),
    };
    const params = {
      schedule,
      measureDurationMs: 8000,
      clickPCMs,
      samplePCMs: new Map(),
      clickVolume: 1,
      sampleVolume: 0,
    };

    const timeoutSpy = jest.spyOn(globalThis, "setTimeout");
    try {
      const asyncResult = await renderMeasureAbortable(params) as Float32Array;
      const timerCount = timeoutSpy.mock.calls.length;
      const syncResult = renderMeasure(params) as Float32Array;

      expect(asyncResult.length).toBe(syncResult.length);
      expect(asyncResult[0]).toBeCloseTo(syncResult[0], 5);
      // 64 ticks * 2 copies previously scheduled 256+ timers; budgeted yielding uses far fewer.
      expect(timerCount).toBeLessThan(15);
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it("encodeWavMonoChunkedAbortable and concatFloat32Abortable use budgeted timer turns", async () => {
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(1000);
    const timeoutSpy = jest.spyOn(globalThis, "setTimeout");
    try {
      const loop = new Float32Array(44100).fill(0.25); // 1 second
      await encodeWavMonoChunkedAbortable(loop, 4, 0, 44100);
      const wavTimers = timeoutSpy.mock.calls.length;
      // 176,400 samples previously yielded 21+ times (every 8192); now 1 initial + 2 budgeted turns.
      expect(wavTimers).toBeLessThan(8);

      timeoutSpy.mockClear();
      await concatFloat32Abortable([loop, loop, loop, loop]);
      const concatTimers = timeoutSpy.mock.calls.length;
      expect(concatTimers).toBeLessThan(8);
    } finally {
      timeoutSpy.mockRestore();
      nowSpy.mockRestore();
    }
  });
});

describe("Item 4: header/footer image detection and batched directory check", () => {
  it("restoreImageFiles decodes only header/footer slices and ensures images dir once", async () => {
    // Build a valid minimal PNG payload (~6 KB) in base64.
    const pngHeader = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const pngEnd = [0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
    const body = new Uint8Array(6000);
    body.set(pngHeader, 0);
    body.set(pngEnd, body.length - pngEnd.length);
    let binary = "";
    for (let i = 0; i < body.length; i++) binary += String.fromCharCode(body[i]);
    const bigPngBase64 = btoa(binary);

    const originalOS = Platform.OS;
    (Platform as { OS: string }).OS = "ios";
    const atobSpy = jest.spyOn(globalThis, "atob");
    const getInfoSpy = jest.spyOn(FileSystem, "getInfoAsync").mockResolvedValue({ exists: true } as never);
    const writeSpy = jest.spyOn(FileSystem, "writeAsStringAsync").mockResolvedValue(undefined);

    try {
      const mapping = await restoreImageFiles({
        "a.png": bigPngBase64,
        "b.png": bigPngBase64,
        "c.png": bigPngBase64,
      });

      expect(mapping.size).toBe(3);
      // Every atob call should only decode a small header/footer slice (<= 24 chars), never the full 8000-char string.
      for (const [arg] of atobSpy.mock.calls) {
        expect(arg.length).toBeLessThanOrEqual(24);
      }
      // 3 images * 2 slices (head + tail) = 6 calls, not 2x full-image decodes.
      expect(atobSpy).toHaveBeenCalledTimes(6);
      // ensureImagesDir called once for the whole batch, not 3 times.
      expect(getInfoSpy).toHaveBeenCalledTimes(1);
      expect(writeSpy).toHaveBeenCalledTimes(3);
    } finally {
      (Platform as { OS: string }).OS = originalOS;
      atobSpy.mockRestore();
      getInfoSpy.mockRestore();
      writeSpy.mockRestore();
    }
  });
});

describe("Item 6: native score audio preparation yields, cancels, and reuses disk cache", () => {
  it("yields between batches and stops early when shouldCancel returns true", async () => {
    const originalOS = Platform.OS;
    (Platform as { OS: string }).OS = "ios";
    let cancelled = false;
    const progress: number[] = [];

    try {
      await prepareScoreAudio(
        [91, 92, 93, 94],
        (done) => {
          progress.push(done);
          if (done >= 2) cancelled = true;
        },
        2,
        "flute",
        undefined,
        () => cancelled,
      );

      expect(progress).toEqual([1, 2]);
      expect(fsStub._mockState.writeCount).toBe(2);
    } finally {
      (Platform as { OS: string }).OS = originalOS;
    }
  });

  it("skips WAV synthesis when deterministic cache file already exists on disk", async () => {
    const originalOS = Platform.OS;
    (Platform as { OS: string }).OS = "ios";
    const proto = fsStub.File.prototype as { exists?: boolean; size?: number };
    proto.exists = true;
    proto.size = 88244;

    try {
      await prepareScoreAudio([95, 96], undefined, 2, "flute");
      await prepareDrumAudio(["tom_low"]);
      expect(fsStub._mockState.writeCount).toBe(0);
    } finally {
      delete proto.exists;
      delete proto.size;
      (Platform as { OS: string }).OS = originalOS;
    }
  });
});

describe("Item 9: score library summary index and batched fallback", () => {
  it("loadScoreList serves saved scores from the summary cache without reading full score docs", async () => {
    const doc1 = createScoreDocument({ title: "Etude 1", parts: [{ instrumentId: "piano" }], bpm: 100 });
    const doc2 = createScoreDocument({ title: "Etude 2", parts: [{ instrumentId: "violin" }], bpm: 120 });
    await saveScore(doc1);
    await saveScore(doc2);

    const getItemSpy = jest.spyOn(AsyncStorage, "getItem");
    const multiGetSpy = jest.spyOn(AsyncStorage, "multiGet");
    try {
      const list = await loadScoreList();
      expect(list.map((s) => s.title)).toEqual(["Etude 2", "Etude 1"]);
      expect(getItemSpy).not.toHaveBeenCalled();
      expect(multiGetSpy).toHaveBeenCalledTimes(1);

      await deleteScore(doc2.id);
      multiGetSpy.mockClear();
      const afterDelete = await loadScoreList();
      expect(afterDelete.map((s) => s.title)).toEqual(["Etude 1"]);
      expect(multiGetSpy).toHaveBeenCalledTimes(1);
    } finally {
      getItemSpy.mockRestore();
      multiGetSpy.mockRestore();
    }
  });

  it("lazily migrates a legacy ID-only index using one batched multiGet", async () => {
    const doc1 = createScoreDocument({ title: "Legacy A", parts: [{ instrumentId: "piano" }], bpm: 90 });
    const doc2 = createScoreDocument({ title: "Legacy B", parts: [{ instrumentId: "piano" }], bpm: 110 });
    await AsyncStorage.setItem("metronome_scores_v1", JSON.stringify([doc1.id, doc2.id]));
    await AsyncStorage.setItem(`metronome_score_${doc1.id}`, JSON.stringify(doc1));
    await AsyncStorage.setItem(`metronome_score_${doc2.id}`, JSON.stringify(doc2));

    const getItemSpy = jest.spyOn(AsyncStorage, "getItem");
    const multiGetSpy = jest.spyOn(AsyncStorage, "multiGet");
    try {
      const first = await loadScoreList();
      expect(first.map((s) => s.title)).toEqual(["Legacy A", "Legacy B"]);
      expect(getItemSpy).not.toHaveBeenCalled();
      // 1 multiGet for index+summary, 1 multiGet for missing score docs
      expect(multiGetSpy).toHaveBeenCalledTimes(2);

      // Second open uses the migrated summary cache in 1 single multiGet!
      multiGetSpy.mockClear();
      const second = await loadScoreList();
      expect(second.map((s) => s.title)).toEqual(["Legacy A", "Legacy B"]);
      expect(multiGetSpy).toHaveBeenCalledTimes(1);
    } finally {
      getItemSpy.mockRestore();
      multiGetSpy.mockRestore();
    }
  });
});
