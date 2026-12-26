import { fingerFrames, placeCard, spotRect } from "@/components/tutorial/lesson-layout";
import { barLesson } from "@/lib/tutorial/bar-lesson";
import { beatLesson } from "@/lib/tutorial/beat-lesson";
import { LessonKit, type Lesson, type LessonView, type MetronomeApp } from "@/lib/tutorial/lesson";
import { noteLesson } from "@/lib/tutorial/note-lesson";

const text = (ko: string) => [ko, ko] as const;

describe("lesson content", () => {
  it.each([[beatLesson, 16], [barLesson, 12], [noteLesson, 7]])("%# has its steps, in chapter order, in both languages", (lesson, count) => {
    expect(lesson.steps).toHaveLength(count);
    expect(new Set(lesson.steps.map((step) => step.id)).size).toBe(count);
    const chapters = lesson.steps.map((step) => step.chapter);
    expect(chapters).toEqual([...chapters].sort((a, b) => a - b));
    expect(new Set(chapters).size).toBe(lesson.chapters.length);
    for (const [ko, en] of [lesson.title, lesson.intro, lesson.outro, ...lesson.steps.map((step) => step.name),
      ...lesson.chapters.flatMap((chapter) => [chapter.name, chapter.body])]) {
      expect(ko).toBeTruthy();
      expect(en).toBeTruthy();
    }
  });
});

describe("LessonKit", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const setup = () => {
    const app = { bpm: 120 };
    const lesson: Lesson = {
      mode: "beat", title: text("t"), intro: text("i"), outro: text("o"),
      chapters: [{ name: text("장"), body: text("설명"), spot: { id: "bpm" } }],
      begin: async () => () => {},
      steps: ["one", "two"].map((id, index) => ({
        id, chapter: 0, name: text(id),
        run: (kit) => kit.ask({
          title: text(id), spot: { id: "bpm" }, gesture: { kind: "tap" },
          until: (state) => state.app.bpm > 120 + index, auto: () => { app.bpm += 1; },
        }),
      })),
    };
    const views: LessonView[] = [];
    const done: string[] = [];
    const kit = new LessonKit(() => app as unknown as MetronomeApp, lesson, (view) => { if (view) views.push(view); }, () => {});
    return { app, kit, views, done, run: (from = 0) => kit.run(from, (id) => done.push(id)) };
  };
  const settle = () => jest.advanceTimersByTimeAsync(400);

  it("waits for the real state to change, whoever changed it", async () => {
    const { app, kit, views, done, run } = setup();
    void run();
    expect(views[0]).toMatchObject({ kind: "step", title: ["장", "장"] });
    kit.pressNext();
    await settle();
    expect(views[views.length - 1]).toMatchObject({ title: ["one", "one"], touch: { id: "bpm" } });
    await jest.advanceTimersByTimeAsync(5000);
    expect(done).toEqual([]);
    app.bpm = 121;
    await settle();
    expect(done).toEqual(["one"]);
    kit.help();
    await settle();
    expect(done).toEqual(["one", "two"]);
  });

  it("stops where it is when cancelled, and can start from a later step", async () => {
    const first = setup();
    void first.run();
    first.kit.pressNext();
    await settle();
    first.kit.cancel();
    first.app.bpm = 200;
    await settle();
    expect(first.done).toEqual([]);

    const second = setup();
    void second.run(1);
    second.kit.pressNext();
    second.app.bpm = 200;
    await settle();
    expect(second.done).toEqual(["two"]);
  });
});

describe("lesson layout", () => {
  const screen = { width: 390, height: 844 };
  const safe = { top: 8, bottom: 8, left: 12, right: 12 };
  const card = { width: 366, height: 120 };

  it("puts the card below, above or beside the lit area without covering it", () => {
    expect(placeCard({ x: 0, y: 100, width: 390, height: 300 }, card, screen, safe).top).toBe(412);
    expect(placeCard({ x: 0, y: 640, width: 390, height: 140 }, card, screen, safe).top).toBe(508);
    const wide = placeCard({ x: 20, y: 20, width: 300, height: 340 }, card, { width: 844, height: 390 }, safe);
    expect(wide.left).toBe(332);
  });

  it("keeps the start of a drag clear when the lit area fills the screen", () => {
    const hole = { x: 0, y: 60, width: 390, height: 760 };
    expect(placeCard(hole, card, screen, safe, { x: 0, y: 720, width: 390, height: 50 }).top).toBe(8);
    expect(placeCard(hole, card, screen, safe, { x: 0, y: 80, width: 390, height: 50 }).top).toBe(716);
  });

  it("clips a spot to the screen and drops one that is outside", () => {
    expect(spotRect({ x: -10, y: 100, width: 40, height: 40 }, { id: "a", pad: 6 }, screen)).toEqual({ x: 0, y: 94, width: 36, height: 52 });
    expect(spotRect({ x: 400, y: 100, width: 40, height: 40 }, { id: "a" }, screen)).toBeNull();
  });

  it("lifts the pattern before moving it to a target at its side", () => {
    const { frames } = fingerFrames("drag", { x: 500, y: 150, width: 100, height: 50 }, { x: 100, y: 150, width: 50, height: 50 });
    expect(Math.min(...frames.map((frame) => frame.y))).toBe(115);
    expect(frames[frames.length - 1]).toEqual({ x: 125, y: 175, press: 0 });
  });
});
