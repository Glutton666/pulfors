let mockAppChange: (state: string) => void = () => {};
const mockAppState = { currentState: "active", addEventListener: (_: string, fn: any) => { mockAppChange = fn; return { remove() {} }; } };
jest.mock("react-native", () => ({ Platform: { OS: "android" }, AppState: mockAppState }));

const mockMade = jest.fn();
let mockSlow: Promise<void> | null = null;
jest.mock("react-native-audio-api", () => ({
  AudioContext: class {
    state = "suspended";
    destination = {};
    constructor() { mockMade(); }
    get currentTime() { return this.state === "running" ? performance.now() / 1000 : 0; }
    async resume() { this.state = "running"; }
    async suspend() { await mockSlow; this.state = "suspended"; }
    createBuffer() { return { copyToChannel() {} }; }
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
    createBufferSource() { return { connect() {}, start() {} }; }
  },
}), { virtual: true });

let audio: typeof import("@/lib/sync/sync-audio");
beforeEach(() => {
  jest.useFakeTimers();
  jest.resetModules();
  mockMade.mockClear();
  mockSlow = null;
  mockAppState.currentState = "active";
  audio = require("@/lib/sync/sync-audio");
});
afterEach(() => { jest.useRealTimers(); });
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);

test("the output rests after 30 unused seconds and the same one comes back", async () => {
  const ctx = await audio.getSyncContext();
  await pass(29000);
  expect(ctx.state).toBe("running");
  await pass(2000);
  expect(ctx.state).toBe("suspended");
  expect(await audio.getSyncContext()).toBe(ctx);
  expect(ctx.state).toBe("running");
  expect(mockMade).toHaveBeenCalledTimes(1);
});

test("a sound keeps it running however long it lasts, and letting go twice counts once", async () => {
  const ctx = await audio.getSyncContext();
  const first = audio.holdSyncOutput();
  const second = audio.holdSyncOutput();
  await pass(600000);
  first(); first();
  await pass(60000);
  expect(ctx.state).toBe("running");
  second();
  await pass(31000);
  expect(ctx.state).toBe("suspended");
});

test("tones hold it until they are stopped", async () => {
  const starting = audio.startTones((ms) => ms);
  await pass(1000);
  const stop = await starting;
  const ctx = await audio.getSyncContext();
  await pass(60000);
  expect(ctx.state).toBe("running");
  stop();
  await pass(31000);
  expect(ctx.state).toBe("suspended");
});

test("leaving the app rests an unused output at once, but never one in use", async () => {
  const ctx = await audio.getSyncContext();
  const letGo = audio.holdSyncOutput();
  mockAppState.currentState = "background";
  mockAppChange("background");
  await pass(0);
  expect(ctx.state).toBe("running");
  letGo();
  await pass(0);
  expect(ctx.state).toBe("suspended");
});

test("a use that arrives while the output is being paused still gets it running", async () => {
  const ctx = await audio.getSyncContext();
  let finish = () => {};
  mockSlow = new Promise((resolve) => { finish = resolve; });
  await pass(30000);
  const letGo = audio.holdSyncOutput();
  const again = audio.getSyncContext();
  finish();
  expect((await again).state).toBe("running");
  await pass(60000);
  expect(ctx.state).toBe("running");
  letGo();
});
