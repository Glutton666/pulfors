import React, { useEffect } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { LessonLayer } from "@/components/tutorial/LessonLayer";
import { tutorialTarget, tutorialUi } from "@/lib/tutorial/bridge";
import { useVideoText } from "./NoteVideoControls";

export function NoteAttachmentChooser({ close, photo, notebook }: {
  close: () => void;
  photo?: () => void;
  notebook: () => void;
}) {
  useEffect(() => {
    tutorialUi.note.chooserOpen = true;
    return () => { tutorialUi.note.chooserOpen = false; };
  }, []);
  const { colors: C } = useTheme();
  const tr = useVideoText();
  const action = (id: string, label: string, callback: () => void) =>
    <Pressable key={id} testID={id} ref={id === "note-attachment-photo" ? tutorialTarget("note-photo") : undefined} accessibilityRole="button"
      onPress={() => { close(); callback(); }}
      style={{ padding: 16, borderWidth: 1, borderColor: C.border, borderRadius: 10 }}>
      <Text style={{ color: C.text }}>{label}</Text>
    </Pressable>;
  return <Modal transparent visible animationType="fade" onRequestClose={close}>
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#0009", padding: 16 }}>
      <View testID="note-attachment-chooser" style={{ width: "100%", maxWidth: 380, padding: 18, gap: 12, borderRadius: 14, backgroundColor: C.surface }}>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 18, fontWeight: "700" }}>{tr("사진 · 오선노트", "Photo · Staff notebook")}</Text>
        {photo && action("note-attachment-photo", tr("사진 선택·수정", "Choose or edit photo"), photo)}
        {action("note-attachment-notebook", tr("오선노트 선택", "Choose staff notebook"), notebook)}
        {action("note-attachment-cancel", tr("취소", "Cancel"), close)}
      </View>
    </View>
    <LessonLayer />
  </Modal>;
}
