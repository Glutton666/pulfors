import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { detectDeviceLanguage } from "@/lib/i18n";
import { getColors } from "@/constants/colors";
import { baseAccent, logoColors } from "@/lib/brand-theme";
import { onAccentColor } from "@/lib/color-contrast";
import { DEFAULT_STARTUP_THEME, type StartupTheme } from "@/lib/startup-theme";
import { LogoBanner } from "./brand/LogoBanner";
import { getAppPreparationLayout } from "./app-preparation-layout";

export type PreparationStage =
  | "fonts"
  | "icons"
  | "audio"
  | "settings"
  | "error";

type PreparationLanguage = "ko" | "en";

export interface AppPreparationScreenProps {
  stage: PreparationStage;
  error?: string | null;
  onRetry?: () => void;
  onContinue?: () => void;
  language?: PreparationLanguage;
  /** The saved theme, read ahead of the rest of the settings. */
  theme?: StartupTheme;
  testID?: string;
}

const copy = {
  ko: {
    stages: {
      fonts: "폰트 준비 중",
      icons: "아이콘 준비 중",
      audio: "오디오 준비 중",
      settings: "저장된 설정 불러오는 중",
    },
    errorTitle: "준비 중 문제가 발생했어요",
    errorBody: "다시 시도하거나 기본 설정으로 계속할 수 있어요.",
    retryOnlyBody: "저장된 데이터는 초기화하지 않았어요. 다시 시도해 주세요.",
    retry: "다시 시도",
    continue: "계속 진행",
  },
  en: {
    stages: {
      fonts: "Preparing fonts",
      icons: "Preparing icons",
      audio: "Preparing audio",
      settings: "Loading saved settings",
    },
    errorTitle: "We couldn't finish preparing the app",
    errorBody: "Try again, or continue with the default settings.",
    retryOnlyBody: "Your saved data has not been reset. Please try again.",
    retry: "Try again",
    continue: "Continue",
  },
} as const;

/**
 * The first visible surface while app resources are being prepared. The logo
 * runs across the middle while the resource being prepared is reported.
 * The bottom status reports the resource currently being prepared.
 */
export function AppPreparationScreen({
  stage,
  error,
  onRetry,
  onContinue,
  language = detectDeviceLanguage(),
  theme = DEFAULT_STARTUP_THEME,
  testID = "preparation-screen",
}: AppPreparationScreenProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const labels = copy[language];
  const isError = stage === "error";
  const layout = getAppPreparationLayout(width, height, insets.top, insets.bottom);
  const C = getColors(theme.themeColor, theme.customHex, theme.themeMode);
  const currentStatus = isError ? null : labels.stages[stage];
  const banner = (
    <LogoBanner
      testID={`${testID}-icon`}
      colors={logoColors(baseAccent(theme.themeColor, theme.customHex), theme.themeMode)}
      height={layout.bannerHeight}
    />
  );
  const content = (
    <View style={[styles.content, { maxWidth: layout.contentMaxWidth }]}>
      {isError ? (
        <View style={styles.errorContent}>
          <Text style={[styles.errorTitle, { color: C.text }]}>{labels.errorTitle}</Text>
          <Text style={[styles.errorBody, { color: C.textSecondary }]}>{onContinue ? labels.errorBody : labels.retryOnlyBody}</Text>
          {error ? <Text style={[styles.errorDetail, { color: C.textTertiary }]}>{error}</Text> : null}
          <View style={styles.actions}>
            {onRetry && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={labels.retry}
                onPress={onRetry}
                style={({ pressed }) => [styles.primaryButton, { backgroundColor: C.accent }, pressed && styles.pressed]}
              >
                <Text style={[styles.primaryButtonText, { color: onAccentColor(C.accent) }]}>{labels.retry}</Text>
              </Pressable>
            )}
            {onContinue && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={labels.continue}
                onPress={onContinue}
                style={({ pressed }) => [styles.secondaryButton, { borderColor: C.border }, pressed && styles.pressed]}
              >
                <Text style={[styles.secondaryButtonText, { color: C.text }]}>{labels.continue}</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: C.background },
        isError && {
          justifyContent: "flex-start",
          paddingTop: Math.max(insets.top, 16),
          paddingBottom: Math.max(insets.bottom, 16),
        },
      ]}
      testID={testID}
      accessibilityRole={isError ? undefined : "progressbar"}
      accessibilityLabel={isError ? labels.errorTitle : currentStatus ?? ""}
    >
      {isError ? (
        <ScrollView
          style={styles.errorScroll}
          contentContainerStyle={styles.errorScrollContent}
          showsVerticalScrollIndicator
          keyboardShouldPersistTaps="handled"
        >
          {banner}
          {content}
        </ScrollView>
      ) : banner}
      {!isError ? (
        <View
          style={[styles.statusArea, { bottom: layout.statusBottom }]}
          pointerEvents="none"
          accessibilityLiveRegion="polite"
        >
          <Text
            style={[styles.status, { fontSize: layout.statusFontSize, color: C.textSecondary }]}
            testID={`${testID}-status`}
          >
            {currentStatus}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  errorScroll: {
    width: "100%",
    flex: 1,
  },
  errorScrollContent: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
  },
  content: {
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    maxWidth: 420,
    paddingHorizontal: 24,
  },
  statusArea: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 24,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  status: {
    textAlign: "center",
  },
  errorContent: {
    alignItems: "center",
    width: "100%",
  },
  errorTitle: {
    fontSize: 22,
    fontWeight: "700",
    marginTop: 28,
    textAlign: "center",
  },
  errorBody: {
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
    textAlign: "center",
  },
  errorDetail: {
    fontSize: 11,
    marginTop: 12,
    maxWidth: 360,
    textAlign: "center",
  },
  actions: {
    width: "100%",
    marginTop: 24,
    gap: 10,
  },
  primaryButton: {
    minHeight: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  primaryButtonText: {
    fontSize: 15,
    fontWeight: "700",
  },
  secondaryButton: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: "600",
  },
  pressed: {
    opacity: 0.72,
  },
});

export default AppPreparationScreen;