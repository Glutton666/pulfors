import type { BeatType } from "@/lib/metronome-engine";
import { createInitialBarConfig } from "@/lib/index.helpers";
import type { Lesson, LessonKit, LessonState, LessonStep, MetronomeApp, Spot } from "./lesson";

type BarConfig = MetronomeApp["barConfigRef"]["current"];
interface Row { cells: BeatType[]; times?: number; bpm?: number }

const ONE: Row = { cells: ["normal"] };
const THREE: Row = { cells: ["normal", "normal", "normal"] };
const SLOW_THREE: Row = { ...THREE, bpm: 60 };
const ONE_TIMES_3: Row = { ...ONE, times: 3 };

const LIST: Spot = { id: "bar-list", pad: 2 };
const EDITOR: Spot = { id: "bar-editor", pad: 2 };
const PATTERN: Spot = { id: "pattern", pad: 6 };
const ADD_AREA: Spot = { id: ["bar-list", "pattern"], pad: 4 };
const PLAY: Spot = { id: "bar-play-button", pad: 6, round: true };
const row = (index: number): Spot => ({ id: `bar-row-${index}`, pad: 2 });

function toConfig(rows: Row[], { block = false, loop = false } = {}): BarConfig {
  const config = createInitialBarConfig(0);
  return {
    ...config,
    beatsPerMeasure: rows.length,
    beatTypes: rows.map(({ cells }) => cells[0]),
    beatSubdivisions: Object.fromEntries(rows.flatMap(({ cells }, index) => (cells.length > 1 ? [[String(index), [...cells]]] : []))),
    subdivisionPattern: ["normal"],
    barRepeats: Object.fromEntries(rows.flatMap(({ times = 1, bpm }, index) =>
      times > 1 || bpm ? [[index, { type: "count" as const, value: times, ...(bpm ? { bpm } : {}) }]] : [])),
    loopBlocks: block ? [{ startBeat: 0, endBeat: rows.length - 1, type: "count", value: 2 }] : [],
    barLoopMode: loop ? "loop" : "once",
    hasBeenConfigured: true,
  };
}

function putBars(app: MetronomeApp, config: BarConfig, bpm = 120): void {
  app.barConfigRef.current = config;
  app.barBpmRef.current = bpm;
  // Re-enters bar mode from the config above, and stops playback first.
  app.handleBarModeChange(true);
}

const cellsOf = ({ app }: LessonState, index: number) => app.beatSubdivisions[String(index)]?.length ?? 1;
const playing = ({ app }: LessonState) => app.isPlaying;
const stop = (kit: LessonKit) => { if (kit.app.isPlaying) kit.app.togglePlayPause(); };
const full = (options?: { block?: boolean; loop?: boolean }) => toConfig([SLOW_THREE, ONE_TIMES_3], options);

