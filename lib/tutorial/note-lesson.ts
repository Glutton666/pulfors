import { createPracticeEntry, type PracticeEntry } from "@/lib/storage";
import { noteLessonContent } from "./bridge";
import type { Lesson, LessonKit, LessonState, LessonStep, Spot } from "./lesson";
import { SAMPLE_SCORE_IMAGE } from "./sample-score";

const SOURCES: Spot = { id: ["note-load", "note-sources"], pad: 6 };
const QUEUE: Spot = { id: "note-queue", pad: 4 };
const PLAY: Spot = { id: "note-play-button", pad: 6, round: true };
const STAGE: Spot = { id: "note-stage", pad: 0 };

const lessonEntries = () => noteLessonContent.sources;
const isShuffle = (entry: PracticeEntry | undefined) => entry?.label === lessonEntries()[0]?.label;
const playing = ({ app }: LessonState) => app.noteIsPlaying;
const loaded = ({ app }: LessonState) => app.noteBarEntries.length >= 2;
const stop = (kit: LessonKit) => { if (kit.app.noteIsPlaying) kit.app.handleNoteTogglePlay(); };

function makeEntries(ko: boolean): PracticeEntry[] {
  const shared = { barLoopMode: "loop" as const, subdivisionPattern: ["accent" as const] };
  return [
    createPracticeEntry(ko ? "내 셔플" : "My shuffle", {
      ...shared, mode: "beat", bpm: 80, beatsPerMeasure: 4,
      beatTypes: ["strong", "accent", "strong", "accent"],
      beatSubdivisions: {
        "0": ["strong", "mute", "normal"], "1": ["accent", "mute", "normal"],
        "2": ["strong", "normal", "normal"], "3": ["accent", "mute", "normal"],
      },
      barRepeats: {},
    }),
    createPracticeEntry(ko ? "내 바" : "My bars", {
      ...shared, mode: "bar", bpm: 120, beatsPerMeasure: 2, barLoopMode: "once",
      beatTypes: ["normal", "normal"], beatSubdivisions: { "0": ["normal", "normal", "normal"] },
      barRepeats: { 0: { type: "count", value: 1, bpm: 60 }, 1: { type: "count", value: 3 } }, loopBlocks: [],
    }),
  ];
}

/** Known contents: sources loaded, and the queue holding these lesson items in order. */
async function putNote(kit: LessonKit, queue: number[]): Promise<void> {
  const entries = lessonEntries();
  stop(kit);
  kit.actions.closeNotePicker?.();
  const labels = queue.map((index) => entries[index].label).join();
  kit.app.setNotePlayMode("once");
  if (!loaded(kit.state)) kit.app.handleNoteSourceSelectionChange(entries);
  if (kit.app.noteQueue.map((entry) => entry.label).join() !== labels) {
    kit.app.handleNoteReset();
    for (const index of queue) kit.app.handleNoteAddToQueue(entries[index]);
  }
  await kit.waitFor((state) => loaded(state) && state.app.noteQueue.length === queue.length, 1500);
}

