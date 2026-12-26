import { useEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { useTonePreview } from "@/hooks/useTonePreview";
import { barLesson } from "@/lib/tutorial/bar-lesson";
import { beatLesson } from "@/lib/tutorial/beat-lesson";
import { noteLesson } from "@/lib/tutorial/note-lesson";
import { LessonKit, type Lesson, type LessonMode, type LessonView, type MetronomeApp } from "@/lib/tutorial/lesson";
import { setLessonScreen } from "@/lib/tutorial/lesson-store";

const LESSONS: Record<LessonMode, Lesson> = { beat: beatLesson, bar: barLesson, note: noteLesson };
const NEXT: Partial<Record<LessonMode, LessonMode>> = { beat: "bar", bar: "note" };

/** Runs the lesson for `mode` against the real screen, and renders nothing itself. */
export function ModeLesson({ app, mode }: { app: MetronomeApp; mode: LessonMode | null }) {
  const appRef = useRef(app);
  appRef.current = app;
  const preview = useTonePreview(app.prepareTonePreview, "lesson");
  const previewRef = useRef(preview);
  previewRef.current = preview;

  useEffect(() => {
    if (!mode) return;
    const lesson = LESSONS[mode];
    let closed = false;
    let started = false;
    let restore: (() => void) | null = null;

    const publish = (view: LessonView | null) => {
      if (closed) return;
      setLessonScreen(view && {
        view,
        onStart: (resume) => void start(resume),
        onSkip: () => end(true),
        onNext: () => kit.pressNext(),
        onHelp: () => kit.help(),
        onFinish: () => close(view.kind === "end" && !view.skipped),
        onNextLesson: NEXT[mode] ? () => {
          close(true);
          const { switchToMode, openModeTutorial } = appRef.current;
          void Promise.resolve(switchToMode(NEXT[mode]!, "right")).then(() => openModeTutorial(NEXT[mode]!, true));
        } : undefined,
      });
    };
    const makeKit = () => new LessonKit(() => appRef.current, lesson, publish,
      (role) => void previewRef.current.play(appRef.current.soundSet, role));
    let kit = makeKit();

    const start = async (resume: boolean) => {
      if (started) return;
      started = true;
      previewRef.current.unlock();
      const mine = kit;
      const undo = await lesson.begin(mine);
      // Skipped while the user's work was being put aside.
      if (closed || kit !== mine) { undo(); return; }
      restore = undo;
      const done = appRef.current.tutorialState[mode].completedSteps;
      const next = resume ? lesson.steps.findIndex((step) => !done.includes(step.id)) : 0;
      await mine.run(Math.max(0, next), (id) => appRef.current.completeTutorialStep(id));
      end(false);
    };
    const end = (skipped: boolean) => {
      kit.cancel();
      previewRef.current.stop();
      restore?.();
      restore = null;
      kit = makeKit();
      publish({ kind: "end", lesson, skipped });
    };
    const close = (completed: boolean) => {
      if (completed) appRef.current.finishModeTutorial();
      else appRef.current.skipModeTutorial();
    };

    void Promise.resolve(lesson.recover?.(kit)).then(() => {
      const { completedSteps } = appRef.current.tutorialState[mode];
      const resumable = completedSteps.length > 0 && lesson.steps.some((step) => !completedSteps.includes(step.id));
      publish({ kind: "intro", lesson, resumable });
    });

    // Something outside the lesson (a link, a widget) moved to another mode.
    let away = 0;
    const watch = setInterval(() => {
      away = appRef.current.currentMode === mode ? 0 : away + 1;
      if (away >= 4) close(false);
    }, 500);
    const back = Platform.OS === "android"
      ? BackHandler.addEventListener("hardwareBackPress", () => { end(true); return true; }) : null;

    return () => {
      clearInterval(watch);
      back?.remove();
      kit.cancel();
      previewRef.current.stop();
      setLessonScreen(null);
      closed = true;
      restore?.();
    };
  }, [mode]);

  return null;
}
