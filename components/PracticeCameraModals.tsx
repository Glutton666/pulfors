import React, { useEffect, useRef } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  Image,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { onAccentColor } from "@/lib/color-contrast";
import { getTimelapseOutputDurationSec } from "@/lib/practice-camera-state";
import { NativeCameraPreviewView } from "@/lib/practice-camera-native";
import type { PendingNoteSave, PendingTimelapseSave } from "@/hooks/usePracticeCamera";

const camText = (t: ReturnType<typeof useLanguage>["t"], key: string) =>
  (t as (section: string, key: string) => string)("practiceCamera", key);

export function WebStreamVideo({
  stream,
  muted = true,
  mirror = false,
  videoRef,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  mirror?: boolean;
  videoRef?: React.MutableRefObject<HTMLVideoElement | null>;
}) {
  const localRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = localRef.current;
    if (videoRef) videoRef.current = el;
    if (!el) return;
    if (stream) {
      el.srcObject = stream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
    return () => {
      if (videoRef && videoRef.current === el) videoRef.current = null;
    };
  }, [stream, videoRef]);

  if (Platform.OS !== "web") return null;
  return React.createElement("video", {
    ref: localRef,
    autoPlay: true,
    playsInline: true,
    muted,
    style: {
      width: "100%",
      height: "100%",
      objectFit: "cover",
      transform: mirror ? "scaleX(-1)" : undefined,
      backgroundColor: "#000",
    },
  });
}