const steps: LessonStep[] = [
  {
    id: "load", chapter: 0, name: ["연습장에서 불러오기", "Load from the practice book"],
    async run(kit) {
      const [shuffle, bars] = lessonEntries();
      kit.app.handleNoteReset();
      kit.app.handleNoteSourceSelectionChange([]);
      await kit.waitFor((state) => !loaded(state) && state.app.noteQueue.length === 0, 1500);
      const finish = () => { kit.app.handleNoteSourceSelectionChange(lessonEntries()); kit.actions.closeNotePicker?.(); };
      while (!loaded(kit.state)) {
        await kit.ask({
          title: ["연습장에서 불러오기를 누르세요", "Press Load from the practice book"],
          body: ["저장해둔 리듬이 여기에 다 모여 있어요.", "Everything you saved is in here."],
          spot: { id: "note-load", pad: 4 }, gesture: { kind: "tap" },
          until: (state) => state.ui.note.pickerOpen || loaded(state), auto: () => kit.actions.openNotePicker?.(),
        });
        await kit.wait(320);
        const closed = (state: LessonState) => !state.ui.note.pickerOpen;
        await kit.ask({
          title: ["‘내 셔플’을 골라보세요", "Pick “My shuffle”"],
          body: ["레슨용으로 준비한 리듬이에요. 비트 모드에서 재생을 꾹 눌러 저장하면 여기에 나와요.", "It is here for the lesson. Rhythms you save by holding play in beat mode show up here."],
          spot: { id: "note-pick-0", pad: 3 }, gesture: { kind: "tap" },
          until: (state) => state.ui.note.picked.includes(shuffle.id) || closed(state), auto: finish,
        });
        await kit.ask({
          title: ["‘내 바’도 고르세요", "Pick “My bars” too"],
          body: ["바 모드에서 책갈피로 저장하면 이렇게 나와요.", "Bars saved with the bookmark look like this."],
          spot: { id: "note-pick-1", pad: 3 }, gesture: { kind: "tap" },
          until: (state) => state.ui.note.picked.includes(bars.id) || closed(state), auto: finish,
        });
        await kit.ask({
          title: ["이제 불러오세요", "Now load them"],
          body: ["필요한 만큼 한꺼번에 고를 수 있어요.", "You can pick as many as you need."],
          spot: { id: "note-pick-confirm", pad: 4 }, gesture: { kind: "tap" }, until: closed, auto: finish,
        });
        await kit.waitFor(loaded, 500);
      }
      await kit.tell({
        title: ["재료 두 개가 준비됐어요", "Two items are ready"],
        body: ["아직 재생 순서에 들어간 건 아니에요.", "They are not in the play order yet."], spot: SOURCES, ms: 2300,
      });
    },
  },
  {
    id: "queue", chapter: 0, name: ["큐에 담기", "Add to the queue"],
    async run(kit) {
      await putNote(kit, []);
      await kit.ask({
        title: ["‘내 바’를 눌러 담아보세요", "Tap “My bars” to add it"],
        body: ["누를 때마다 아래 재생 큐에 하나씩 들어가요.", "Each tap adds one to the play queue."],
        spot: { id: "note-source-1", pad: 3 }, gesture: { kind: "tap" },
        until: ({ app }) => app.noteQueue.length > 0, auto: () => kit.app.handleNoteAddToQueue(lessonEntries()[1]),
      });
      await kit.ask({
        title: ["큐에 들어갔어요", "It is in the queue"],
        body: ["이번엔 ‘내 셔플’도 담아보세요.", "Now add “My shuffle”."],
        spot: { id: "note-source-0", pad: 3 }, gesture: { kind: "tap" },
        until: ({ app }) => app.noteQueue.some(isShuffle), auto: () => kit.app.handleNoteAddToQueue(lessonEntries()[0]),
      });
      await kit.tell({
        title: ["두 개가 줄을 섰어요", "Two in line"],
        body: ["같은 걸 여러 번 담아도 돼요.", "You can add the same item more than once."], spot: QUEUE, ms: 2100,
      });
    },
  },
  {
    id: "order", chapter: 1, name: ["순서 바꾸기", "Change the order"],
    async run(kit) {
      await putNote(kit, [1, 0]);
      await kit.ask({
        title: ["‘내 셔플’의 위쪽 화살표를 눌러보세요", "Press the up arrow on “My shuffle”"],
        body: ["셔플로 몸을 풀고 바로 넘어가는 순서로 바꿔요.", "Warm up with the shuffle, then move to the bars."],
        spot: { id: "note-up-1", pad: 9 }, gesture: { kind: "tap" },
        until: ({ app }) => isShuffle(app.noteQueue[0]), auto: () => kit.app.handleNoteReorderQueue(1, 0),
      });
      await kit.tell({
        title: ["‘내 셔플’이 먼저예요", "“My shuffle” goes first"],
        body: ["비트는 ‘다음’을 누를 때까지 반복하고, 바는 다 치면 알아서 넘어가요.", "Beats repeat until you press Next. Bars move on by themselves."],
        spot: QUEUE, next: ["다음", "Next"],
      });
    },
  },
  {
    id: "play", chapter: 1, name: ["이어서 틀고 넘기기", "Play and move on"],
    async run(kit) {
      await putNote(kit, [0, 1]);
      await kit.ask({
        title: ["재생을 눌러보세요", "Press play"], body: ["첫 번째 항목부터 틀어요.", "It starts with the first item."],
        spot: PLAY, gesture: { kind: "tap" }, until: playing, auto: () => kit.app.handleNoteTogglePlay(),
      });
      await kit.tell({
        title: ["셔플이 반복되고 있어요", "The shuffle is repeating"],
        body: ["비트는 저절로 넘어가지 않아요.", "Beats do not move on by themselves."],
        spot: STAGE, ms: 5000, until: (state) => !playing(state),
      });
      await kit.ask({
        title: ["충분히 했으면 ‘다음’을 누르세요", "When you are ready, press Next"],
        body: ({ app }) => app.noteNextPending
          ? ["이 마디까지만 치고 넘어갈게요.", "It moves on after this measure."]
          : app.noteNextSwapped
            ? ["누르면 바로 넘어가고, 꾹 누르면 치던 마디를 마저 치고 넘어가요.", "A press moves on at once. Hold to finish the measure first."]
            : ["치던 마디를 마저 치고 넘어가요. 꾹 누르면 바로 넘어가요.", "It finishes the measure first. Hold to move on at once."],
        spot: { id: "note-next", pad: 5 }, gesture: { kind: "tap" },
        until: ({ app }) => app.noteCurrentIndex !== 0 || !app.noteIsPlaying, auto: () => kit.app.noteNextButtonProps.onPress(),
      });
      await kit.tell({
        title: ["‘내 바’로 넘어왔어요", "Now “My bars”"],
        body: ["바는 끝까지 치면 끝이에요.", "Bars end when they are done."],
        spot: STAGE, until: (state) => !playing(state), ms: 12_000,
      });
      stop(kit);
      await kit.tell({
        title: ["순서대로 다 틀었어요!", "The whole queue played!"],
        body: ["몸풀기부터 곡 연습까지 한 번에 이어갈 수 있어요.", "Go from warm-up to the song in one go."], spot: QUEUE, next: ["다음", "Next"],
      });
    },
  },
  {
    id: "loop", chapter: 1, name: ["계속 반복과 랜덤", "Loop and random"],
    async run(kit) {
      await putNote(kit, [0, 1]);
      await kit.ask({
        title: ["재생을 꾹 눌러보세요", "Press and hold play"],
        body: ["큐를 끝까지 치면 처음부터 다시 틀어요.", "The queue starts over when it ends."],
        spot: PLAY, gesture: { kind: "hold" },
        until: ({ app }) => app.notePlayMode === "loop", auto: () => kit.app.setNotePlayMode("loop"),
      });
      await kit.tell({
        title: ["계속 반복이 켜졌어요", "Looping is on"],
        body: ["흔들면 랜덤이에요. 바 모드에서 배운 것과 같아요.", "Shake it for random, just like in bar mode."], spot: PLAY, ms: 2800,
      });
    },
  },
  {
    id: "score", chapter: 2, name: ["악보 띄우기", "Show a score"],
    async run(kit) {
      await putNote(kit, [0, 1]);
      if (kit.app.noteQueue[0]?.imageUri) kit.app.handleNoteQueueItemImageChange(0, undefined);
      const attached = ({ app }: LessonState) => Boolean(app.noteQueue[0]?.imageUri);
      const attach = () => kit.app.handleNoteQueueItemImageChange(0, SAMPLE_SCORE_IMAGE);
      await kit.waitFor((state) => !attached(state), 1000);
      while (!attached(kit.state)) {
        await kit.ask({
          title: ["그림 칸을 눌러보세요", "Tap the picture box"],
          body: ["이 항목을 틀 때 볼 악보를 붙여요.", "Attach the score to see while this item plays."],
          spot: { id: "note-thumb-0", pad: 6 }, gesture: { kind: "tap" },
          until: (state) => state.ui.note.chooserOpen || attached(state), auto: attach,
        });
        await kit.ask({
          title: ["사진을 골라보세요", "Choose photo"],
          body: ["레슨에서는 준비한 악보가 붙어요. 앱에서 쓴 오선노트를 붙일 수도 있어요.", "The lesson uses a sample score. You can also attach your own staff notes."],
          spot: { id: "note-photo", pad: 3 }, gesture: { kind: "tap" },
          until: (state) => !state.ui.note.chooserOpen, auto: attach,
        });
        await kit.waitFor(attached, 500);
      }
      await kit.tell({
        title: ["악보가 붙었어요", "Score attached"],
        body: ["재생하는 동안 화면에 크게 보여요.", "It fills the screen while playing."], spot: { id: "note-item-0", pad: 4 }, ms: 2300,
      });
    },
  },
  {
    id: "save", chapter: 2, name: ["순서 통째로 저장", "Save the whole order"],
    async run(kit) {
      await putNote(kit, [0, 1]);
      const before = kit.ui.noteSaves;
      await kit.ask({
        title: ["저장을 눌러보세요", "Press save"],
        body: ["고른 항목과 순서, 악보까지 연습장에 들어가요.", "Items, order and scores all go to your practice book."],
        spot: { id: "note-save", pad: 5 }, gesture: { kind: "tap" },
        until: ({ ui }) => ui.noteSaves > before,
        auto: () => { void kit.app.handleNoteSave().then((ok) => { if (ok) kit.ui.noteSaves += 1; }); },
      });
      await kit.tell({
        title: ["오늘의 연습 순서가 저장됐어요!", "Today's practice order is saved!"],
        body: ["나머지는 필요할 때 써보세요.", "Try the rest when you need it."],
        info: [
          [["시계", "Clock"], ["정한 시각에 여러 대가 함께 시작", "Starts several devices at a set time"]],
          [["클립", "Clip"], ["영상이나 음원 붙이기", "Attach video or audio"]],
          [["ON AIR", "ON AIR"], ["연습 모습 촬영 (Premium)", "Film your practice (Premium)"]],
        ],
        spot: { id: "note-toolbar", pad: 2 }, next: ["레슨 마치기", "Finish"],
      });
    },
  },
];

