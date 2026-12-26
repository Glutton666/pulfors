import AsyncStorage from "@/lib/profile-storage";
import type { BeatType } from "@/lib/metronome-engine";
import type { Lesson, LessonKit, LessonState, LessonStep, MetronomeApp, Spot, Text } from "./lesson";

/** The user's own dial, kept on disk while the lesson overwrites the saved settings. */
export const BEAT_BACKUP_KEY = "metronome_tutorial_beat_backup_v1";

const SHUFFLE: BeatType[] = ["accent", "mute", "normal"];
const SNN: BeatType[] = ["strong", "normal", "normal"];
export const SHUFFLE_NAME: Text = ["내 셔플", "My shuffle"];

const DIAL: Spot = { id: "dial", pad: 10 };
const PATTERN: Spot = { id: "pattern", pad: 6 };
const DIAL_AND_PATTERN: Spot = { id: ["dial", "pattern"], pad: 8 };
const PLAY: Spot = { id: "play", pad: 6, round: true };
const BPM: Spot = { id: "bpm", pad: 4 };
const BPM_PLUS: Spot = { id: "bpm", part: { x: [0.7, 1] } };
const BPM_CENTER: Spot = { id: "bpm", part: { x: [0.34, 0.66] } };
const HANDLE: Spot = { id: "timer-handle", pad: 6 };
const PANEL: Spot = { id: "timer-panel", pad: 6 };
const DIAL_AND_HANDLE: Spot = { id: ["dial", "timer-handle"], pad: 8 };

interface BeatSetup {
  types?: BeatType[];
  subs?: Record<string, BeatType[]>;
  pattern?: BeatType[];
  bpm?: number;
}
const FOUR: BeatType[] = ["accent", "normal", "normal", "normal"];
const allBeats = (pattern: BeatType[]) => Object.fromEntries([0, 1, 2, 3].map((beat) => [String(beat), [...pattern]]));

function putBeat(app: MetronomeApp, { types = FOUR, subs = {}, pattern = ["accent"], bpm = 120 }: BeatSetup): void {
  app.dialConfigRef.current = {
    ...app.dialConfigRef.current,
    beatsPerMeasure: types.length, beatTypes: [...types], beatSubdivisions: subs, subdivisionPattern: [...pattern],
    noteSamples: {}, noteSampleNames: {}, noteSampleSources: {},
    noteSampleChannels: {}, noteSampleVolumes: {}, noteSampleSpeeds: {},
  };
  // Re-enters the dial from the config above, and stops playback first.
  app.handleBarModeChange(false);
  app.updateBpm(bpm);
}

const SHUFFLED = { subs: allBeats(SHUFFLE), pattern: SHUFFLE, types: ["accent", "accent", "accent", "accent"] as BeatType[] };
const LESSON_RHYTHM: Required<BeatSetup> = {
  types: ["strong", "accent", "strong", "accent"],
  subs: { ...allBeats(SHUFFLE), "0": ["strong", "mute", "normal"], "2": SNN },
  pattern: SHUFFLE, bpm: 80,
};

const TWO_MEASURES_MS = (60_000 / 80) * 8;
const playing = ({ app }: LessonState) => app.isPlaying;
const stop = (kit: LessonKit) => { if (kit.app.isPlaying) kit.app.togglePlayPause(); };

const typeName = (type: BeatType): Text => ({
  strong: ["스트롱(S), 가장 센 소리", "Strong (S), the loudest"],
  accent: ["악센트, 센 소리", "Accent, a loud hit"],
  normal: ["노멀, 보통 소리", "Normal, a plain hit"],
  mute: ["뮤트, 소리 없음", "Mute, no sound"],
} as const)[type];

