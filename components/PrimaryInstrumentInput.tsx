import React from "react";
import { TextInput } from "react-native";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { primaryInstrumentText } from "@/lib/primary-instrument-search";

/** Catalog IDs from older profiles remain stored until the user edits the text. */
export function PrimaryInstrumentInput({ value, onChange, disabled = false }: {
  value?: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
}) {
  const { language } = useLanguage();
  const { colors: C } = useTheme();
  const label = language === "ko" ? "주악기 직접 입력" : "Enter primary instrument";
  return <TextInput testID="primary-instrument-input" accessibilityLabel={label}
    value={primaryInstrumentText(value, language)} onChangeText={(text) => onChange(text || null)}
    editable={!disabled} maxLength={100} placeholder={label} placeholderTextColor={C.textSecondary}
    style={{ borderWidth: 1, borderColor: C.border, borderRadius: 9, padding: 12, color: C.text,
      backgroundColor: C.surfaceLight, opacity: disabled ? .5 : 1 }} />;
}
