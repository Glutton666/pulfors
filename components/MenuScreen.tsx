import React from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  Linking,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { PUBLIC_WEBSITE_URL } from "@/constants/website";
import { alertInfo } from "@/lib/confirm";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useScale } from "@/lib/scale";
import {
  MODE_HEADER_TOP_PADDING,
  MODE_HEADER_ROW_HEIGHT,
  MODE_HEADER_CONTENT_GAP,
} from "@/lib/mode-dial-logic";

interface MenuScreenProps {
  topInset: number;
  showLab: boolean;
  onShowLabChange: (visible: boolean) => void;
  onClose: () => void;
  onOpenDial: () => void;
  onSettings: () => void;
  onProfile: () => void;
  onSignalGen: () => void;
  onWorkUp: () => void;
  onPolygon: () => void;
  onAssistant: () => void;
  onDrumKit: () => void;
  onEnsembleRoom: () => void;
  labAccess?: "allowed" | "locked" | "unavailable";
  onOpenLabLocked?: () => void;
}

export function MenuScreen({
  topInset,
  showLab,
  onShowLabChange,
  onClose,
  onOpenDial,
  onSettings,
  onProfile,
  onSignalGen,
  onWorkUp,
  onPolygon,
  onAssistant,
  onDrumKit,
  onEnsembleRoom,
  labAccess = "unavailable",
  onOpenLabLocked,
}: MenuScreenProps) {
  const { colors: C } = useTheme();
  const { t, language } = useLanguage();
  const S = useScale();
  const { bottom: bottomInset } = useSafeAreaInsets();
  const ITEM_H = S.ms(64, 0.4);
  const ICON_SIZE = S.ms(22, 0.4);

  const mainItems: {
    icon: React.ReactNode;
    label: string;
    onPress: () => void;
    testID?: string;
    locked?: boolean;
    disabled?: boolean;
  }[] = [
    {
      icon: <Ionicons name="settings-outline" size={ICON_SIZE} color={C.textSecondary} />,
      label: t("main", "menuSettings"),
      onPress: onSettings,
    },
    {
      icon: <Ionicons name="person-circle-outline" size={ICON_SIZE} color={C.accent} />,
      label: t("main", "menuProfile"),
      onPress: onProfile,
      testID: "menu-profile",
    },
    {
      icon: <MaterialCommunityIcons name="waveform" size={ICON_SIZE} color={C.accent} />,
      label: t("main", "menuSignalGenerator"),
      onPress: onSignalGen,
    },
    {
      icon: <MaterialCommunityIcons name="chart-line" size={ICON_SIZE} color={C.accent} />,
      label: t("main", "menuWorkUp"),
      onPress: onWorkUp,
      testID: "menu-work-up",
    },
    {
      icon: (
        <Ionicons
          name="flask-outline"
          size={ICON_SIZE}
          color={labAccess === "unavailable" ? C.textTertiary : C.accent}
        />
      ),
      label: t("main", "menuLab"),
      onPress: () => {
        if (labAccess === "unavailable") return;
        if (labAccess === "locked") {
          onOpenLabLocked?.();
        } else {
          onShowLabChange(true);
        }
      },
      testID: "menu-lab",
      locked: labAccess === "locked",
      disabled: labAccess === "unavailable",
    },
  ];

  const labItems: {
    icon: React.ReactNode;
    label: string;
    onPress: () => void;
    testID?: string;
    locked?: boolean;
    disabled?: boolean;
  }[] = [
    {
      icon: <Ionicons name="mic-outline" size={ICON_SIZE} color={C.accent} />,
      label: t("main", "menuAssistant"),
      onPress: onAssistant,
      testID: "menu-assistant",
    },
    {
      icon: <Ionicons name="shapes-outline" size={ICON_SIZE} color={C.accent} />,
      label: t("polygon", "polygonMenuLabel"),
      onPress: onPolygon,
      testID: "menu-polygon",
    },
    {
      icon: <MaterialCommunityIcons name="music-note-outline" size={ICON_SIZE} color={C.accent} />,
      label: t("main", "menuDrumKit"),
      onPress: onDrumKit,
      testID: "menu-drum-kit",
    },
    {
      icon: <Ionicons name="people-outline" size={ICON_SIZE} color={C.accent} />,
      label: t("main", "menuEnsembleRoom"),
      onPress: onEnsembleRoom,
      testID: "menu-ensemble-room",
    },
  ];
  const items = showLab ? labItems : mainItems;

  return (
    <View
      style={[
        StyleSheet.absoluteFillObject,
        { zIndex: 500, backgroundColor: C.background },
      ]}
    >
      <Pressable
        onPress={showLab ? () => onShowLabChange(false) : onOpenDial}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          minHeight: topInset + MODE_HEADER_TOP_PADDING + MODE_HEADER_ROW_HEIGHT + MODE_HEADER_CONTENT_GAP,
          paddingTop: topInset + MODE_HEADER_TOP_PADDING,
          paddingHorizontal: 24,
          paddingBottom: MODE_HEADER_CONTENT_GAP,
          borderBottomWidth: 1,
          borderBottomColor: C.border,
        }}
        accessibilityRole="button"
        accessibilityLabel={showLab ? t("main", "menuBack") : t("switcher", "openDial")}
        accessibilityHint={showLab ? t("main", "menuBackHint") : t("switcher", "openDialHint")}
      >
        <Ionicons
          name={showLab ? "chevron-back" : "menu"}
          size={S.ms(20, 0.4)}
          color={C.accent}
        />
        <Text
          style={{
            fontFamily: "SpaceGrotesk_700Bold",
            fontSize: S.ms(18, 0.4),
            color: C.accent,
            letterSpacing: 1.2,
            textTransform: "uppercase",
          }}
        >
          {showLab ? t("main", "menuLab") : t("switcher", "menu")}
        </Text>
      </Pressable>

      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: S.ms(8, 0.3),
          paddingBottom: showLab ? S.ms(8, 0.3) : 0,
        }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {items.map((item, idx) => (
          <React.Fragment key={idx}>
            <Pressable
              disabled={item.disabled}
              style={({ pressed }) => ({
                flexDirection: "row" as const,
                alignItems: "center" as const,
                gap: S.ms(16, 0.4),
                height: ITEM_H,
                paddingHorizontal: S.ms(20, 0.3),
                backgroundColor: !item.disabled && pressed ? C.surfaceLight : "transparent",
                opacity: item.disabled ? 0.45 : 1,
              })}
              onPress={item.onPress}
              accessibilityRole="menuitem"
              accessibilityLabel={item.label}
              accessibilityState={{ disabled: Boolean(item.disabled) }}
              testID={item.testID}
            >
              <View style={{ width: S.ms(28, 0.4), alignItems: "center" as const }}>
                {item.icon}
              </View>
              <Text
                style={{
                  flex: 1,
                  fontFamily: "SpaceGrotesk_500Medium",
                  fontSize: S.ms(16, 0.4),
                  color: item.disabled ? C.textTertiary : C.text,
                }}
              >
                {item.label}
              </Text>
              {item.disabled && (
                <Ionicons name="lock-closed" size={14} color={C.textTertiary} />
              )}
              {item.locked && (
                <View
                  testID="menu-lab-pro-badge"
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 999,
                    backgroundColor: C.accentDim,
                    borderWidth: 1,
                    borderColor: C.accent,
                  }}
                >
                  <Ionicons name="lock-closed" size={11} color={C.accent} />
                  <Text style={{ fontSize: 11, fontWeight: "700", color: C.accent }}>
                    {t("premium", "badgePro")}
                  </Text>
                </View>
              )}
              <Ionicons
                name="chevron-forward"
                size={S.ms(16, 0.3)}
                color={C.textTertiary}
              />
            </Pressable>
            {idx < items.length - 1 && (
              <View
                style={{
                  height: 1,
                  backgroundColor: C.border,
                  marginHorizontal: S.ms(20, 0.3),
                  opacity: 0.5,
                }}
              />
            )}
          </React.Fragment>
        ))}
        {!showLab && <View style={{
          marginTop: "auto",
          padding: 20,
          paddingBottom: 20 + bottomInset,
          gap: 8,
          borderTopWidth: 1,
          borderTopColor: C.border,
        }}>
          <Text style={{ color: C.textSecondary }}>{t("settings", "webVersionLink")}</Text>
          <Text style={{ color: C.textTertiary, fontSize: 12 }} selectable>{PUBLIC_WEBSITE_URL}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Pressable testID="menu-open-website" accessibilityRole="link" style={{ padding: 12, minHeight: 44 }}
              onPress={async () => {
                try { await Linking.openURL(PUBLIC_WEBSITE_URL); }
                catch { alertInfo(t("settings", "error"), t("settings", "webVersionOpenFailed")); }
              }}><Text style={{ color: C.accent }}>{t("settings", "webVersionOpen")}</Text></Pressable>
            <Pressable testID="menu-copy-website" accessibilityRole="button" style={{ padding: 12, minHeight: 44 }}
              onPress={async () => {
                try { await Clipboard.setStringAsync(PUBLIC_WEBSITE_URL); alertInfo(t("settings", "webVersionCopied")); }
                catch { alertInfo(t("settings", "error")); }
              }}><Text style={{ color: C.accent }}>{t("settings", "webVersionCopy")}</Text></Pressable>
          </View>
        </View>}
      </ScrollView>
    </View>
  );
}
