import React, { useCallback, useEffect, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";
import type { HubMedia } from "@/contexts/ThemeContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { VideoDriver, VideoReading } from "@/lib/note-video";
import { NoteVideoPlayer } from "@/components/NoteVideoPlayer";

export function HubMediaCenter({
  media,
  driverRef,
  onDriverChange,
  isPlaying,
}: {
  media: HubMedia;
  driverRef: React.MutableRefObject<VideoDriver | null>;
  onDriverChange?: (driver: VideoDriver | null) => void;
  isPlaying: boolean;
}) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const lastPhase = useRef<VideoReading["phase"]>("loading");
  const [phase, setPhase] = useState<VideoReading["phase"]>("loading");
  const setDriver = useCallback((driver: VideoDriver | null) => {
    driverRef.current = driver;
    onDriverChange?.(driver);
  }, [driverRef, onDriverChange]);
  const onReading = useCallback((reading: VideoReading) => {
    const changed = lastPhase.current !== reading.phase;
    lastPhase.current = reading.phase;
    setPhase(reading.phase);
    if (changed && media.syncWithMetronome && isPlaying && ["ready", "paused"].includes(reading.phase)) {
      driverRef.current?.play();
    }
  }, [driverRef, isPlaying, media.syncWithMetronome]);

  useEffect(() => () => {
    driverRef.current?.pause();
    driverRef.current = null;
    onDriverChange?.(null);
  }, [driverRef, onDriverChange]);

  return (
    <View pointerEvents="box-none" style={{
      position: "absolute", width: 130, height: 130, borderRadius: 65,
      overflow: "hidden", alignItems: "center", justifyContent: "center", opacity: 0.88,
      backgroundColor: C.surface,
    }}>
      <View pointerEvents="none" style={{ width: "100%", height: "100%" }}>
        <NoteVideoPlayer source={media.source} volume={media.volume} onDriver={setDriver} onReading={onReading} />
      </View>
      {media.source.kind === "file" && /\.(mp3|m4a|wav)$/i.test(media.source.name) && (
        <View pointerEvents="none" style={{
          position: "absolute", left: 0, right: 0, top: 0, bottom: 0,
          alignItems: "center", justifyContent: "center", backgroundColor: `${C.surface}CC`,
        }}>
          <Ionicons name="musical-notes" size={34} color={C.accent} />
          <Text numberOfLines={1} style={{ maxWidth: 105, marginTop: 5, color: C.text, fontSize: 10, textAlign: "center" }}>
            {media.source.name}
          </Text>
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={phase === "playing"
          ? (language === "ko" ? "허브 미디어 일시정지" : "Pause hub media")
          : (language === "ko" ? "허브 미디어 재생" : "Play hub media")}
        disabled={media.syncWithMetronome && isPlaying}
        onPress={() => {
          const driver = driverRef.current;
          if (!driver) return;
          if (phase === "playing") driver.pause();
          else driver.play();
        }}
        style={{
          position: "absolute", right: 7, bottom: 7, width: 30, height: 30, borderRadius: 15,
          alignItems: "center", justifyContent: "center", backgroundColor: "#080a0ecc",
          opacity: media.syncWithMetronome && isPlaying ? 0.45 : 1,
        }}
      >
        <Ionicons name={phase === "playing" ? "pause" : "play"} size={15} color={C.accent} />
      </Pressable>
    </View>
  );
}