const steps: LessonStep[] = [
  {
    id: "add", chapter: 0, name: ["바 추가하기", "Add a bar"],
    async run(kit) {
      putBars(kit.app, toConfig([]));
      kit.actions.closeBarSymbols?.();
      await kit.ask({
        title: ["네모를 위로 끌어 올려보세요", "Drag the square up"],
        body: ["지금 네모에 있는 리듬이 바 하나로 들어가요.", "The rhythm in the squares becomes one bar."],
        spot: ADD_AREA, touch: PATTERN, gesture: { kind: "drag", from: PATTERN, to: { id: "bar-list", part: { y: [0, 0.5] } } },
        until: ({ app }) => app.beatsPerMeasure > 0, auto: () => kit.app.handleAddBar(undefined, ["normal"]),
      });
      await kit.tell({
        title: ["첫 바가 생겼어요", "Your first bar"],
        body: ["네모가 하나라서 소리도 한 번이에요.", "One square, one sound."], spot: LIST, ms: 2000,
      });
    },
  },
  {
    id: "split-add", chapter: 0, name: ["쪼개서 하나 더", "Split, then add"],
    async run(kit) {
      putBars(kit.app, toConfig([ONE]));
      const grow = () => kit.app.handlePatternChange([...kit.app.subdivisionPattern, "normal"]);
      await kit.ask({
        title: ["네모를 오른쪽으로 두 번 밀어보세요", "Swipe the square right, twice"],
        body: ["비트 모드와 똑같이 한 박이 잘게 나뉘어요.", "It splits the beat, just like in beat mode."],
        spot: PATTERN, gesture: { kind: "right" },
        until: ({ app }) => app.subdivisionPattern.length > 1, auto: grow,
      });
      await kit.ask({
        title: ["둘로 나뉘었어요", "Split in two"], body: ["한 번 더 밀어보세요.", "Swipe once more."],
        spot: PATTERN, gesture: { kind: "right" },
        until: ({ app }) => app.subdivisionPattern.length > 2, auto: grow,
      });
      await kit.ask({
        title: ["셋이 됐어요. 위로 끌어 올리세요", "Now three. Drag them up"],
        body: ["첫 바 아래에 셋으로 나뉜 박이 붙어요.", "It lands below the first bar."],
        spot: ADD_AREA, touch: PATTERN, gesture: { kind: "drag", from: PATTERN, to: { id: "bar-list", part: { y: [0.3, 0.8] } } },
        until: ({ app }) => app.beatsPerMeasure > 1, auto: () => kit.app.handleAddBar(undefined, [...THREE.cells]),
      });
      await kit.tell({
        title: ["두 번째 바도 들어갔어요", "The second bar is in"],
        body: ["이렇게 리듬이 다른 박을 원하는 만큼 이어 붙여요.", "Chain as many different beats as you like."], spot: LIST, ms: 2300,
      });
    },
  },
  {
    id: "copy", chapter: 0, name: ["밀어서 복사하기", "Swipe to copy"],
    async run(kit) {
      putBars(kit.app, toConfig([ONE, THREE]));
      await kit.ask({
        title: ["2번 바를 오른쪽으로 밀어보세요", "Swipe bar 2 to the right"],
        body: ["같은 바가 하나 더 생겨요.", "You get another one just like it."],
        spot: row(1), gesture: { kind: "right" },
        until: ({ app }) => app.beatsPerMeasure > 2, auto: () => kit.app.handleInsertBarAfter(1),
      });
      await kit.tell({
        title: ["바로 아래에 복사됐어요", "Copied right below"],
        body: ["같은 바를 또 만들 필요가 없어요.", "No need to build the same bar again."], spot: LIST,
      });
    },
  },
  {
    id: "delete", chapter: 0, name: ["밀어서 지우기", "Swipe to delete"],
    async run(kit) {
      putBars(kit.app, toConfig([ONE, THREE, THREE]));
      await kit.ask({
        title: ["3번 바는 왼쪽으로 밀어 지워보세요", "Swipe bar 3 left to delete it"],
        body: ["이번엔 반대 방향이에요.", "The other direction this time."],
        spot: row(2), gesture: { kind: "left" },
        until: ({ app }) => app.beatsPerMeasure < 3, auto: () => kit.app.handleDeleteBar(2),
      });
      await kit.tell({
        title: ["지웠어요", "Deleted"], body: ["오른쪽은 복사, 왼쪽은 삭제예요.", "Right copies, left deletes."], spot: LIST,
      });
    },
  },
  {
    id: "order", chapter: 0, name: ["순서 바꾸기", "Change the order"],
    async run(kit) {
      putBars(kit.app, toConfig([ONE, THREE]));
      await kit.ask({
        title: ["숫자 2를 잡고 위로 끌어보세요", "Grab the number 2 and drag it up"],
        body: ["바의 순서는 왼쪽 숫자를 잡고 바꿔요.", "The number on the left moves a bar."],
        spot: { id: ["bar-row-0", "bar-row-1"], pad: 2 }, touch: { id: "bar-number-1", pad: 6 },
        gesture: { kind: "drag", from: { id: "bar-number-1" }, to: { id: "bar-number-0" } },
        until: (state) => cellsOf(state, 0) === 3, auto: () => kit.app.handleReorderBar(1, 0),
      });
      await kit.tell({
        title: ["순서가 바뀌었어요", "New order"],
        body: ["이제 셋으로 나뉜 박이 먼저 나와요.", "The split beat now comes first."], spot: LIST,
      });
    },
  },
  {
    id: "count", chapter: 1, name: ["바 골라서 횟수 정하기", "Repeat one bar"],
    async run(kit) {
      putBars(kit.app, toConfig([THREE, ONE]));
      await kit.waitFor(({ app }) => app.barStartBeat === null, 500);
      await kit.ask({
        title: ["2번 바를 눌러보세요", "Tap bar 2"],
        body: ["누르면 아래에서 그 바를 고칠 수 있어요.", "Tap a bar to edit it below."],
        spot: row(1), gesture: { kind: "tap" },
        until: ({ app }) => app.barStartBeat === 1, auto: () => kit.app.setBarStartBeat(1),
      });
      const times = ({ app }: LessonState) => app.barRepeats[1]?.value ?? 1;
      await kit.ask({
        title: (state) => times(state) < 2
          ? ["＋를 두 번 눌러 ×3으로 만드세요", "Tap ＋ twice to make it ×3"] : ["×2가 됐어요", "Now ×2"],
        body: (state) => times(state) < 2
          ? ["이 바를 세 번 치고 다음 바로 넘어가요.", "This bar plays three times before the next one."]
          : ["한 번 더 눌러보세요.", "Tap once more."],
        spot: { id: "bar-count-plus", pad: 8 }, gesture: { kind: "tap" },
        until: (state) => times(state) >= 3,
        auto: () => kit.app.handleBarRepeatChange(1, { type: "count", value: 3 }),
      });
      await kit.tell({
        title: ["이 바만 세 번 나와요", "Only this bar repeats"],
        body: ["횟수 대신 ‘시간’으로도 정할 수 있어요. 그때 넘어가는 방식은 설정의 사운드 탭, 타이머 정지에서 골라요.",
          "You can use time instead of a count. Choose how it moves on in settings: Sound tab, Timer Stop."],
        info: [
          [["사이클 끝", "End of Cycle"], ["치던 박을 마저 치고 넘어가요 (기본)", "Finishes the beat first (default)"]],
          [["즉시", "Immediate"], ["정한 시간에 바로 넘어가요", "Moves on right on time"]],
        ],
        spot: EDITOR, next: ["다음", "Next"],
      });
    },
  },
  {
    id: "bar-bpm", chapter: 1, name: ["바마다 다른 속도", "A tempo for each bar"],
    async run(kit) {
      putBars(kit.app, toConfig([THREE, ONE_TIMES_3]));
      await kit.waitFor(({ app }) => app.barStartBeat === null, 500);
      await kit.ask({
        title: ["이번엔 1번 바를 눌러보세요", "Now tap bar 1"],
        body: ["이 바만 속도를 바꿔볼게요.", "Let's change the tempo of this bar only."],
        spot: row(0), gesture: { kind: "tap" },
        until: ({ app }) => app.barStartBeat === 0, auto: () => kit.app.setBarStartBeat(0),
      });
      const bpm = ({ app }: LessonState) => app.barRepeats[0]?.bpm ?? 120;
      await kit.ask({
        title: ["BPM을 왼쪽으로 밀어 60까지 낮춰보세요", "Slide the BPM left, down to 60"],
        body: (state) => Math.abs(bpm(state) - 60) < 5
          ? ["좋아요, 여기서 손을 떼세요!", "Good, let go here!"]
          : bpm(state) > 60
            ? [`지금은 ${bpm(state)}. 조금 더 왼쪽으로 밀어요.`, `Now ${bpm(state)}. A bit more to the left.`]
            : [`지금은 ${bpm(state)}. 조금 오른쪽으로 밀어요.`, `Now ${bpm(state)}. A bit to the right.`],
        spot: { id: "bar-bpm", pad: 8 }, gesture: { kind: "left" },
        until: (state) => Math.abs(bpm(state) - 60) < 5, settleMs: 600,
        auto: () => kit.app.handleBarRepeatChange(0, { type: "count", value: 1, bpm: 60 }),
      });
      await kit.tell({
        title: (state) => [`1번 바만 ${bpm(state)}이에요`, `Only bar 1 is at ${bpm(state)}`],
        body: ["2번 바는 그대로 120이에요. 한 곡 안에서 속도가 바뀔 때 써요.", "Bar 2 stays at 120. Use it when a song changes tempo."],
        spot: LIST, ms: 2600,
      });
    },
  },
  {
    id: "block", chapter: 2, name: ["두 바를 블록으로 묶기", "Group two bars"],
    async run(kit) {
      putBars(kit.app, full());
      kit.actions.closeBarSymbols?.();
      await kit.waitFor(({ ui }) => !ui.bar.drawerOpen, 1000);
      const grouped = ({ app }: LessonState) => app.loopBlocks.length > 0;
      // Any earlier phase can be handed to "do it for me": it makes the finished block.
      const finish = () => {
        kit.actions.closeBarSymbols?.();
        kit.app.handleLoopBlocksChange([{ startBeat: 0, endBeat: 1, type: "count", value: 2 }]);
      };
      await kit.ask({
        title: ["부호 드로어를 열어보세요", "Open the symbol drawer"],
        body: ["반복 기호가 들어 있는 서랍이에요.", "It holds the repeat symbols."],
        spot: { id: "bar-drawer", pad: 6 }, gesture: { kind: "tap" },
        until: (state) => state.ui.bar.drawerOpen || grouped(state), auto: () => kit.actions.openBarSymbols?.(),
      });
      await kit.wait(260);
      while (!grouped(kit.state)) {
        await kit.ask({
          title: ["[ ] 블록을 눌러보세요", "Tap the [ ] block"],
          body: ["묶어서 반복할 구간을 정하는 기호예요.", "It marks a section to repeat."],
          spot: { id: "bar-symbol-block", pad: 4 }, gesture: { kind: "tap" },
          until: (state) => state.ui.bar.placing === "block" || grouped(state), auto: finish,
        });
        const left = (state: LessonState) => state.ui.bar.placing !== "block";
        await kit.ask({
          title: ["시작할 바를 누르세요", "Tap the first bar"], body: ["1번 바부터 묶어볼게요.", "Start with bar 1."],
          spot: row(0), gesture: { kind: "tap" },
          until: (state) => state.ui.bar.blockFirst !== null || left(state), auto: finish,
        });
        await kit.ask({
          title: ["끝낼 바를 누르세요", "Tap the last bar"], body: ["2번 바까지 묶어요.", "Group up to bar 2."],
          spot: row(1), gesture: { kind: "tap" },
          until: (state) => grouped(state) || left(state), auto: finish,
        });
        await kit.waitFor(grouped, 300);
      }
      if (await kit.waitFor(({ ui }) => ui.bar.blockEditing, 400)) {
        await kit.ask({
          title: ["두 번 반복으로 묶였어요. ✓를 누르세요", "Grouped, playing twice. Press ✓"],
          body: ["횟수, 속도, 소리도 블록마다 바꿀 수 있어요.", "Each block has its own count, tempo and sound."],
          spot: { id: "bar-block-save", pad: 8 }, gesture: { kind: "tap" },
          until: ({ ui }) => !ui.bar.blockEditing, auto: () => kit.actions.closeBarSymbols?.(),
        });
      }
      await kit.tell({
        title: ["다른 기호도 같은 방법으로 써요", "The other symbols work the same way"],
        info: [
          [["반복", "Repeat"], ["바 하나의 횟수 정하기", "Repeat a single bar"]],
          [["점프·목적지", "Jump"], ["떨어진 바로 건너뛰기", "Skip to another bar"]],
          [["N회", "N times"], ["정한 횟수까지만 치는 바", "A bar that plays only so many times"]],
          [["끝", "End"], ["여기서 연주 끝내기", "Finish here"]],
        ],
        spot: LIST, next: ["다음: 재생", "Next: play"],
      });
    },
  },
  {
    id: "play", chapter: 3, name: ["만든 순서대로 틀기", "Play in order"],
    async run(kit) {
      putBars(kit.app, full({ block: true }));
      kit.actions.closeBarSymbols?.();
      await kit.ask({
        title: ["재생을 눌러보세요", "Press play"],
        body: ["느린 셋, 빠른 하나씩 세 번. 이걸 두 번 반복할 거예요.", "A slow three, then a fast one three times. All of it twice."],
        spot: PLAY, gesture: { kind: "tap" },
        until: ({ app }) => app.isPlaying || app.isPreparing, auto: () => kit.app.togglePlayPause(),
      });
      await kit.waitFor(playing, 8000);
      await kit.tell({
        title: ["지금 치는 바에 불이 들어와요", "The bar being played lights up"], spot: LIST,
        until: (state) => !playing(state), ms: 12_000,
      });
      stop(kit);
      await kit.tell({
        title: ["끝까지 치고 멈췄어요", "It played to the end and stopped"],
        body: ["기본은 한 번만 틀고 멈춰요. 틀고 있을 때 누르면 바로 멈춰요.", "By default it plays once. Press while playing to stop."],
        spot: LIST, next: ["다음", "Next"],
      });
    },
  },
  {
    id: "loop", chapter: 3, name: ["꾹 눌러 계속 반복", "Hold to loop"],
    async run(kit) {
      putBars(kit.app, full({ block: true }));
      await kit.ask({
        title: ["재생을 꾹 누르고 있어보세요", "Press and hold play"],
        body: ["끝나도 멈추지 않고 계속 반복하게 할 수 있어요.", "It can keep looping instead of stopping."],
        spot: PLAY, gesture: { kind: "hold" },
        until: ({ app }) => app.barLoopMode === "loop", auto: () => kit.app.setBarLoopMode("loop"),
      });
      await kit.tell({
        title: ["반복 표시가 생겼어요", "The loop mark is on"],
        body: ["이제 멈출 때까지 처음부터 다시 틀어요. 한 번 더 꾹 누르면 꺼져요.", "It starts over until you stop it. Hold again to turn it off."],
        spot: PLAY, ms: 2800,
      });
    },
  },
  {
    id: "random", chapter: 3, name: ["흔들어서 랜덤", "Shake for random"],
    async run(kit) {
      putBars(kit.app, full({ block: true }));
      const random = ({ app }: LessonState) => app.randomBarSession !== null;
      if (random(kit.state)) kit.app.handleReturnToOriginalBarList();
      await kit.ask({
        title: ["재생을 잡고 좌우로 흔들어보세요", "Grab play and shake it left and right"],
        body: ["떼지 말고 네 번 왕복하면 바의 순서를 섞어서 틀어요.", "Go back and forth four times to play the bars in random order."],
        spot: PLAY, touch: { id: "bar-play-button", pad: 24 }, gesture: { kind: "shake" },
        until: random, auto: () => kit.app.handleRandomBarPlay(),
      });
      await kit.tell({
        title: ["순서가 섞였어요!", "The order is mixed!"],
        body: ["다음에 뭐가 나올지 모르는 상태로 연습할 때 좋아요.", "Good practice for not knowing what comes next."],
        spot: LIST, ms: 4500,
      });
      await kit.ask({
        title: ["원래 패턴으로 돌아가볼까요?", "Go back to your own order"],
        body: ["이 버튼을 누르세요.", "Press this button."],
        spot: { id: "bar-random-return", pad: 4 }, gesture: { kind: "tap" },
        until: (state) => !random(state), auto: () => kit.app.handleReturnToOriginalBarList(),
      });
      stop(kit);
      await kit.tell({
        title: ["원래 순서로 돌아왔어요", "Back to your order"],
        body: ["만든 바는 그대로 남아 있어요.", "Your bars are just as you made them."], spot: LIST,
      });
    },
  },
  {
    id: "save", chapter: 4, name: ["연습장에 저장하기", "Save it"],
    async run(kit) {
      putBars(kit.app, full({ block: true }));
      const before = kit.ui.barSaves;
      await kit.ask({
        title: ["책갈피를 눌러 저장하세요", "Press the bookmark to save"],
        body: ["지금 만든 바 전체가 연습장에 들어가요.", "All of these bars go to your practice book."],
        spot: { id: "bar-save", pad: 8 }, gesture: { kind: "tap" },
        until: ({ ui }) => ui.barSaves > before,
        auto: () => { void kit.app.handleBarQuickSave().then((ok) => { if (ok) kit.ui.barSaves += 1; }); },
      });
      await kit.tell({
        title: ["저장됐어요!", "Saved!"],
        body: ["더 필요할 때는 이런 기능도 있어요.", "There is more when you need it."],
        info: [
          [["＋", "＋"], ["같은 바에 다른 소리 겹치기", "Layer another sound on a bar"]],
          [["시간", "Time"], ["횟수 대신 시간으로 반복", "Repeat for a time, not a count"]],
          [["바 꾹 누르기", "Hold a bar"], ["녹음한 소리 넣기", "Add a recorded sound"]],
          [["톱니바퀴", "Gear"], ["바 모드 설정", "Bar mode settings"]],
        ],
        spot: EDITOR, next: ["레슨 마치기", "Finish"],
      });
    },
  },
];