const steps: LessonStep[] = [
  {
    id: "beats", chapter: 0, name: ["박 개수 바꾸기", "Number of beats"],
    async run(kit) {
      putBeat(kit.app, {});
      await kit.ask({
        title: ["시계 방향으로 돌려 박을 늘려보세요", "Turn clockwise to add a beat"],
        body: ["원 위를 손가락으로 돌리면 돼요.", "Trace the circle with your finger."],
        spot: DIAL, gesture: { kind: "clockwise" },
        until: ({ app }) => app.beatsPerMeasure > 4,
        auto: () => kit.app.updateTimeSignature(5),
      });
      await kit.ask({
        title: ({ app }) => [`${app.beatsPerMeasure}박이 됐어요!`, `Now ${app.beatsPerMeasure} beats!`],
        body: ["반대로 돌리면 줄어요. 다시 4박으로 만들어보세요.", "Turn the other way to remove. Go back to 4."],
        spot: DIAL, gesture: { kind: "counterclockwise" },
        until: ({ app }) => app.beatsPerMeasure <= 4, settleMs: 200,
        auto: () => kit.app.updateTimeSignature(4),
      });
      await kit.tell({
        title: ["좋아요!", "Nice!"],
        body: ["곡에 맞게 3박, 6박으로도 바꿀 수 있어요.", "Set 3 or 6 beats to match your song."], spot: DIAL,
      });
    },
  },
  {
    id: "split", chapter: 0, name: ["박 쪼개기", "Split a beat"],
    async run(kit) {
      putBeat(kit.app, {});
      const grow = () => kit.app.handlePatternChange([...kit.app.subdivisionPattern, "normal"]);
      await kit.ask({
        title: ["네모를 오른쪽으로 두 번 밀어보세요", "Swipe the squares right, twice"],
        body: ["한 번 밀 때마다 한 박이 더 잘게 나뉘어요.", "Each swipe splits one beat a little finer."],
        spot: PATTERN, gesture: { kind: "right" },
        until: ({ app }) => app.subdivisionPattern.length > 1, auto: grow,
      });
      await kit.ask({
        title: ["둘로 나뉘었어요", "Split in two"], body: ["한 번 더 밀어보세요.", "Swipe once more."],
        spot: PATTERN, gesture: { kind: "right" },
        until: ({ app }) => app.subdivisionPattern.length > 2, auto: grow,
      });
      await kit.tell({
        title: ["셋으로 나뉘었어요", "Split in three"],
        body: ["한 박 안에 소리가 세 번 들어가요.", "Three sounds now fit in one beat."], spot: PATTERN,
      });
    },
  },
  {
    id: "shuffle", chapter: 0, name: ["네모 세기로 셔플 만들기", "Make a shuffle"],
    async run(kit) {
      putBeat(kit.app, { pattern: ["accent", "normal", "normal"], bpm: 100 });
      await kit.ask({
        title: ["가운데 네모를 눌러 비워보세요", "Tap the middle square to empty it"],
        body: ({ app }) => app.subdivisionPattern[1] === "normal"
          ? ["네모도 하나하나 강약을 바꿀 수 있어요.", "Each square has its own strength."]
          : ["비어 있는 네모가 될 때까지 눌러보세요.", "Keep tapping until it is empty."],
        spot: { id: "cell-1", pad: 8 }, gesture: { kind: "tap" },
        until: ({ app }) => app.subdivisionPattern[1] === "mute",
        auto: () => kit.app.handlePatternChange(SHUFFLE),
      });
      putBeat(kit.app, { ...SHUFFLED, bpm: 100 });
      await kit.wait(120);
      kit.app.togglePlayPause();
      await kit.tell({
        title: ["이게 셔플이에요!", "That's a shuffle!"],
        body: ["가운데가 비어서 통통 튀는 느낌이 나요. 네모는 누를 때마다 세기가 바뀌어요.", "The gap gives it a bounce. Every tap changes a square's strength."],
        spot: PATTERN, next: ["다음", "Next"],
      });
      stop(kit);
    },
  },
  {
    id: "hub", chapter: 0, name: ["중앙 허브로 모든 박에 넣기", "Fill every beat at once"],
    async run(kit) {
      putBeat(kit.app, { pattern: SHUFFLE });
      const filled = ({ app }: LessonState) => [0, 1, 2, 3].filter((beat) => app.beatSubdivisions[String(beat)]?.length === 3).length;
      await kit.ask({
        title: ["네모를 가운데 재생 버튼으로 끌어 올리세요", "Drag the squares up to the play button"],
        body: (state) => filled(state) === 0
          ? ["ALL에 놓으면 모든 박에 한 번에 들어가요.", "Drop on ALL to fill every beat."]
          : ["한 박에만 들어갔어요. 가운데 ALL에 놓아보세요.", "That filled one beat. Drop it on ALL in the center."],
        spot: DIAL_AND_PATTERN, touch: PATTERN, gesture: { kind: "drag", from: PATTERN, to: PLAY },
        until: (state) => filled(state) === 4,
        auto: () => kit.app.applyToAllBeats(SHUFFLE),
      });
      await kit.tell({
        title: ["네 박 모두 셔플이 됐어요", "All four beats shuffle"],
        body: ["작은 숫자 3은 셋으로 나뉘었다는 표시예요.", "The small 3 means split in three."], spot: DIAL, ms: 2300,
      });
    },
  },
  {
    id: "third-beat", chapter: 0, name: ["3번째 박만 S·N·N 넣기", "S·N·N on beat 3 only"],
    async run(kit) {
      putBeat(kit.app, SHUFFLED);
      const setCell = (cell: number, type: BeatType) => () =>
        kit.app.handlePatternChange(kit.app.subdivisionPattern.map((old, index) => (index === cell ? type : old)));
      await kit.ask({
        title: ({ app }) => app.subdivisionPattern[0] === "accent"
          ? ["첫 네모를 눌러 S로 만들어보세요", "Tap the first square until it is S"] : typeName(app.subdivisionPattern[0]),
        body: ({ app }) => app.subdivisionPattern[0] === "accent"
          ? ["3번째 박에는 다른 리듬, S·N·N을 넣어볼게요.", "Beat 3 gets a different rhythm: S·N·N."]
          : ["S가 나올 때까지 계속 눌러보세요.", "Keep tapping until you see S."],
        spot: { id: "cell-0", pad: 8 }, gesture: { kind: "tap" },
        until: ({ app }) => app.subdivisionPattern[0] === "strong", auto: setCell(0, "strong"),
      });
      await kit.tell({
        title: ["스트롱(S), 가장 센 소리!", "Strong (S), the loudest!"],
        body: ["꾹 누르면 메뉴에서 바로 고를 수도 있어요.", "Hold a square to pick from a menu."], spot: PATTERN, ms: 1700,
      });
      await kit.ask({
        title: ({ app }) => app.subdivisionPattern[1] === "mute"
          ? ["이번엔 가운데를 노멀(N)로 바꿔보세요", "Now set the middle to normal (N)"] : typeName(app.subdivisionPattern[1]),
        body: ["노멀이 나올 때까지 눌러요.", "Tap until it is normal."],
        spot: { id: "cell-1", pad: 8 }, gesture: { kind: "tap" },
        until: ({ app }) => app.subdivisionPattern[1] === "normal", auto: setCell(1, "normal"),
      });
      const done = ({ app }: LessonState) => app.beatSubdivisions["2"]?.[1] === "normal";
      await kit.ask({
        title: ["S·N·N 완성! 3번째 박에 놓으세요", "S·N·N is ready! Drop it on beat 3"],
        body: ({ app }) => ["0", "1", "3"].some((beat) => app.beatSubdivisions[beat]?.[1] === "normal")
          ? ["다른 박에 들어갔어요. 맨 아래 3번째 박에 놓아보세요.", "That was another beat. Aim for beat 3 at the bottom."]
          : ["중앙 허브 말고 박 하나에 놓으면 그 박만 바뀌어요.", "Drop on one beat to change only that beat."],
        spot: DIAL_AND_PATTERN, touch: PATTERN, gesture: { kind: "drag", from: PATTERN, to: { id: "beat-2" } },
        until: done,
        auto: () => putBeat(kit.app, { ...SHUFFLED, subs: { ...SHUFFLED.subs, "2": SNN }, types: ["accent", "accent", "strong", "accent"], pattern: SNN }),
      });
      putBeat(kit.app, { ...SHUFFLED, subs: { ...SHUFFLED.subs, "2": SNN }, types: ["accent", "accent", "strong", "accent"], pattern: SNN, bpm: 100 });
      await kit.wait(120);
      kit.app.togglePlayPause();
      await kit.tell({
        title: ["3번째 박만 달라졌어요", "Only beat 3 changed"],
        body: ["셔플 사이에서 S·N·N이 들리는지 들어보세요.", "Listen for S·N·N between the shuffles."],
        spot: DIAL, next: ["다음", "Next"],
      });
      stop(kit);
    },
  },
  {
    id: "strength", chapter: 0, name: ["박 세기 바꾸기", "Beat strength"],
    async run(kit) {
      putBeat(kit.app, { ...SHUFFLED, subs: { ...SHUFFLED.subs, "2": SNN }, types: ["accent", "accent", "strong", "accent"] });
      await kit.ask({
        title: ({ app }) => app.beatTypes[0] === "accent"
          ? ["첫 박도 눌러 S로 만들어보세요", "Tap beat 1 until it is S"] : typeName(app.beatTypes[0]),
        body: ({ app }) => app.beatTypes[0] === "accent"
          ? ["박은 누를 때마다 세기가 바뀌어요.", "Each tap changes the beat's strength."]
          : ["한 번 더 눌러보세요.", "Tap once more."],
        spot: { id: "beat-0", round: true }, gesture: { kind: "tap" },
        until: ({ app }) => app.beatTypes[0] === "strong",
        auto: () => kit.app.handleBeatTypeChange(0, "strong"),
      });
      await kit.tell({
        title: ["S, 가장 센 박!", "S, the strongest beat!"],
        body: ["마디가 시작되는 박이 또렷하게 들려요.", "You will clearly hear where each measure starts."], spot: DIAL,
      });
    },
  },
  {
    id: "bpm-step", chapter: 1, name: ["1씩, 10씩 바꾸기", "By 1 and by 10"],
    async run(kit) {
      putBeat(kit.app, LESSON_RHYTHM);
      kit.app.updateBpm(120);
      await kit.waitFor(({ app }) => app.bpm === 120, 1000);
      await kit.ask({
        title: ["＋를 한 번 눌러보세요", "Tap ＋ once"],
        body: ["1씩 올라가요. −는 1씩 내려가요.", "It goes up by 1. − goes down by 1."],
        spot: BPM_PLUS, gesture: { kind: "tap" },
        until: ({ app }) => app.bpm > 120, auto: () => kit.app.updateBpm(121),
      });
      await kit.ask({
        title: ({ app }) => [`${app.bpm}이 됐어요`, `Now ${app.bpm}`],
        body: ["이번엔 ＋를 꾹 누르고 있어보세요.", "This time, press and hold ＋."],
        spot: BPM_PLUS, gesture: { kind: "hold" },
        until: ({ app }) => app.bpm >= 130, settleMs: 700, auto: () => kit.app.updateBpm(130),
      });
      await kit.tell({
        title: ({ app }) => [`${app.bpm} BPM`, `${app.bpm} BPM`],
        body: ["꾹 누르면 10 단위로 움직여요.", "Holding moves in steps of 10."], spot: BPM,
      });
    },
  },
  {
    id: "bpm-drag", chapter: 1, name: ["밀어서 바꾸기", "Slide to change"],
    async run(kit) {
      if (kit.app.bpm < 110) kit.app.updateBpm(130);
      await kit.ask({
        title: ["숫자를 왼쪽으로 밀어 90까지 낮춰보세요", "Slide the number left, down to 90"],
        body: ({ app: { bpm } }) => Math.abs(bpm - 90) < 4
          ? ["좋아요, 여기서 손을 떼세요!", "Good, let go here!"]
          : bpm > 90
            ? [`지금은 ${bpm}. 조금 더 왼쪽으로 밀어요.`, `Now ${bpm}. A bit more to the left.`]
            : [`지금은 ${bpm}. 조금 오른쪽으로 밀어요.`, `Now ${bpm}. A bit to the right.`],
        spot: BPM, touch: BPM_CENTER, gesture: { kind: "left" },
        until: ({ app }) => Math.abs(app.bpm - 90) < 4, settleMs: 600, auto: () => kit.app.updateBpm(90),
      });
      await kit.tell({
        title: ({ app }) => [`${app.bpm} BPM으로 바꿨어요`, `Set to ${app.bpm} BPM`],
        body: ["BPM은 곡의 빠르기예요. 숫자가 클수록 빨라져요.", "BPM is the tempo of the song. A bigger number is faster."], spot: BPM,
      });
    },
  },
  {
    id: "tap-tempo", chapter: 1, name: ["듣고 따라 두드리기", "Listen and tap along"],
    async run(kit) {
      let clicking = true;
      const beatMs = 60_000 / 80;
      const start = Date.now() + 500;
      const click = (count: number) => {
        if (!clicking) return;
        kit.click(count % 4 === 0 ? 0 : 2);
        kit.later(() => click(count + 1), Math.max(0, start + (count + 1) * beatMs - Date.now()));
      };
      kit.later(() => click(0), 500);
      await kit.tell({
        title: ["먼저 들어보세요", "Listen first"],
        body: ["80 정도 빠르기의 소리예요.", "This is a tempo of about 80."], spot: BPM, ms: 500 + beatMs * 4,
      });
      kit.ui.taps.length = 0;
      let given = false;
      await kit.ask({
        title: ["소리에 맞춰 숫자를 두드려보세요", "Tap the number along with the sound"],
        body: ({ app, ui }) => ui.taps.length < 4
          ? [`지금 들리는 소리를 그대로 따라 해요. ${ui.taps.length}/4`, `Copy what you hear. ${ui.taps.length}/4`]
          : app.bpm > 80
            ? [`${app.bpm} BPM이 나왔어요. 조금 천천히 계속 두드려보세요.`, `That is ${app.bpm} BPM. Keep tapping, a little slower.`]
            : [`${app.bpm} BPM이 나왔어요. 조금 빠르게 계속 두드려보세요.`, `That is ${app.bpm} BPM. Keep tapping, a little faster.`],
        spot: BPM, touch: BPM_CENTER, gesture: { kind: "taps" },
        until: ({ app, ui }) => given || (ui.taps.length >= 4 && Math.abs(app.bpm - 80) <= 8),
        auto: () => { given = true; kit.app.updateBpm(80); },
      });
      clicking = false;
      await kit.tell({
        title: ({ app }) => [`${app.bpm}! 잘 따라 했어요`, `${app.bpm}! Well done`],
        body: ["곡을 들으며 두드리면 그 곡의 빠르기를 찾을 수 있어요.", "Tap along to a song to find its tempo."], spot: BPM, ms: 2600,
      });
    },
  },
  {
    id: "play", chapter: 2, name: ["이렇게 틀어요", "Play it"],
    async run(kit) {
      putBeat(kit.app, LESSON_RHYTHM);
      await kit.ask({
        title: ["이제 이렇게 틀어요!", "Now play it!"],
        body: ["가운데 버튼을 누르면 방금 만든 리듬이 나와요.", "Press the center button to hear your rhythm."],
        spot: PLAY, gesture: { kind: "tap" },
        until: ({ app }) => app.isPlaying || app.isPreparing, auto: () => kit.app.togglePlayPause(),
      });
      // A device that cannot play must not trap the user here.
      await kit.waitFor(playing, 8000);
      await kit.tell({
        title: ["방금 만든 리듬이에요", "This is the rhythm you made"],
        body: ["셔플로 가다가 3번째 박에서 S·N·N이 나와요.", "It shuffles, with S·N·N on beat 3."],
        spot: DIAL, ms: TWO_MEASURES_MS, until: (state) => !playing(state),
      });
      stop(kit);
      await kit.tell({
        title: ["잘했어요!", "Well done!"],
        body: ["재생 중에 다시 누르면 멈춰요. 박과 속도는 멈춘 뒤에 바꿀 수 있어요.", "Press again to stop. Beats and tempo can be changed once stopped."],
        spot: DIAL, next: ["다음: 저장하기", "Next: save it"],
      });
    },
  },
  {
    id: "save", chapter: 2, name: ["꾹 눌러 연습장에 저장", "Hold to save"],
    async run(kit) {
      putBeat(kit.app, LESSON_RHYTHM);
      const saved = ({ app }: LessonState) => app.beatQuickSaveToast !== null;
      await kit.waitFor((state) => !saved(state), 3000);
      // Closing the dialog without saving simply asks again.
      for (;;) {
        await kit.ask({
          title: ["이번엔 재생을 꾹 누르고 있어보세요", "Now press and hold play"],
          body: ["방금 만든 리듬을 연습장에 넣어둘 수 있어요.", "It keeps this rhythm in your practice book."],
          spot: PLAY, gesture: { kind: "hold" },
          until: ({ app }) => app.beatQuickSaveModalVisible, auto: () => kit.app.handleBeatQuickSaveOpen(),
        });
        const name = SHUFFLE_NAME[kit.app.language === "ko" ? 0 : 1];
        kit.app.setBeatQuickSaveName(name);
        await kit.ask({
          title: ["저장을 누르세요", "Press save"],
          body: ["이름은 알아보기 쉽게 바꿀 수 있어요.", "You can give it a name you will recognize."],
          spot: { id: "quick-save", pad: 6 }, gesture: { kind: "tap" },
          until: ({ app }) => !app.beatQuickSaveModalVisible,
          auto: () => { void kit.app.handleBeatQuickSaveConfirm(name); },
        });
        if (await kit.waitFor(saved, 1500)) break;
      }
      await kit.tell({
        title: ["연습장에 저장됐어요!", "Saved to your practice book!"],
        body: ["박, 쪼개기, 속도가 그대로 들어가요. 나중에 노트 모드에서도 꺼내 써요.", "Beats, splits and tempo are all kept. You can use it in note mode too."],
        next: ["다음: 왼쪽 핸들", "Next: the left handle"],
      });
    },
  },
  {
    id: "handle", chapter: 3, name: ["핸들 열기", "Open the handle"],
    async run(kit) {
      putBeat(kit.app, LESSON_RHYTHM);
      kit.actions.setTimer?.({ open: false, mode: "stopwatch" });
      await kit.waitFor(({ ui }) => !ui.timer.open, 1000);
      await kit.ask({
        title: ["왼쪽 손잡이를 눌러보세요", "Tap the handle on the left"],
        body: ["오른쪽으로 밀어도 열려요.", "Sliding it right works too."],
        spot: HANDLE, gesture: { kind: "tap" },
        until: ({ ui }) => ui.timer.open, auto: () => kit.actions.openTimer?.(),
      });
      await kit.tell({
        title: ["재생을 도와주는 기능이에요", "Helpers for playing"],
        info: [
          [["스톱워치", "Stopwatch"], ["얼마나 연습했는지 재요", "Times your practice"]],
          [["타이머", "Timer"], ["정한 시간만큼만 틀어요", "Plays for a set time"]],
          [["트레이너", "Trainer"], ["속도를 조금씩 바꿔줘요", "Changes tempo bit by bit"]],
          [["TOT", "TOT"], ["정한 시각에 여러 대가 함께 시작", "Starts several devices at one time"]],
        ],
        spot: PANEL, next: ["하나씩 써볼게요", "Try them one by one"],
      });
    },
  },
  {
    id: "stopwatch", chapter: 3, name: ["스톱워치 쓰기", "Use the stopwatch"],
    async run(kit) {
      putBeat(kit.app, LESSON_RHYTHM);
      kit.app.tempoTrainer.onConfigChange({ ...kit.app.tempoTrainer.config, enabled: false });
      kit.actions.setTimer?.({ open: true, mode: "stopwatch" });
      await kit.waitFor(({ ui }) => ui.timer.open && ui.timer.state === "idle", 1000);
      await kit.ask({
        title: ["스톱워치를 시작해보세요", "Start the stopwatch"],
        body: ["시작하면 메트로놈도 함께 틀어져요.", "The metronome starts with it."],
        spot: { id: "timer-start", pad: 8, round: true }, gesture: { kind: "tap" },
        until: ({ ui }) => ui.timer.state !== "idle", auto: () => kit.actions.startTimer?.(),
      });
      await kit.tell({
        title: ["3초 뒤에 저절로 틀어져요", "It starts in 3 seconds"],
        body: ["손을 악기로 옮길 시간이에요.", "Time to get your hands on your instrument."],
        spot: HANDLE, until: playing, ms: 10_000,
      });
      await kit.tell({
        title: ["시간을 재는 중이에요", "It is timing you"],
        body: ["핸들의 초록 불이 재는 중이라는 표시예요.", "The green light on the handle means it is running."],
        spot: DIAL_AND_HANDLE, ms: 3200, until: (state) => !playing(state),
      });
      await kit.ask({
        title: ["가운데 정지 버튼을 눌러보세요", "Press stop in the center"],
        body: ["메트로놈을 멈추면 스톱워치도 같이 멈춰요.", "Stopping the metronome stops the stopwatch too."],
        spot: PLAY, gesture: { kind: "tap" }, until: (state) => !playing(state), auto: () => stop(kit),
      });
      await kit.ask({
        title: ["둘 다 멈췄어요!", "Both stopped!"],
        body: ["핸들을 열어 잰 시간을 확인해보세요.", "Open the handle to see your time."],
        spot: HANDLE, gesture: { kind: "tap" },
        until: ({ ui }) => ui.timer.open, auto: () => kit.actions.openTimer?.(),
      });
      await kit.tell({
        title: ["이만큼 연습했어요", "This is how long you practiced"],
        body: ["노란 버튼은 이어서 재기, 빨간 버튼은 0부터 다시 재기예요.", "The bright button continues. The red one starts over from 0."],
        spot: PANEL, next: ["다음: 속도 트레이너", "Next: speed trainer"],
      });
    },
  },
  {
    id: "trainer", chapter: 3, name: ["속도 트레이너 켜기", "Speed trainer"],
    async run(kit) {
      const config = { enabled: false, basis: "time", intervalSeconds: 30, intervalMeasures: 4, bpmDelta: 2, accentOnIncrease: false } as const;
      kit.app.tempoTrainer.onConfigChange(config);
      kit.actions.setTimer?.({ open: true, mode: "stopwatch" });
      await kit.waitFor(({ app, ui }) => ui.timer.open && ui.timer.state === "idle" && !app.tempoTrainer.config.enabled, 1000);
      await kit.ask({
        title: ["속도 트레이너를 켜보세요", "Turn on the speed trainer"],
        body: ["천천히 시작해서 점점 빠르게 연습할 때 써요.", "Start slow and get faster as you practice."],
        spot: { id: "trainer-toggle", pad: 4 }, gesture: { kind: "tap" },
        until: ({ app }) => app.tempoTrainer.config.enabled,
        auto: () => kit.app.tempoTrainer.onConfigChange({ ...config, enabled: true }),
      });
      await kit.tell({
        title: ["30초마다 2 BPM씩 빨라져요", "2 BPM faster every 30 seconds"],
        body: ["간격과 변화량은 여기서 바꿔요. 마디 수로도 정할 수 있어요.", "Change the interval and amount here. You can also count measures."],
        spot: PANEL, next: ["마지막: 타이머", "Last one: the timer"],
      });
      kit.app.tempoTrainer.onConfigChange(config);
    },
  },
  {
    id: "timer", chapter: 3, name: ["타이머로 틀기", "Play with the timer"],
    async run(kit) {
      putBeat(kit.app, LESSON_RHYTHM);
      kit.app.tempoTrainer.onConfigChange({ ...kit.app.tempoTrainer.config, enabled: false });
      kit.actions.setTimer?.({ open: true, mode: "stopwatch", seconds: 180 });
      await kit.waitFor(({ ui }) => ui.timer.open && ui.timer.mode === "stopwatch" && ui.timer.state === "idle", 1000);
      await kit.ask({
        title: ["타이머를 눌러보세요", "Tap Timer"],
        body: ["정한 시간만큼만 틀 수 있어요.", "It plays for just the time you set."],
        spot: { id: "timer-tab", pad: 4 }, gesture: { kind: "tap" },
        until: ({ ui }) => ui.timer.mode === "timer", auto: () => kit.actions.setTimer?.({ open: true, mode: "timer" }),
      });
      await kit.ask({
        title: ["연필을 눌러 시간을 바꿔보세요", "Tap the pencil to set a time"],
        body: ["자주 쓰는 시간은 옆 버튼으로 바로 고를 수 있어요.", "The buttons beside it are common times."],
        spot: { id: "timer-edit", pad: 6 }, gesture: { kind: "tap" },
        until: ({ ui }) => ui.timer.editing || ui.timer.duration !== 180, auto: () => kit.actions.editTimer?.(),
      });
      await kit.tell({
        title: ["여기에 분과 초를 적어요", "Type minutes and seconds here"],
        body: ["이번엔 5초로 맞춰둘게요.", "Let's use 5 seconds this time."], spot: PANEL, ms: 1800,
      });
      kit.actions.setTimer?.({ open: true, mode: "timer", seconds: 5 });
      await kit.waitFor(({ ui }) => ui.timer.duration === 5 && !ui.timer.editing, 1000);
      await kit.ask({
        title: ["5초로 맞췄어요. 시작!", "Set to 5 seconds. Go!"],
        spot: { id: "timer-start", pad: 8, round: true }, gesture: { kind: "tap" },
        until: ({ ui }) => ui.timer.state !== "idle", auto: () => kit.actions.startTimer?.(),
      });
      await kit.tell({
        title: ["3초 뒤에 저절로 틀어져요", "It starts in 3 seconds"], spot: HANDLE, until: playing, ms: 10_000,
      });
      await kit.tell({
        title: ({ ui }) => ui.timer.state === "finishing"
          ? ["시간이 다 됐어요", "Time is up"] : ["5초 동안 틀어요", "Playing for 5 seconds"],
        body: ["핸들의 막대가 남은 시간이에요.", "The bar on the handle is the time left."],
        spot: DIAL_AND_HANDLE, until: (state) => !playing(state), ms: 15_000,
      });
      stop(kit);
      await kit.tell({
        title: ["저절로 멈췄어요!", "It stopped by itself!"],
        body: ["끝나는 방식은 설정의 사운드 탭, 타이머 정지에서 고를 수 있어요.", "Choose how it ends in settings: Sound tab, Timer Stop."],
        info: [
          [["사이클 끝", "End of Cycle"], ["치던 마디를 마저 치고 멈춰요 (기본)", "Finishes the measure first (default)"]],
          [["즉시", "Immediate"], ["시간이 되면 바로 멈춰요", "Stops right on time"]],
        ],
        spot: DIAL_AND_HANDLE, next: ["마지막: 비우기", "Last: clear it"],
      });
    },
  },
  {
    id: "shake", chapter: 4, name: ["흔들어서 초기화", "Shake to clear"],
    async run(kit) {
      kit.actions.setTimer?.({ open: false, mode: "stopwatch" });
      putBeat(kit.app, LESSON_RHYTHM);
      await kit.waitFor(({ app }) => app.subdivisionPattern.length === 3, 1000);
      await kit.ask({
        title: ["네모를 좌우로 빠르게 흔들어보세요", "Shake the squares left and right"],
        body: ["손을 떼지 말고 왔다 갔다, 두 번 이상 흔들어요.", "Keep your finger down and go back and forth at least twice."],
        spot: PATTERN, gesture: { kind: "shake" },
        until: ({ app }) => Object.keys(app.beatSubdivisions).length === 0, auto: () => kit.app.handleReset(),
      });
      await kit.tell({
        title: ["쪼개기를 모두 지웠어요!", "All splits are cleared!"],
        body: ["박 개수와 세기, 속도는 그대로 남아요.", "Beats, strengths and tempo stay as they were."],
        spot: DIAL_AND_PATTERN, next: ["레슨 마치기", "Finish"],
      });
    },
  },
];

