import { test } from "node:test";
import assert from "node:assert/strict";

import { startEasterEggPlayback } from "../lib/easter-egg-playback";
import { createAudioRenderLifecycle } from "../lib/audio-render-lifecycle";
import { computeKeyboardLift } from "../lib/keyboard-lift";

function setup({ accepted = true, wanted = (): boolean => true } = {}) {
  const calls: string[] = [];
  let active: any = null;
  const loop = {
    release: () => { calls.push("release"); },
    playAndConfirm: () => { calls.push("play"); return Promise.resolve(accepted); },
  };
  const outputOwner = {
    active: () => active,
    publish: (next: any) => {
      if (active && active !== next) active.release();
      active = next;
      return true;
    },
  };
  const engine = {
    setPreRenderedAudio: (on: boolean) => { calls.push(`rendered:${on}`); },
    start: () => { calls.push("start"); },
  };
  const lifecycle = createAudioRenderLifecycle();
  const voices: unknown[] = [];
  const options: unknown[] = [];
  const run = (
    prepare: () => Promise<any> = async () => lifecycle.start().complete<any>(loop, (value) => value.release()),
    perTick = false,
  ) => startEasterEggPlayback({
    engine, outputOwner: outputOwner as any, perTick, isWanted: wanted,
    captureAudioToneSnapshot: () => ({ voiceCountLanguage: "ko" }) as any,
    setActiveAudioToneSnapshot: () => {},
    prepareRenderedPlayer: (_plan, tone, given) => { voices.push(tone.voiceCountLanguage); options.push(given); return prepare(); },
  });
  return { calls, run, voices, options };
}

test("퀴즈 소리는 렌더링한 루프로 박과 함께 시작한다", async () => {
  const { calls, run, voices, options } = setup();
  assert.equal(await run(), true);
  assert.deepEqual(calls, ["rendered:true", "play", "start"]);
  assert.deepEqual(voices, ["off"]);
  // 첫 박에 녹음한 소리나 마디별 소리 끄기가 퀴즈에 섞이지 않는다.
  assert.deepEqual(options, [{ clicksOnly: true }]);
});

test("웹과 폴리곤에서는 루프를 만들지 않고 바로 시작한다", async () => {
  const { calls, run, voices } = setup();
  assert.equal(await run(undefined, true), true);
  assert.deepEqual(calls, ["start"]);
  assert.deepEqual(voices, []);
});

test("루프를 만들지 못하면 한 박씩 내는 소리로 시작한다", async () => {
  const { calls, run } = setup();
  assert.equal(await run(async () => ({ status: "failed", error: new Error("render") })), true);
  assert.deepEqual(calls, ["rendered:false", "start"]);
});

test("재생이 거부되면 루프를 치우고 한 박씩 내는 소리로 이어 간다", async () => {
  const { calls, run } = setup({ accepted: false });
  assert.equal(await run(), true);
  assert.deepEqual(calls, ["rendered:true", "play", "start", "release", "rendered:false"]);
});

test("소리를 준비하는 동안 멈추면 시작하지 않는다", async () => {
  const cancelled = setup();
  assert.equal(await cancelled.run(async () => ({ status: "cancelled" })), false);
  assert.deepEqual(cancelled.calls, []);

  const stopped = setup({ wanted: () => false });
  assert.equal(await stopped.run(), false);
  assert.deepEqual(stopped.calls, ["release"]);
});

test("자판이 가리는 만큼만 올리고, 자리가 모자라면 입력칸이 있는 위쪽을 지킨다", () => {
  const base = { height: 160, keyboardTop: 500, minTop: 30, gap: 8 };
  assert.equal(computeKeyboardLift({ ...base, top: 200 }), 0);
  assert.equal(computeKeyboardLift({ ...base, top: 450 }), 118);
  assert.equal(computeKeyboardLift({ ...base, top: 90, keyboardTop: 150 }), 60);
  assert.equal(computeKeyboardLift({ ...base, top: 10, keyboardTop: 100 }), 0);
});