export const barLesson: Lesson = {
  mode: "bar",
  title: ["바 모드 레슨", "Bar mode lesson"],
  intro: ["박마다 리듬과 속도를 다르게 이어 붙이는 방법을 배워요. 지금 만들어둔 바는 끝나면 그대로 돌아와요.",
    "Learn to chain beats with their own rhythm and tempo. Your current bars come back when you finish."],
  outro: ["바를 만들고, 묶고, 원하는 순서로 틀 수 있게 됐어요.", "You can now build bars, group them and play them in any order."],
  chapters: [
    { name: ["바 만들기", "Make bars"], body: ["비트 모드의 박을 한 줄로 펼친 화면이에요. 바 하나가 한 박이에요.", "These are the beats of beat mode, laid out in a list. One bar is one beat."], spot: EDITOR },
    { name: ["바마다 다르게", "Each bar its own"], body: ["비트 모드는 모든 박이 같은 속도지만, 여기서는 바마다 횟수와 속도를 따로 정해요.", "In beat mode every beat shares one tempo. Here each bar has its own count and tempo."], spot: LIST },
    { name: ["묶어서 반복", "Repeat a section"], body: ["악보의 도돌이표처럼 원하는 구간만 반복할 수 있어요.", "Repeat just the part you want, like repeat signs in a score."], spot: { id: "bar-drawer", pad: 6 } },
    { name: ["재생", "Play"], body: ["만든 순서대로 위에서 아래로 틀어요.", "It plays from top to bottom."], spot: PLAY },
    { name: ["저장", "Save"], body: ["저장해두면 연습장과 노트 모드에서 꺼내 쓸 수 있어요.", "Saved bars can be used from the practice book and note mode."], spot: { id: "bar-save", pad: 8 } },
  ],
  steps,
  async begin(kit) {
    const bars: BarConfig = JSON.parse(JSON.stringify(kit.app.barConfigRef.current));
    const bpm = kit.app.barBpm;
    return () => {
      const { app } = kit;
      kit.actions.closeBarSymbols?.();
      if (app.randomBarSession) app.handleReturnToOriginalBarList();
      if (app.barMode) putBars(app, bars, bpm);
      else { app.barConfigRef.current = bars; app.barBpmRef.current = bpm; }
    };
  },
};
