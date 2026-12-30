import { useCallback, useEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { Alert } from "@/lib/alert";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
  getMenuItemCloseTarget,
  type ActiveModal,
} from "@/lib/modal-routing";
import {
  TUTORIAL_CONTENT_VERSION,
  resetTutorialState,
  saveTutorialState,
  type TutorialMode,
  type TutorialState,
} from "@/lib/storage";
import type { ScoreDocument } from "@/lib/score-types";

type CoreMode = "beat" | "bar" | "note" | "score";

export interface UseScreenNavigationParams {
  setActiveModal: Dispatch<SetStateAction<ActiveModal>>;
  showSettings: boolean;
  showProfile: boolean;
  showAssistant: boolean;
  showTuningGuide: boolean;
  showSignalGen: boolean;
  showPracticeBook: boolean;
  showWorkUp: boolean;
  showFadeOut: boolean;
  showScheduledStart: boolean;
  showDrumKit: boolean;
  showPolygon: boolean;
  showEnsembleRoom: boolean;
  showMenu: boolean;
  showOnboarding: boolean;
  showReboot: boolean;
  setShowReboot: Dispatch<SetStateAction<boolean>>;
  coreMode: CoreMode;
  barModeRef: MutableRefObject<boolean>;
  handleBarModeChangeRef: MutableRefObject<(toBarMode: boolean) => void>;
  reopenSignalGenAfterTuningGuideRef: MutableRefObject<boolean>;
  tuningGuideOnSelectRef: MutableRefObject<((frequency: number) => void) | null>;
  playbackModeRef: MutableRefObject<string>;
  setScoreEditorDoc: Dispatch<SetStateAction<ScoreDocument | null>>;
  setScoreMode: (mode: "list" | "editor" | null) => void;
  setTutorialState: Dispatch<SetStateAction<TutorialState>>;
  tutorialModeRef: MutableRefObject<TutorialMode | null>;
  tutorialStateRef: MutableRefObject<TutorialState>;
  setTutorialMode: Dispatch<SetStateAction<TutorialMode | null>>;
}

