import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useState, useCallback } from "react";
import { AppState, Platform, ScrollView, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
  configureReanimatedLogger,
  ReanimatedLogLevel,
} from "react-native-reanimated";
import { logger } from "@/lib/logger";

import * as Font from "expo-font";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { queryClient } from "@/lib/query-client";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { PremiumProvider } from "@/contexts/PremiumContext";
import { PremiumModal } from "@/components/PremiumModal";
import { DeepLinkProvider } from "@/contexts/DeepLinkContext";
import { VoiceAssistantProvider } from "@/contexts/VoiceAssistantContext";
import { initErrorTracking } from "@/lib/error-tracking";
import { bootstrapNativeMonetization } from "@/lib/native-monetization-bootstrap";
import { StorageErrorAlert } from "@/components/StorageErrorAlert";
import { WebAlertHost } from "@/components/WebAlertHost";
import { rollbackPendingRestoreIfAny } from "@/lib/backup/full";
import { initializeProfiles } from "@/lib/profiles";
import {
  notifyInterruptionBegin,
  notifyOutputLost,
  notifyInterruptionEnd,
  registerAndroidFocusProbeController,
} from "@/lib/audio-session";
import {
  initAndroidFocusCallbacks,
  startAndroidFocusProbe,
  stopAndroidFocusProbe,
} from "@/lib/android-audio-focus";
import { watchAudioInterruptions } from "@/lib/audio-interruptions";
import { applyAudioModeIfChanged } from "@/lib/audio-mode-cache";

import {
  useFonts,
  SpaceGrotesk_400Regular,
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
} from "@expo-google-fonts/space-grotesk";