type DialConfig = MetronomeApp["dialConfigRef"]["current"];
interface BeatBackup { dial: DialConfig; bpm: number }

function restoreBeat(kit: LessonKit, { dial, bpm }: BeatBackup): void {
  const { app } = kit;
  app.dialConfigRef.current = dial;
  // Outside the dial the config is enough; it is read on the way back in.
  if (!app.barMode && !app.noteMode) app.handleBarModeChange(false);
  app.updateBpm(bpm);
  app.persistSettings({
    bpm, beatsPerMeasure: dial.beatsPerMeasure, beatTypes: dial.beatTypes,
    beatSubdivisions: dial.beatSubdivisions, subdivisionPattern: dial.subdivisionPattern,
  });
  void AsyncStorage.removeItem(BEAT_BACKUP_KEY);
}

export const beatLesson: Lesson = {
  mode: "beat",
  title: ["비트 모드 레슨", "Beat mode lesson"],
  intro: ["리듬을 직접 만들고 틀어보면서 배워요. 5분쯤 걸려요. 지금 쓰던 설정은 끝나면 그대로 돌아와요.",
    "Learn by making and playing a rhythm. It takes about 5 minutes. Your current setup comes back when you finish."],
  outro: ["박을 만들고, 속도를 맞추고, 원하는 방식으로 틀 수 있게 됐어요.", "You can now build beats, set the tempo and play them your way."],
  chapters: [
    { name: ["비트 인디케이터", "Beat indicator"], body: ["박의 개수, 쪼개기, 세기를 정하는 곳이에요.", "Set the number of beats, how they split and how loud they are."], spot: DIAL_AND_PATTERN },
    { name: ["BPM 컨트롤러", "BPM control"], body: ["속도를 정하는 곳이에요. 방법이 세 가지 있어요.", "Set the tempo here. There are three ways."], spot: BPM },
    { name: ["재생", "Play"], body: ["박도 속도도 정했으니, 이제 틀 차례예요.", "Beats and tempo are set. Time to play."], spot: PLAY },
    { name: ["왼쪽 핸들", "Left handle"], body: ["얼마나, 어떻게 틀지 정하는 기능이 들어 있어요.", "Choose how long and in what way it plays."], spot: HANDLE },
    { name: ["마무리", "Wrap up"], body: ["다 써봤으면 깨끗하게 비우고 새 리듬을 만들 수 있어요.", "Clear everything and start a new rhythm."], spot: DIAL_AND_PATTERN },
  ],
  steps,
  async begin(kit) {
    const { app, ui } = kit;
    const backup: BeatBackup = JSON.parse(JSON.stringify({ dial: app.dialConfigRef.current, bpm: app.bpm }));
    const trainer = app.tempoTrainer.config;
    const seconds = ui.timer.duration;
    await AsyncStorage.setItem(BEAT_BACKUP_KEY, JSON.stringify(backup)).catch(() => undefined);
    return () => {
      if (kit.app.beatQuickSaveModalVisible) kit.app.handleBeatQuickSaveCancel();
      kit.actions.setTimer?.({ open: false, mode: "stopwatch", seconds });
      kit.app.tempoTrainer.onConfigChange(trainer);
      restoreBeat(kit, backup);
    };
  },
  async recover(kit) {
    const raw = await AsyncStorage.getItem(BEAT_BACKUP_KEY).catch(() => null);
    if (!raw) return;
    try { restoreBeat(kit, JSON.parse(raw)); } catch { void AsyncStorage.removeItem(BEAT_BACKUP_KEY); }
  },
};
