import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Platform,
  Pressable,
  Modal,
  TextInput,
  Keyboard,
  KeyboardAvoidingView,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import Animated from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons, Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import { BeatIndicator } from "@/components/BeatIndicator";
import { PlaybackVisualContext } from "@/contexts/PlaybackVisualContext";
import type { BeatSlotSize } from "@/lib/beat-slot-layout";
import { LandscapeBeatSlot } from "@/components/LandscapeBeatSlot";
import { BpmSlider } from "@/components/BpmSlider";
import { EasterEggQuiz } from "@/components/EasterEggQuiz";
import { PitchQuizModal } from "@/components/PitchQuizModal";
import { SubdivisionBar, DragGhost } from "@/components/SubdivisionBar";
import { landscapeTimerTabWidth, StopwatchTimer } from "@/components/StopwatchTimer";
import { SettingsModal, type SettingsScope } from "@/components/SettingsModal";
import { ProfileModal } from "@/components/ProfileModal";
import { AppMaintenance } from "@/components/settings/AppMaintenance";
import { AssistantModal } from "@/components/AssistantModal";
import { SignalGeneratorModal, TuningGuideModal } from "@/components/SignalGeneratorModal";
import { PracticeBookModal } from "@/components/PracticeBookModal";
import { WorkUpOverviewModal } from "@/components/WorkUpOverviewModal";
import PracticeStatsGraph from "@/components/PracticeStatsGraph";
import { markAudioPlaying, markAudioStopped } from "@/lib/audio-lifecycle";
import { outputDelay } from "@/lib/output-delay";
import type { BeatType } from "@/lib/metronome-engine";
import { useIsMediaCountIn } from "@/lib/media-count-in";
import { useTheme } from "@/contexts/ThemeContext";
import { usePremium } from "@/contexts/PremiumContext";
import { AdBannerSlot } from "@/components/AdBannerSlot";
import { computeAdLayout, isAdSuppressed } from "@/lib/ad-layout-policy";
import { OnboardingModal } from "@/components/OnboardingModal";
import { ScoreListScreen } from "@/components/ScoreListScreen";
import { ScoreEditorScreen } from "@/components/ScoreEditorScreen";
import { LabScoreWorkspace, type LabScoreTab } from "@/components/lab-score/LabScoreWorkspace";
import { Alert } from "@/lib/alert";
import { trackEvent } from "@/lib/analytics";
import type { RhythmDocument } from "@/lib/rhythm-lab/types";
import { rhythmDocumentFromPracticeEntry } from "@/lib/rhythm-lab/storage";
import { ModeSwitcherDial } from "@/components/ModeSwitcherDial";
import type { ModeSwitcherDialHandle , ModeSlot } from "@/components/ModeSwitcherDial";
import { SafeAreaView } from "react-native-safe-area-context";
import { ModeIcon } from "@/components/ModeIcon";
import { MenuScreen } from "@/components/MenuScreen";
import { PolygonModeView } from "@/components/PolygonModeView";
import { EnsembleRoomPill, EnsembleRoomView } from "@/components/room/EnsembleRoomView";
import { RoomReceivedPrompt } from "@/components/room/RoomReceivedPrompt";
import { usePolygonMode } from "@/hooks/usePolygonMode";
import { useModeNavigationShortcuts } from "@/hooks/useModeNavigationShortcuts";
import { DrumKitModal } from "@/components/DrumKitModal";
import { ScheduledStartModal } from "@/components/ScheduledStartModal";
import { FadeOutModal } from "@/components/FadeOutModal";
import { usePlaybackKeepAwake } from "@/hooks/usePlaybackKeepAwake";
import { GoalCompletePopup } from "@/components/GoalCompletePopup";
import { NoteRecorderModal } from "@/components/NoteRecorderModal";
import { NoteNextHoldGauge } from "@/components/NoteNextHoldGauge";
import { NoteModeView } from "@/components/NoteModeView";
import { LessonLayer } from "@/components/tutorial/LessonLayer";
import { ModeLesson } from "@/components/tutorial/ModeLesson";
import { KeyboardShortcutsModal } from "@/components/KeyboardShortcutsModal";
import { NativeKeyboardHintOverlay } from "@/components/NativeKeyboardHintOverlay";
import {
  openTuningGuideFromSignalGen,
  closeTuningGuide,
  type SgTgState,
} from "@/lib/modal-routing";
import {
  computeBeatSettingsTopInset,
  computeBeatSettingsSideInset,
  shouldRenderModeSwitcherDial,
  MODE_HEADER_BASE_HORIZONTAL_PADDING,
  MODE_HEADER_TOP_PADDING,
  MODE_HEADER_ROW_HEIGHT,
  modeHeaderBodyTop,
} from "@/lib/mode-dial-logic";
import { loadPracticeBook, type FadeOutSettings, type SoundSet } from "@/lib/storage";
import {
  applyEntryToEngine as applyEntryToEngineCore,
  beatSubdivisionCounts as beatSubdivisionCountsPure,
} from "@/lib/index.helpers";
import { Radius, Spacing, FontSize } from "@/constants/tokens";
import { showPlayingNotification } from "@/lib/notification-controls";
import { addActivityLog, saveLoggingEnabled } from "@/lib/activity-log";
import { hasNoteSample } from "@/lib/note-samples";
import { combinePersisterStatuses, getPersistFailureBannerKey } from "@/lib/persist-status";
import AsyncStorage from "@/lib/profile-storage";
import type { useMetronomeScreen } from "@/hooks/useMetronomeScreen";
import { onAccentColor } from "@/lib/color-contrast";
import { appendRapidTap, isChordEasterEggTitle, type PitchQuizMode } from "@/lib/pitch-quiz";
import { stopAllScoreNotes } from "@/lib/score-audio";
import { invalidatePCMCachePrefix } from "@/lib/pcm-cache";
import * as Haptics from "expo-haptics";
import { useEasterEggGesture } from "@/hooks/useEasterEggGesture";
import { usesSharedEasterEggGesture } from "@/lib/easter-egg-gesture";
import { saveModeKeyBindings } from "@/lib/keyboard-bindings";
import { tutorialTarget, tutorialUi } from "@/lib/tutorial/bridge";
import type { LessonMode } from "@/lib/tutorial/lesson";
import type { PracticeBookMode } from "@/lib/practice-book-filter";
import type { StaffNotebook } from "@/lib/staff-notebook";
import { LandscapeMediaView } from "@/components/LandscapeMediaView";
import { barSideZoom, beatSideLayout, betweenBpmMarks, MIN_MEDIA_BETWEEN_MARKS } from "@/lib/landscape-side-layout";
import { ScaleZoomContext, zoomScale } from "@/lib/scale-zoom";
import { LandscapeMediaPicker } from "@/components/LandscapeMediaPicker";
import { BeatLandscapeCameraView } from "@/components/BeatLandscapeCameraView";
import { BeatReplayControls, BeatReplayVideo } from "@/components/BeatReplayView";
import { NoteRecordingCamera } from "@/components/NoteRecordingCamera";
import { setAppInUse } from "@/lib/app-icon";
import { useRoomState } from "@/lib/room/store";
import {
  CameraAnglePreviewModal,
  NoteRecordingSaveModal,
  ReplaySavePromptModal,
  TimelapseSaveModal,
} from "@/components/PracticeCameraModals";

type Props = ReturnType<typeof useMetronomeScreen>;

