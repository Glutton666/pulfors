/**
 * Lesson runtime. A lesson is a list of steps, and a step is an async script
 * that asks for one action at a time and waits until the app's own state shows
 * that it happened. Nothing here renders; see components/tutorial.
 */
import type { useMetronomeScreen } from "@/hooks/useMetronomeScreen";
import { tutorialActions, tutorialUi, type TutorialActions, type TutorialUi } from "./bridge";

/** Everything the screen itself is given: state, handlers and config refs. */
export type MetronomeApp = ReturnType<typeof useMetronomeScreen>;
/** [Korean, English] */
export type Text = readonly [ko: string, en: string];
export type LessonMode = "beat" | "bar" | "note";

export interface Spot {
  /** One or more target ids; their rectangles are joined. */
  id: string | readonly string[];
  /** Part of the target, as fractions of its box. */
  part?: { x?: readonly [number, number]; y?: readonly [number, number] };
  pad?: number;
  round?: boolean;
}

export type GestureKind =
  | "tap" | "taps" | "hold" | "right" | "left" | "up" | "shake" | "clockwise" | "counterclockwise" | "drag";
export interface Gesture { kind: GestureKind; from?: Spot; to?: Spot }

export interface LessonState { app: MetronomeApp; ui: TutorialUi }
type Live = Text | ((state: LessonState) => Text);

export interface Ask {
  title: Live;
  body?: Live;
  /** What is lit. */
  spot: Spot;
  /** Where touches go through; the lit area when omitted. */
  touch?: Spot;
  gesture: Gesture;
  until: (state: LessonState) => boolean;
  /** `until` must hold this long, so a drag can settle. */
  settleMs?: number;
  /** "Do it for me". */
  auto: () => void;
}

export interface Tell {
  title: Live;
  body?: Live;
  info?: readonly (readonly [Text, Text])[];
  spot?: Spot;
  next?: Text;
  ms?: number;
  until?: (state: LessonState) => boolean;
}

export interface LessonStep {
  id: string;
  chapter: number;
  name: Text;
  run: (kit: LessonKit) => Promise<void>;
}
export interface LessonChapter { name: Text; body: Text; spot: Spot }
export interface Lesson {
  mode: LessonMode;
  title: Text;
  intro: Text;
  outro: Text;
  chapters: readonly LessonChapter[];
  steps: readonly LessonStep[];
  /** Remembers the user's work; the returned function puts it back. */
  begin: (kit: LessonKit) => Promise<() => void>;
  /** Puts back work left over from a lesson the app was closed in. */
  recover?: (kit: LessonKit) => Promise<void>;
}

export type LessonView =
  | { kind: "intro"; lesson: Lesson; resumable: boolean }
  | { kind: "end"; lesson: Lesson; skipped: boolean }
  | {
      kind: "step"; lesson: Lesson; step: LessonStep; stepIndex: number;
      title: Text; body?: Text; info?: Tell["info"];
      spot?: Spot; touch?: Spot; gesture?: Gesture; next?: Text;
      /** Grows with every new ask or tell. */
      beat: number;
    };

const POLL_MS = 60;
const SETUP_MS = 150;

export class LessonKit {
  private cancelled = false;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private beat = 0;
  private step: LessonStep | null = null;
  private stepIndex = 0;
  private onNext: (() => void) | null = null;
  private autoAction: (() => void) | null = null;
  readonly actions: TutorialActions = tutorialActions;

  constructor(
    private readonly getApp: () => MetronomeApp,
    private readonly lesson: Lesson,
    private readonly publish: (view: LessonView | null) => void,
    /** Plays one click of the user's own sound; role 0 is the strong one. */
    readonly click: (role: 0 | 1 | 2) => void,
  ) {}

  get app(): MetronomeApp { return this.getApp(); }
  get ui(): TutorialUi { return tutorialUi; }
  get state(): LessonState { return { app: this.app, ui: tutorialUi }; }

  /** Pending waits simply never settle, so a cancelled script stops where it is. */
  cancel(): void {
    this.cancelled = true;
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.onNext = null;
    this.autoAction = null;
  }

  later(callback: () => void, ms: number): void {
    if (this.cancelled) return;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!this.cancelled) callback();
    }, ms);
    this.timers.add(timer);
  }

  wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.later(resolve, ms));
  }

  /** Resolves true once the condition holds, or false after `timeoutMs`. */
  waitFor(condition: (state: LessonState) => boolean, timeoutMs = Infinity, settleMs = 0): Promise<boolean> {
    return new Promise((resolve) => {
      const started = Date.now();
      let since: number | null = null;
      const check = () => {
        if (this.cancelled) return;
        if (condition(this.state)) {
          since ??= Date.now();
          if (Date.now() - since >= settleMs) { resolve(true); return; }
        } else since = null;
        if (Date.now() - started >= timeoutMs) { resolve(false); return; }
        this.later(check, POLL_MS);
      };
      check();
    });
  }

  private async show(
    card: { title: Live; body?: Live; info?: Tell["info"]; spot?: Spot; touch?: Spot; gesture?: Gesture; next?: Text },
    done: Promise<unknown>,
  ): Promise<void> {
    const beat = ++this.beat;
    const live = (value: Live | undefined) => (typeof value === "function" ? value(this.state) : value);
    let shown = "";
    const render = () => {
      if (this.cancelled || beat !== this.beat || !this.step) return;
      const title = live(card.title)!;
      const body = live(card.body);
      const key = `${title}|${body}`;
      if (key !== shown) {
        shown = key;
        const { info, spot, touch, gesture, next } = card;
        this.publish({
          kind: "step", lesson: this.lesson, step: this.step, stepIndex: this.stepIndex,
          title, body, info, spot, touch, gesture, next, beat,
        });
      }
      if (typeof card.title === "function" || typeof card.body === "function") this.later(render, POLL_MS);
    };
    render();
    await done;
    this.autoAction = null;
  }

  async ask(ask: Ask): Promise<void> {
    // A step usually sets the screen up first; judge it only once that has rendered.
    await this.wait(SETUP_MS);
    if (ask.until(this.state)) return;
    this.autoAction = ask.auto;
    await this.show({ ...ask, touch: ask.touch ?? ask.spot }, this.waitFor(ask.until, Infinity, ask.settleMs));
  }

  async tell(tell: Tell): Promise<void> {
    const done = tell.next
      ? new Promise<void>((resolve) => { this.onNext = resolve; })
      : tell.until ? this.waitFor(tell.until, tell.ms) : this.wait(tell.ms ?? 1900);
    await this.show(tell, done);
    this.onNext = null;
  }

  pressNext(): void { this.onNext?.(); }
  help(): void { this.autoAction?.(); }

  async run(from: number, onStepDone: (id: string) => void): Promise<void> {
    const { steps, chapters } = this.lesson;
    for (let index = from; index < steps.length; index += 1) {
      const step = steps[index];
      this.step = step;
      this.stepIndex = index;
      if (index === from || steps[index - 1].chapter !== step.chapter) {
        const chapter = chapters[step.chapter];
        await this.tell({ title: chapter.name, body: chapter.body, spot: chapter.spot, next: ["해볼게요", "Let's try"] });
      }
      await step.run(this);
      onStepDone(step.id);
    }
  }
}
