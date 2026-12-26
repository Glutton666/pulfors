import { prepareVoiceCountPCMs, warmVoiceCount } from "@/lib/voice-count-assets";
import { noteTtsNative } from "@/lib/note-tts-runtime";
import { resetPCMCacheForTests, setPCM } from "@/lib/pcm-cache";

// The real cache is used here on purpose: its limit is part of the behaviour.
jest.mock("@/lib/pcm-loader", () => ({
  ...jest.requireActual("@/lib/pcm-loader"),
  loadPCM: jest.fn(async () => new Float32Array([0.1, -0.1])),
}));
jest.mock("@/lib/audio-renderer", () => ({}));
jest.mock("@/lib/note-tts-runtime", () => ({
  noteTtsNative: {
    getVoices: jest.fn(async () => []),
    getOfflineKoreanCountVoices: jest.fn(async () => [
      { id: "ko-voice", name: "Korean", language: "ko-KR", gender: "female" },
    ]),
    generate: jest.fn(async (word: string) => ({ uri: `file:///tts-samples/${word}.wav`, duration: 0.25 })),
    claim: jest.fn(async () => {}),
    cancel: jest.fn(async () => {}),
    discard: jest.fn(async () => {}),
    listFiles: jest.fn(async () => []),
  },
}));
jest.mock("@/lib/note-tts-file", () => ({
  prepareNoteTtsFile: async (result: { uri: string }) => ({ ...result, duration: 0.25 }),
}));

const generate = noteTtsNative!.generate as jest.Mock;
const bar = (beats: number) => Array.from({ length: beats }, (_, beat) =>
  ({ time: 0, beat, subBeat: 0, type: "normal" as const }));

beforeEach(() => {
  resetPCMCacheForTests();
  generate.mockClear();
});

test("after the warm-up the first start synthesizes nothing, even for a ten-beat count", async () => {
  // The metronome's own click sounds share the same bounded cache.
  for (let i = 0; i < 4; i++) setPCM(`click-${i}`, new Float32Array([0.1]));
  await warmVoiceCount("ko", "female", 10, new AbortController().signal);
  expect(generate).toHaveBeenCalledTimes(10);
  const clips = await prepareVoiceCountPCMs(bar(10), "ko", undefined, "female");
  expect(clips.size).toBe(10);
  expect(generate).toHaveBeenCalledTimes(10);
});

test("a start during the warm-up joins it instead of synthesizing twice", async () => {
  const warming = warmVoiceCount("ko", "female", 4, new AbortController().signal);
  await prepareVoiceCountPCMs(bar(4), "ko", undefined, "female");
  await warming;
  expect(generate).toHaveBeenCalledTimes(4);
});

test("a failed warm-up stays quiet and leaves the start free to try again", async () => {
  generate.mockRejectedValueOnce(new Error("engine not ready"));
  await expect(warmVoiceCount("ko", "female", 1, new AbortController().signal)).resolves.toBeUndefined();
  expect((await prepareVoiceCountPCMs(bar(1), "ko", undefined, "female")).size).toBe(1);
});

test("nothing is prepared while the count is off", async () => {
  await warmVoiceCount("off", "female", 4, new AbortController().signal);
  expect(generate).not.toHaveBeenCalled();
});