export function MetronomeScreenUI(props: Props) {
  const modeSwitcherDialRef = useRef<ModeSwitcherDialHandle>(null);
  const [mainHeaderHeight, setMainHeaderHeight] = useState(0);
  const [tuningCaptureRequest, setTuningCaptureRequest] = useState<{
    id: number; label: string; onCaptured: (frequency: number) => Promise<void>;
  } | null>(null);
  const tuningCaptureRequestRef = useRef(tuningCaptureRequest);
  const tuningCaptureIdRef = useRef(0);
  tuningCaptureRequestRef.current = tuningCaptureRequest;
  const modeDialTriggerRef = useRef<View>(null);
  const [isModeDialOpen, setIsModeDialOpen] = useState(false);
  const [showLabMenu, setShowLabMenu] = useState(false);
  const [labScoreTab, setLabScoreTab] = useState<LabScoreTab | null>(null);
  const notebookExitRef = useRef<((next: () => void) => void) | null>(null);
  const registerNotebookExit = useCallback((handler: ((next: () => void) => void) | null) => {
    notebookExitRef.current = handler;
  }, []);
  const [labRhythmDocument, setLabRhythmDocument] = useState<RhythmDocument>();
  const [labNotebookDocument, setLabNotebookDocument] = useState<StaffNotebook>();
  const rhythmReturnToBookRef = useRef(false);
  const [practiceBookFilter, setPracticeBookFilter] = useState<PracticeBookMode | undefined>(undefined);
  const practiceBookReturnRef = useRef<"score" | null>(null);

  const {
    styles, C, S, t, themeMode, language, insets, webTopInset, webBottomInset,
    isLandscape, windowWidth,
    rootViewRef, barAreaRef, handleBarAreaLayout, dialRef, stopwatchTimerRef, stopwatchTimerLandscapeRef, tempoTrainer,
    barScrollOffsetRef, beatStaffCellRectsRef, engineRef, togglePlayPauseRef, updateBpmRef, beatDenominatorRef,
    seamlessNextEntryRef, tuningGuideOnSelectRef, reopenSignalGenAfterTuningGuideRef,
    settingsReturnModalRef, featureStartRef, practiceStartRef, discardPracticeSession, startOrResumePracticeSession,
    handleNoteTogglePlayRef,
    bpm, beatsPerMeasure, beatDenominator, beatTypes, subdivisionPattern, beatSubdivisions,
    isPlaying, isPreparing, audioLifecycle, retryAudioRecovery, currentBeat, measureCount, activeSubNote, playbackVisualStore, progressInfo,
    layerProgressMap, halfTime,
    togglePlayPause, updateBpm, updateTimeSignature, handleBeatTypeChange, handleBeatStaffDelete,
    handleBeatSubdivisionChange, handleBeatDenominatorCycle, handleTapTempo,
    handleCircularSubdivisionCommit,
    handleReset, startMetronome, startScheduledMetronome, cancelScheduledMetronome, handleTimerExpired,
    beatSubdivisionCounts, beatDirection, setBeatDirection,
    isDragging, dragPos, dragPattern, dropTargetBeat,
    handleDragCancel,
    handlePatternChange, handleDragStart, handleDragMove, handleDragEnd,
    applyToAllBeats,
    showSubdivisionLongPressHint, setShowSubdivisionLongPressHint,
    activeModal, setActiveModal, openExclusive,
    markMenuItemReturn, clearMenuItemReturn, closeMenuItem, closeScoreMode, backInterceptorRef,
     showSettings, showProfile, showAssistant, showMenu, showSignalGen, showTuningGuide, showPracticeBook,
    showWorkUp, showOnboarding, showDrumKit, showScheduledStart,
     labUnlocked, unlockLab,
    showFadeOut, showPolygon, showEnsembleRoom,
    tutorialMode, openModeTutorial,
    volume, updateVolume, tonePosition, updateTonePosition, sampleVolume, updateSampleVolume,
    voiceCountLanguage, updateVoiceCountLanguage, soundSetOverlays, updateSoundSetOverlays,
    voiceCountOutput, updateVoiceCountOutput, voiceCountSpeaker, updateVoiceCountSpeaker,
    backgroundPlay, updateBackgroundPlay,
    playbackNotifications, updatePlaybackNotifications,
    autoResumeAfterInterruption, updateAutoResumeAfterInterruption,
    soundSet, updateSoundSet, previewSoundSet,
    layerSoundSets, setLayerSoundSets, layerSoundSetsRef,
    customSoundSets, setCustomSoundSets,
    flashMode, updateFlashMode, hapticMode, updateHapticMode,
    audioOffsetMs, updateAudioOffset, updateAudioOffsetInEveryMode, updateSoundSetInEveryMode, startOffsetMatch, stopOffsetMatch, hapticOffsetMs, updateHapticOffset, timerStopMode, updateTimerStopMode,
     loggingEnabled, setLoggingEnabled, username, updateUsername, primaryInstrumentId, updatePrimaryInstrumentId,
    roomTrackingActive, trackingRoomName, startRoomTracking, stopRoomTracking, discardRoomTracking,
    handleResetApp, handleOnboardingComplete,
    keyBindings, setKeyBindings, keyBindingsRef,
    showKbShortcuts, setShowKbShortcuts,
    showNativeKbHint, setShowNativeKbHint,
    showReboot, permissionRecoveryToast,
    easterEggActive, easterEggRevealBpm, easterEggGiveUpMode,
    easterEggShakeCount, easterEggSuccessCount, easterEggHintDirection, easterEggApplyBpm,
    handleEasterEggGuess, handleEasterEggToggleApplyBpm, handleEasterEggTrigger,
    handleEasterEggGiveUpRef,
    barMode, barBpm, setBarBpm, barBpmRef, handleBarBpmChange, handleBarModeChange, barLoopMode, setBarLoopMode,
     blockPlayMode, setBlockPlayMode, handleRandomBarPlay,
     randomBarSession, randomBarConfig, onRandomBarConfigChange, onRandomViewportCapacityChange,
    handleReplayRandomBarSession, handleSaveRandomBarSession, handleApplyRandomBarSession,
    handleReturnToOriginalBarList,
    barRepeats, loopBlocks,
    barStartBeat, setBarStartBeat,
    handleBarRepeatChange, handleBarMeterChange, handleLoopBlocksChange,
    handleBarReset, handleBarQuickSave, handleResetFlash,
    handleAddBar, handleDeleteBar, handleCopyBar, handleReorderBar, handleInsertBarAfter,
    barCellOpacity, setBarCellOpacity, barRowHeight, setBarRowHeight,
    barStaffNotation, setBarStaffNotation,
    beatStaffNotation: savedBeatStaffNotation, updateBeatStaffNotation,
    barMetronomeChannel, setBarMetronomeChannel, barMetronomeChannelRef,
    currentBarConfig,
    noteMode, handleEnterNoteMode, handleExitNoteMode,
    noteQueue, noteBarEntries, notePlayMode, noteCurrentIndex, noteIsPlaying, noteMeasureCount,
    setNotePlayMode,
    handleNoteAddToQueue, handleNoteRemoveFromQueue, handleNoteReorderQueue, handleNoteInsertNext,
    handleNoteTogglePlay, handleNotePlayFreeOnly, handleNoteScheduledStart, handleNoteCancelScheduledStart, noteNextButtonProps, noteNextHoldId, noteNextSwapped, updateNoteNextSwapped,
    noteNextPending,
    handleNoteSave, handleNoteReset, handleNoteQueueItemImageChange,
    handleNoteQueueItemVideoChange, noteVideoSession, noteUpcomingRandomIndices, seekNoteVideo, onNoteVideoDriver, onNoteVideoReading, handleCloseNoteVideo,
    handleNoteQueueNotebookLayout, queueNotebookView,
    handleNoteLoadPracticeSources, handleNoteSourceSelectionChange,
    noteSamples, noteSampleNames, noteSampleSources, noteSampleChannels, noteSampleVolumes, noteSampleSpeeds, noteSampleMetroChannels,
    recorderTarget, setRecorderTarget, recorderKeyboardActionsRef,
    handleNoteRecordRequest, handleNoteRecordSave, handleNoteRecordDelete, handleNoteRecordApplyPreviewBpm,
    scoreMode, setScoreMode, scoreEditorDoc, setScoreEditorDoc, scorePracticeBookRef,
    handleLinkedEntryChange,
    handleLoadPracticeEntry, handleSetPracticeNoteGoal,
    fadeOutPhase, fadeOutStatusText,
    startFadeOut,
    getPlaybackContext,
    landscapeReversed, setLandscapeReversed,
    barLandscapeReversed, setBarLandscapeReversed,
    showLandscapeImage, setShowLandscapeImage,
    landscapeMedia, landscapeMediaBusy, landscapeMediaReady, landscapeMediaError, landscapeDriverRef,
    pickLandscapeVideo, saveLandscapeLink, saveLandscapeMediaAttachment, cancelLandscapeMedia,
    practiceCamera, practiceCameraSettings, updatePracticeCameraSettings,
    landscapeImageModalVisible, setLandscapeImageModalVisible,
    landscapeContentType, setLandscapeContentType,
    landscapeStats, landscapeStatsLogs, formatStatMinutes,
    pickLandscapeImage, removeLandscapeImage,
    handleNativeKeyDown, handleNativeKeyUp, notebookOwnsKeyboardRef,
    flashOpacity, beatProgress, flashStyle, halfTimeFlashStyle, modeSlideStyle, fullScreenResetFlashStyle,
    currentMode, cycleToNextMode, switchToMode,
    completedGoalPopups, dismissGoalPopup,
    getClickPCMs, recordAudioActivity, captureAudioToneSnapshot, prepareTonePreview,
    polygonOnBeatRef,
    scheduleReRender, stopRenderedAudio, clearSamplePlayStates, resetPlaybackVisuals,
    notifyVoicePlayState, persistSettings, persistStatus, noteSamplePersistStatus,
    tempoLabel,
    // Additional state setters
    setIsPreparing, setIsPlaying,
    setBeatsPerMeasure, setBeatTypes, setBeatSubdivisions, setSubdivisionPattern,
    setFlashMode, setHapticMode,
    setBarMode, setBarRepeats, setLoopBlocks,
    // Refs for inline callbacks
    barModeRef, barConfigRef, dialConfigRef, barLoopModeRef, languageRef,
    // Window height
    windowHeight,
    // Beat mode quick save
    beatQuickSaveModalVisible,
    beatQuickSaveName,
    setBeatQuickSaveName,
    beatQuickSaveToast,
    handleBeatQuickSaveOpen,
    handleBeatQuickSaveCancel,
    handleBeatQuickSaveConfirm,
    allPlayersRef,
    outputOwner,
  } = props;
  useLayoutEffect(() => {
    if (!notebookOwnsKeyboardRef) return;
    notebookOwnsKeyboardRef.current = labScoreTab === "notebook";
    return () => { notebookOwnsKeyboardRef.current = false; };
  }, [labScoreTab, notebookOwnsKeyboardRef]);
  const isDesktopWeb = Platform.OS === "web" && S.isWideWebDesktop === true;
  // A paused or seeking video still owns the queue playback screen.
  const notePlaybackActive = noteMode && (noteIsPlaying || noteVideoSession !== null);
  const showMainModeHeader = !notePlaybackActive
    && activeModal === null
    && scoreMode === null
    && labScoreTab === null
    && !showLabMenu
    && !showMenu
    && !showPracticeBook
    && !showPolygon
    && !showSignalGen
    && !showWorkUp
    && !showTuningGuide
    && !showOnboarding
    && !showDrumKit
    && !showAssistant
    && !showScheduledStart
    && !showFadeOut
    && !showReboot;
  const mainHeaderRowHeight = MODE_HEADER_ROW_HEIGHT;
  const showBeatTimer = showMainModeHeader && currentMode === "beat" && !isModeDialOpen;
  useEffect(() => {
    if (!showMainModeHeader && !showSettings) cancelLandscapeMedia();
  }, [showMainModeHeader, showSettings, cancelLandscapeMedia]);
  const readNotebookClock = useCallback(() => {
    const engine = props.engineRef.current;
    return engine?.getIsRunning() ? { startMs: engine.getMeasureStartTime(), elapsedMs: engine.getMeasureElapsedMs() } : null;
  }, [props.engineRef]);

  // The lesson waits for onboarding, dialogs and the notebook to be out of the way.
  const lessonMode: LessonMode | null = tutorialMode !== null && tutorialMode !== "practice"
    && activeModal === null && labScoreTab === null ? tutorialMode : null;
  // The beat lesson teaches on the ring and its cells.
  const beatStaffNotation = savedBeatStaffNotation && lessonMode !== "beat";
  const replayLesson = (mode: LessonMode) => {
    settingsReturnModalRef.current = null;
    setActiveModal(null);
    void Promise.resolve(switchToMode(mode, "right")).then(() => openModeTutorial(mode, true));
  };

  const { nativeGestureHandlers: easterEggGestureHandlers } = useEasterEggGesture({
    enabled: lessonMode === null && !easterEggActive && usesSharedEasterEggGesture(currentMode, showPolygon),
    resetKey: currentMode,
    onTrigger: handleEasterEggTrigger,
  });
  const showSharedEasterEggQuiz = easterEggActive
    && usesSharedEasterEggGesture(currentMode, showPolygon);

  const isMediaCountIn = useIsMediaCountIn();
  // The TOT counter shows its own loading state for up to a minute; the banner would cover it.
  const [totStartPending, setTotStartPending] = useState(false);
  const startFromTotCounter = (at: Parameters<typeof startScheduledMetronome>[0]) => {
    setTotStartPending(true);
    void startScheduledMetronome(at).finally(() => setTotStartPending(false));
  };
  const playbackEditsLocked = isPlaying || isPreparing || noteIsPlaying;
  usePlaybackKeepAwake(playbackEditsLocked);
  // Members of an ensemble room would lose the connection, even before the first song.
  const roomOpen = useRoomState() !== null;
  const keepScreenOpen = playbackEditsLocked || roomOpen || !["idle", "error"].includes(practiceCamera.status);
  useEffect(() => {
    setAppInUse(keepScreenOpen);
    return () => setAppInUse(false);
  }, [keepScreenOpen]);
  const beatCameraRunning = practiceCamera.owner === "beat_timelapse" &&
    !["idle", "error"].includes(practiceCamera.status);
  const beatCameraVisible = beatCameraRunning &&
    (practiceCamera.status === "paused_replay" || practiceCamera.beatViewMode === "camera");
  // The preview lives in the landscape media panel. Without that panel the
  // metronome would start a recording nobody can see.
  const beatPreviewOpen = practiceCamera.owner === "beat_timelapse" && practiceCamera.status === "preview";
  const beatPreviewHidden = beatPreviewOpen && !(isLandscape && showLandscapeImage && !noteMode);
  const cancelCameraPreview = practiceCamera.cancelPreview;
  useEffect(() => {
    if (beatPreviewHidden) cancelCameraPreview();
  }, [beatPreviewHidden, cancelCameraPreview]);
  const beatReplay = practiceCamera.owner === "beat_timelapse" && practiceCamera.status === "paused_replay"
    ? practiceCamera.replaySelection
    : null;
  const beatReplayControls = beatReplay && (
    <BeatReplayControls
      replaySelection={beatReplay}
      onAdjustReplayRange={practiceCamera.adjustReplayRange}
      onToggleReplayClickOverlay={practiceCamera.toggleReplayClickOverlay}
      onAdjustReplayClickOffset={practiceCamera.adjustReplayClickOffset}
      onResetReplayClickOffset={practiceCamera.resetReplayClickOffset}
    />
  );
  // The replay covers the beat area. In bar mode and portrait that is the whole
  // width, so the controls go below the video there.
  const beatReplayControlsBeside = isLandscape && !barMode && showLandscapeImage;
  // Phones on their side: the full tool column is taller than the screen.
  const shortLandscape = isLandscape && !isDesktopWeb && windowHeight < 440;
  // Swapped, the media has the main area on the left and the beat dial or bar list joins the
  // controls on the right. Lessons point at the dial and the list, so they keep the default.
  // A running camera keeps its place: moving it would end the recording.
  const mediaMainWanted = (barMode ? barLandscapeReversed : landscapeReversed) && lessonMode === null;
  const mediaMainRef = useRef(mediaMainWanted);
  if (!beatCameraRunning) mediaMainRef.current = mediaMainWanted;
  const mediaMain = mediaMainRef.current && isLandscape && showLandscapeImage && !noteMode;
  const beatMediaMain = mediaMain && !barMode && !beatReplay;
  const beatLandscapeGutter = S.ms(16, 0.3);
  const beatLandscapeLeft = Math.max(beatLandscapeGutter, insets.left);
  // Room for the timer tab next to whatever reaches the left edge.
  const beatTimerTabGap = !isDesktopWeb && showBeatTimer
    ? Math.max(0, landscapeTimerTabWidth(insets.left, S) + 6 - beatLandscapeLeft)
    : 0;
  // Inside the app the view on screen is the camera itself: removing it for
  // "media view" would end the recording.
  const beatCameraKeptRunning = Platform.OS !== "web" && beatCameraRunning;
  const guardedBpmChange = useCallback((value: number) => {
    if (isPlaying || isPreparing || noteIsPlaying) return;
    updateBpm(value);
  }, [isPlaying, isPreparing, noteIsPlaying, updateBpm]);
  const guardedTapTempo = useCallback(() => {
    if (isPlaying || isPreparing || noteIsPlaying) return;
    handleTapTempo();
    if (lessonMode) tutorialUi.taps.push(Date.now());
  }, [handleTapTempo, isPlaying, isPreparing, lessonMode, noteIsPlaying]);
  const guardedTimeSignatureChange = useCallback((value: number) => {
    if (isPlaying || isPreparing || noteIsPlaying) return;
    updateTimeSignature(value);
  }, [isPlaying, isPreparing, noteIsPlaying, updateTimeSignature]);
  const guardedBarBpmChange = useCallback((value: number) => {
    if (isPlaying || isPreparing || noteIsPlaying) return;
    handleBarBpmChange(value);
  }, [handleBarBpmChange, isPlaying, isPreparing, noteIsPlaying]);
  const guardedDenominatorCycle = useCallback(() => {
    if (isPlaying || isPreparing || noteIsPlaying) return;
    handleBeatDenominatorCycle();
  }, [handleBeatDenominatorCycle, isPlaying, isPreparing, noteIsPlaying]);
  const { hasPremium, getAccess, requirePremium } = usePremium();
  const notebookAccess = getAccess("staffNotebook");
  const labAccess = getAccess("lab");
  const cameraAccess = getAccess("practiceCamera");

  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () => setIsKeyboardVisible(true));
    const hideSub = Keyboard.addListener("keyboardDidHide", () => setIsKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const adSuppressed = isAdSuppressed({
    hasPremium,
    isPlaying,
    noteIsPlaying,
    isAudioRecovering: audioLifecycle.phase !== "idle" && audioLifecycle.phase !== "playing",
    hasActiveVideoSession: noteVideoSession !== null,
    hasActiveCameraSession: practiceCamera.status !== "idle" && practiceCamera.status !== "error",
    isPreviewAudioActive: showSignalGen || showDrumKit || recorderTarget !== null,
    isKeyboardVisible,
    // Full-screen pages cover the banner too, and a covered ad must not show.
    hasBlockingModal: activeModal !== null || lessonMode !== null || showLabMenu
      || labScoreTab !== null || scoreMode !== null,
  });
  const adLayout = computeAdLayout({
    platformOS: Platform.OS,
    width: windowWidth,
    height: S.screenHeight,
    suppressed: adSuppressed,
    consentGranted: true,
    slotAvailable: true,
  });
  // The banner owns a strip right below the status bar. Everything placed from
  // the top of the screen moves down by this much, so nothing covers the ad.
  const [topAdHeight, setTopAdHeight] = useState(0);
  const adOffset = adLayout.mode === "top" ? topAdHeight : 0;
  // On tall screens the settings button reaches below the header row, onto the media's own buttons.
  const mediaMainTopGap = Math.max(0, computeBeatSettingsTopInset(S.screenHeight, isLandscape) + adOffset + 46 -
    modeHeaderBodyTop(insets.top + adOffset, mainHeaderHeight));
  // Below the header row and its settings button, so a message covers neither.
  const bodyTop = modeHeaderBodyTop(insets.top + adOffset, mainHeaderHeight);
  // With the media or a replay in the main area the old split stays: it needs the width there.
  const beatSideGrows = isLandscape && !barMode && !noteMode && !mediaMain && !beatReplay;
  const beatPaddingRight = isDesktopWeb ? 32 : Math.max(beatLandscapeGutter, insets.right);
  // Short phones: start beside the mode label instead of below it.
  const beatSideLift = beatSideGrows && shortLandscape ? bodyTop - insets.top - adOffset - MODE_HEADER_TOP_PADDING : 0;
  const beatSide = beatSideGrows
    ? beatSideLayout({
      S, isDesktopWeb, short: shortLandscape,
      innerWidth: Math.min(windowWidth, S.contentMaxWidth ?? windowWidth) -
        (isDesktopWeb ? 32 : beatLandscapeLeft) - beatPaddingRight,
      innerHeight: windowHeight - bodyTop + beatSideLift -
        (isDesktopWeb ? 24 : (insets.bottom || webBottomInset) + 8),
      paddingRight: beatPaddingRight,
      dialSideGap: beatTimerTabGap,
      hasMedia: showLandscapeImage,
      staffNotation: beatStaffNotation,
    })
    : { width: 0, zoom: 1 };
  const statusMessageTop = modeHeaderBodyTop(insets.top + adOffset, mainHeaderHeight) + mediaMainTopGap;

  const tutorialSwitchToMode = useCallback((mode: ModeSlot, direction: "left" | "right" = "right") => {
    if (mode === "notebook") {
      if (labScoreTab === "notebook" || isPlaying || isPreparing || noteIsPlaying) return;
      if (!requirePremium("staffNotebook")) return;
      practiceBookReturnRef.current = null;
      setPracticeBookFilter(undefined);
      clearMenuItemReturn();
      setLabRhythmDocument(undefined);
      setLabNotebookDocument(undefined);
      rhythmReturnToBookRef.current = false;
      setLabScoreTab("notebook");
      return switchToMode("beat", direction);
    }
    if (mode === "score") return;
    if (labScoreTab === "notebook") {
      const leave = () => {
        setLabScoreTab(null);
        setLabRhythmDocument(undefined);
        rhythmReturnToBookRef.current = false;
        clearMenuItemReturn();
        switchToMode(mode, direction);
      };
      if (notebookExitRef.current) notebookExitRef.current(leave);
      else leave();
      return;
    }
    if (showPracticeBook) {
      if (mode === "practice") return;
      practiceBookReturnRef.current = null;
      setPracticeBookFilter(undefined);
      clearMenuItemReturn();
    }
    return switchToMode(mode, direction);
  }, [switchToMode, showPracticeBook, clearMenuItemReturn, labScoreTab, isPlaying, isPreparing, noteIsPlaying, requirePremium]);

  const saveFailureBannerKey = getPersistFailureBannerKey(
    combinePersisterStatuses(persistStatus, noteSamplePersistStatus),
  );
  const [pitchQuizVisible, setPitchQuizVisible] = useState(false);
  const [pitchQuizMode, setPitchQuizMode] = useState<PitchQuizMode | null>(null);
  const [settingsScope, setSettingsScope] = useState<SettingsScope>("global");
  const rapidMicTapRef = useRef<number[]>([]);
  const pitchQuizEntryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopPlaybackForPitchQuiz = useCallback(() => {
    const engine = engineRef.current;
    if (engine?.getIsRunning()) engine.stop();
    stopRenderedAudio();
    stopAllScoreNotes();
    clearSamplePlayStates();
    resetPlaybackVisuals();
    setIsPlaying(false);
    markAudioStopped();
  }, [engineRef, stopRenderedAudio, clearSamplePlayStates, resetPlaybackVisuals, setIsPlaying]);

  const enterPitchQuiz = useCallback((mode: PitchQuizMode | null) => {
    stopPlaybackForPitchQuiz();
    // SignalGenerator와 게임 오버레이가 겹치지 않도록 단일 모달 상태를 먼저 비운다.
    clearMenuItemReturn();
    setActiveModal(null);
    if (pitchQuizEntryTimerRef.current) clearTimeout(pitchQuizEntryTimerRef.current);
    setPitchQuizVisible(false);
    // AnimatedModal은 visible=false 뒤에도 150ms 동안 native Modal을 유지한다.
    // 두 native Modal이 동시에 존재하면 iOS에서 새 모달이 입력을 받지 못할 수
    // 있으므로, 이전 모달의 exit animation이 끝난 뒤에만 퀴즈를 연다.
    pitchQuizEntryTimerRef.current = setTimeout(() => {
      pitchQuizEntryTimerRef.current = null;
      setPitchQuizMode(mode);
      setPitchQuizVisible(true);
    }, 180);
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [stopPlaybackForPitchQuiz, clearMenuItemReturn, setActiveModal]);

  const handleSignalMicTap = useCallback(() => {
    rapidMicTapRef.current = appendRapidTap(rapidMicTapRef.current, Date.now());
    if (rapidMicTapRef.current.length < 14) return false;
    rapidMicTapRef.current = [];
    enterPitchQuiz(null);
    return true;
  }, [enterPitchQuiz]);

  const handleScoreTitleSubmit = useCallback((title: string) => {
    if (!isChordEasterEggTitle(title)) return false;
    setScoreMode(null);
    enterPitchQuiz("chord");
    return true;
  }, [enterPitchQuiz, setScoreMode]);

  const closeScoreToLab = useCallback(() => {
    setShowLabMenu(true);
    closeScoreMode();
  }, [closeScoreMode]);

  const openMenuItem = (open: () => void) => {
    markMenuItemReturn();
    open();
  };

  const openScopedSettings = useCallback((scope: SettingsScope) => {
    if (isPlaying || isPreparing || noteIsPlaying || lessonMode) return;
    settingsReturnModalRef.current = null;
    setSettingsScope(scope);
    openExclusive("settings");
  }, [isPlaying, isPreparing, lessonMode, noteIsPlaying, openExclusive, settingsReturnModalRef]);

  const openMenuSettings = useCallback(() => {
    if (isPlaying || isPreparing || noteIsPlaying) return;
    settingsReturnModalRef.current = "menu";
    setSettingsScope("global");
    openExclusive("settings");
  }, [isPlaying, isPreparing, noteIsPlaying, openExclusive, settingsReturnModalRef]);

  const openScopedPracticeBook = useCallback((
    filter: PracticeBookMode,
    returnTo: "score",
  ) => {
    practiceBookReturnRef.current = returnTo;
    setPracticeBookFilter(filter);
    setActiveModal("practiceBook");
  }, [setActiveModal]);

  const closeSettings = useCallback(() => {
    const returnTo = settingsReturnModalRef.current;
    settingsReturnModalRef.current = null;
    setSettingsScope("global");
    setActiveModal(returnTo);
  }, [setActiveModal, settingsReturnModalRef]);

  const openModeDial = () => {
    // 사용자가 다이얼에서 새 모드를 고르면 메뉴 복귀 흐름을 벗어난다.
    if (labScoreTab !== "notebook") clearMenuItemReturn();
    modeSwitcherDialRef.current?.open();
  };
  const labMenuVisible = showMenu && showLabMenu && labScoreTab === null;
  // A lab tool can close straight to a mode. Left set, this would keep the
  // whole header (dial, timer handle, settings) hidden until the app restarts.
  useEffect(() => {
    if (showLabMenu && activeModal === null && scoreMode === null && labScoreTab === null) setShowLabMenu(false);
  }, [showLabMenu, activeModal, scoreMode, labScoreTab]);
  useEffect(() => {
    backInterceptorRef.current = () => {
      if (isModeDialOpen) modeSwitcherDialRef.current?.close();
      else if (labMenuVisible) setShowLabMenu(false);
      else return false;
      return true;
    };
    return () => { backInterceptorRef.current = null; };
  }, [backInterceptorRef, isModeDialOpen, labMenuVisible]);
  const handleNativeModeNavigation = useModeNavigationShortcuts({
    blocked: lessonMode !== null || isPreparing || (activeModal !== null && !["menu", "practiceBook"].includes(activeModal)),
    openDial: openModeDial,
    selectMode: (mode) => tutorialSwitchToMode(mode, "right"),
  });

  // ── 폴리곤 메트로놈 상태 ──────────────────────────────────────────────────
  const polygonMode = usePolygonMode({
    enabled: showPolygon,
    isPlaying,
    isPreparing,
    engineBeatCallbackRef: polygonOnBeatRef,
    bpm,
    getClockBpm: () => engineRef.current?.getBpm() ?? bpm,
    allPlayersRef,
    getClickPCMs,
    captureAudioToneSnapshot,
    recordAudioActivity,
    outputOwner,
    presentPulse: (type, show) => {
      const engine = engineRef.current;
      if (engine) engine.presentPulse(type, outputDelay.getRemembered() ?? 0, show);
      else show();
    },
  });

  type NativeKbViewProps = React.ComponentProps<typeof View> & {
    ref?: React.Ref<View>;
    focusable?: boolean;
    onKeyDown?: (e: { nativeEvent: { key: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean } }) => void;
    onKeyUp?: (e: { nativeEvent: { key: string } }) => void;
  };
  const KbView = View as React.ComponentType<NativeKbViewProps>;

  // Both entry points use the same data and actions, without nesting a modal.
  const profileSettingsProps = {
    username,
    onUsernameChange: updateUsername,
    primaryInstrumentId,
    onPrimaryInstrumentChange: updatePrimaryInstrumentId,
    roomTrackingActive,
    trackingRoomName,
    onStartRoomTracking: startRoomTracking,
    onStopRoomTracking: stopRoomTracking,
    onResetApp: handleResetApp,
    onShowOnboarding: () => openExclusive("onboarding"),
    onLabUnlocked: unlockLab,
  };

  // Native Modals own a separate presentation layer. Host the dial inside the
  // practice book while it is open, rather than closing the book to expose it.
  const modeSwitcherDial = shouldRenderModeSwitcherDial({
    practiceBookOpen: showPracticeBook,
    scoreMode,
    labScoreTab,
  }) ? (
    <ModeSwitcherDial
      ref={modeSwitcherDialRef}
      currentMode={showPracticeBook ? "practice" : labScoreTab === "notebook" ? "notebook" : currentMode}
      onSelectMode={tutorialSwitchToMode}
      topInset={Platform.OS === "web"
        ? webTopInset + adOffset
        : showPracticeBook ? insets.top : Math.max(insets.top, mainHeaderHeight - mainHeaderRowHeight - MODE_HEADER_TOP_PADDING)}
      // Attach to the screen edge, or below a top banner so it stays uncovered.
      topEdge={Platform.OS !== "web" && !showPracticeBook && adOffset > 0 ? insets.top + adOffset : 0}
      isLandscape={isLandscape}
      isPlaying={isPlaying}
      hideHandle
      onOpenChange={setIsModeDialOpen}
      returnFocusRef={modeDialTriggerRef}
      lockedModes={notebookAccess === "locked" ? ["notebook"] : undefined}
      disabledModes={notebookAccess === "unavailable" ? ["notebook"] : undefined}
    />
  ) : null;

  const landscapeMediaView = (
    <LandscapeMediaView media={landscapeMedia} driverRef={landscapeDriverRef}
      metronomePlaying={isPlaying}
      getCyclePosition={() => engineRef.current?.getCyclePosition() ?? null}
      editLocked={playbackEditsLocked}
      active={(showMainModeHeader || showSettings) && !landscapeImageModalVisible}
      onEdit={() => setLandscapeImageModalVisible(true)} error={landscapeMediaError} />
  );

  // A short window leaves the dial less room than its own size, and the ad takes more of it.
  const [compactDialRoom, setCompactDialRoom] = useState<{ width: number; height: number } | null>(null);
  const compactDialSlot: BeatSlotSize | undefined = S.isCompactPortrait && !barMode && compactDialRoom && compactDialRoom.height < S.dialSize
    ? { ...compactDialRoom, dial: Math.max(120, compactDialRoom.height) }
    : undefined;
  const renderBeatIndicator = (slotSize?: BeatSlotSize) => (
    <BeatIndicator
      beatsPerMeasure={beatsPerMeasure}
      currentBeat={currentBeat}
      isPlaying={isPlaying}
      isPreparing={isPreparing}
      onBeatsChange={guardedTimeSignatureChange}
      onTogglePlay={togglePlayPause}
      onPlayLongPress={scoreMode === null && !barMode ? handleBeatQuickSaveOpen : undefined}
      beatTypes={beatTypes}
      onBeatTypeChange={(index, type) => {
        if (playbackEditsLocked) return;
        handleBeatTypeChange(index, type);
      }}
      dropTargetBeat={dropTargetBeat}
      isPatternDragging={isDragging}
      beatSubdivisionCounts={beatSubdivisionCounts}
      dialRef={dialRef}
      barMode={barMode}
      onBarModeChange={handleBarModeChange}
      onOpenSettings={barMode ? () => openScopedSettings("bar") : undefined}
      beatSubdivisions={beatSubdivisions}
      onBeatSubdivisionChange={(...args) => {
        if (playbackEditsLocked) return;
        handleBeatSubdivisionChange(...args);
      }}
      activeSubNote={activeSubNote}
      barAreaRef={barAreaRef}
      onBarAreaLayout={handleBarAreaLayout}
      barRepeats={barRepeats}
      onBarRepeatChange={(beat, repeat) => {
        if (playbackEditsLocked) return;
        handleBarRepeatChange(beat, repeat);
      }}
      onBarMeterChange={(...args) => {
        if (playbackEditsLocked) return;
        handleBarMeterChange(...args);
      }}
      loopBlocks={loopBlocks}
      onLoopBlocksChange={(...args) => {
        if (playbackEditsLocked) return;
        handleLoopBlocksChange(...args);
      }}
      barLoopMode={barLoopMode}
      onBarLoopModeChange={(value) => {
        if (!playbackEditsLocked) setBarLoopMode(value);
      }}
      blockPlayMode={blockPlayMode}
      onBlockPlayModeChange={(value) => {
        if (!playbackEditsLocked) setBlockPlayMode(value);
      }}
      onRandomPlayRequest={handleRandomBarPlay}
      randomBarSession={randomBarSession}
      onRandomViewportCapacityChange={onRandomViewportCapacityChange}
      onReplayRandomBarSession={handleReplayRandomBarSession}
      onSaveRandomBarSession={handleSaveRandomBarSession}
      onApplyRandomBarSession={(...args) => {
        if (!playbackEditsLocked) handleApplyRandomBarSession(...args);
      }}
      onReturnToOriginalBarList={handleReturnToOriginalBarList}
      onBarScrollOffset={(offset) => { barScrollOffsetRef.current = offset; }}
      noteSamples={noteSamples}
      noteSampleNames={noteSampleNames}
      noteSampleSources={noteSampleSources}
      onNoteRecordRequest={lessonMode ? undefined : handleNoteRecordRequest}
      bpm={bpm}
      barBpm={barBpm}
      onBarBpmChange={guardedBarBpmChange}
      barStartBeat={barStartBeat}
      onBarStartBeatSelect={setBarStartBeat}
      progressInfo={progressInfo}
      layerProgressMap={layerProgressMap}
      measureCount={measureCount}
      onBarReset={() => {
        if (!playbackEditsLocked) handleBarReset();
      }}
      onBarQuickSave={handleBarQuickSave}
      onResetFlash={handleResetFlash}
      halfTime={halfTime}
      beatDenominator={beatDenominator}
      onDenominatorCycle={guardedDenominatorCycle}
      isLandscape={isLandscape}
      slotSize={slotSize}
      landscapeMediaMain={mediaMain}
      landscapeMediaPanel={isLandscape && barMode && showLandscapeImage ? landscapeMediaPanel : undefined}
      isDesktopWeb={isDesktopWeb}
      beatDirection={beatDirection}
      subdivisionBarElement={barMode ? (
        <SubdivisionBar
          pattern={subdivisionPattern}
          staffNotation={barStaffNotation}
          beatDenominator={beatDenominator}
          onPatternChange={(...args) => {
            if (!playbackEditsLocked) handlePatternChange(...args);
          }}
          onDragStart={(...args) => {
            if (!playbackEditsLocked) handleDragStart(...args);
          }}
          onDragMove={(...args) => {
            if (!playbackEditsLocked) handleDragMove(...args);
          }}
          onDragEnd={(...args) => {
            if (!playbackEditsLocked) handleDragEnd(...args);
          }}
          onDragCancel={(...args) => {
            if (!playbackEditsLocked) handleDragCancel(...args);
          }}
          onReset={() => {
            if (!playbackEditsLocked) handleReset();
          }}
          isPlaying={isPlaying}
          activeSubNote={activeSubNote}
          activeBeatPattern={isPlaying && currentBeat >= 0 ? (beatSubdivisions[String(currentBeat)] || null) : null}
          currentBeatType={isPlaying && currentBeat >= 0 ? (beatTypes[currentBeat] ?? "normal") : null}
        />
      ) : undefined}
      bpmSliderElement={!barMode && isLandscape ? (
        easterEggActive ? (
          <EasterEggQuiz
            onGuess={handleEasterEggGuess}
            revealBpm={easterEggRevealBpm}
            isGiveUp={easterEggGiveUpMode}
            shakeCount={easterEggShakeCount}
            successCount={easterEggSuccessCount}
            hintDirection={easterEggHintDirection}
            isLandscape={true}
            applyBpmSelected={easterEggApplyBpm}
            onToggleApplyBpm={handleEasterEggToggleApplyBpm}
          />
        ) : (
          <BpmSlider
            bpm={bpm}
            frameless
      onBpmChange={guardedBpmChange}
      onTapTempo={guardedTapTempo}
            onDenominatorCycle={guardedDenominatorCycle}
            isLandscape={true}
          />
        )
      ) : undefined}
      onEnterNoteMode={() => void handleEnterNoteMode()}
      onAddBar={(draft) => {
        if (playbackEditsLocked) return;
        handleAddBar(draft);
      }}
      onDeleteBar={(...args) => {
        if (!playbackEditsLocked) handleDeleteBar(...args);
      }}
      onCopyBar={(...args) => {
        if (!playbackEditsLocked) handleCopyBar(...args);
      }}
      onReorderBar={(...args) => {
        if (!playbackEditsLocked) handleReorderBar(...args);
      }}
      onInsertBarAfter={(...args) => {
        if (!playbackEditsLocked) handleInsertBarAfter(...args);
      }}
      tempoLabel={tempoLabel}
      soundSet={soundSet}
      onSoundSetChange={(ss) => {
        if (!playbackEditsLocked) updateSoundSet(ss as SoundSet);
      }}
      onPreviewSoundSet={previewSoundSet}
      layerSoundSets={layerSoundSets as Record<number, string>}
      onLayerSoundSetsChange={(val) => {
        if (playbackEditsLocked) return;
        const typed = val as Record<number, SoundSet>;
        for (const ss of Object.values(typed)) invalidatePCMCachePrefix(`click:${ss}:`);
        setLayerSoundSets(typed);
        layerSoundSetsRef.current = typed;
        persistSettings({ layerSoundSets: typed });
        scheduleReRender();
      }}
      customSoundSets={customSoundSets}
      onCustomSoundSetsChange={(configs) => {
        if (playbackEditsLocked) return;
        setCustomSoundSets(configs);
        invalidatePCMCachePrefix("click:");
      }}
      barCellOpacity={barCellOpacity}
      barRowHeight={barRowHeight}
      showStaffNotation={barStaffNotation}
      beatStaffNotation={beatStaffNotation}
      circularInputEnabled={currentMode === "beat" && activeModal === null && !isModeDialOpen && !showLabMenu}
      onCircularSubdivisionCommit={handleCircularSubdivisionCommit}
      subdivisionPattern={subdivisionPattern}
      beatStaffCellRectsRef={beatStaffCellRectsRef}
      onBeatStaffDelete={(...args) => {
        if (!playbackEditsLocked) handleBeatStaffDelete(...args);
      }}
      onEasterEggTrigger={lessonMode ? undefined : handleEasterEggTrigger}
      easterEggEnabled={!usesSharedEasterEggGesture(currentMode, showPolygon)}
    />
  );

  const panelZoom = mediaMain ? 1 : barMode ? barSideZoom(S) : beatSide.zoom;
  const P = zoomScale(S, panelZoom);
  // Phones and foldables have no width to spare: there the media keeps the whole column.
  const betweenMarks = betweenBpmMarks(S, beatSide.width, beatSide.zoom, shortLandscape);
  const beatMediaWidth = beatSideGrows && betweenMarks >= MIN_MEDIA_BETWEEN_MARKS &&
    (S.isTablet || (Platform.OS === "web" && !shortLandscape))
    ? betweenMarks
    : undefined;
  const landscapeMediaPanel = (
    <View style={{ flex: 1, minHeight: 0, width: "100%" as any }}>
      <View
        style={{
          width: "100%" as any,
          flexShrink: 0,
          flexDirection: "row" as const,
          alignItems: "center" as const,
          justifyContent: "space-between" as const,
          marginBottom: 4,
        }}
      >
        {/* Left edge opposite media selector: ON AIR + Camera/Media view toggle */}
        <View style={{ flexDirection: "row" as const, alignItems: "center" as const, gap: 6 }}>
          <Pressable
            testID="beat-on-air-button"
            disabled={cameraAccess === "unavailable"}
            onPress={() => {
              if (cameraAccess === "unavailable") return;
              // While recording this button only switches views, which is locked during play.
              if (beatCameraRunning && !beatPreviewOpen && playbackEditsLocked) return;
              if (!requirePremium("practiceCamera")) return;
              if (beatPreviewOpen) {
                practiceCamera.cancelPreview();
              } else if (
                practiceCamera.owner === "beat_timelapse" &&
                practiceCamera.status !== "idle" &&
                practiceCamera.status !== "error"
              ) {
                practiceCamera.toggleBeatViewMode();
              } else {
                void practiceCamera.openBeatPreview();
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={t("practiceCamera", "onAir")}
            accessibilityState={{ disabled: cameraAccess === "unavailable" }}
            style={{
              flexDirection: "row" as const,
              alignItems: "center" as const,
              gap: 4,
              paddingHorizontal: 8 * panelZoom,
              paddingVertical: 4 * panelZoom,
              borderRadius: 999,
              backgroundColor:
                cameraAccess === "unavailable"
                  ? C.surface
                  : cameraAccess === "allowed" &&
                      practiceCamera.owner === "beat_timelapse" &&
                      practiceCamera.status !== "idle" &&
                      practiceCamera.status !== "error"
                    ? (beatPreviewOpen ? "#B7791F" : "#E5484D")
                    : "rgba(0,0,0,0.55)",
              borderWidth: cameraAccess === "locked" || cameraAccess === "unavailable" ? 1 : 0,
              borderColor:
                cameraAccess === "unavailable"
                  ? C.border
                  : cameraAccess === "locked"
                    ? C.accent
                    : "transparent",
              opacity: cameraAccess === "unavailable" ? 0.45 : 1,
            }}
          >
            <Ionicons
              name={cameraAccess === "locked" || cameraAccess === "unavailable" ? "lock-closed" : "radio-button-on"}
              size={P.ms(12, 0.3)}
              color={
                cameraAccess === "unavailable"
                  ? C.textTertiary
                  : cameraAccess === "locked"
                    ? C.accent
                    : "#FFFFFF"
              }
            />
            <Text
              style={{
                color: cameraAccess === "unavailable" ? C.textTertiary : "#FFFFFF",
                fontSize: P.ms(10, 0.3),
                fontWeight: "800",
              }}
            >
              {t("practiceCamera", "onAir")}
            </Text>
          </Pressable>
          {practiceCamera.owner === "beat_timelapse" &&
            practiceCamera.status !== "idle" &&
            practiceCamera.status !== "error" &&
            practiceCamera.status !== "paused_replay" && (
              <Pressable
                testID="beat-camera-view-toggle"
                onPress={practiceCamera.toggleBeatViewMode}
                disabled={playbackEditsLocked}
                accessibilityRole="button"
                accessibilityState={{ disabled: playbackEditsLocked }}
                accessibilityLabel={t(
                  "practiceCamera",
                  practiceCamera.beatViewMode === "camera" ? "mediaView" : "cameraView",
                )}
                style={{
                  paddingHorizontal: 8 * panelZoom,
                  paddingVertical: 4 * panelZoom,
                  opacity: playbackEditsLocked ? 0.4 : 1,
                  borderRadius: 999,
                  backgroundColor: "rgba(0,0,0,0.55)",
                }}
              >
                <Text style={{ color: C.textSecondary, fontSize: P.ms(10, 0.3), fontWeight: "600" }}>
                  {t(
                    "practiceCamera",
                    practiceCamera.beatViewMode === "camera" ? "mediaView" : "cameraView",
                  )}
                </Text>
              </Pressable>
            )}
        </View>
        <View
          style={{
            flexShrink: 0,
            flexDirection: "row" as const,
            backgroundColor: "rgba(0,0,0,0.55)",
            borderRadius: 999,
            opacity: playbackEditsLocked ? 0.4 : 1,
            padding: Spacing.xxs,
            gap: Spacing.xxs,
          }}
        >
          <Pressable
            onPress={() => {
              setLandscapeContentType("photo");
              persistSettings({ landscapeContentType: "photo" });
            }}
            disabled={playbackEditsLocked}
            hitSlop={6}
            style={{
              paddingHorizontal: Spacing.sm * panelZoom,
              paddingVertical: Spacing.xs * panelZoom,
              borderRadius: 999,
              backgroundColor: landscapeContentType === "photo" ? C.accent : "transparent",
              alignItems: "center" as const,
              justifyContent: "center" as const,
            }}
            accessibilityRole="button"
            accessibilityLabel={t("a11y", "landscapePhotoMode")}
            accessibilityState={{ selected: landscapeContentType === "photo", disabled: playbackEditsLocked }}
          >
            <Ionicons
              name="image-outline"
              size={P.ms(14, 0.3)}
              color={landscapeContentType === "photo" ? onAccentColor(C.accent) : C.textSecondary}
            />
          </Pressable>
          <Pressable
            onPress={() => {
              setLandscapeContentType("stats");
              persistSettings({ landscapeContentType: "stats" });
            }}
            disabled={playbackEditsLocked}
            hitSlop={6}
            style={{
              paddingHorizontal: Spacing.sm * panelZoom,
              paddingVertical: Spacing.xs * panelZoom,
              borderRadius: 999,
              backgroundColor: landscapeContentType === "stats" ? C.accent : "transparent",
              alignItems: "center" as const,
              justifyContent: "center" as const,
            }}
            accessibilityRole="button"
            accessibilityLabel={t("a11y", "landscapeStatsMode")}
            accessibilityState={{ selected: landscapeContentType === "stats", disabled: playbackEditsLocked }}
          >
            <Ionicons
              name="stats-chart"
              size={P.ms(14, 0.3)}
              color={landscapeContentType === "stats" ? onAccentColor(C.accent) : C.textSecondary}
            />
          </Pressable>
        </View>
      </View>
      {beatReplay ? (
        beatReplayControlsBeside && <View style={{ flex: 1, justifyContent: "center" as const }}>{beatReplayControls}</View>
      ) : (beatCameraVisible || beatCameraKeptRunning) && (
        <View
          pointerEvents={beatCameraVisible ? "auto" : "none"}
          style={beatCameraVisible ? { flex: 1, minHeight: 0 } : { position: "absolute", width: 2, height: 2, opacity: 0, overflow: "hidden" }}
        >
          <BeatLandscapeCameraView
            status={practiceCamera.status}
            facing={practiceCameraSettings.facing}
            micEnabled={practiceCameraSettings.micEnabled}
            resolution={practiceCameraSettings.resolution}
            stream={practiceCamera.liveStream}
            videoElementRef={practiceCamera.videoElementRef}
            nativeCameraRef={practiceCamera.nativeCameraRef}
            onNativeCameraReady={practiceCamera.onNativeCameraReady}
            elapsedSec={practiceCamera.elapsedSec}
            frameCount={practiceCamera.frameCount}
            memoryWarning={practiceCamera.timelapseMemoryWarning}
            isMetronomePlaying={isPlaying}
            onStartFromPreview={practiceCamera.startBeatTimelapse}
            onTapPauseResume={practiceCamera.tapBeatCamera}
            onEnterReplay={practiceCamera.enterBeatReplay}
            onFinishTimelapse={practiceCamera.finishBeatTimelapse}
          />
        </View>
      )}
      {beatCameraVisible ? null : landscapeContentType === "photo" ? landscapeMediaView : (
        <View style={{ flex: 1, borderRadius: 10, overflow: "hidden" as const, backgroundColor: C.surface, borderWidth: 1, borderColor: C.overlay10, padding: 10, justifyContent: "center" as const }}>
          {!loggingEnabled ? (
            <Text style={{ color: C.textTertiary, fontSize: P.ms(11, 0.3), textAlign: "center" as const, fontFamily: "Inter_500Medium" }}>
              {t("settings", "statsNoLogs")}
            </Text>
          ) : landscapeStats.todayTotal === 0 && landscapeStats.weekTotal === 0 ? (
            <Text style={{ color: C.textTertiary, fontSize: P.ms(11, 0.3), textAlign: "center" as const, fontFamily: "Inter_500Medium" }}>
              {t("settings", "statsEmpty")}
            </Text>
          ) : (
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "baseline" as const }}>
                <Text style={{ color: C.textSecondary, fontSize: P.ms(10, 0.25), fontFamily: "Inter_500Medium", textTransform: "uppercase" as const, letterSpacing: 0.5 }}>
                  {t("settings", "statsTodayPractice")}
                </Text>
                <Text style={{ color: C.accent, fontSize: P.ms(20, 0.4), fontFamily: "SpaceGrotesk_700Bold" }}>
                  {formatStatMinutes(landscapeStats.todayTotal)}
                </Text>
              </View>
              <View style={{ flexDirection: "row" as const, gap: Spacing.sm }}>
                <View style={{ flex: 1, flexDirection: "row" as const, justifyContent: "space-between" as const, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, backgroundColor: C.overlay10, borderRadius: Radius.sm }}>
                  <Text style={{ color: C.textSecondary, fontSize: P.ms(10, 0.25), fontFamily: "Inter_500Medium" }}>{t("settings", "statsBeat")}</Text>
                  <Text style={{ color: C.text, fontSize: P.ms(11, 0.3), fontFamily: "SpaceGrotesk_500Medium" }}>{formatStatMinutes(landscapeStats.todayBeat)}</Text>
                </View>
                <View style={{ flex: 1, flexDirection: "row" as const, justifyContent: "space-between" as const, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, backgroundColor: C.overlay10, borderRadius: Radius.sm }}>
                  <Text style={{ color: C.textSecondary, fontSize: P.ms(10, 0.25), fontFamily: "Inter_500Medium" }}>{t("settings", "statsBar")}</Text>
                  <Text style={{ color: C.text, fontSize: P.ms(11, 0.3), fontFamily: "SpaceGrotesk_500Medium" }}>{formatStatMinutes(landscapeStats.todayBar)}</Text>
                </View>
              </View>
              <View style={{ flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, paddingTop: Spacing.xs, borderTopWidth: 1, borderTopColor: C.overlay10 }}>
                <Text style={{ color: C.textSecondary, fontSize: P.ms(10, 0.25), fontFamily: "Inter_500Medium", textTransform: "uppercase" as const, letterSpacing: 0.5 }}>
                  {t("settings", "statsWeekPractice")}
                </Text>
                <Text style={{ color: C.text, fontSize: P.ms(13, 0.3), fontFamily: "SpaceGrotesk_600SemiBold" }}>
                  {formatStatMinutes(landscapeStats.weekTotal)}
                </Text>
              </View>
              <View style={{ marginTop: Spacing.xs }}>
                <PracticeStatsGraph
                  logs={landscapeStatsLogs}
                  accentColor={C.accent}
                  borderColor={C.overlay10}
                  textColor={C.text}
                  textSecondary={C.textSecondary}
                  width={P.ms(240, 0.4)}
                  height={P.ms(60, 0.3)}
                  days={7}
                  lang={language}
                />
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );

  return (
    <PlaybackVisualContext.Provider value={playbackVisualStore ?? null}>
    <KbView
      ref={rootViewRef}
      style={styles.screen}
      focusable={Platform.OS !== "web" ? true : undefined}
      onKeyDown={Platform.OS !== "web" ? (e) => {
        if (!handleNativeModeNavigation(e.nativeEvent) && labScoreTab === null) handleNativeKeyDown(e.nativeEvent);
      } : undefined}
      onKeyUp={Platform.OS !== "web" && labScoreTab === null ? (e) => handleNativeKeyUp(e.nativeEvent) : undefined}
      {...easterEggGestureHandlers}
    >
      <StatusBar
        style={themeMode === "day" ? "dark" : "light"}
        hidden={notePlaybackActive && activeModal === null && Platform.OS !== "web"}
      />
      {isLandscape && !barMode && !noteMode && (
        <StopwatchTimer
          ref={stopwatchTimerLandscapeRef}
          visible={showBeatTimer}
          tempoTrainer={tempoTrainer}
          onScheduledStart={startFromTotCounter}
          onCancelScheduled={cancelScheduledMetronome}
          onOpenFadeOut={() => openExclusive("fadeOut")}
          onTimerExpired={handleTimerExpired}
          onStopRequested={handleTimerExpired}
          onStartMetronome={startMetronome}
          isMetronomePlaying={isPlaying}
          currentBeat={currentBeat}
          topInset={(insets.top || webTopInset) + adOffset}
          leftInset={insets.left}
          isLandscape
        />
      )}
      {labScoreTab !== null && (
        <View style={[StyleSheet.absoluteFillObject, {
          zIndex: 950, backgroundColor: C.background,
          paddingTop: labScoreTab === "notebook" ? modeHeaderBodyTop(insets.top, mainHeaderHeight) : insets.top,
          paddingBottom: insets.bottom,
        }]}>
          <LabScoreWorkspace initialTab={labScoreTab} initialDocument={labRhythmDocument} initialNotebook={labNotebookDocument}
            notebookKeyboardObscured={isModeDialOpen || (activeModal !== null && activeModal !== "menu") || showKbShortcuts || pitchQuizVisible}
            onChordQuiz={() => enterPitchQuiz("chord")}
            onTabChange={setLabScoreTab} onRegisterNotebookExit={registerNotebookExit} onClose={() => {
            setLabScoreTab(null);
            setLabRhythmDocument(undefined);
            if (rhythmReturnToBookRef.current) {
              rhythmReturnToBookRef.current = false;
              setActiveModal("practiceBook");
              return;
            }
            setShowLabMenu(true);
            setActiveModal("menu");
          }} />
        </View>
      )}

      {saveFailureBannerKey ? (
        <View
          pointerEvents="none"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          testID="storage-save-status"
          style={{
            position: "absolute",
            top: statusMessageTop,
            left: 16,
            right: 16,
            zIndex: 9999,
            backgroundColor: C.surface,
            borderRadius: 12,
            paddingVertical: 10,
            paddingHorizontal: 14,
            borderWidth: 1,
            borderColor: C.accent,
            alignItems: "center",
          }}
        >
          <Text style={{ color: C.text, fontSize: 14, fontWeight: "500" as const, textAlign: "center" }}>
            {t("storage", saveFailureBannerKey)}
          </Text>
        </View>
      ) : null}

      {/* ── 악보 모드 전체화면 오버레이 ── */}
      {scoreMode === "list" && (
        <Animated.View style={[StyleSheet.absoluteFillObject, { zIndex: 500, backgroundColor: C.background }, modeSlideStyle]}>
          <ScoreListScreen
            defaultBpm={bpm}
            onClose={closeScoreToLab}
            onTitleSubmit={handleScoreTitleSubmit}
            onOpenPracticeBook={() => openScopedPracticeBook("score", "score")}
            onOpenEditor={(doc) => {
              setScoreEditorDoc(doc);
              setScoreMode("editor");
            }}
          />
        </Animated.View>
      )}
      {scoreMode === "editor" && scoreEditorDoc && (
        <Animated.View style={[StyleSheet.absoluteFillObject, { zIndex: 500, backgroundColor: C.background }, modeSlideStyle]}>
          <ScoreEditorScreen
            doc={scoreEditorDoc}
            onBack={() => setScoreMode("list")}
            onClose={closeScoreToLab}
            onOpenPracticeBook={() => openScopedPracticeBook("score", "score")}
            onSaved={(updatedDoc) => {
              setScoreEditorDoc(updatedDoc);
              // 연습장 캐시 무효화 (저장된 연결 항목 반영)
              scorePracticeBookRef.current = [];
            }}
            onLinkedEntryChange={handleLinkedEntryChange}
          />
        </Animated.View>
      )}
      {permissionRecoveryToast ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: statusMessageTop + (saveFailureBannerKey ? 48 : 0),
            left: 16,
            right: 16,
            zIndex: 9999,
            backgroundColor: C.surface,
            borderRadius: 12,
            paddingVertical: 10,
            paddingHorizontal: 14,
            borderWidth: 1,
            borderColor: C.border,
            alignItems: "center",
          }}
        >
          <Text style={{ color: C.text, fontSize: 14, fontWeight: "500" as const }}>
            {permissionRecoveryToast}
          </Text>
        </View>
      ) : null}
      {audioLifecycle.phase !== "idle" && audioLifecycle.phase !== "playing" && !((isMediaCountIn || totStartPending || practiceCamera.status === "count_in") && audioLifecycle.phase === "preparing") ? (
        <View
          pointerEvents={audioLifecycle.phase === "recoveryFailed" ? "auto" : "none"}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          testID="audio-lifecycle-status"
          style={{
            position: "absolute",
            top: statusMessageTop + (saveFailureBannerKey ? 48 : 0),
            left: 16,
            right: 16,
            zIndex: 10000,
            backgroundColor: audioLifecycle.phase === "recoveryFailed" ? C.accent : C.surface,
            borderRadius: 12,
            paddingVertical: 10,
            paddingHorizontal: 14,
            borderWidth: 1,
            borderColor: C.border,
            alignItems: "center",
            gap: 6,
          }}
        >
          <Text style={{ color: audioLifecycle.phase === "recoveryFailed" ? onAccentColor(C.accent) : C.text, fontSize: 14, fontWeight: "600" as const }}>
            {t("main", `audioStatus${audioLifecycle.phase[0].toUpperCase()}${audioLifecycle.phase.slice(1)}` as any)}
          </Text>
          {audioLifecycle.phase === "recoveryFailed" ? (
            <Pressable
              onPress={() => void retryAudioRecovery()}
              accessibilityRole="button"
              accessibilityLabel={t("main", "audioRecoveryRetry")}
              testID="audio-recovery-retry"
              style={{ backgroundColor: C.surface, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 }}
            >
              <Text style={{ color: C.text, fontWeight: "700" as const }}>{t("main", "audioRecoveryRetry")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <LinearGradient
        colors={themeMode === "day" ? [C.background, C.background] : [C.background, "#0A0E14", C.background]}
        style={StyleSheet.absoluteFill}
      />
      {themeMode === "day" && (
        <LinearGradient
          colors={["rgba(255,255,255,0.6)", "rgba(255,255,255,0.2)", "transparent"]}
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: 180, zIndex: 0 }}
          pointerEvents="none"
        />
      )}

      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: C.accent,
            pointerEvents: "none" as const,
          },
          flashStyle,
        ]}
      />

        <View
          pointerEvents="box-none"
          style={{ position: "absolute", top: insets.top, left: insets.left, right: insets.right, zIndex: 10 }}
        >
          <AdBannerSlot placement="top" visible={adLayout.mode === "top"} onHeightChange={setTopAdHeight} />
        </View>
        {adLayout.mode === "sides" && (
          <>
            <View
              pointerEvents="box-none"
              style={{ position: "absolute", top: 0, bottom: 0, left: 0, zIndex: 10, justifyContent: "center" }}
            >
              <AdBannerSlot placement="left" visible />
            </View>
            <View
              pointerEvents="box-none"
              style={{ position: "absolute", top: 0, bottom: 0, right: 0, zIndex: 10, justifyContent: "center" }}
            >
              <AdBannerSlot placement="right" visible />
            </View>
          </>
        )}

      {isPlaying && fadeOutStatusText && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute" as const,
            top: statusMessageTop,
            alignSelf: "center" as const,
            backgroundColor: fadeOutPhase === "muted" ? "rgba(0,0,0,0.7)" : C.accent,
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: 12,
            zIndex: 20,
          }}
          testID="fade-out-status"
        >
          <Text style={{ color: fadeOutPhase === "muted" ? "#fff" : onAccentColor(C.accent), fontFamily: "SpaceGrotesk_600SemiBold", fontSize: FontSize.small }}>
            {fadeOutStatusText}
          </Text>
        </View>
      )}

      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: C.accent,
            pointerEvents: "none" as const,
            zIndex: 9999,
            alignItems: "center",
            justifyContent: "center",
          },
          halfTimeFlashStyle,
        ]}
      >
        <Text style={{
          fontFamily: "SpaceGrotesk_700Bold",
          fontSize: S.ms(96, 0.5),
          color: onAccentColor(C.accent),
          letterSpacing: 4,
        }}>
          {beatsPerMeasure}/{beatDenominator}
        </Text>
      </Animated.View>

      {/* 상단 중앙 고정 모드 레이블 — 탭하면 팬 다이얼 열기 (무대·악보·메뉴·연습장 중 숨김, 해당 화면 헤더에 자체 트리거 있음) */}
      {(showMainModeHeader || labScoreTab === "notebook") && (
        <SafeAreaView
          edges={["top", "left", "right"]}
          pointerEvents="box-none"
          testID="main-mode-header"
          onLayout={({ nativeEvent: { layout } }) => setMainHeaderHeight(layout.height)}
          style={{
            position: "absolute", top: 0, left: 0, right: 0,
            paddingTop: MODE_HEADER_TOP_PADDING + adOffset, paddingHorizontal: MODE_HEADER_BASE_HORIZONTAL_PADDING, zIndex: 99999,
          }}
        >
        <View pointerEvents="box-none" style={{ height: mainHeaderRowHeight }}>
      {showMainModeHeader && !noteMode && !barMode && !isModeDialOpen && (() => {
        const beatSettingsExtraOffset = Math.max(
          0,
          computeBeatSettingsSideInset(windowWidth, S.screenHeight, isLandscape) -
            MODE_HEADER_BASE_HORIZONTAL_PADDING,
        );
        const beatSettingsTopOffset = Math.max(
          0,
          computeBeatSettingsTopInset(S.screenHeight, isLandscape) -
            Math.max(0, insets.top) -
            MODE_HEADER_TOP_PADDING,
        );
        return (
        <Pressable
          onPress={() => openScopedSettings(barMode ? "bar" : "beat")}
          style={{
            position: "absolute",
            top: beatSettingsTopOffset,
            ...(isLandscape ? { left: beatSettingsExtraOffset } : { right: beatSettingsExtraOffset }),
            zIndex: 99999,
            width: 44,
            height: 44,
            borderRadius: 14,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: C.surface,
            borderWidth: 1,
            borderColor: C.border,
          }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t("settings", "title")}
          testID="open-beat-settings"
        >
          <Ionicons name="settings-outline" size={S.ms(19, 0.4)} color={C.textSecondary} />
        </Pressable>
        );
      })()}

      {(showMainModeHeader || labScoreTab === "notebook") && (
        <Pressable
          ref={modeDialTriggerRef}
          onPress={openModeDial}
          {...(Platform.OS === "web"
            ? ({ "aria-expanded": isModeDialOpen } as unknown as React.ComponentProps<typeof Pressable>)
            : {})}
          style={{
            position: "absolute",
            top: 0,
            alignSelf: "center" as const,
            minHeight: 44,
            zIndex: 99999,
            paddingHorizontal: 16,
            paddingVertical: 8,
            borderRadius: 28,
            flexDirection: "row" as const,
            alignItems: "center" as const,
            gap: 8,
            backgroundColor: "transparent",
            borderWidth: 0,
            borderColor: C.border,
            opacity: isModeDialOpen ? 0 : 1,
          }}
          pointerEvents={isModeDialOpen ? "none" : "auto"}
          hitSlop={labScoreTab === "notebook" ? 8 : 0}
          accessibilityRole="button"
          accessibilityLabel={Platform.OS === "web"
            ? `${t("switcher", "openDial")}: ${t("switcher", labScoreTab === "notebook" ? "notebook" : currentMode)}`
            : t("switcher", "openDial")}
          accessibilityHint={t("switcher", "triggerHint")}
          accessibilityState={{ expanded: isModeDialOpen }}
          accessibilityValue={{ text: t("switcher", labScoreTab === "notebook" ? "notebook" : currentMode) }}
          testID="mode-cycle-label"
        >
          <ModeIcon
            mode={labScoreTab === "notebook" ? "notebook" : currentMode}
            size={S.ms(20, 0.4)}
            color={C.accent}
          />
          <Text
            style={{
              fontFamily: "SpaceGrotesk_700Bold",
              fontSize: S.ms(18, 0.4),
              color: C.accent,
              letterSpacing: 1.2,
              textTransform: "uppercase" as const,
            }}
          >
            {labScoreTab === "notebook" ? (language === "ko" ? "오선 노트" : "Staff notebook")
              : t("switcher", currentMode as "beat" | "bar" | "score" | "note" | "practice" | "stage")}
          </Text>
        </Pressable>
      )}
        </View>
        </SafeAreaView>
      )}

      {/* 모드 다이얼 — D-탭 없이 텍스트 레이블이 트리거 */}
      {!showPracticeBook && modeSwitcherDial}


      {showMenu && labScoreTab === null && (
        <Animated.View style={[StyleSheet.absoluteFillObject, { zIndex: 400 }, modeSlideStyle]}>
          <MenuScreen
            topInset={insets.top}
            showLab={showLabMenu}
            onShowLabChange={setShowLabMenu}
            onOpenDial={openModeDial}
            onClose={() => {
              setShowLabMenu(false);
              clearMenuItemReturn();
              setActiveModal(null);
            }}
            onSettings={() => {
              trackEvent("tool_opened", { tool: "settings" });
              openMenuSettings();
            }}
            onProfile={() => openMenuItem(() => {
              trackEvent("tool_opened", { tool: "profile" });
              openExclusive("profile");
            })}
            onSignalGen={() => openMenuItem(() => {
              trackEvent("tool_opened", { tool: "signal_generator" });
              if (loggingEnabled) featureStartRef.current = { name: "signal_generator", start: Date.now() };
              openExclusive("signalGen");
            })}
            onWorkUp={() => openMenuItem(() => {
              trackEvent("tool_opened", { tool: "work_up" });
              openExclusive("workUp");
            })}
            onPolygon={() => {
              if (!requirePremium("lab")) return;
              openMenuItem(() => openExclusive("polygon"));
            }}
            onAssistant={() => {
              if (!requirePremium("lab")) return;
              openMenuItem(() => openExclusive("assistant"));
            }}
            onDrumKit={() => {
              if (!requirePremium("lab")) return;
              openMenuItem(() => openExclusive("drumKit"));
            }}
            onEnsembleRoom={() => {
              if (!requirePremium("lab")) return;
              openMenuItem(() => openExclusive("ensembleRoom"));
            }}
            labAccess={labAccess}
            onOpenLabLocked={() => requirePremium("lab")}
          />
        </Animated.View>
      )}

      <ProfileModal
        {...profileSettingsProps}
        visible={showProfile}
        onClose={closeMenuItem}
      />

      <AssistantModal visible={showAssistant} onClose={closeMenuItem} />

      <DrumKitModal
        visible={showDrumKit}
        onClose={closeMenuItem}
        onCustomSoundSetsChange={setCustomSoundSets}
      />

      {/* ── 폴리곤 메트로놈 전체화면 ── */}
      {showPolygon && (
        <View style={[StyleSheet.absoluteFillObject, { zIndex: 600 }]}>
          <PolygonModeView
            polygonMode={polygonMode}
            isPlaying={isPlaying}
            onClose={closeMenuItem}
            onTogglePlay={() => void togglePlayPauseRef.current?.()}
            bpm={bpm}
            onBpmChange={guardedBpmChange}
            onPreviewSoundSet={previewSoundSet}
          />
        </View>
      )}

      {showEnsembleRoom && (
        <EnsembleRoomView username={username} onClose={closeMenuItem} denominator={() => beatDenominatorRef.current} />
      )}
      {!showEnsembleRoom && !showMenu && (
        <EnsembleRoomPill
          onOpen={() => openExclusive("ensembleRoom")}
          // In beat and bar mode the tempo and play controls fill the bottom of the screen.
          position={!isLandscape && (currentMode === "beat" || currentMode === "bar")
            ? { top: statusMessageTop }
            : { bottom: insets.bottom + webBottomInset + 84 }}
        />
      )}

      <RoomReceivedPrompt username={username} />

      <FadeOutModal
        visible={showFadeOut}
        onClose={() => setActiveModal(null)}
        onStart={(settings: FadeOutSettings) => {
          setActiveModal(null);
          void startFadeOut(settings);
        }}
      />

      {showScheduledStart && (
        <ScheduledStartModal
          visible={showScheduledStart}
          onClose={() => setActiveModal(null)}
          bpm={noteMode && noteQueue[noteCurrentIndex] ? noteQueue[noteCurrentIndex].bpm : bpm}
          beatsPerMeasure={noteMode && noteQueue[noteCurrentIndex] ? noteQueue[noteCurrentIndex].beatsPerMeasure : beatsPerMeasure}
          onScheduled={({ start }) => {
            if (noteMode && noteQueue.length > 0) {
              handleNoteScheduledStart(start);
            } else {
              void startScheduledMetronome(start);
            }
          }}
          onCancelScheduled={() => {
            if (noteMode) {
              handleNoteCancelScheduledStart();
            } else {
              cancelScheduledMetronome();
            }
          }}
        />
      )}

      <LandscapeMediaPicker visible={landscapeImageModalVisible} media={landscapeMedia}
        busy={landscapeMediaBusy} ready={landscapeMediaReady} error={landscapeMediaError}
        onClose={() => setLandscapeImageModalVisible(false)} onPhoto={() => void pickLandscapeImage()}
        onVideo={() => void pickLandscapeVideo()} onLink={(link) => void saveLandscapeLink(link)}
        onSaveAttachment={(att) => void saveLandscapeMediaAttachment(att)}
        bpm={bpm} beatsPerMeasure={beatsPerMeasure} beatTypes={beatTypes}
        soundSet={soundSet} masterVolume={volume} denominator={beatDenominator}
        onRemove={removeLandscapeImage} />

      {Platform.OS !== "web" &&
        practiceCamera.owner === "note_normal" &&
        (practiceCamera.status === "recording" ||
          practiceCamera.status === "count_in" ||
          practiceCamera.status === "paused_background") && (
          <View
            pointerEvents="none"
            style={{ position: "absolute", width: 1, height: 1, opacity: 0.01, overflow: "hidden" }}
          >
            <NoteRecordingCamera
              cameraRef={practiceCamera.nativeCameraRef}
              facing={practiceCameraSettings.facing}
              micEnabled={practiceCameraSettings.micEnabled}
              onCameraReady={practiceCamera.onNativeCameraReady}
            />
          </View>
        )}

      <CameraAnglePreviewModal
        visible={(practiceCamera.status === "preview" && practiceCamera.owner === "note_normal") || practiceCamera.status === "error"}
        stream={practiceCamera.liveStream}
        facing={practiceCameraSettings.facing}
        micEnabled={practiceCameraSettings.micEnabled}
        nativeCameraRef={practiceCamera.nativeCameraRef}
        errorMessage={practiceCamera.errorMessage}
        onStart={practiceCamera.startNoteRecording}
        onCancel={practiceCamera.cancelPreview}
      />

      <ReplaySavePromptModal
        visible={practiceCamera.replaySavePromptVisible}
        error={practiceCamera.replaySaveError}
        onSaveYes={() => void practiceCamera.confirmReplaySave()}
        onSaveNo={practiceCamera.exitReplayWithoutSaving}
      />

      <TimelapseSaveModal
        pending={practiceCamera.pendingTimelapseSave}
        isMetronomePlaying={isPlaying}
        onStopMetronome={() => { if (isPlaying) togglePlayPause(); }}
        onToggleOverlay={practiceCamera.toggleTimelapseOverlay}
        onSave={() => void practiceCamera.exportAndSaveTimelapse()}
        onDiscard={practiceCamera.discardPendingTimelapse}
      />

      <NoteRecordingSaveModal
        pending={practiceCamera.pendingNoteSave}
        onSave={() => void practiceCamera.savePendingNoteVideo()}
        onDiscard={practiceCamera.discardPendingNoteVideo}
      />

      {/* SignalGeneratorModal은 항상 마운트 상태로 유지한다.
          TuningGuide로 전환 시 SignalGen을 visible=false로 잠시 숨긴 뒤
          TuningGuide 종료 후 재오픈할 때 내부 상태(주파수/파형/옥타브 등)를
          보존하기 위함이다. */}
      <SignalGeneratorModal
        visible={showSignalGen}
        captureRequest={tuningCaptureRequest ? {
          id: tuningCaptureRequest.id,
          label: tuningCaptureRequest.label,
          onCapture: async (frequency) => {
            const request = tuningCaptureRequestRef.current;
            if (!request || request.id !== tuningCaptureRequest.id) return;
            await request.onCaptured(frequency);
            if (tuningCaptureRequestRef.current?.id !== request.id) return;
            tuningCaptureRequestRef.current = null;
            setTuningCaptureRequest(null);
            setActiveModal("tuningGuide");
          },
          onCancel: () => {
            tuningCaptureRequestRef.current = null;
            setTuningCaptureRequest(null);
            setActiveModal("tuningGuide");
          },
        } : null}
        onClose={() => {
          if (tuningCaptureRequestRef.current) {
            tuningCaptureRequestRef.current = null;
            setTuningCaptureRequest(null);
            setActiveModal("tuningGuide");
            return;
          }
          // 사용자가 명시적으로 SignalGen을 닫으면 TG 재오픈 플래그도 클리어.
          reopenSignalGenAfterTuningGuideRef.current = false;
          tuningGuideOnSelectRef.current = null;
          if (loggingEnabled && featureStartRef.current?.name === "signal_generator") {
            const dur = Math.round((Date.now() - featureStartRef.current.start) / 1000);
            if (dur >= 2) addActivityLog({ type: "feature_usage", data: { feature: "signal_generator", duration: dur } });
            featureStartRef.current = null;
          }
          closeMenuItem();
        }}
        onOpenTuningGuide={(currentFreq, onSelectFreq) => {
          tuningGuideOnSelectRef.current = onSelectFreq;
          const next = openTuningGuideFromSignalGen({
            activeModal,
            reopenSignalGenAfterTuningGuide: reopenSignalGenAfterTuningGuideRef.current,
          } satisfies SgTgState);
          reopenSignalGenAfterTuningGuideRef.current = next.reopenSignalGenAfterTuningGuide;
          setActiveModal(next.activeModal);
        }}
        onMicTap={handleSignalMicTap}
      />

      <PitchQuizModal
        visible={pitchQuizVisible}
        initialMode={pitchQuizMode}
        onClose={() => {
          setPitchQuizVisible(false);
          setPitchQuizMode(null);
        }}
      />

      {recorderTarget !== null && (
      <NoteRecorderModal
        allowTts={barMode}
        visible={recorderTarget !== null}
        onClose={() => setRecorderTarget(null)}
        onSave={handleNoteRecordSave}
        onDelete={handleNoteRecordDelete}
        onApplyPreviewBpm={handleNoteRecordApplyPreviewBpm}
        beatIndex={recorderTarget?.beat ?? 0}
        subIndex={recorderTarget?.sub ?? 0}
        slotIndex={recorderTarget?.slot ?? 0}
        onSelectSlot={(slot) => setRecorderTarget((target) => target ? { ...target, slot } : target)}
        slotHasSample={(slot) => {
          const base = `${recorderTarget?.beat ?? 0}-${recorderTarget?.sub ?? 0}`;
          const key = slot === 0 ? base : `${base}~${slot}`;
          return Boolean(noteSamples[key]);
        }}
        hasExisting={recorderTarget ? Boolean(noteSamples[`${recorderTarget.beat}-${recorderTarget.sub}${recorderTarget.slot ? `~${recorderTarget.slot}` : ""}`]) : false}
        existingUri={recorderTarget ? noteSamples[`${recorderTarget.beat}-${recorderTarget.sub}${recorderTarget.slot ? `~${recorderTarget.slot}` : ""}`] : undefined}
        existingSource={recorderTarget ? noteSampleSources[`${recorderTarget.beat}-${recorderTarget.sub}${recorderTarget.slot ? `~${recorderTarget.slot}` : ""}`] : undefined}
        existingName={recorderTarget ? (noteSampleNames[`${recorderTarget.beat}-${recorderTarget.sub}${recorderTarget.slot ? `~${recorderTarget.slot}` : ""}`] || "") : ""}
        existingChannel={recorderTarget ? (noteSampleChannels[`${recorderTarget.beat}-${recorderTarget.sub}${recorderTarget.slot ? `~${recorderTarget.slot}` : ""}`] ?? "both") : "both"}
        existingVolume={recorderTarget ? (noteSampleVolumes[`${recorderTarget.beat}-${recorderTarget.sub}${recorderTarget.slot ? `~${recorderTarget.slot}` : ""}`] ?? 1) : 1}
        existingSpeed={recorderTarget ? (noteSampleSpeeds[`${recorderTarget.beat}-${recorderTarget.sub}${recorderTarget.slot ? `~${recorderTarget.slot}` : ""}`] ?? 1) : 1}
        existingMetronomeChannel={noteSampleMetroChannels[String(recorderTarget?.beat ?? 0)] ?? "both"}
        bpm={bpm}
        beatsPerMeasure={beatsPerMeasure}
        soundSet={soundSet.startsWith("custom") ? "classic" : soundSet as any}
        keyboardActionsRef={recorderKeyboardActionsRef}
      />
      )}

      {/* TuningGuideModal — SignalGeneratorModal 외부(앱 루트 레벨)에서 단독 렌더링하여
          네이티브 Modal 중첩(ghost 입력 차단) 문제를 방지한다. */}
      <TuningGuideModal
        visible={showTuningGuide}
        onRequestCapture={(label, onCaptured) => {
          const request = { id: ++tuningCaptureIdRef.current, label, onCaptured };
          tuningCaptureRequestRef.current = request;
          setTuningCaptureRequest(request);
          setActiveModal("signalGen");
        }}
        onClose={() => {
          tuningGuideOnSelectRef.current = null;
          // closeTuningGuide 가 재오픈 플래그를 보고 다음 activeModal 을 결정한다.
          const next = closeTuningGuide({
            activeModal,
            reopenSignalGenAfterTuningGuide: reopenSignalGenAfterTuningGuideRef.current,
          } satisfies SgTgState);
          reopenSignalGenAfterTuningGuideRef.current = next.reopenSignalGenAfterTuningGuide;
          setActiveModal(next.activeModal);
        }}
        onSelectFreq={(freq) => {
          // SignalGen이 닫혀 있어도 콜백 자체는 호출한다.
          if (tuningGuideOnSelectRef.current) {
            tuningGuideOnSelectRef.current(freq);
          }
          tuningGuideOnSelectRef.current = null;
          const next = closeTuningGuide({
            activeModal,
            reopenSignalGenAfterTuningGuide: reopenSignalGenAfterTuningGuideRef.current,
          } satisfies SgTgState);
          reopenSignalGenAfterTuningGuideRef.current = next.reopenSignalGenAfterTuningGuide;
          setActiveModal(next.activeModal);
        }}
        lang={language as "ko" | "en"}
        accentColor={C.accent}
        accentDim={C.accentDim}
      />

      {showPracticeBook && (
      <PracticeBookModal
        visible={showPracticeBook}
        fixedFilter={practiceBookFilter}
        dialOverlay={modeSwitcherDial}
        onOpenDial={() => modeSwitcherDialRef.current?.open()}
        onClose={() => {
          if (isModeDialOpen) {
            modeSwitcherDialRef.current?.close();
            return;
          }
          const returnTo = practiceBookReturnRef.current;
          practiceBookReturnRef.current = null;
          setPracticeBookFilter(undefined);
          if (returnTo === "score") {
            setActiveModal(null);
          } else {
            closeMenuItem();
          }
          if (loggingEnabled && featureStartRef.current?.name === "practice_note") {
            const dur = Math.round((Date.now() - featureStartRef.current.start) / 1000);
            if (dur >= 2) addActivityLog({ type: "feature_usage", data: { feature: "practice_note", duration: dur } });
            featureStartRef.current = null;
          }
        }}
        onLoad={(entry) => {
          if (entry.mode === "rhythm") {
            try {
              setLabNotebookDocument(undefined);
              setLabRhythmDocument(rhythmDocumentFromPracticeEntry(entry));
              rhythmReturnToBookRef.current = true;
              setLabScoreTab("rhythm");
            } catch (error) {
              Alert.alert(t("settings", "error"), error instanceof Error ? error.message : String(error));
            }
          } else {
            handleLoadPracticeEntry(entry);
          }
        }}
        onSetGoal={handleSetPracticeNoteGoal}
        onOpenNotebook={(notebook) => {
          if (notebookAccess === "locked") {
            requirePremium("staffNotebook");
            return;
          }
          if (notebookAccess === "unavailable") {
            Alert.alert(t("premium", "appOnlyNoticeTitle"), t("premium", "appOnlyNoticeBody"));
            return;
          }
          practiceBookReturnRef.current = null;
          setPracticeBookFilter(undefined);
          clearMenuItemReturn();
          setLabRhythmDocument(undefined);
          rhythmReturnToBookRef.current = false;
          setLabNotebookDocument(notebook);
          setLabScoreTab("notebook");
          setActiveModal(null);
        }}
        currentConfig={currentBarConfig}
        username={username}
        onOpenScore={(scoreId) => {
          practiceBookReturnRef.current = null;
          setPracticeBookFilter(undefined);
          setActiveModal(null);
          import("@/lib/score-storage").then(({ loadScore }) => {
            loadScore(scoreId).then((scoreDoc) => {
              if (scoreDoc) {
                setScoreEditorDoc(scoreDoc);
                setScoreMode("editor");
              }
            });
          });
        }}
      />
      )}

      {showOnboarding && (
      <OnboardingModal
        visible={showOnboarding}
        onComplete={handleOnboardingComplete}
        beatStaffNotation={beatStaffNotation}
        onBeatStaffNotationChange={updateBeatStaffNotation}
        soundSet={soundSet}
        onSoundSetChange={updateSoundSetInEveryMode}
        prepareTonePreview={prepareTonePreview}
        match={{
          playing: isPlaying, preparing: isPreparing, beat: currentBeat,
          start: startOffsetMatch, stop: stopOffsetMatch,
          audioOffsetMs, hapticOffsetMs,
          onAudioOffsetChange: updateAudioOffsetInEveryMode,
          onHapticOffsetChange: updateHapticOffset,
        }}
        engineRef={engineRef}
      />
      )}

      <ModeLesson app={props} mode={lessonMode} />
      <LessonLayer />

      <Animated.View
        pointerEvents="none"
        style={[{
          position: "absolute",
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: C.danger,
          zIndex: 9998,
        }, fullScreenResetFlashStyle]}
      />

      {showReboot && (
        <View style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: "#0D1117",
          justifyContent: "center",
          alignItems: "center",
          zIndex: 9999,
        }}>
          <Ionicons name="refresh" size={S.ms(36, 0.4)} color={C.accent} />
          <Text style={{
            color: "#8B949E",
            fontSize: 14,
            marginTop: 12,
            fontFamily: "SpaceGrotesk_400Regular",
          }}>{t("main", "rebooting")}</Text>
        </View>
      )}

      {showWorkUp && (
      <WorkUpOverviewModal
        visible={showWorkUp}
        onClose={closeMenuItem}
        loggingEnabled={loggingEnabled}
        roomTrackingActive={roomTrackingActive}
        trackingRoomName={trackingRoomName}
        onStartRoomTracking={startRoomTracking}
        onStopRoomTracking={stopRoomTracking}
        username={username}
        onActivityDataCleared={() => {
          discardPracticeSession();
          discardRoomTracking();
          featureStartRef.current = null;
          setLoggingEnabled(false);
        }}
      />
      )}

      {showSettings && (
      <SettingsModal
        visible={showSettings}
        scope={settingsScope}
        profileContent={settingsScope === "global"
          ? <AppMaintenance onResetApp={handleResetApp} onShowOnboarding={() => openExclusive("onboarding")} onShowLesson={replayLesson} />
          : undefined}
        practiceBookContent={
          settingsScope === "beat" || settingsScope === "bar" || settingsScope === "note"
            ? (
              <PracticeBookModal
                embedded
                visible={showSettings}
                fixedFilter={settingsScope}
                onClose={closeSettings}
                onLoad={(entry) => {
                  handleLoadPracticeEntry(entry);
                }}
                onSetGoal={handleSetPracticeNoteGoal}
                currentConfig={currentBarConfig}
                username={username}
              />
            )
            : undefined
        }
        onClose={closeSettings}
        volume={volume}
        onVolumeChange={(value) => {
          if (!playbackEditsLocked) updateVolume(value);
        }}
        tonePosition={tonePosition}
        labUnlocked
        voiceCountLanguage={voiceCountLanguage}
        voiceCountOutput={voiceCountOutput}
        voiceCountSpeaker={voiceCountSpeaker}
        onVoiceCountOutputChange={value => { if (!playbackEditsLocked) updateVoiceCountOutput(value); }}
        onVoiceCountSpeakerChange={value => { if (!playbackEditsLocked) updateVoiceCountSpeaker(value); }}
        soundSetOverlays={soundSetOverlays}
        onVoiceCountLanguageChange={value => { if (!playbackEditsLocked) updateVoiceCountLanguage(value); }}
        onSoundSetOverlaysChange={value => { if (!playbackEditsLocked) updateSoundSetOverlays(value); }}
        prepareTonePreview={prepareTonePreview}
        onTonePositionChange={(value) => {
          if (!playbackEditsLocked) updateTonePosition(value);
        }}
        sampleVolume={sampleVolume}
        onSampleVolumeChange={(value) => {
          if (!playbackEditsLocked) updateSampleVolume(value);
        }}
        backgroundPlay={backgroundPlay}
        onBackgroundPlayChange={updateBackgroundPlay}
        playbackNotifications={playbackNotifications}
        onPlaybackNotificationsChange={updatePlaybackNotifications}
        autoResumeAfterInterruption={autoResumeAfterInterruption}
        onAutoResumeAfterInterruptionChange={updateAutoResumeAfterInterruption}
        soundSet={soundSet}
        onSoundSetChange={(value) => {
          if (!playbackEditsLocked) updateSoundSet(value);
        }}
        layerSoundSets={layerSoundSets}
        onLayerSoundSetsChange={(val) => {
          if (playbackEditsLocked) return;
          for (const ss of Object.values(val)) invalidatePCMCachePrefix(`click:${ss}:`);
          setLayerSoundSets(val);
          layerSoundSetsRef.current = val;
          persistSettings({ layerSoundSets: val });
          scheduleReRender();
        }}
        flashMode={flashMode}
        onFlashModeChange={updateFlashMode}
        hapticMode={hapticMode}
        onHapticModeChange={updateHapticMode}
        audioOffsetMs={audioOffsetMs}
        onAudioOffsetChange={updateAudioOffset}
        hapticOffsetMs={hapticOffsetMs}
        onHapticOffsetChange={updateHapticOffset}
        timerStopMode={timerStopMode}
        onTimerStopModeChange={updateTimerStopMode}
        loggingEnabled={loggingEnabled}
        onLoggingEnabledChange={(val) => {
          if (!val) {
            discardPracticeSession();
            discardRoomTracking();
          }
          setLoggingEnabled(val);
          saveLoggingEnabled(val);
        }}
        username={username}
        onUsernameChange={updateUsername}
        roomTrackingActive={roomTrackingActive}
        trackingRoomName={trackingRoomName}
        onStartRoomTracking={startRoomTracking}
        onStopRoomTracking={stopRoomTracking}
        onResetApp={handleResetApp}
        customSoundSets={customSoundSets}
        onCustomSoundSetsChange={(configs) => {
          if (playbackEditsLocked) return;
          setCustomSoundSets(configs);
          invalidatePCMCachePrefix("click:");
        }}
        noteNextSwapped={noteNextSwapped}
        onNoteNextSwappedChange={updateNoteNextSwapped}
        landscapeReversed={landscapeReversed}
        onLandscapeReversedChange={(val) => {
          setLandscapeReversed(val);
          persistSettings({ landscapeReversed: val });
        }}
        barLandscapeReversed={barLandscapeReversed}
        onBarLandscapeReversedChange={(val) => {
          setBarLandscapeReversed(val);
          persistSettings({ barLandscapeReversed: val });
        }}
        practiceCameraSettings={cameraAccess === "allowed" ? practiceCameraSettings : undefined}
        onPracticeCameraSettingsChange={cameraAccess === "allowed" ? updatePracticeCameraSettings : undefined}
        showLandscapeImage={showLandscapeImage}
        onShowLandscapeImageChange={(val) => {
          setShowLandscapeImage(val);
          persistSettings({ showLandscapeImage: val });
        }}
        beatDirection={beatDirection}
        onBeatDirectionChange={(val) => {
          setBeatDirection(val);
          persistSettings({ beatDirection: val });
        }}
        barMetronomeChannel={barMetronomeChannel}
        onBarMetronomeChannelChange={(val) => {
          setBarMetronomeChannel(val);
          barMetronomeChannelRef.current = val;
          persistSettings({ barMetronomeChannel: val });
          scheduleReRender();
        }}
        barCellOpacity={barCellOpacity}
        onBarCellOpacityChange={(val) => {
          setBarCellOpacity(val);
          persistSettings({ barCellOpacity: val });
        }}
        barRowHeight={barRowHeight}
        onBarRowHeightChange={(val) => {
          setBarRowHeight(val);
          persistSettings({ barRowHeight: val });
        }}
        barStaffNotation={barStaffNotation}
        onBarStaffNotationChange={(val) => {
          setBarStaffNotation(val);
          persistSettings({ barStaffNotation: val });
        }}
        beatStaffNotation={beatStaffNotation}
        onBeatStaffNotationChange={updateBeatStaffNotation}
        randomBarConfig={randomBarConfig}
        onRandomBarConfigChange={onRandomBarConfigChange}
        onEnterNoteMode={() => void handleEnterNoteMode()}
        onShowOnboarding={() => openExclusive("onboarding")}
        keyBindings={keyBindings}
        onKeyBindingsChange={(kb) => {
          setKeyBindings(kb);
          keyBindingsRef.current = kb;
          if (settingsScope !== "global") {
            void saveModeKeyBindings(settingsScope, kb);
          }
        }}
      />
      )}

      {!showMenu && !showSignalGen && !showPracticeBook && !showWorkUp && !showSettings && !noteMode && (
        <GoalCompletePopup
          popups={completedGoalPopups}
          topOffset={statusMessageTop}
          onDismiss={dismissGoalPopup}
        />
      )}

      <Animated.View
        testID={isDesktopWeb ? "metronome-desktop-layout" : undefined}
        style={[
          isDesktopWeb
            ? styles.contentWebDesktop
            : isLandscape
              ? styles.contentLandscape
            : barMode
              ? styles.contentBarMode
              : styles.content,
          {
            paddingTop: showMainModeHeader
              ? modeHeaderBodyTop(insets.top + adOffset, mainHeaderHeight)
              : insets.top + adOffset,
            paddingBottom: isDesktopWeb
              ? 24
              : noteMode
              ? (isLandscape ? (insets.bottom || 4) : (insets.bottom || webBottomInset) + 4)
              : (insets.bottom || webBottomInset) + (isLandscape ? 8 : 12),
          },
          isLandscape && noteMode && { paddingHorizontal: Spacing.sm },
          isLandscape && !isDesktopWeb && !barMode && !noteMode && {
            paddingLeft: beatLandscapeLeft,
            paddingRight: Math.max(beatLandscapeGutter, insets.right),
          },
          noteMode && { justifyContent: "flex-start" as const },
          notePlaybackActive && {
            // Reclaim the header and web preview gutters, not the cutout or
            // the system navigation area on devices that still need insets.
            paddingTop: insets.top + adOffset,
            paddingBottom: Math.max(4, insets.bottom),
            paddingLeft: insets.left,
            paddingRight: insets.right,
          },
          S.contentMaxWidth != null && { maxWidth: S.contentMaxWidth, alignSelf: "center" as const, width: "100%" as const },
          modeSlideStyle,
          Platform.OS === "web" && labScoreTab === "notebook" && { display: "none" },
        ]}
      >
        {noteMode ? (
          <View ref={tutorialTarget("note-stage")} collapsable={false} style={{ flex: 1, minHeight: 0 }}>
          {noteNextPending && <Text testID="note-next-pending" accessibilityLiveRegion="polite"
            style={{ color: C.accent, textAlign: "center", paddingVertical: 6 }}>
            {language === "ko" ? "마디 끝에 이동" : "Next at measure end"}
          </Text>}
          {noteNextHoldId !== null && <NoteNextHoldGauge key={noteNextHoldId}
            label={t("noteMode", noteNextSwapped ? "holdForScheduled" : "holdForImmediate")} />}
          <NoteModeView
            previewSoundSet={soundSet} previewMasterVolume={volume} previewDenominator={beatDenominator}
            queue={noteQueue}
            barEntries={noteBarEntries}
            playMode={notePlayMode}
            currentIndex={noteCurrentIndex}
            isPlaying={noteIsPlaying}
            loading={isPreparing || (noteIsPlaying && (queueNotebookView.preparing || !!noteVideoSession?.preparingBuffer))}
            currentBeat={currentBeat}
            activeSubNote={activeSubNote}
            playingBarIdx={noteMeasureCount}
            progressInfo={progressInfo}
            beatDirection={beatDirection}
            barRowHeight={barRowHeight}
            barCellOpacity={barCellOpacity}
            onRemoveFromQueue={handleNoteRemoveFromQueue}
            onReorderQueue={handleNoteReorderQueue}
            onInsertNext={handleNoteInsertNext}
            onPlayModeChange={setNotePlayMode}
            onTogglePlay={handleNoteTogglePlay}
            onAddToQueue={handleNoteAddToQueue}
            nextButtonProps={{ ...noteNextButtonProps,
              accessibilityHint: t("noteMode", noteNextSwapped ? "nextBeatHintSwapped" : "nextBeatHint") }}
            onSave={handleNoteSave}
            onReset={handleNoteReset}
            onExitNoteMode={handleExitNoteMode}
            onQueueItemImageChange={handleNoteQueueItemImageChange}
            onQueueItemVideoChange={handleNoteQueueItemVideoChange}
            onQueueNotebookLayout={handleNoteQueueNotebookLayout}
            notebookPlayback={{ ...queueNotebookView.position, measure: queueNotebookView.measure, preparing: queueNotebookView.preparing }}
            readNotebookClock={readNotebookClock}
            videoSession={noteVideoSession}
            upcomingRandomIndices={noteUpcomingRandomIndices}
            onVideoDriver={onNoteVideoDriver}
            onVideoReading={onNoteVideoReading}
            onVideoSeek={seekNoteVideo}
            onVideoClose={handleCloseNoteVideo}
            onLoadPracticeSources={handleNoteLoadPracticeSources}
            onSourceSelectionChange={handleNoteSourceSelectionChange}
            onOpenSettings={() => openScopedSettings("note")}
            noteCameraStatus={practiceCamera.owner === "note_normal" ? practiceCamera.status : "idle"}
            noteCameraElapsedSec={practiceCamera.elapsedSec}
            noteCountInBeat={practiceCamera.noteCountInBeat}
            onOpenNoteCamera={() => {
              if (!requirePremium("practiceCamera")) return;
              void practiceCamera.openNotePreview();
            }}
            onResumeNoteCameraWithCountIn={practiceCamera.resumeNoteRecordingWithCountIn}
            onStopNoteCamera={practiceCamera.stopNoteRecording}
            noteRecordMediaEnabled={practiceCameraSettings.noteRecordMediaEnabled}
            noteRecordMetronomeEnabled={practiceCameraSettings.noteRecordMetronomeEnabled}
            onChangeNoteRecordAudio={(patch) => updatePracticeCameraSettings(patch)}
            onOpenScheduledStart={() => openExclusive("scheduledStart")}
            noteCameraAccess={cameraAccess}
            onOpenCameraLocked={() => requirePremium("practiceCamera")}
            staffNotebookAccess={notebookAccess}
            onOpenNotebookLocked={() => requirePremium("staffNotebook")}
            onPlayFreeQueueOnly={handleNotePlayFreeOnly}
          />
          </View>
        ) : (
        <>
        <View
          testID={isDesktopWeb && !barMode ? "metronome-desktop-workspace" : undefined}
          style={
          isLandscape && !barMode
            ? { flexDirection: "row" as const, flex: 1, ...(isDesktopWeb ? { gap: 28 } : {}) }
            : { flex: 1 }
        }>
        <View
          testID={isDesktopWeb && !barMode ? "metronome-primary-practice" : undefined}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setCompactDialRoom(room => room?.width === width && room.height === height ? room : { width, height });
          }}
          style={
          isLandscape
            ? barMode
              ? { flex: 1, justifyContent: "flex-start" as const, alignItems: "stretch" as const }
              : isDesktopWeb
                ? { flex: 1.2, minWidth: 0, justifyContent: "center" as const, alignItems: "center" as const }
                : { flex: 5, justifyContent: "center" as const, alignItems: "center" as const, transform: [{ translateY: windowHeight > 400 || S.isTablet ? S.ms(8, 0.3) : 0 }] }
            : barMode
              ? { flex: 5, justifyContent: "flex-start" as const, alignItems: "stretch" as const }
              : {
                  flex: S.isCompactPortrait ? 1 : 5,
                  minHeight: 0,
                  justifyContent: "center" as const,
                  alignItems: "center" as const,
                  transform: [{ translateY: !S.isCompactPortrait && (windowHeight > 600 || S.isTablet) ? -S.ms(4, 0.3) : 0 }],
                }
        }>
          {beatMediaMain ? (
            <View testID="beat-media-main" style={{ flex: 1, alignSelf: "stretch" as const, minHeight: 0, paddingTop: mediaMainTopGap, paddingLeft: beatTimerTabGap, paddingRight: 12 }}>
              {landscapeMediaPanel}
            </View>
          ) : renderBeatIndicator(compactDialSlot)}
          {beatReplay && (
            <View style={[StyleSheet.absoluteFillObject, { zIndex: 40, gap: 6, backgroundColor: C.background }, beatReplayControlsBeside && { paddingLeft: beatTimerTabGap, paddingRight: 12 }]}>
              <BeatReplayVideo
                replaySelection={beatReplay}
                replayClipUrl={practiceCamera.replayClipUrl}
                replayTrimRange={practiceCamera.replayTrimRange}
                replayUnavailable={practiceCamera.replayUnavailable}
                getReplayClickEvents={practiceCamera.getReplayClickEvents}
                onPress={() => practiceCamera.setReplaySavePromptVisible(true)}
              />
              {!beatReplayControlsBeside && beatReplayControls}
            </View>
          )}
        </View>

        {!isLandscape && !barMode && !S.isCompactPortrait && (windowHeight > 600 || S.isTablet) && (
          <Text style={[styles.beatHintText, { color: C.textTertiary, textAlign: "center" }]}>{t("main", "beatHint")}</Text>
        )}

        {!isLandscape && !barMode && (
          <View style={{ alignItems: "center", flexShrink: 0, gap: S.isCompactPortrait ? Spacing.xxs : S.ms(6, 0.3) }}>
            <SubdivisionBar
              pattern={subdivisionPattern}
              staffNotation={beatStaffNotation}
              beatDenominator={beatDenominator}
              onPatternChange={(...args) => {
                if (!playbackEditsLocked) handlePatternChange(...args);
              }}
              onDragStart={(...args) => {
                if (!playbackEditsLocked) handleDragStart(...args);
              }}
              onDragMove={(...args) => {
                if (!playbackEditsLocked) handleDragMove(...args);
              }}
              onDragEnd={(...args) => {
                if (!playbackEditsLocked) handleDragEnd(...args);
              }}
              onDragCancel={(...args) => {
                if (!playbackEditsLocked) handleDragCancel(...args);
              }}
              onReset={() => {
                if (!playbackEditsLocked) handleReset();
              }}
              isPlaying={isPlaying}
              activeSubNote={activeSubNote}
              activeBeatPattern={isPlaying && currentBeat >= 0 ? (beatSubdivisions[String(currentBeat)] || null) : null}
                currentBeatType={isPlaying && currentBeat >= 0 ? (beatTypes[currentBeat] ?? "normal") : null}
            />
            {showSubdivisionLongPressHint && !S.isCompactPortrait && (
              <Pressable
                onPress={() => {
                  setShowSubdivisionLongPressHint(false);
                  AsyncStorage.setItem("metronome_subdivision_longpress_hint_v1", "1");
                }}
                hitSlop={{ top: 6, bottom: 6, left: 16, right: 16 }}
              >
                <Text style={[styles.beatHintText, { color: C.textTertiary, textAlign: "center" }]}>
                  {t("main", "subdivisionLongPressHint")}
                </Text>
              </Pressable>
            )}
            <Text style={[styles.tempoLabel, { color: C.accentMuted }]}>{tempoLabel}</Text>
          </View>
        )}
        {isLandscape && !barMode && (
          <View
            testID={isDesktopWeb ? "metronome-secondary-tools" : undefined}
            style={[
              {
                flex: isDesktopWeb ? 0.82 : 3,
                minWidth: 0,
                justifyContent: "center" as const,
                alignItems: "center" as const,
                gap: isDesktopWeb ? 14 : 6,
              },
              beatSideGrows
                ? { flex: 0, flexGrow: 0, flexShrink: 0, flexBasis: beatSide.width, marginTop: -beatSideLift }
                : S.isTablet && { maxWidth: isDesktopWeb ? Math.min(windowWidth * 0.42, 460) : Math.min(windowWidth * 0.38, 420) },
            ]}
          >
            <ScaleZoomContext.Provider value={beatSide.zoom}>
            {!noteMode && (
              <>
                {showLandscapeImage && (
                  <View
                    testID={isDesktopWeb ? "metronome-photo-or-stats" : undefined}
                    style={{ width: beatMediaWidth ?? ("100%" as any), flex: beatSideGrows ? 1 : isDesktopWeb ? 0.72 : beatReplay || shortLandscape ? 1 : 0.8, minHeight: shortLandscape ? 96 : 112, maxHeight: beatSideGrows ? (beatMediaWidth ?? beatSide.width) * (isDesktopWeb ? 9 / 16 : 0.9) + 40 * beatSide.zoom : isDesktopWeb ? 260 : undefined }}
                  >
                    {beatMediaMain ? <LandscapeBeatSlot>{renderBeatIndicator}</LandscapeBeatSlot> : landscapeMediaPanel}
                  </View>
                )}
              </>
            )}
            {!beatReplay && <>
            <SubdivisionBar
              pattern={subdivisionPattern}
              staffNotation={!barMode && beatStaffNotation}
              beatDenominator={beatDenominator}
              onPatternChange={handlePatternChange}
              onDragStart={handleDragStart}
              onDragMove={handleDragMove}
              onDragEnd={handleDragEnd}
              onDragCancel={handleDragCancel}
              onReset={handleReset}
              isPlaying={isPlaying}
              activeSubNote={activeSubNote}
              activeBeatPattern={isPlaying && currentBeat >= 0 ? (beatSubdivisions[String(currentBeat)] || null) : null}
                currentBeatType={isPlaying && currentBeat >= 0 ? (beatTypes[currentBeat] ?? "normal") : null}
            />
            {showSubdivisionLongPressHint && !shortLandscape && (
              <Pressable
                onPress={() => {
                  setShowSubdivisionLongPressHint(false);
                  AsyncStorage.setItem("metronome_subdivision_longpress_hint_v1", "1");
                }}
                hitSlop={{ top: 6, bottom: 6, left: 16, right: 16 }}
              >
                <Text style={[styles.beatHintText, { color: C.textTertiary, textAlign: "center", fontSize: 11 * beatSide.zoom }]}>
                  {t("main", "subdivisionLongPressHint")}
                </Text>
              </Pressable>
            )}
            <Text style={[styles.tempoLabel, { color: C.accentMuted, fontSize: S.ms(14, 0.3) * beatSide.zoom }]}>{tempoLabel}</Text>
            {easterEggActive ? (
              <EasterEggQuiz
                onGuess={handleEasterEggGuess}
                revealBpm={easterEggRevealBpm}
                isGiveUp={easterEggGiveUpMode}
                shakeCount={easterEggShakeCount}
                successCount={easterEggSuccessCount}
                hintDirection={easterEggHintDirection}
                isLandscape={true}
                applyBpmSelected={easterEggApplyBpm}
                onToggleApplyBpm={handleEasterEggToggleApplyBpm}
              />
            ) : (
              <BpmSlider
                bpm={bpm}
                frameless
                compact={shortLandscape}
                onBpmChange={guardedBpmChange}
                onTapTempo={guardedTapTempo}
                onDenominatorCycle={guardedDenominatorCycle}
                isLandscape={true}
              />
            )}
            </>}
            </ScaleZoomContext.Provider>
          </View>
        )}
        {!isLandscape && !barMode && (
        <View
          style={[
            styles.bpmSection,
            S.isCompactPortrait
              ? { flexShrink: 0, width: "100%" }
              : { flex: 2, width: "100%" },
          ]}
        >
          {easterEggActive ? (
            <EasterEggQuiz
              onGuess={handleEasterEggGuess}
              revealBpm={easterEggRevealBpm}
              isGiveUp={easterEggGiveUpMode}
              shakeCount={easterEggShakeCount}
              successCount={easterEggSuccessCount}
              hintDirection={easterEggHintDirection}
              isLandscape={false}
              applyBpmSelected={easterEggApplyBpm}
              onToggleApplyBpm={handleEasterEggToggleApplyBpm}
            />
          ) : (
            <BpmSlider
              bpm={bpm}
              frameless
              compact={Boolean(S.isCompactPortrait)}
              onBpmChange={guardedBpmChange}
              onTapTempo={guardedTapTempo}
              onDenominatorCycle={guardedDenominatorCycle}
              isLandscape={false}
            />
          )}
        </View>
        )}
        </View>
        </>
        )}
      </Animated.View>

      {!barMode && !noteMode && !isLandscape && (
        <StopwatchTimer
          ref={stopwatchTimerRef}
          visible={showBeatTimer}
          tempoTrainer={tempoTrainer}
          onScheduledStart={startFromTotCounter}
          onCancelScheduled={cancelScheduledMetronome}
          onOpenFadeOut={() => openExclusive("fadeOut")}
          onTimerExpired={handleTimerExpired}
          onStopRequested={handleTimerExpired}
          onStartMetronome={startMetronome}
          isMetronomePlaying={isPlaying}
          currentBeat={currentBeat}
          topInset={(insets.top || webTopInset) + adOffset}
        />
      )}

      {isDragging && dragPattern && dragPattern.length > 0 && !noteMode && (
        <DragGhost
          pattern={dragPattern}
          x={dragPos.x}
          y={dragPos.y}
        />
      )}

      {Platform.OS === "web" && (
        <KeyboardShortcutsModal
          visible={showKbShortcuts}
          onClose={() => setShowKbShortcuts(false)}
          bindings={keyBindings}
        />
      )}

      {Platform.OS !== "web" && (
        <NativeKeyboardHintOverlay
          visible={showNativeKbHint}
          onClose={() => setShowNativeKbHint(false)}
          bindings={keyBindings}
        />
      )}

      {/* Beat mode quick-save name input modal */}
      <Modal
        visible={beatQuickSaveModalVisible}
        transparent
        animationType="fade"
        onRequestClose={handleBeatQuickSaveCancel}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.55)",
            alignItems: "center",
            justifyContent: "center",
          }}
          onPress={handleBeatQuickSaveCancel}
        >
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"}>
            <Pressable
              style={{
                backgroundColor: C.surface,
                borderRadius: 16,
                padding: S.ms(20, 0.4),
                width: Math.min(320, windowWidth - 48),
                gap: S.ms(14, 0.3),
                borderWidth: 1,
                borderColor: C.border,
              }}
              onPress={() => {}}
            >
              <Text
                style={{
                  color: C.text,
                  fontSize: S.ms(16, 0.4),
                  fontWeight: "600",
                  textAlign: "center",
                }}
              >
                {t("main", "beatQuickSaveTitle")}
              </Text>
              <TextInput
                style={{
                  borderWidth: 1,
                  borderColor: C.accent,
                  borderRadius: 10,
                  paddingHorizontal: S.ms(12, 0.3),
                  paddingVertical: S.ms(10, 0.3),
                  color: C.text,
                  fontSize: S.ms(15, 0.3),
                  backgroundColor: C.background,
                }}
                value={beatQuickSaveName}
                onChangeText={setBeatQuickSaveName}
                placeholder={t("main", "beatQuickSaveNamePlaceholder")}
                placeholderTextColor={C.textTertiary}
                autoFocus
                onSubmitEditing={() => void handleBeatQuickSaveConfirm(beatQuickSaveName)}
                returnKeyType="done"
              />
              <View style={{ flexDirection: "row", gap: S.ms(10, 0.3) }}>
                <Pressable
                  onPress={handleBeatQuickSaveCancel}
                  style={{
                    flex: 1,
                    paddingVertical: S.ms(10, 0.3),
                    borderRadius: 10,
                    backgroundColor: C.overlay10,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: C.textSecondary, fontSize: S.ms(15, 0.3), fontWeight: "500" }}>
                    {t("main", "cancel")}
                  </Text>
                </Pressable>
                <Pressable
                  ref={tutorialTarget("quick-save")}
                  onPress={() => void handleBeatQuickSaveConfirm(beatQuickSaveName)}
                  style={{
                    flex: 1,
                    paddingVertical: S.ms(10, 0.3),
                    borderRadius: 10,
                    backgroundColor: C.accent,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: onAccentColor(C.accent), fontSize: S.ms(15, 0.3), fontWeight: "600" }}>
                    {t("main", "beatQuickSaveConfirm")}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
        {beatQuickSaveModalVisible && <LessonLayer />}
      </Modal>

      {/* Beat quick-save success toast */}
      {beatQuickSaveToast ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            bottom: (insets.bottom || webBottomInset) + 24,
            left: 16,
            right: 16,
            zIndex: 9999,
            backgroundColor: C.surface,
            borderRadius: 12,
            paddingVertical: 10,
            paddingHorizontal: 14,
            borderWidth: 1,
            borderColor: C.border,
            alignItems: "center",
          }}
        >
          <Text style={{ color: C.text, fontSize: 14, fontWeight: "500" as const }}>
            {beatQuickSaveToast}
          </Text>
        </View>
      ) : null}

      {showSharedEasterEggQuiz ? (
        <View
          accessibilityViewIsModal
          style={[
            StyleSheet.absoluteFillObject,
            {
              zIndex: 12000,
              backgroundColor: C.background + "F2",
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: S.ms(20, 0.3),
            },
          ]}
        >
          <View style={{ width: "100%", maxWidth: 440 }}>
            <EasterEggQuiz
              onGuess={handleEasterEggGuess}
              revealBpm={easterEggRevealBpm}
              isGiveUp={easterEggGiveUpMode}
              shakeCount={easterEggShakeCount}
              successCount={easterEggSuccessCount}
              hintDirection={easterEggHintDirection}
              isLandscape={isLandscape}
              applyBpmSelected={easterEggApplyBpm}
              onToggleApplyBpm={handleEasterEggToggleApplyBpm}
            />
          </View>
        </View>
      ) : null}
    </KbView>
    </PlaybackVisualContext.Provider>
  );
}

