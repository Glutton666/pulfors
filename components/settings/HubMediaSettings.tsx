import React, { useCallback, useEffect, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, Switch, Text, TextInput, View, useWindowDimensions } from "react-native";
import { useTheme, type HubMedia } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { deleteStoredNoteMedia, pickNoteMedia } from "@/lib/note-video-files";
import { parseYouTubeVideo, type VideoDriver, type VideoReading } from "@/lib/note-video";
import { activeStorageProfile } from "@/lib/profile-storage";
import { NoteVideoPlayer } from "@/components/NoteVideoPlayer";

function HubVolumeSlider({ value, onChange, testID }: { value: number; onChange: (value: number) => void; testID?: string }) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const width = useRef(1);
  const trackRef = useRef<View>(null);
  const trackLeft = useRef(0);
  const setFromX = useCallback((x: number) => {
    onChange(Math.max(0, Math.min(1, x / width.current)));
  }, [onChange]);
  return (
    <View style={{ gap: 8, minWidth: 120 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ color: C.textSecondary, fontSize: 12 }}>
          {language === "ko" ? "미디어 볼륨" : "Media volume"}
        </Text>
        <Text style={{ color: C.text, fontSize: 12, fontVariant: ["tabular-nums"] }}>
          {Math.round(value * 100)}%
        </Text>
      </View>
      <View
        testID={testID}
        accessibilityRole="adjustable"
        accessibilityLabel={language === "ko" ? "미디어 볼륨" : "Media volume"}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) =>
          onChange(Math.max(0, Math.min(1, value + (nativeEvent.actionName === "increment" ? 0.05 : -0.05))))
        }
        ref={trackRef}
        onLayout={(event) => { width.current = Math.max(1, event.nativeEvent.layout.width); }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(event) => {
          const pageX = event.nativeEvent.pageX;
          const localX = event.nativeEvent.locationX;
          trackRef.current?.measureInWindow((x) => {
            trackLeft.current = x;
            setFromX(typeof pageX === "number" ? pageX - x : localX);
          });
        }}
        onResponderMove={(event) => {
          const pageX = event.nativeEvent.pageX;
          setFromX(typeof pageX === "number" ? pageX - trackLeft.current : event.nativeEvent.locationX);
        }}
        style={{ height: 32, justifyContent: "center", cursor: "pointer" as any }}
      >
        <View style={{ height: 6, borderRadius: 3, backgroundColor: C.border, overflow: "hidden" }}>
          <View style={{ width: `${Math.round(value * 100)}%`, height: "100%", backgroundColor: C.accent }} />
        </View>
        <View style={{
          position: "absolute", left: `${Math.round(value * 100)}%`, marginLeft: -8,
          width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: C.background,
          backgroundColor: C.accent,
        }} />
      </View>
    </View>
  );
}

