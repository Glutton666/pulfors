import { useSyncExternalStore } from "react";
import type { LessonView } from "./lesson";

export interface LessonScreen {
  view: LessonView;
  onStart: (resume: boolean) => void;
  onSkip: () => void;
  onNext: () => void;
  onHelp: () => void;
  onFinish: () => void;
  onNextLesson?: () => void;
}

let screen: LessonScreen | null = null;
/** Native modals cover the root overlay, so the innermost mounted layer draws. */
let layers: number[] = [];
let layerCount = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function setLessonScreen(next: LessonScreen | null): void {
  if (screen === next) return;
  screen = next;
  emit();
}
/** A lesson owns the screen: shortcuts and gestures outside it stay off. */
export const isLessonShown = () => screen !== null;
export const useLessonScreen = () => useSyncExternalStore(subscribe, () => screen, () => null);

export const nextLayerId = () => (layerCount += 1);
export function addLayer(id: number): () => void {
  layers = [...layers, id];
  emit();
  return () => { layers = layers.filter((other) => other !== id); emit(); };
}
export const useIsTopLayer = (id: number) =>
  useSyncExternalStore(subscribe, () => layers[layers.length - 1] === id, () => false);