export const noteLesson: Lesson = {
  mode: "note",
  title: ["노트 모드 레슨", "Note mode lesson"],
  intro: ["저장한 비트와 바를 이어서 연습하는 방법을 배워요. 지금 담아둔 순서는 끝나면 그대로 돌아와요.",
    "Learn to practice your saved beats and bars in a row. Your current queue comes back when you finish."],
  outro: ["연습 순서를 만들고, 틀고, 저장할 수 있게 됐어요.", "You can now build, play and save a practice order."],
  chapters: [
    { name: ["연습 재료 모으기", "Gather your items"], body: ["비트와 바에서 저장한 것을 모아 연습 순서를 만드는 화면이에요.", "Build a practice order from the beats and bars you saved."], spot: { id: "note-load", pad: 6 } },
    { name: ["순서와 재생", "Order and play"], body: ["큐에 담긴 순서대로 이어서 틀어요.", "The queue plays from top to bottom."], spot: QUEUE },
    { name: ["악보와 저장", "Scores and saving"], body: ["연습 순서에 악보를 붙이고, 통째로 저장할 수 있어요.", "Attach scores and save the whole order."], spot: QUEUE },
  ],
  steps,
  async begin(kit) {
    const { noteQueue, noteBarEntries, notePlayMode, barConfigRef, barBpm } = kit.app;
    // Playing a queue item also loads it into the bar editor's config.
    const bars: typeof barConfigRef.current = JSON.parse(JSON.stringify(barConfigRef.current));
    Object.assign(noteLessonContent, { active: true, sources: makeEntries(kit.app.language === "ko"), photo: SAMPLE_SCORE_IMAGE });
    return () => {
      const { app } = kit;
      Object.assign(noteLessonContent, { active: false, sources: [], photo: null });
      kit.actions.closeNotePicker?.();
      if (app.noteMode) app.handleNoteReset();
      app.barConfigRef.current = bars;
      app.barBpmRef.current = barBpm;
      if (!app.noteMode) return;
      app.handleNoteSourceSelectionChange(noteBarEntries);
      noteQueue.forEach((entry) => app.handleNoteAddToQueue(entry));
      app.setNotePlayMode(notePlayMode);
    };
  },
};