export function useScreenNavigation(p: UseScreenNavigationParams) {
  const {
    setActiveModal, setScoreEditorDoc, setScoreMode, setTutorialState,
    setTutorialMode, setShowReboot,
  } = p;
  const settingsReturnModalRef = useRef<ActiveModal>(null);
  const menuItemReturnRef = useRef(false);
  const menuItemReturnGenerationRef = useRef(0);
  // The screen sets this for layers only it knows about, such as the open dial.
  const backInterceptorRef = useRef<(() => boolean) | null>(null);

  const markMenuItemReturn = useCallback(() => {
    menuItemReturnGenerationRef.current += 1;
    menuItemReturnRef.current = true;
  }, []);
  const clearMenuItemReturn = useCallback(() => {
    menuItemReturnGenerationRef.current += 1;
    menuItemReturnRef.current = false;
  }, []);
  const closeMenuItem = useCallback(() => {
    const target = getMenuItemCloseTarget(menuItemReturnRef.current);
    menuItemReturnGenerationRef.current += 1;
    menuItemReturnRef.current = false;
    setActiveModal(target);
  }, [setActiveModal]);
  const closeScoreMode = useCallback(() => {
    setScoreEditorDoc(null);
    setScoreMode(null);
    clearMenuItemReturn();
    setActiveModal("menu");
  }, [clearMenuItemReturn, setActiveModal, setScoreEditorDoc, setScoreMode]);
  const openExclusive = useCallback((modal: ActiveModal) => {
    p.tuningGuideOnSelectRef.current = null;
    if (modal === "polygon") p.playbackModeRef.current = "polygon";
    setActiveModal(modal);
  }, [p.playbackModeRef, setActiveModal, p.tuningGuideOnSelectRef]);

  // Polygon only borrows the clock. Left as "polygon" after closing, Beat would
  // keep playing each click by itself instead of one steady loop.
  const { showPolygon, coreMode, playbackModeRef } = p;
  useEffect(() => {
    if (!showPolygon && playbackModeRef.current === "polygon") playbackModeRef.current = coreMode;
  }, [showPolygon, coreMode, playbackModeRef]);

  const tutorialShouldShow = useCallback((mode: TutorialMode, state = p.tutorialStateRef.current) => {
    if (mode === "practice") return false;
    const entry = state[mode];
    return entry.contentVersion < TUTORIAL_CONTENT_VERSION
      || (entry.status !== "completed" && entry.status !== "skipped");
  }, [p.tutorialStateRef]);
  const openModeTutorial = useCallback((mode: TutorialMode, restart = false) => {
    if (restart) {
      const next = {
        ...p.tutorialStateRef.current,
        [mode]: { contentVersion: TUTORIAL_CONTENT_VERSION, status: "in_progress" as const, completedSteps: [] },
      };
      p.tutorialStateRef.current = next;
      setTutorialState(next);
      void saveTutorialState(next).catch(() => {});
    }
    p.tutorialModeRef.current = mode;
    setTutorialMode(mode);
  }, [setTutorialMode, setTutorialState, p.tutorialModeRef, p.tutorialStateRef]);
  const completeTutorialStep = useCallback((stepId: string) => {
    const mode = p.tutorialModeRef.current;
    if (!mode) return;
    const current = p.tutorialStateRef.current;
    const next = { ...current, [mode]: { ...current[mode], status: "in_progress" as const, contentVersion: TUTORIAL_CONTENT_VERSION, completedSteps: [...new Set([...current[mode].completedSteps, stepId])] } };
    p.tutorialStateRef.current = next;
    setTutorialState(next);
    void saveTutorialState(next).catch(() => {});
  }, [setTutorialState, p.tutorialModeRef, p.tutorialStateRef]);
  const finishModeTutorial = useCallback(() => {
    const mode = p.tutorialModeRef.current;
    if (!mode) return;
    const next = { ...p.tutorialStateRef.current, [mode]: { contentVersion: TUTORIAL_CONTENT_VERSION, status: "completed" as const, completedSteps: [...p.tutorialStateRef.current[mode].completedSteps] } };
    p.tutorialStateRef.current = next;
    setTutorialState(next);
    p.tutorialModeRef.current = null;
    setTutorialMode(null);
    void saveTutorialState(next).catch(() => {});
  }, [setTutorialMode, setTutorialState, p.tutorialModeRef, p.tutorialStateRef]);
  const skipModeTutorial = useCallback(() => {
    const mode = p.tutorialModeRef.current;
    if (!mode) return;
    const next = { ...p.tutorialStateRef.current, [mode]: { contentVersion: TUTORIAL_CONTENT_VERSION, status: "skipped" as const, completedSteps: [...p.tutorialStateRef.current[mode].completedSteps] } };
    p.tutorialStateRef.current = next;
    setTutorialState(next);
    p.tutorialModeRef.current = null;
    setTutorialMode(null);
    void saveTutorialState(next).catch(() => {});
  }, [setTutorialMode, setTutorialState, p.tutorialModeRef, p.tutorialStateRef]);
  const resetModeTutorials = useCallback(async () => {
    const next = await resetTutorialState();
    p.tutorialStateRef.current = next;
    setTutorialState(next);
  }, [setTutorialState, p.tutorialStateRef]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const onBack = () => {
      if (backInterceptorRef.current?.()) return true;
      if (p.showSettings) { setActiveModal(null); return true; }
      if (p.showProfile || p.showAssistant) { closeMenuItem(); return true; }
      if (p.showTuningGuide) {
        p.tuningGuideOnSelectRef.current = null;
        if (p.reopenSignalGenAfterTuningGuideRef.current) {
          p.reopenSignalGenAfterTuningGuideRef.current = false;
          setActiveModal("signalGen");
        } else setActiveModal(null);
        return true;
      }
      if (p.showSignalGen) { p.tuningGuideOnSelectRef.current = null; p.reopenSignalGenAfterTuningGuideRef.current = false; closeMenuItem(); return true; }
      if (p.showPracticeBook) { closeMenuItem(); return true; }
      if (p.showWorkUp) { closeMenuItem(); return true; }
      if (p.showFadeOut) { setActiveModal(null); return true; }
      if (p.showScheduledStart) { setActiveModal(null); return true; }
      if (p.showDrumKit) { closeMenuItem(); return true; }
      if (p.showPolygon || p.showEnsembleRoom) { closeMenuItem(); return true; }
      if (p.showMenu) { clearMenuItemReturn(); setActiveModal(null); return true; }
      if (p.showOnboarding) { setActiveModal(null); return true; }
      if (p.showReboot) { setShowReboot(false); return true; }
      if (p.coreMode === "score") { closeScoreMode(); return true; }
      if (p.barModeRef.current) { p.handleBarModeChangeRef.current(false); return true; }
      Alert.alert("앱 종료", "앱을 종료할까요?", [
        { text: "취소", style: "cancel" },
        { text: "종료", style: "destructive", onPress: () => BackHandler.exitApp() },
      ]);
      return true;
    };
    const sub = BackHandler.addEventListener("hardwareBackPress", onBack);
    return () => sub.remove();
  }, [
    clearMenuItemReturn,
    closeMenuItem,
    closeScoreMode,
    p.barModeRef,
    p.coreMode,
    p.handleBarModeChangeRef,
    p.reopenSignalGenAfterTuningGuideRef,
    setActiveModal,
    setShowReboot,
    p.showAssistant,
    p.showDrumKit,
    p.showFadeOut,
    p.showMenu,
    p.showOnboarding,
    p.showPolygon,
    p.showEnsembleRoom,
    p.showPracticeBook,
    p.showProfile,
    p.showReboot,
    p.showScheduledStart,
    p.showSettings,
    p.showSignalGen,
    p.showTuningGuide,
    p.showWorkUp,
    p.tuningGuideOnSelectRef,
  ]);

  return {
    settingsReturnModalRef, menuItemReturnRef, menuItemReturnGenerationRef, backInterceptorRef,
    markMenuItemReturn, clearMenuItemReturn, closeMenuItem, closeScoreMode,
    openExclusive, tutorialShouldShow, openModeTutorial,
    completeTutorialStep, finishModeTutorial, skipModeTutorial, resetModeTutorials,
  };
}