export function HubMediaSettings() {
  const { colors: C, hubMedia, setHubMedia } = useTheme();
  const { language } = useLanguage();
  const { width } = useWindowDimensions();
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState<VideoReading | null>(null);
  const driver = useRef<VideoDriver | null>(null);
  const tr = useCallback((ko: string, en: string) => language === "ko" ? ko : en, [language]);
  const compact = width < 560;
  const isPlayingPreview = reading?.phase === "playing";

  useEffect(() => () => driver.current?.pause(), []);

  const setDriver = useCallback((next: VideoDriver | null) => { driver.current = next; }, []);
  const showError = (message: string) => setError(message);
  const deleteDetachedMediaFile = (source: HubMedia["source"] | undefined) => {
    if (source?.kind !== "file") return;
    const profile = activeStorageProfile();
    setTimeout(() => { void deleteStoredNoteMedia(source.assetId, profile).catch(() => {}); }, 0);
  };

  const addPickedMedia = async (kind: "audio" | "video") => {
    setError("");
    try {
      const source = await pickNoteMedia(kind);
      if (!source) return;
      const previous = hubMedia?.source;
      driver.current?.pause();
      setHubMedia({ source, volume: hubMedia?.volume ?? 1, syncWithMetronome: hubMedia?.syncWithMetronome ?? false });
      setReading(null);
      driver.current = null;
      deleteDetachedMediaFile(previous);
    } catch {
      showError(tr("파일을 불러오지 못했어요. MP3·M4A·WAV 또는 MP4·MOV·WEBM 파일을 선택해 주세요 (최대 150MB).",
        "Could not add that file. Choose MP3, M4A, WAV, MP4, MOV or WEBM (up to 150 MB)."));
    }
  };

  const addLink = () => {
    const videoId = parseYouTubeVideo(link);
    if (!videoId) {
      showError(tr("유효한 YouTube 영상 링크를 입력해 주세요.", "Enter a valid YouTube video link."));
      return;
    }
    const previous = hubMedia?.source;
    driver.current?.pause();
    setHubMedia({
      source: { kind: "youtube", videoId },
      volume: hubMedia?.volume ?? 1,
      syncWithMetronome: hubMedia?.syncWithMetronome ?? false,
    });
    setLink("");
    setReading(null);
    driver.current?.pause();
    driver.current = null;
    deleteDetachedMediaFile(previous);
    setError("");
  };

  const removeMedia = () => {
    const previous = hubMedia?.source;
    driver.current?.pause();
    driver.current = null;
    setHubMedia(null);
    setReading(null);
    deleteDetachedMediaFile(previous);
  };

  const sourceLabel = hubMedia?.source.kind === "youtube"
    ? "YouTube"
    : hubMedia?.source.kind === "file" ? hubMedia.source.name : "";

  return (
    <View testID="hub-media-settings" style={{ gap: 10 }}>
      <Text style={{ color: C.textTertiary, fontSize: 12, lineHeight: 18 }}>
        {tr("영상·음원 파일이나 YouTube 링크를 허브 플레이어에 연결합니다. YouTube는 임베드가 허용된 영상만 재생할 수 있습니다.",
          "Add a video/audio file or YouTube link to the hub player. YouTube playback requires an embeddable video.")}
      </Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => void addPickedMedia("video")}
          style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 12, borderRadius: 9,
            borderWidth: 1, borderColor: C.border, backgroundColor: C.surface }}
        >
          <Ionicons name="videocam-outline" size={17} color={C.accent} />
          <Text style={{ color: C.text, fontSize: 13 }}>{tr("영상 파일", "Video file")}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => void addPickedMedia("audio")}
          style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 12, borderRadius: 9,
            borderWidth: 1, borderColor: C.border, backgroundColor: C.surface }}
        >
          <Ionicons name="musical-notes-outline" size={17} color={C.accent} />
          <Text style={{ color: C.text, fontSize: 13 }}>{tr("음원 파일", "Audio file")}</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <TextInput
          testID="hub-media-link-input"
          value={link}
          onChangeText={(value) => { setLink(value); setError(""); }}
          onSubmitEditing={addLink}
          placeholder={tr("YouTube 링크 붙여넣기", "Paste a YouTube link")}
          placeholderTextColor={C.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          accessibilityLabel={tr("YouTube 영상 링크", "YouTube video link")}
          style={{ flex: 1, minWidth: 100, minHeight: 40, borderWidth: 1, borderColor: C.border, borderRadius: 9,
            paddingHorizontal: 10, color: C.text, backgroundColor: C.surface }}
        />
        <Pressable testID="hub-media-add-link" onPress={addLink} accessibilityRole="button"
          style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 9, justifyContent: "center", backgroundColor: C.accent }}>
          <Text style={{ color: C.background, fontSize: 13, fontWeight: "700" }}>{tr("추가", "Add")}</Text>
        </Pressable>
      </View>

      {!!error && <Text accessibilityRole="alert" style={{ color: C.danger, fontSize: 12 }}>{error}</Text>}

      {hubMedia && (
        <View style={{ gap: 10, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Ionicons name={hubMedia.source.kind === "youtube" ? "logo-youtube" : "film-outline"} size={18} color={C.accent} />
            <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: 13, fontWeight: "600" }}>{sourceLabel}</Text>
            <Pressable onPress={removeMedia} accessibilityRole="button" accessibilityLabel={tr("미디어 삭제", "Remove media")} hitSlop={8}>
              <Ionicons name="close-circle" size={21} color={C.danger} />
            </Pressable>
          </View>

          <View style={{ flexDirection: compact ? "column" : "row", alignItems: "stretch", gap: 12 }}>
            <View testID="hub-media-player" style={{ height: compact ? 150 : 170, flex: compact ? undefined : 1.5, minWidth: 0,
              borderRadius: 10, overflow: "hidden", backgroundColor: C.background }}>
              <NoteVideoPlayer
                source={hubMedia.source}
                volume={hubMedia.volume}
                onDriver={setDriver}
                onReading={setReading}
              />
            </View>
            <View style={{ flex: compact ? undefined : 1, justifyContent: "center", gap: 12, minWidth: 120 }}>
              <HubVolumeSlider
                testID="hub-media-volume"
                value={hubMedia.volume}
                onChange={(volume) => setHubMedia({ ...hubMedia, volume })}
              />
              <Pressable
                accessibilityRole="button"
                testID="hub-media-preview"
                accessibilityLabel={isPlayingPreview ? tr("미리듣기 일시정지", "Pause preview") : tr("미리듣기 재생", "Play preview")}
                accessibilityState={{ disabled: !driver.current }}
                onPress={() => {
                  if (!driver.current) return;
                  if (isPlayingPreview) driver.current.pause();
                  else driver.current.play();
                }}
                style={{ minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
                  paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: C.accent }}
              >
                <Ionicons name={isPlayingPreview ? "pause" : "play"} size={16} color={C.accent} />
                <Text style={{ color: C.accent, fontSize: 13, fontWeight: "600" }}>
                  {isPlayingPreview ? tr("미리듣기 정지", "Pause preview") : tr("미리듣기", "Preview")}
                </Text>
              </Pressable>
              {!!reading && ["error", "blocked"].includes(reading.phase) &&
                <Text style={{ color: C.danger, fontSize: 11 }}>
                  {tr("재생이 차단되었어요. 플레이어를 눌러 확인해 주세요.", "Playback was blocked. Tap the player to continue.")}
                </Text>}
            </View>
          </View>

          <View style={{ borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8,
            flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 13, fontWeight: "600" }}>{tr("메트로놈과 함께 재생", "Start with metronome")}</Text>
              <Text style={{ color: C.textTertiary, fontSize: 11, marginTop: 2 }}>
                {tr("켜면 메트로놈 시작과 함께 미디어가 재생됩니다.", "When enabled, media starts with the metronome.")}
              </Text>
            </View>
            <Switch
              testID="hub-media-sync-toggle"
              accessibilityLabel={tr("메트로놈과 함께 재생", "Start with metronome")}
              value={hubMedia.syncWithMetronome}
              onValueChange={(syncWithMetronome) => setHubMedia({ ...hubMedia, syncWithMetronome })}
              trackColor={{ false: C.surfaceLight, true: C.accentMuted }}
              thumbColor={hubMedia.syncWithMetronome ? C.accent : C.textSecondary}
            />
          </View>
        </View>
      )}
    </View>
  );
}
