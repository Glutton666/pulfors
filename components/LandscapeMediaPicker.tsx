import React, { useEffect, useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  getLandscapeMediaAttachment,
  isLandscapeAudioMedia,
  type LandscapeMedia,
} from "@/lib/landscape-media";
import type { NoteVideoAttachment } from "@/lib/note-video";
import type { PracticeEntry } from "@/lib/storage";
import type { BeatType } from "@/lib/metronome-engine";
import { NoteMediaSetup } from "./NoteMediaSetup";

export interface LandscapeMediaPickerProps {
  visible: boolean;
  media: LandscapeMedia | null;
  busy: boolean;
  ready: boolean;
  error: string;
  onClose: () => void;
  onPhoto: () => void;
  onVideo: () => void;
  onLink: (link: string, audioOnly?: boolean) => void;
  onSaveAttachment?: (attachment?: NoteVideoAttachment) => void;
  onRemove: () => void;
  bpm?: number;
  beatsPerMeasure?: number;
  beatTypes?: BeatType[];
  soundSet?: string;
  masterVolume?: number;
  denominator?: 2 | 4 | 8;
}

const copy = (t: ReturnType<typeof useLanguage>["t"], key: string) =>
  (t as (section: string, key: string) => string)("landscapeMedia", key);

export function LandscapeMediaPicker({
  visible,
  media,
  busy,
  ready,
  error,
  onClose,
  onPhoto,
  onVideo,
  onLink,
  onSaveAttachment,
  onRemove,
  bpm = 120,
  beatsPerMeasure = 4,
  beatTypes,
  soundSet = "classic",
  masterVolume = 1,
  denominator = 4,
}: LandscapeMediaPickerProps) {
  const { colors: C } = useTheme();
  const { t, language } = useLanguage();
  const { height } = useWindowDimensions();
  const [link, setLink] = useState("");
  const [youtubeAudioOnly, setYoutubeAudioOnly] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const locked = busy || !ready;
  const label = (key: string) => copy(t, key);
  const attachment = getLandscapeMediaAttachment(media);
  const isAudio = isLandscapeAudioMedia(media);

  useEffect(() => {
    if (visible) {
      setLink("");
      setYoutubeAudioOnly(
        attachment?.source.kind === "youtube" && attachment.source.audioOnly === true,
      );
      setSetupOpen(false);
    }
  }, [visible, attachment]);

  const beatPracticeEntry = useMemo<PracticeEntry>(
    () => ({
      id: "beat-landscape-media",
      label: label("title"),
      bpm,
      beatsPerMeasure,
      beatTypes:
        beatTypes && beatTypes.length === beatsPerMeasure
          ? beatTypes
          : Array.from({ length: beatsPerMeasure }, (_, i) => (i === 0 ? "accent" : "normal")),
      subdivisions: 1,
      subdivisionPattern: ["accent"],
      beatSubdivisions: {},
      barRepeats: [],
      barLoopMode: "loop",
      createdAt: 0,
      mode: "beat",
      noteVideo: attachment ?? undefined,
    }),
    [bpm, beatsPerMeasure, beatTypes, attachment, t],
  );

  if (visible && setupOpen && onSaveAttachment) {
    return (
      <NoteMediaSetup
        label={label("title")}
        video={attachment ?? undefined}
        entry={beatPracticeEntry}
        draftId="beat-landscape"
        soundSet={soundSet}
        masterVolume={masterVolume}
        denominator={denominator}
        onClose={() => setSetupOpen(false)}
        onSave={(next) => {
          setSetupOpen(false);
          onSaveAttachment(next);
        }}
      />
    );
  }

  const buttonStyle = (disabled = false) => [
    styles.actionButton,
    { backgroundColor: C.background, borderColor: C.border, opacity: disabled ? 0.45 : 1 },
  ];
  const sourceDetails =
    media?.kind === "photo"
      ? label("photo")
      : attachment
        ? attachment.source.kind === "file"
          ? attachment.source.name
          : isAudio
            ? label("audioBadge")
            : label("videoBadge")
        : label("empty");

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: C.surface,
              borderColor: C.border,
              maxHeight: Math.min(height - 32, 600),
            },
          ]}
          testID="landscape-media-picker"
        >
          <View style={styles.header}>
            <View style={styles.headingCopy}>
              <Text style={[styles.title, { color: C.text }]}>{label("title")}</Text>
              <Text style={[styles.subtitle, { color: C.textTertiary }]}>
                {label("sourceHelp")}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={label("close")}
              testID="landscape-media-close"
              style={[styles.closeButton, { borderColor: C.border }]}
            >
              <Ionicons name="close" size={19} color={C.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.pickerActions}>
              <Pressable
                onPress={onPhoto}
                disabled={locked}
                accessibilityRole="button"
                accessibilityLabel={label("photo")}
                testID="landscape-media-pick-photo"
                style={buttonStyle(locked)}
              >
                <Ionicons name="image-outline" size={19} color={C.accent} />
                <Text style={[styles.buttonText, { color: C.text }]}>{label("photo")}</Text>
              </Pressable>
              {onSaveAttachment ? (
                <Pressable
                  onPress={() => setSetupOpen(true)}
                  disabled={locked}
                  accessibilityRole="button"
                  accessibilityLabel={label("mediaSetup")}
                  testID="landscape-media-open-setup"
                  style={buttonStyle(locked)}
                >
                  <Ionicons name="musical-notes-outline" size={19} color={C.accent} />
                  <Text style={[styles.buttonText, { color: C.text }]}>{label("mediaSetup")}</Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={onVideo}
                  disabled={locked}
                  accessibilityRole="button"
                  accessibilityLabel={label("file")}
                  testID="landscape-media-pick-video"
                  style={buttonStyle(locked)}
                >
                  <Ionicons name="videocam-outline" size={19} color={C.accent} />
                  <Text style={[styles.buttonText, { color: C.text }]}>{label("file")}</Text>
                </Pressable>
              )}
            </View>
            <Text style={[styles.helpText, { color: C.textTertiary }]}>
              {onSaveAttachment ? label("mediaSetupHint") : label("fileHelp")}
            </Text>

            <View style={[styles.divider, { backgroundColor: C.border }]} />
            <Text style={[styles.sectionTitle, { color: C.text }]}>{label("link")}</Text>
            <TextInput
              value={link}
              onChangeText={setLink}
              editable={!locked}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder={label("linkPlaceholder")}
              placeholderTextColor={C.textTertiary}
              accessibilityLabel={label("link")}
              testID="landscape-media-link"
              style={[
                styles.linkInput,
                {
                  color: C.text,
                  backgroundColor: C.background,
                  borderColor: C.border,
                  opacity: locked ? 0.55 : 1,
                },
              ]}
            />
            <Pressable
              onPress={() => setYoutubeAudioOnly((prev) => !prev)}
              disabled={locked}
              accessibilityRole="switch"
              accessibilityState={{ checked: youtubeAudioOnly }}
              accessibilityLabel={language === "ko" ? "화면 숨기고 음원으로만 넣기" : "Audio only (hide video)"}
              testID="landscape-media-youtube-audio-only"
              style={[
                styles.actionButton,
                {
                  backgroundColor: youtubeAudioOnly ? C.accentDim : C.background,
                  borderColor: youtubeAudioOnly ? C.accent : C.border,
                  opacity: locked ? 0.45 : 1,
                },
              ]}
            >
              <Ionicons
                name={youtubeAudioOnly ? "musical-notes" : "musical-notes-outline"}
                size={18}
                color={youtubeAudioOnly ? C.accent : C.textSecondary}
              />
              <Text style={[styles.buttonText, { color: youtubeAudioOnly ? C.accent : C.text }]}>
                {language === "ko" ? "화면 숨기고 음원으로만 넣기" : "Audio only (hide video)"}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => onLink(link.trim(), youtubeAudioOnly)}
              disabled={locked || !link.trim()}
              accessibilityRole="button"
              accessibilityLabel={label("saveLink")}
              testID="landscape-media-save-link"
              style={[
                styles.primaryButton,
                { backgroundColor: C.accent, opacity: locked || !link.trim() ? 0.45 : 1 },
              ]}
            >
              <Text style={[styles.primaryText, { color: C.background }]}>
                {label("saveLink")}
              </Text>
            </Pressable>

            <View
              style={[
                styles.selected,
                { backgroundColor: C.background, borderColor: C.border },
              ]}
            >
              <Ionicons
                name={
                  media?.kind === "photo"
                    ? "image-outline"
                    : isAudio
                      ? "musical-notes-outline"
                      : attachment
                        ? "videocam-outline"
                        : "remove-outline"
                }
                size={18}
                color={C.textSecondary}
              />
              <Text numberOfLines={1} style={[styles.selectedText, { color: C.textSecondary }]}>
                {sourceDetails}
              </Text>
              {media && (
                <Pressable
                  onPress={onRemove}
                  disabled={locked}
                  accessibilityRole="button"
                  accessibilityLabel={label("remove")}
                  testID="landscape-media-remove"
                  style={[
                    styles.removeButton,
                    { borderColor: C.border, opacity: locked ? 0.45 : 1 },
                  ]}
                >
                  <Ionicons name="trash-outline" size={16} color={C.textSecondary} />
                </Pressable>
              )}
            </View>
            {!!error && (
              <Text
                accessibilityRole="alert"
                style={[styles.errorText, { color: C.danger ?? C.textSecondary }]}
              >
                {error}
              </Text>
            )}
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: C.border }]}>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={label("close")}
              style={[styles.footerButton, { borderColor: C.border }]}
            >
              <Text style={[styles.footerText, { color: C.textSecondary }]}>
                {label("close")}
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
    backgroundColor: "rgba(5,7,10,0.66)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  sheet: {
    width: "100%",
    maxWidth: 460,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 17,
    paddingBottom: 12,
  },
  headingCopy: { flex: 1, gap: 4 },
  title: { fontSize: 18, fontWeight: "700" },
  subtitle: { fontSize: 12, lineHeight: 17 },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: { flexShrink: 1 },
  content: { paddingHorizontal: 18, paddingBottom: 14 },
  pickerActions: { flexDirection: "row", gap: 10 },
  actionButton: {
    flex: 1,
    minHeight: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 8,
  },
  buttonText: { fontSize: 13, fontWeight: "600" },
  helpText: { marginTop: 8, fontSize: 11, lineHeight: 16 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 15 },
  sectionTitle: { marginBottom: 8, fontSize: 13, fontWeight: "700" },
  linkInput: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 9,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  primaryButton: {
    minHeight: 42,
    marginTop: 9,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { fontSize: 13, fontWeight: "700" },
  selected: {
    minHeight: 44,
    marginTop: 13,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 10,
  },
  selectedText: { flex: 1, fontSize: 12, fontWeight: "600" },
  removeButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  errorText: { marginTop: 9, fontSize: 12, lineHeight: 17 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 18, paddingVertical: 12 },
  footerButton: {
    minHeight: 40,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  footerText: { fontSize: 13, fontWeight: "600" },
});
