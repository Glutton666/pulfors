import React, { useState, useRef, useCallback, useEffect } from "react";
import {
  View,
  Text,
  Pressable,
  Platform,
} from "react-native";
import { Alert } from "@/lib/alert";
import { Ionicons } from "@expo/vector-icons";
import { SettingsGroup } from "@/components/setup/SettingsGroup";
import { useScale } from "@/lib/scale";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { kbStyles } from "@/components/SettingsModal.styles";
import type { KbSectionKey , TranslationFn } from "@/lib/i18n";
import type { SettingsScope } from "@/components/SettingsModal";
import {
  DEFAULT_BINDINGS,
  MODE_KEY_ACTIONS,
  buildLabel,
  executeRebind,
  executeRebindReset,
  type KeyBindingsMap,
  type KeyAction,
  type KeyBinding,
} from "@/lib/keyboard-bindings";

interface KeyRebindOverlayProps {
  actionLabel: string;
  conflict: string | null;
  onKeyDown: (e: KeyboardEvent) => void;
  onCancel: () => void;
  t: TranslationFn;
}

function KeyRebindOverlay({ actionLabel, conflict, onKeyDown, onCancel, t }: KeyRebindOverlayProps) {
  const { colors: C } = useTheme();
  useEffect(() => {
    if (Platform.OS !== "web") return;
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onKeyDown]);

  return (
    <View style={kbStyles.overlayBg} pointerEvents="box-only" dataSet={{ capturesKeys: "true" }}>
      <View style={[kbStyles.overlayCard, { backgroundColor: C.surface, borderColor: C.border, borderWidth: 1 }]}>
        <Text style={[kbStyles.overlayTitle, { color: C.text }]}>{t("keyboard", "listening")}</Text>
        <Text style={[kbStyles.overlayActionLabel, { color: C.accent }]}>{actionLabel}</Text>
        {conflict ? (
          <Text style={kbStyles.overlayConflict}>{conflict}</Text>
        ) : (
          <Text style={[kbStyles.overlayHint, { color: C.textSecondary }]}>{t("keyboard", "pressKeyHint")}</Text>
        )}
        <Pressable style={[kbStyles.overlayCancel, { borderColor: C.border }]} onPress={onCancel}>
          <Text style={[kbStyles.overlayCancelText, { color: C.textSecondary }]}>{t("keyboard", "cancelRebind")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const KB_SECTIONS: { titleKey: KbSectionKey; rows: { action: KeyAction; labelKey: KbSectionKey }[] }[] = [
  {
    titleKey: "sectionGeneral",
    rows: [
      { action: "playPause",        labelKey: "actionPlayPause" },
      { action: "tapTempo",         labelKey: "actionTapTempo" },
      { action: "bpmUp",            labelKey: "actionBpmUp" },
      { action: "bpmDown",          labelKey: "actionBpmDown" },
      { action: "bpmRight",         labelKey: "actionBpmRight" },
      { action: "bpmLeft",          labelKey: "actionBpmLeft" },
      { action: "toggleMenu",       labelKey: "actionToggleMenu" },
      { action: "toggleStopwatch",  labelKey: "actionToggleStopwatch" },
      { action: "toggleTimer",      labelKey: "actionToggleTimer" },
      { action: "openPracticeBook", labelKey: "actionOpenBook" },
      { action: "openPolygon",      labelKey: "actionOpenPolygon" },
      { action: "showShortcuts",    labelKey: "actionShowShortcuts" },
      { action: "escape",           labelKey: "actionEscape" },
    ],
  },
  {
    titleKey: "sectionBeat",
    rows: [
      { action: "addBeatNormal",  labelKey: "actionAddNormal" },
      { action: "addBeatAccent",  labelKey: "actionAddAccent" },
      { action: "addBeatStrong",  labelKey: "actionAddStrong" },
      { action: "addBeatMute",    labelKey: "actionAddMute" },
      { action: "removeBeat",     labelKey: "actionRemoveBeat" },
      { action: "cycleBeatTypes", labelKey: "actionCycleBeat" },
      { action: "applySubdivision", labelKey: "actionApplySubdivision" },
      { action: "beatQuickSave", labelKey: "actionBeatQuickSave" },
      { action: "denominatorUp", labelKey: "actionDenominatorUp" },
      { action: "denominatorDown", labelKey: "actionDenominatorDown" },
    ],
  },
  {
    titleKey: "sectionSub",
    rows: [
      { action: "addSubNormal", labelKey: "actionAddSubNormal" },
      { action: "addSubAccent", labelKey: "actionAddSubAccent" },
      { action: "addSubStrong", labelKey: "actionAddSubStrong" },
      { action: "addSubMute",   labelKey: "actionAddSubMute" },
      { action: "removeSub",    labelKey: "actionRemoveSub" },
    ],
  },
  {
    titleKey: "sectionBar",
    rows: [
      { action: "loopToggle",        labelKey: "actionLoopToggle" },
      { action: "blockPlayModeNext", labelKey: "actionBlockPlayNext" },
      { action: "barPrevious", labelKey: "actionBarPrevious" },
      { action: "barNext", labelKey: "actionBarNext" },
      { action: "barBlock", labelKey: "actionBarBlock" },
      { action: "barRepeat", labelKey: "actionBarRepeat" },
      { action: "barJumpFrom", labelKey: "actionBarJumpFrom" },
      { action: "barJumpTo", labelKey: "actionBarJumpTo" },
      { action: "barVolta", labelKey: "actionBarVolta" },
      { action: "barEnd", labelKey: "actionBarEnd" },
      { action: "barCopy", labelKey: "actionBarCopy" },
      { action: "barPaste", labelKey: "actionBarPaste" },
      { action: "barRepeatMode", labelKey: "actionBarRepeatMode" },
      { action: "barAddLayer", labelKey: "actionBarAddLayer" },
      { action: "barQuickSave", labelKey: "actionBarQuickSave" },
      { action: "barOpenAudio", labelKey: "actionBarOpenAudio" },
      { action: "barRemoveSubdivision", labelKey: "actionBarRemoveSubdivision" },
      { action: "barConfirm", labelKey: "actionBarConfirm" },
      { action: "barDelete", labelKey: "actionBarDelete" },
      { action: "barMoveLeft", labelKey: "actionBarMoveLeft" },
      { action: "barMoveRight", labelKey: "actionBarMoveRight" },
    ],
  },
  {
    titleKey: "sectionNote",
    rows: [
      { action: "noteNext", labelKey: "actionNoteNext" },
    ],
  },
];

interface SettingsKeyboardTabProps {
  keyBindings?: KeyBindingsMap;
  onKeyBindingsChange?: (kb: KeyBindingsMap) => void;
  scope?: SettingsScope;
}

const SCOPE_ACTIONS: Record<SettingsScope, readonly KeyAction[]> = {
  global: Object.keys(DEFAULT_BINDINGS) as KeyAction[],
  beat: MODE_KEY_ACTIONS.beat,
  bar: MODE_KEY_ACTIONS.bar,
  note: MODE_KEY_ACTIONS.note,
  // Stage owns its working digit-to-setlist mappings in StageModeOverlay.
  stage: MODE_KEY_ACTIONS.stage,
};

export function SettingsKeyboardTab({
  keyBindings: keyBindingsProp,
  onKeyBindingsChange,
  scope = "global",
}: SettingsKeyboardTabProps) {
  const { colors: C } = useTheme();
  const S = useScale();
  const { t } = useLanguage();

  const [localKeyBindings, setLocalKeyBindings] = useState<KeyBindingsMap>(keyBindingsProp ?? DEFAULT_BINDINGS);
  const [rebindingAction, setRebindingAction] = useState<KeyAction | null>(null);
  const [rebindConflict, setRebindConflict] = useState<string | null>(null);
  const [kbSavedToast, setKbSavedToast] = useState(false);
  const kbSavedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (keyBindingsProp) setLocalKeyBindings(keyBindingsProp);
  }, [keyBindingsProp]);

  useEffect(() => {
    return () => {
      if (kbSavedTimerRef.current) clearTimeout(kbSavedTimerRef.current);
    };
  }, []);

  const showKbSaved = useCallback(() => {
    setKbSavedToast(true);
    if (kbSavedTimerRef.current) clearTimeout(kbSavedTimerRef.current);
    kbSavedTimerRef.current = setTimeout(() => setKbSavedToast(false), 1500);
  }, []);
  const scopedActions = SCOPE_ACTIONS[scope];

  const handleRebindPress = (action: KeyAction) => {
    setRebindingAction(action);
    setRebindConflict(null);
  };

  const handleRebindKeyDown = (e: KeyboardEvent) => {
    if (!rebindingAction) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.code === "Escape") {
      setRebindingAction(null);
      setRebindConflict(null);
      return;
    }

    const newBinding: KeyBinding = {
      code: e.code,
      shift: e.shiftKey || undefined,
      ctrl: (e.ctrlKey || e.metaKey) || undefined,
      alt: e.altKey || undefined,
      label: buildLabel({ code: e.code, shift: e.shiftKey || undefined, ctrl: (e.ctrlKey || e.metaKey) || undefined, alt: e.altKey || undefined }),
    };
    if (!newBinding.shift) delete newBinding.shift;
    if (!newBinding.ctrl) delete newBinding.ctrl;
    if (!newBinding.alt) delete newBinding.alt;

    executeRebind(localKeyBindings, rebindingAction, newBinding, {
      setLocalKeyBindings,
      setRebindingAction,
      setRebindConflict,
      onKeyBindingsChange,
      showKbSaved,
      conflictMessage: t("keyboard", "conflict"),
      persistLegacy: scope === "global",
      mode: scope === "global" ? undefined : scope,
    });
  };

  return (
    <View>
      {rebindingAction !== null && (
        <KeyRebindOverlay
          actionLabel={t("keyboard", KB_SECTIONS.flatMap((s) => s.rows).find((r) => r.action === rebindingAction)?.labelKey ?? "actionPlayPause")}
          conflict={rebindConflict}
          onKeyDown={handleRebindKeyDown}
          onCancel={() => { setRebindingAction(null); setRebindConflict(null); }}
          t={t}
        />
      )}
      <Pressable
        style={[kbStyles.resetBtn, { borderColor: C.border }]}
        onPress={() => {
          Alert.alert(t("keyboard", "resetAll"), t("keyboard", "resetConfirm"), [
            { text: t("keyboard", "cancel"), style: "cancel" },
            {
              text: t("keyboard", "resetBtn"),
              onPress: () => {
                const bindings = scope === "global"
                  ? { ...DEFAULT_BINDINGS }
                  : scopedActions.reduce(
                    (next, action) => ({ ...next, [action]: DEFAULT_BINDINGS[action] }),
                    { ...localKeyBindings },
                  );
                executeRebindReset({
                  setLocalKeyBindings,
                  onKeyBindingsChange,
                  showKbSaved,
                  bindings,
                  persistLegacy: scope === "global",
                });
              },
            },
          ]);
        }}
      >
        <Text style={[kbStyles.resetBtnText, { color: C.textSecondary }]}>{t("keyboard", "resetAll")}</Text>
      </Pressable>
      <Text style={{ color: C.textSecondary, paddingVertical: 12, lineHeight: 21 }}>{t("keyboard", "fixedShortcutHelp")}</Text>
      {KB_SECTIONS.map((section) => ({
        ...section,
        rows: section.rows.filter((row) => scopedActions.includes(row.action)),
      })).filter((section) => section.rows.length > 0).map((section) => (
        <SettingsGroup key={section.titleKey} title={t("keyboard", section.titleKey)}
          summary={section.rows.slice(0, 3).map(row => `${t("keyboard", row.labelKey)} ${buildLabel(localKeyBindings[row.action])}`).join(" · ")}
          testID={`settings-keyboard-${section.titleKey}`}>
          {section.rows.map((row) => {
            const binding = localKeyBindings[row.action];
            const isRebinding = rebindingAction === row.action;
            return (
              <Pressable
                key={row.action}
                style={[
                  kbStyles.row,
                  { borderBottomColor: C.border },
                  isRebinding && { backgroundColor: C.overlay10 },
                ]}
                onPress={() => handleRebindPress(row.action)}
              >
                <Text style={[kbStyles.actionLabel, { color: C.text }]}>
                  {t("keyboard", row.labelKey)}
                </Text>
                <View style={[
                  kbStyles.keyBadge,
                  { backgroundColor: isRebinding ? C.accent : C.surfaceLight, borderColor: C.border },
                ]}>
                  <Text style={[kbStyles.keyText, { color: isRebinding ? C.background : C.accent }]}>
                    {isRebinding ? t("keyboard", "pressKey") : buildLabel(binding)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </SettingsGroup>
      ))}
      {kbSavedToast && (
        <View style={kbStyles.savedToast} pointerEvents="none">
          <Text style={[kbStyles.savedToastText, { color: C.accent }]}>
            {t("keyboard", "saved")}
          </Text>
        </View>
      )}
    </View>
  );
}