export function CameraAnglePreviewModal({
  visible,
  stream,
  facing,
  micEnabled = false,
  nativeCameraRef,
  errorMessage,
  onStart,
  onCancel,
}: {
  visible: boolean;
  stream: MediaStream | null;
  facing: "front" | "back";
  micEnabled?: boolean;
  nativeCameraRef?: React.MutableRefObject<any>;
  errorMessage: string | null;
  onStart: () => void;
  onCancel: () => void;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const label = (k: string) => camText(t, k);

  const resolvedError =
    errorMessage === "native_dev_build_required"
      ? label("nativeDevBuildRequired")
      : errorMessage === "browser_unsupported"
        ? label("browserUnsupported")
        : errorMessage === "permission_denied"
          ? label("permissionDenied")
          : errorMessage;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View
          testID="camera-angle-preview-modal"
          style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: C.text }]}>{label("anglePreviewTitle")}</Text>
            <Pressable
              onPress={onCancel}
              testID="camera-preview-cancel"
              accessibilityRole="button"
              accessibilityLabel={label("cancel")}
              style={[styles.iconBtn, { borderColor: C.border }]}
            >
              <Ionicons name="close" size={18} color={C.textSecondary} />
            </Pressable>
          </View>

          <View style={[styles.previewBox, { borderColor: C.border }]}>
            {resolvedError ? (
              <View style={styles.errorCenter}>
                <Ionicons name="videocam-off-outline" size={32} color={C.textTertiary} />
                <Text
                  testID="camera-preview-error"
                  style={[styles.errorBody, { color: C.textSecondary }]}
                >
                  {resolvedError}
                </Text>
              </View>
            ) : Platform.OS === "web" ? (
              <WebStreamVideo stream={stream} muted mirror={facing === "front"} />
            ) : visible ? (
              <NativeCameraPreviewView
                cameraRef={nativeCameraRef}
                facing={facing}
                micEnabled={micEnabled}
                mode="picture"
              />
            ) : null}
          </View>

          <Text style={[styles.hint, { color: C.textTertiary }]}>
            {label("anglePreviewHint")}
          </Text>

          <View style={styles.actions}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              style={[styles.secondaryBtn, { borderColor: C.border }]}
            >
              <Text style={[styles.secondaryText, { color: C.textSecondary }]}>
                {label("cancel")}
              </Text>
            </Pressable>
            {!resolvedError && (
              <Pressable
                onPress={onStart}
                testID="camera-preview-start"
                accessibilityRole="button"
                style={[styles.primaryBtn, { backgroundColor: C.accent }]}
              >
                <Ionicons name="radio-button-on" size={16} color={onAccentColor(C.accent)} />
                <Text style={[styles.primaryText, { color: onAccentColor(C.accent) }]}>
                  {label("startRecording")}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function ReplaySavePromptModal({
  visible,
  error,
  onSaveYes,
  onSaveNo,
}: {
  visible: boolean;
  error: string | null;
  onSaveYes: () => void;
  onSaveNo: () => void;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const label = (k: string) => camText(t, k);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onSaveNo}>
      <View style={styles.backdrop}>
        <View
          testID="replay-save-prompt-modal"
          style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}
        >
          <Text style={[styles.title, { color: C.text }]}>{label("replaySavePromptTitle")}</Text>
          <Text style={[styles.body, { color: C.textSecondary }]}>
            {label("replaySavePromptBody")}
          </Text>
          {!!error && (
            <Text style={[styles.errorInline, { color: C.danger ?? C.accent }]}>
              {label("saveFailed")} ({error})
            </Text>
          )}
          <View style={styles.actions}>
            <Pressable
              onPress={onSaveNo}
              testID="replay-save-no"
              accessibilityRole="button"
              style={[styles.secondaryBtn, { borderColor: C.border }]}
            >
              <Text style={[styles.secondaryText, { color: C.textSecondary }]}>
                {error ? label("saveExitWithout") : label("saveNo")}
              </Text>
            </Pressable>
            <Pressable
              onPress={onSaveYes}
              testID="replay-save-yes"
              accessibilityRole="button"
              style={[styles.primaryBtn, { backgroundColor: C.accent }]}
            >
              <Text style={[styles.primaryText, { color: onAccentColor(C.accent) }]}>
                {error ? label("saveRetry") : label("saveYes")}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function TimelapseSaveModal({
  pending,
  isMetronomePlaying,
  onStopMetronome,
  onToggleOverlay,
  onSave,
  onDiscard,
}: {
  pending: PendingTimelapseSave | null;
  isMetronomePlaying: boolean;
  onStopMetronome: () => void;
  onToggleOverlay: () => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const label = (k: string) => camText(t, k);

  if (!pending) return null;
  const outputSec = getTimelapseOutputDurationSec(pending.stats).toFixed(1);
  const practiceSec = Math.round(pending.stats.activePracticeMs / 1000);
  const captureSec = Math.round(pending.stats.captureActiveMs / 1000);
  const previewFrame = pending.frames[pending.frames.length - 1] ?? pending.frames[0] ?? null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.backdrop}>
        <View
          testID="timelapse-save-modal"
          style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}
        >
          <ScrollView contentContainerStyle={{ gap: 12 }}>
            <Text style={[styles.title, { color: C.text }]}>{label("timelapseSaveTitle")}</Text>

            {/* Live save preview reflecting overlay ON/OFF */}
            <View style={[styles.previewBox, { borderColor: C.border }]}>
              {previewFrame ? (
                <Image
                  source={{ uri: previewFrame }}
                  style={StyleSheet.absoluteFillObject}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.errorCenter}>
                  <Ionicons name="film-outline" size={28} color={C.textTertiary} />
                </View>
              )}
              {pending.includeOverlay && (
                <View testID="timelapse-overlay-preview-bar" style={styles.overlayPreviewBar}>
                  <Text numberOfLines={1} style={styles.overlayPreviewText}>
                    {pending.overlayText}
                  </Text>
                </View>
              )}
            </View>

            <View style={[styles.statsRow, { borderColor: C.border, backgroundColor: C.background }]}>
              <Text style={[styles.statItem, { color: C.textSecondary }]}>
                {label("statPracticeTime")}: {practiceSec}s
              </Text>
              <Text style={[styles.statItem, { color: C.textSecondary }]}>
                {label("statCaptureTime")}: {captureSec}s
              </Text>
              <Text style={[styles.statItem, { color: C.accent }]}>
                {label("statOutputLength")}: {outputSec}s
              </Text>
            </View>

            <View style={styles.toggleRow}>
              <Text style={[styles.toggleLabel, { color: C.text }]}>
                {label("timelapseOverlayToggle")}
              </Text>
              <Switch
                testID="timelapse-overlay-switch"
                value={pending.includeOverlay}
                onValueChange={onToggleOverlay}
                trackColor={{ false: C.border, true: C.accent }}
              />
            </View>

            {isMetronomePlaying && (
              <View style={[styles.warningBox, { borderColor: C.accent }]}>
                <Text style={[styles.warningText, { color: C.text }]}>
                  {label("timelapseWaitStopMetronome")}
                </Text>
                <Pressable
                  onPress={onStopMetronome}
                  style={[styles.secondaryBtn, { borderColor: C.accent, marginTop: 6 }]}
                >
                  <Text style={[styles.secondaryText, { color: C.accent }]}>
                    {t("barModeView", "stopLabel")}
                  </Text>
                </Pressable>
              </View>
            )}

            {!!pending.saveError && (
              <Text style={[styles.errorInline, { color: C.danger ?? C.accent }]}>
                {label("saveFailed")} ({pending.saveError})
              </Text>
            )}

            <View style={styles.actions}>
              <Pressable
                onPress={onDiscard}
                testID="timelapse-discard-btn"
                disabled={pending.encoding}
                style={[styles.secondaryBtn, { borderColor: C.border }]}
              >
                <Text style={[styles.secondaryText, { color: C.textSecondary }]}>
                  {label("timelapseDiscardButton")}
                </Text>
              </Pressable>
              <Pressable
                onPress={onSave}
                testID="timelapse-save-btn"
                disabled={pending.encoding || isMetronomePlaying}
                style={[
                  styles.primaryBtn,
                  {
                    backgroundColor: C.accent,
                    opacity: pending.encoding || isMetronomePlaying ? 0.45 : 1,
                  },
                ]}
              >
                <Text style={[styles.primaryText, { color: onAccentColor(C.accent) }]}>
                  {pending.encoding ? label("timelapseExporting") : label("timelapseSaveButton")}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function NoteRecordingSaveModal({
  pending,
  onSave,
  onDiscard,
}: {
  pending: PendingNoteSave | null;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const label = (k: string) => camText(t, k);

  if (!pending) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.backdrop}>
        <View
          testID="note-recording-save-modal"
          style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}
        >
          <Text style={[styles.title, { color: C.text }]}>{label("noteSaveTitle")}</Text>
          <Text style={[styles.body, { color: C.textSecondary }]}>
            {label("statCaptureTime")}: {pending.durationSec}s
          </Text>
          {!!pending.saveError && (
            <Text style={[styles.errorInline, { color: C.danger ?? C.accent }]}>
              {label("saveFailed")} ({pending.saveError})
            </Text>
          )}
          <View style={styles.actions}>
            <Pressable
              onPress={onDiscard}
              testID="note-save-discard"
              style={[styles.secondaryBtn, { borderColor: C.border }]}
            >
              <Text style={[styles.secondaryText, { color: C.textSecondary }]}>
                {label("timelapseDiscardButton")}
              </Text>
            </Pressable>
            <Pressable
              onPress={onSave}
              testID="note-save-confirm"
              style={[styles.primaryBtn, { backgroundColor: C.accent }]}
            >
              <Text style={[styles.primaryText, { color: onAccentColor(C.accent) }]}>
                {pending.saveError ? label("saveRetry") : label("timelapseSaveButton")}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(5,7,10,0.72)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  card: {
    width: "100%",
    maxWidth: 440,
    maxHeight: "100%", // On a phone held sideways the content scrolls instead of leaving the screen.
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: { fontSize: 17, fontWeight: "700" },
  body: { fontSize: 13, lineHeight: 19 },
  hint: { fontSize: 11, lineHeight: 16 },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  previewBox: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    backgroundColor: "#000",
    position: "relative",
  },
  errorCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    gap: 10,
  },
  errorBody: { fontSize: 12, textAlign: "center", lineHeight: 18 },
  errorInline: { fontSize: 12, lineHeight: 17 },
  overlayPreviewBar: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 8,
    backgroundColor: "rgba(10,12,16,0.76)",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  overlayPreviewText: { color: "#F5F7FA", fontSize: 11, fontWeight: "600" },
  statsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statItem: { fontSize: 11, fontWeight: "600" },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  toggleLabel: { flex: 1, fontSize: 13, fontWeight: "600" },
  warningBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  warningText: { fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: "row", gap: 10, marginTop: 4 },
  secondaryBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  secondaryText: { fontSize: 13, fontWeight: "600" },
  primaryBtn: {
    flex: 1.3,
    minHeight: 42,
    borderRadius: 10,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  primaryText: { fontSize: 13, fontWeight: "700" },
});
