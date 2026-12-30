import { createPreciseTimers } from "@/lib/precise-timers";

/**
 * A native device: an expired timer reaches JS only on the next screen frame, and time
 * passes while JS is busy (each clock read costs a little).
 */
function device(frameMs: number) {
  let time = 0;
  let nextId = 1;
  const timers = new Map<number, { due: number; run: () => void }>();
  const set = jest.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, delay = 0) => {
    timers.set(nextId, { due: time + delay, run });
    return nextId++;
  }) as never);
  const clear = jest.spyOn(globalThis, "clearTimeout").mockImplementation(((id: number) => { timers.delete(id); }) as never);
  const now = () => { time += 0.01; return time; };
  const run = (until: number) => {
    let frame = 0;
    while (time < until) {
      frame = Math.max(frame + frameMs, time);
      time = frame;
      for (const [id, timer] of [...timers]) {
        if (timer.due >= frame || !timers.delete(id)) continue;
        timer.run();
      }
    }
  };
  return { now, run, plain: (due: number, cb: () => void) => { setTimeout(cb, due - time); }, restore: () => { set.mockRestore(); clear.mockRestore(); } };
}

describe.each([1000 / 60, 1000 / 120])("on a phone drawing a frame every %d ms", (frameMs) => {
  let phone: ReturnType<typeof device>;
  beforeEach(() => { phone = device(frameMs); });
  afterEach(() => phone.restore());

  const dues = [103, 105, 131, 400, 405, 412.5, 777];

  it("runs each event at its own millisecond, however close they are", () => {
    const timers = createPreciseTimers(17, phone.now);
    const errors: number[] = [];
    for (const due of [...dues].reverse()) timers.add(due, () => errors.push(phone.now() - due));
    phone.run(1000);
    expect(errors).toHaveLength(dues.length);
    for (const error of errors) { expect(error).toBeGreaterThanOrEqual(0); expect(error).toBeLessThan(0.2); }
  });

  it("plain timers there cannot do that", () => {
    const errors: number[] = [];
    for (const due of dues) phone.plain(due, () => errors.push(phone.now() - due));
    phone.run(1000);
    expect(Math.max(...errors)).toBeGreaterThan(5);
  });

  it("keeps the time of an event added while another one runs", () => {
    const timers = createPreciseTimers(17, phone.now);
    let error = NaN;
    timers.add(200, () => { timers.add(205, () => { error = phone.now() - 205; }); });
    phone.run(400);
    expect(Math.abs(error)).toBeLessThan(0.2);
  });

  it("lets go between dense events, so touches still get through", () => {
    const timers = createPreciseTimers(17, phone.now);
    let ran = 0;
    for (let i = 0; i < 100; i++) timers.add(50 + i * 5, () => { ran++; });
    let ranAtTouch = 0;
    phone.plain(60, () => { ranAtTouch = ran; });
    phone.run(1000);
    expect(ranAtTouch).toBeGreaterThan(0);
    expect(ranAtTouch).toBeLessThan(40);
    expect(ran).toBe(100);
  });

  it("does not run a cancelled event", () => {
    const timers = createPreciseTimers(17, phone.now);
    const run = jest.fn();
    timers.add(100, run)();
    phone.run(300);
    expect(run).not.toHaveBeenCalled();
  });
});