import { Ionicons, Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import { AppIconSync } from "@/components/brand/AppIconSync";
import { peekStartupTheme, type StartupTheme } from "@/lib/startup-theme";
import { AppPreparationScreen, type PreparationStage } from "@/components/AppPreparationScreen";
import { ProfileRecoveryPanel } from "@/components/ProfileRecoveryPanel";
import { PlatformKeyboardProvider } from "@/components/PlatformKeyboardProvider";

// Reanimated Logger 설정 (한 번만 실행)
configureReanimatedLogger({
  level: ReanimatedLogLevel.warn,
  strict: false,
});

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [appIsReady, setAppIsReady] = useState(false);
  const [preparationStage, setPreparationStage] = useState<PreparationStage>("fonts");
  const [preparationError, setPreparationError] = useState<string | null>(null);
  const [startupTheme, setStartupTheme] = useState<StartupTheme | null>(null);
  const preparationRunRef = React.useRef(false);

  const [fontsLoaded, fontError] = useFonts({
    SpaceGrotesk_400Regular,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });

  // 아이콘 폰트 로드 (useFonts와 함께 최적화)
  const loadIconFonts = useCallback(async () => {
    try {
      const iconFonts = {
        ...Ionicons.font,
        ...Feather.font,
        ...MaterialCommunityIcons.font,
      };
      await Font.loadAsync(iconFonts);
    } catch (e) {
      logger.warn("Icon font loading error:", e);
      throw e;
    }
  }, []);

  // Audio 설정 (expo-audio 최신 방식)
  const configureAudio = useCallback(async () => {
    if (Platform.OS === "web") return;

    try {
      await applyAudioModeIfChanged({
        allowsRecording: false,
        playsInSilentMode: true,
        interruptionMode: "mixWithOthers",
        shouldPlayInBackground: true,
      });
    } catch (e) {
      logger.warn("Audio configuration failed:", e);
      throw e;
    }
  }, []);

  // 앱 시작 시 에러 트래킹 초기화 (DSN이 없으면 console-only 모드로 동작)
  // 네이티브 결제(RevenueCat)·광고(AdMob+UMP) 등록은 오디오 시작을 막지 않도록 비차단으로 실행한다.
  useEffect(() => {
    initErrorTracking();
    void bootstrapNativeMonetization();
  }, []);

  // ── Android: expo-av 프로브 기반 오디오 포커스 모니터 ────────────────────────
  // Android는 AppState 'inactive'가 거의 발생하지 않아 전화 수신 같은 포그라운드
  // 인터럽션을 AppState만으로 감지할 수 없다.
  //
  // 구조:
  // 1. initAndroidFocusCallbacks — 인터럽션 콜백만 등록, 사운드 없음.
  // 2. registerAndroidFocusProbeController — 메트로놈이 실제로 재생을 시작/정지할
  //    때 audio-session.ts 가 start/stop 을 호출하도록 컨트롤러를 주입한다.
  //    프로브는 메트로놈이 실행 중일 때만 오디오 포커스를 점유한다.
  //
  // notifyInterruptionBegin / notifyInterruptionEnd 는 멱등하므로 아래 AppState
  // 백업과 중복 호출돼도 안전하다.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    initAndroidFocusCallbacks(notifyInterruptionBegin, notifyInterruptionEnd, notifyOutputLost);
    registerAndroidFocusProbeController({
      start: () => startAndroidFocusProbe(),
      stop: () => { void stopAndroidFocusProbe(); },
    });
    return () => {
      registerAndroidFocusProbeController(null);
      void stopAndroidFocusProbe();
    };
  }, []);

  // ── iOS 인터럽션 감지 (Android 는 위 컨트롤러가 재생 중에만 감지) ────────────
  // iOS 는 전화뿐 아니라 화면 잠금·홈 이동·제어 센터에서도 'inactive' 가 된다.
  // 그때 멈추면 백그라운드 재생이 끊기므로 AVAudioSession 의 인터럽션 알림을
  // 쓰고, 그 모듈이 없는 예전 빌드에서만 'inactive' 를 인터럽션으로 본다.
  // iOS 는 인터럽션 종료 알림을 보장하지 않으므로 'active' 복귀는 항상 종료로
  // 처리한다. begin/end 가 멱등하므로 중복 호출돼도 안전하다.
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    const stopWatching = watchAudioInterruptions(notifyInterruptionBegin, notifyInterruptionEnd);
    const sub = AppState.addEventListener("change", (next) => {
      logger.info(`[appState] → ${next}`);
      if (next === "inactive" && !stopWatching) {
        notifyInterruptionBegin();
      } else if (next === "active") {
        notifyInterruptionEnd();
      }
    });
    return () => {
      sub.remove();
      stopWatching?.();
    };
  }, []);

  useEffect(() => { void peekStartupTheme().then(setStartupTheme); }, []);

  // 앱 준비 완료 체크
  useEffect(() => {
    const prepareApp = async () => {
      if (preparationRunRef.current) return;
      preparationRunRef.current = true;
      setPreparationError(null);
      try {
        setPreparationStage("fonts");
        if (!fontsLoaded && !fontError) return;

        // The native splash covers React until it is explicitly hidden. Hide it
        // once the font decision is known so the in-app preparation surface can
        // remain visible while icon fonts and audio finish loading.
        await SplashScreen.hideAsync();
        setPreparationStage("icons");
        await loadIconFonts();
        setPreparationStage("audio");
        await configureAudio();
        setPreparationStage("settings");
        await rollbackPendingRestoreIfAny();
        await initializeProfiles();
        setAppIsReady(true);
      } catch (e) {
        logger.warn("App preparation error:", e);
        setPreparationError(e instanceof Error ? e.message : String(e));
      } finally {
        await SplashScreen.hideAsync();
      }
    };

    if (startupTheme && (fontsLoaded || fontError)) {
      prepareApp();
    }
  }, [startupTheme, fontsLoaded, fontError, loadIconFonts, configureAudio]);

  // Nothing in the default color for someone who picked another one: on phones the
  // native splash is still up, on the web the read takes a moment.
  if (!startupTheme) return null;
  if (!appIsReady) {
    const retryPreparation = async () => {
      preparationRunRef.current = true;
      setPreparationError(null);
      try {
        setPreparationStage("icons");
        await loadIconFonts();
        setPreparationStage("audio");
        await configureAudio();
        setPreparationStage("settings");
        await rollbackPendingRestoreIfAny();
        await initializeProfiles();
        setAppIsReady(true);
      } catch (e) {
        logger.warn("App preparation retry failed:", e);
        setPreparationError(e instanceof Error ? e.message : String(e));
        throw e;
      }
    };
    const preparation = (
      <AppPreparationScreen
        theme={startupTheme}
        language={typeof navigator !== "undefined" && navigator.language?.startsWith("ko") ? "ko" : "en"}
        stage={preparationError ? "error" : preparationStage}
        error={preparationError}
        onRetry={
          preparationError
            ? () => { void retryPreparation().catch(() => { /* Error is shown above. */ }); }
            : undefined
        }
      />
    );
    return preparationError && preparationStage === "settings" ? (
      <ScrollView style={{ flex: 1, backgroundColor: "#0B0F15" }} contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ minHeight: 330 }}>{preparation}</View>
        <ProfileRecoveryPanel onRecovered={retryPreparation}
          language={typeof navigator !== "undefined" && navigator.language?.startsWith("ko") ? "ko" : "en"} />
      </ScrollView>
    ) : preparation;
  }

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider initialTheme={startupTheme}>
          <AppIconSync />
          <LanguageProvider>
            <PremiumProvider>
            <DeepLinkProvider>
              <VoiceAssistantProvider>
              <GestureHandlerRootView style={{ flex: 1 }}>
                <PlatformKeyboardProvider>
                  <StorageErrorAlert />
                  <WebAlertHost />
                  <PremiumModal />
                  <Stack screenOptions={{ headerShown: false }}>
                    <Stack.Screen name="index" />
                    <Stack.Screen name="practice" />
                  </Stack>
                </PlatformKeyboardProvider>
              </GestureHandlerRootView>
              </VoiceAssistantProvider>
            </DeepLinkProvider>
            </PremiumProvider>
          </LanguageProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
