/**
 * Connects the lessons to the real screen: which view is where, what the
 * screen's private state is, and the few actions that live inside a component.
 * Lessons poll this, so publishing is a plain write and costs nothing while no
 * lesson is running.
 */
import type { PracticeEntry } from "@/lib/storage";

export interface TargetRect { x: number; y: number; width: number; height: number }
interface MeasurableView {
  measureInWindow?: (callback: (x: number, y: number, width: number, height: number) => void) => void;
}

const targets = new Map<string, MeasurableView>();
const targetRefs = new Map<string, (view: unknown) => void>();

/** Stable ref callback: `<View ref={tutorialTarget("play")} />`. */
export function tutorialTarget(id: string): (view: unknown) => void {
  let ref = targetRefs.get(id);
  if (!ref) {
    ref = (view) => {
      if (view) targets.set(id, view as MeasurableView);
      else targets.delete(id);
    };
    targetRefs.set(id, ref);
  }
  return ref;
}

export function measureView(view: MeasurableView | null | undefined): Promise<TargetRect | null> {
  return new Promise((resolve) => {
    if (!view?.measureInWindow) { resolve(null); return; }
    // A view that detaches mid-call never answers on native.
    const timeout = setTimeout(() => resolve(null), 200);
    view.measureInWindow((x, y, width, height) => {
      clearTimeout(timeout);
      resolve(width > 0 && height > 0 ? { x, y, width, height } : null);
    });
  });
}

export const measureTarget = (id: string) => measureView(targets.get(id));

export interface TutorialUi {
  timer: {
    open: boolean; mode: "stopwatch" | "timer"; duration: number; editing: boolean;
    state: "idle" | "countdown" | "running" | "finishing" | "paused";
  };
  bar: { drawerOpen: boolean; placing: string | null; blockFirst: number | null; blockEditing: boolean };
  note: { pickerOpen: boolean; picked: string[]; chooserOpen: boolean };
  /** Times of tap-tempo taps, newest last. */
  taps: number[];
  barSaves: number;
  noteSaves: number;
}

export const tutorialUi: TutorialUi = {
  timer: { open: false, mode: "stopwatch", duration: 180, editing: false, state: "idle" },
  bar: { drawerOpen: false, placing: null, blockFirst: null, blockEditing: false },
  note: { pickerOpen: false, picked: [], chooserOpen: false },
  taps: [], barSaves: 0, noteSaves: 0,
};

export interface TutorialActions {
  /** Puts the stopwatch/timer drawer in a known idle state. */
  setTimer?: (next: { open: boolean; mode: "stopwatch" | "timer"; seconds?: number }) => void;
  /** Slides the drawer open and leaves the clock as it is. */
  openTimer?: () => void;
  startTimer?: () => void;
  editTimer?: () => void;
  /** Leaves symbol placement and closes the drawer and the block dialog. */
  closeBarSymbols?: () => void;
  openBarSymbols?: () => void;
  openNotePicker?: () => void;
  closeNotePicker?: () => void;
}
export const tutorialActions: TutorialActions = {};

/** The note lesson brings its own two items so it works with an empty practice book. */
export const noteLessonContent: { active: boolean; sources: PracticeEntry[]; photo: string | null } = {
  active: false, sources: [], photo: null,
};
