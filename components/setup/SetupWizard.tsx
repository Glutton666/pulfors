import React, { useEffect, useRef } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";

export type SetupStep = {
  id: string; title: string; summary?: string; valid?: boolean; content: React.ReactNode;
};
export function SetupWizard({
  steps, step, onStepChange, onComplete, onDiscard, busy = false, error, review,
  completeLabel, finalTitle, finalContent, testID = "setup-wizard", children, draftLoadFailed = false,
}: {
  steps: SetupStep[]; step: number; onStepChange: (step: number) => void;
  onComplete: () => void; onDiscard?: () => void; busy?: boolean; error?: string;
  review?: React.ReactNode; completeLabel?: string; testID?: string;
  /** Title and top content of the last page, above the step summaries. */
  finalTitle?: string; finalContent?: React.ReactNode;
  children?: React.ReactNode;
  /** Allows explicit recovery from an unreadable draft, never from an in-flight save. */
  draftLoadFailed?: boolean;
}) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const ko = language === "ko";
  const index = Math.max(0, Math.min(steps.length, step));
  const final = index === steps.length;
  const scroll = useRef<ScrollView>(null);
  useEffect(() => { scroll.current?.scrollTo?.({ y: 0, animated: false }); }, [index]);
  const button = (label: string, press: () => void, id: string, disabled = false, primary = false) =>
    <Pressable testID={`${testID}-${id}`} accessibilityRole="button" accessibilityState={{ disabled }}
      disabled={disabled} onPress={press} style={{ minHeight: 44, paddingHorizontal: 15, paddingVertical: 10,
        justifyContent: "center", borderRadius: 9, borderWidth: 1, borderColor: primary ? C.accent : C.border,
        backgroundColor: primary ? C.accentDim : C.surface, opacity: disabled ? 0.4 : 1 }}>
      <Text style={{ color: primary ? C.accent : C.text, fontWeight: "600" }}>{label}</Text>
    </Pressable>;
  return <View testID={testID} style={{ flex: 1, minHeight: 0, gap: 10 }}>
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={{ color: C.accent, fontWeight: "700" }}>
        {index + 1}/{steps.length + 1} · {final ? finalTitle ?? (ko ? "확인" : "Review") : steps[index]?.title}
      </Text>
      <View accessibilityRole="progressbar" accessibilityLabel={ko ? "설정 진행" : "Setup progress"}
        accessibilityValue={{ min: 1, max: steps.length + 1, now: index + 1 }} style={{ flexDirection: "row", gap: 4 }}>
        {Array.from({ length: steps.length + 1 }, (_, i) => <View key={i} style={{ flex: 1, height: 3,
          borderRadius: 2, backgroundColor: i <= index ? C.accent : C.border }} />)}
      </View>
    </View>
    <ScrollView ref={scroll} testID={`${testID}-scroll`} keyboardShouldPersistTaps="handled"
      style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ gap: 12, paddingBottom: 12 }}>
      {final ? <>
        {finalContent}
        <Text style={{ color: C.textSecondary }}>{ko ? "항목을 누르면 해당 단계로 돌아가요." : "Select an item to return to that step."}</Text>
        {steps.map((item, i) => <Pressable key={item.id} testID={`${testID}-review-${item.id}`}
          accessibilityRole="button" disabled={busy} onPress={() => onStepChange(i)}
          style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border, gap: 5 }}>
          <Text style={{ color: C.text, fontWeight: "600" }}>{item.title}</Text>
          {!!item.summary && <Text style={{ color: C.textSecondary }}>{item.summary}</Text>}
        </Pressable>)}
        {review}
      </> : children ?? steps[index]?.content}
    </ScrollView>
    {!!error && <Text accessibilityRole="alert" style={{ color: C.danger }}>{error}</Text>}
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.border }}>
      {onDiscard && button(ko ? "임시본 버리기" : "Discard draft", onDiscard, "discard", busy && !draftLoadFailed)}
      <View style={{ flex: 1 }} />
      {index > 0 && button(ko ? "이전" : "Back", () => onStepChange(index - 1), "back", busy)}
      {final ? button(completeLabel ?? (ko ? "완료" : "Finish"), onComplete, "complete", busy || steps.some(s => s.valid === false), true)
        : button(ko ? "다음" : "Next", () => onStepChange(index + 1), "next", busy || steps[index]?.valid === false, true)}
    </View>
  </View>;
}
