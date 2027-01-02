import React from "react";
import { useMetronomeScreen } from "@/hooks/useMetronomeScreen";
import { MetronomeScreenUI } from "@/components/MetronomeScreenUI";
import { AppPreparationScreen } from "@/components/AppPreparationScreen";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";

export default function MetronomeScreen() {
  const screen = useMetronomeScreen();
  const { language } = useLanguage();
  const theme = useTheme();

  if (screen.settingsLoadError) {
    return (
      <AppPreparationScreen
        stage="error"
        theme={theme}
        language={language}
        onRetry={screen.retrySettingsLoad}
        onContinue={screen.continueWithoutSettings}
      />
    );
  }
  if (!screen.isLoaded) {
    return <AppPreparationScreen stage="settings" theme={theme} language={language} />;
  }

  return <MetronomeScreenUI {...screen} />;
}
