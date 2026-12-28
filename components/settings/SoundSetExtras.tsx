import React from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SettingsPageHeader } from "@/components/settings/SettingsPageHeader";
import { noteTtsNative } from "@/lib/note-tts-runtime";
import type { SoundSet } from "@/lib/storage";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  composeVoiceCountOutput,
  parseVoiceCountOutput,
  type VoiceCountLanguage,
  type VoiceCountOutput,
  type VoiceCountSpeaker,
} from "@/lib/voice-count";

export type { VoiceCountLanguage, VoiceCountOutput, VoiceCountSpeaker };
export type OverlayOption = { value: SoundSet; label: string };

export function VoiceCountControl({
  labUnlocked = false,
  value,
  onChange,
  language,
  output = "mixed",
  onOutputChange,
  speaker = "female",
  onSpeakerChange,
  nativeKoreanAvailable = Platform.OS !== "web" && noteTtsNative !== null,
}: {
  labUnlocked?: boolean;
  value: VoiceCountLanguage;
  onChange: (value: VoiceCountLanguage) => void;
  language: string;
  output?: VoiceCountOutput;
  onOutputChange?: (value: VoiceCountOutput) => void;
  speaker?: VoiceCountSpeaker;
  onSpeakerChange?: (value: VoiceCountSpeaker) => void;
  nativeKoreanAvailable?: boolean;
}) {
  const { colors: C } = useTheme();
  const ko = language === "ko";
  const koreanVoiceEnabled = nativeKoreanAvailable && value === "ko";
  const voiceEnabled = labUnlocked && value !== "off" && (value !== "ko" || koreanVoiceEnabled);
  const koreanUnavailableDetail = Platform.OS === "web"
    ? ko ? "iOS·Android 앱 전용" : "Use a native iOS/Android app"
    : ko ? "네이티브 앱 설치본 필요" : "Requires a native app build";
  const choices: { value: VoiceCountLanguage; label: string; detail: string; disabled?: boolean }[] = [
    { value: "off", label: ko ? "끔" : "Off", detail: ko ? "메트로놈만 재생" : "Metronome only" },
    { value: "ko", label: "한국어", detail: nativeKoreanAvailable ? "공 · 일 · 둘 · 삼…" : koreanUnavailableDetail, disabled: !nativeKoreanAvailable },
    { value: "en", label: "English", detail: "One · two · three…" },
  ];
  const { clickMode, voiceScope } = parseVoiceCountOutput(output);
  const toggleStyle = (active: boolean, disabled = false) => ({
    flex: 1,
    minWidth: 78,
    minHeight: 40,
    justifyContent: "center" as const,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: active ? C.accent : C.border,
    backgroundColor: active ? C.accentDim : C.surfaceLight,
    opacity: disabled ? 0.46 : 1,
  });

  return (
    <View style={{ gap: 9 }}>
      {!labUnlocked && (
        <Text testID="voice-count-lab-locked" style={{ color: C.textSecondary, fontSize: 12, lineHeight: 18 }}>
          {ko ? "실험실 해금 후 사용할 수 있어요. 저장된 음성 설정은 유지돼요." : "Unlock the Lab to use voice count. Your saved voice settings are kept."}
        </Text>
      )}
      <View style={{ flexDirection: "row", gap: 7 }}>
        {choices.map((choice) => {
          const active = value === choice.value;
          const disabled = !labUnlocked || choice.disabled;
          return (
            <Pressable
              key={choice.value}
              testID={`voice-count-language-${choice.value}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled }}
              aria-pressed={active}
              disabled={disabled}
              onPress={() => onChange(choice.value)}
              style={toggleStyle(active, disabled)}
            >
              <Text style={{ color: active ? C.accent : C.text, fontSize: 12, fontFamily: "SpaceGrotesk_600SemiBold", textAlign: "center" }}>
                {choice.label}
              </Text>
              {choice.disabled && <Text numberOfLines={1} style={{ color: C.textTertiary, fontSize: 11, textAlign: "center", marginTop: 2 }}>
                {choice.detail}
              </Text>}
            </Pressable>
          );
        })}
      </View>
      <View style={{ gap: 5 }}>
        <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: "SpaceGrotesk_600SemiBold" }}>
          {ko ? "출력 조합" : "Output"}
        </Text>
        <View style={{ flexDirection: "row", gap: 5 }}>
          {([
            {
              mode: "none" as const,
              testId: "voice-count-output-voice-only",
              label: ko ? "음성만" : "Voice only",
            },
            {
              mode: "beats" as const,
              testId: "voice-count-output-beat-mixed",
              label: ko ? "비트 + 음성" : "Beat + voice",
            },
            {
              mode: "all" as const,
              testId: "voice-count-output-mixed",
              label: ko ? "비트·서브 + 음성" : "All + voice",
            },
          ]).map((choice) => {
            const active = clickMode === choice.mode;
            return (
              <Pressable
                key={choice.mode}
                testID={choice.testId}
                accessibilityRole="button"
                accessibilityState={{ selected: active, disabled: !voiceEnabled }}
                aria-pressed={active}
                disabled={!voiceEnabled}
                onPress={() => onOutputChange?.(composeVoiceCountOutput(choice.mode, voiceScope))}
                style={[toggleStyle(active, !voiceEnabled), { minWidth: 0, paddingHorizontal: 4 }]}
              >
                <Text numberOfLines={2} style={{ color: active ? C.accent : C.text, fontSize: 12, fontFamily: "SpaceGrotesk_600SemiBold", textAlign: "center" }}>
                  {choice.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1.25, gap: 5 }}>
          <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: "SpaceGrotesk_600SemiBold" }}>
            {ko ? "음성 범위" : "Voice range"}
          </Text>
          <View style={{ flexDirection: "row", gap: 5 }}>
            {([
              { scope: "beats" as const, label: ko ? "비트만" : "Beats only" },
              { scope: "all" as const, label: ko ? "서브디비전까지" : "With subdiv" },
            ]).map((choice) => {
              const active = voiceScope === choice.scope;
              return (
                <Pressable
                  key={choice.scope}
                  testID={`voice-count-scope-${choice.scope}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled: !voiceEnabled }}
                  aria-pressed={active}
                  disabled={!voiceEnabled}
                  onPress={() => onOutputChange?.(composeVoiceCountOutput(clickMode, choice.scope))}
                  style={[toggleStyle(active, !voiceEnabled), { minWidth: 0, paddingHorizontal: 4 }]}
                >
                  <Text numberOfLines={2} style={{ color: active ? C.accent : C.text, fontSize: 12, fontFamily: "SpaceGrotesk_600SemiBold", textAlign: "center" }}>
                    {choice.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: "SpaceGrotesk_600SemiBold" }}>
            {ko ? "음성" : "Voice"}
          </Text>
          <View style={{ flexDirection: "row", gap: 5 }}>
            {([
              { value: "male" as const, label: ko ? "남성" : "Male" },
              { value: "female" as const, label: ko ? "여성" : "Female" },
            ]).map((choice) => {
              const active = speaker === choice.value;
              return (
                <Pressable
                  key={choice.value}
                  testID={`voice-count-speaker-${choice.value}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled: !voiceEnabled }}
                  aria-pressed={active}
                  disabled={!voiceEnabled}
                  onPress={() => onSpeakerChange?.(choice.value)}
                  style={[toggleStyle(active, !voiceEnabled), { minWidth: 0, paddingHorizontal: 4 }]}
                >
                  <Text style={{ color: active ? C.accent : C.text, fontSize: 12, fontFamily: "SpaceGrotesk_600SemiBold", textAlign: "center" }}>
                    {choice.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
}

export function SoundSetOverlayPicker({
  visible,
  base,
  selected,
  options,
  onSelect,
  onClose,
}: {
  visible: boolean;
  base: SoundSet | null;
  selected?: SoundSet;
  options: OverlayOption[];
  onSelect: (value: SoundSet | undefined) => void;
  onClose: () => void;
}) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const insets = useSafeAreaInsets();
  const ko = language === "ko";
  const styles = StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: C.background,
      paddingTop: insets.top,
      paddingBottom: insets.bottom,
      paddingLeft: insets.left,
      paddingRight: insets.right,
    },
    sheet: { flex: 1, width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 16, paddingBottom: 16 },
    option: {
      minHeight: 46,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 12,
      borderRadius: 10,
      backgroundColor: C.surfaceLight,
      borderWidth: 1,
      borderColor: C.border,
      marginBottom: 7,
    },
    optionText: { flex: 1, color: C.text, fontSize: 13, fontFamily: "SpaceGrotesk_500Medium" },
  });

  if (!visible) return null;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={{ marginLeft: -16 }}>
            <SettingsPageHeader
              title={ko
                ? `${options.find((item) => item.value === base)?.label ?? "기본음"}에 겹칠 소리`
                : `Layer on ${options.find((item) => item.value === base)?.label ?? "this sound"}`}
              onBack={onClose}
              backLabel={ko ? "닫기" : "Close picker"}
              backTestID="sound-overlay-close"
            />
          </View>
          <ScrollView style={{ flex: 1, minHeight: 0 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Pressable
              testID="sound-overlay-none"
              accessibilityRole="button"
              accessibilityState={{ selected: !selected }}
              aria-pressed={!selected}
              onPress={() => onSelect(undefined)}
              style={[styles.option, !selected && { borderColor: C.accent, backgroundColor: C.accentDim }]}
            >
              <Ionicons name={!selected ? "checkmark-circle" : "ellipse-outline"} size={18} color={!selected ? C.accent : C.textTertiary} />
              <Text style={styles.optionText}>{ko ? "겹침 없음" : "No extra click"}</Text>
            </Pressable>
            {options.filter((option) => option.value !== base).map((option) => {
              const active = selected === option.value;
              return (
                <Pressable
                  key={option.value}
                  testID={`sound-overlay-option-${option.value}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  aria-pressed={active}
                  onPress={() => onSelect(option.value)}
                  style={[styles.option, active && { borderColor: C.accent, backgroundColor: C.accentDim }]}
                >
                  <Ionicons name={active ? "checkmark-circle" : "ellipse-outline"} size={18} color={active ? C.accent : C.textTertiary} />
                  <Text style={styles.optionText}>{option.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
