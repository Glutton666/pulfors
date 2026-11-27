import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from "react";
import AsyncStorage from "@/lib/profile-storage";
import { type Language, createT, type TranslationFn, isLanguageCode, detectDeviceLanguage } from "@/lib/i18n";

const LANGUAGE_KEY = "metronome_language";

interface LanguageContextValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: TranslationFn;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  // 초기값은 디바이스 로케일에서 추정한다. 저장된 사용자 선택이 있으면 useEffect에서 덮어쓴다.
  const [language, setLanguageState] = useState<Language>(() => detectDeviceLanguage());
  const explicitlySelected = useRef(false);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = language;
    // The app already supplies its own translations. Ask browser translators
    // not to rewrite labels (or user-entered notebook content) a second time.
    document.documentElement.setAttribute("translate", "no");
    document.documentElement.classList.add("notranslate");
  }, [language]);

  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(LANGUAGE_KEY);
        if (!explicitlySelected.current && isLanguageCode(saved)) {
          setLanguageState(saved);
        }
      } catch {}
    })();
  }, []);

  const setLanguage = useCallback((lang: Language) => {
    explicitlySelected.current = true;
    setLanguageState(lang);
    AsyncStorage.setItem(LANGUAGE_KEY, lang).catch(() => {});
  }, []);

  const t = useMemo(() => createT(language), [language]);

  const value = useMemo(
    () => ({ language, setLanguage, t }),
    [language, setLanguage, t]
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useLanguage must be used within LanguageProvider");
  return ctx;
}
