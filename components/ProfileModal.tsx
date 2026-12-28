import React, { useCallback, useState } from "react";
import { View, Text, Pressable, KeyboardAvoidingView, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AnimatedModal } from "@/components/AnimatedModal";
import { type SettingsProfileTabProps } from "@/components/settings/SettingsProfileTab";
import { ProfileManager } from "@/components/ProfileManager";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { confirmDestructive } from "@/lib/confirm";

export type ProfileModalProps = Omit<SettingsProfileTabProps, "visible"> & {
  visible: boolean;
  onClose: () => void;
};

export function ProfileModal({ visible, onClose, roomTrackingActive, trackingRoomName, onStartRoomTracking, onStopRoomTracking }: ProfileModalProps) {
  const { colors: C } = useTheme();
  const { t, language } = useLanguage();
  const [exitState, setExitState] = useState({ dirty: false, busy: false });
  const onExitStateChange = useCallback((dirty: boolean, busy: boolean) => setExitState({ dirty, busy }), []);
  const requestClose = () => {
    if (exitState.busy) return;
    if (!exitState.dirty) { onClose(); return; }
    confirmDestructive(language === "ko" ? "저장하지 않은 프로필 편집을 버릴까요?" : "Discard unsaved profile edits?", {
      confirmText: language === "ko" ? "버리고 닫기" : "Discard and close",
      cancelText: language === "ko" ? "계속 편집" : "Keep editing",
      onConfirm: onClose,
    });
  };
  const insets = useSafeAreaInsets();

  return (
    <AnimatedModal visible={visible} onRequestClose={requestClose} statusBarTranslucent>
      <View testID="profile-screen" style={{ flex: 1, backgroundColor: C.background, paddingTop: insets.top || (Platform.OS === "web" ? 67 : 0), paddingBottom: insets.bottom || (Platform.OS === "web" ? 34 : 0) }}>
          <View style={{ flexDirection: "row", alignItems: "center", width: "100%", maxWidth: 716, alignSelf: "center", paddingHorizontal: 8, paddingVertical: 4 }}>
            <Pressable onPress={requestClose} accessibilityRole="button" accessibilityLabel={t("a11y", "closeModal")} testID="profile-back"
              style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="chevron-back" size={24} color={C.textSecondary} />
            </Pressable>
            <Text accessibilityRole="header" style={{ flex: 1, color: C.text, fontFamily: "SpaceGrotesk_700Bold", fontSize: 20 }}>
              {t("settings", "profileTab")}
            </Text>
          </View>
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ flex: 1, minHeight: 0, padding: 18, paddingTop: 8 }}>
            {visible && <ProfileManager onExitStateChange={onExitStateChange}
              roomTrackingActive={roomTrackingActive} trackingRoomName={trackingRoomName}
              onStartRoomTracking={onStartRoomTracking} onStopRoomTracking={onStopRoomTracking} />}
          </KeyboardAvoidingView>
      </View>
    </AnimatedModal>
  );
}
