import React, { useCallback, useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { getNoteMediaVolume, INITIAL_VIDEO_READING, type VideoDriver, type VideoReading } from "@/lib/note-video";
import { noteMediaRate } from "@/lib/note-media-speed";
import type { NoteVideoPlayback } from "@/hooks/useNoteVideoPlayback";
import type { NoteVideoPreloadSlot } from "@/lib/note-queue-video-preload";
import { NoteVideoPlayer } from "./NoteVideoPlayer";

function NoteVideoPoolItem({
  slot,
  activeSession,
  isActive,
  onActiveDriver,
  onActiveReading,
}: {
  slot: NoteVideoPreloadSlot;
  activeSession: NoteVideoPlayback | null;
  isActive: boolean;
  onActiveDriver: (key: number, driver: VideoDriver | null) => void;
  onActiveReading: (key: number, reading: VideoReading) => void;
}) {
  const driverRef = useRef<VideoDriver | null>(null);
  const readingRef = useRef<VideoReading>(INITIAL_VIDEO_READING);
  const preseekedStartRef = useRef<number | null>(null);
  const activeKeyRef = useRef<number | null>(isActive && activeSession ? activeSession.key : null);
  const wasActiveRef = useRef(false);
  const callbacksRef = useRef({ onActiveDriver, onActiveReading });
  callbacksRef.current = { onActiveDriver, onActiveReading };
  const targetStartRef = useRef(slot.video.startSeconds);
  targetStartRef.current = slot.video.startSeconds;

  const activeKey = isActive && activeSession ? activeSession.key : null;
  activeKeyRef.current = activeKey;

  useEffect(() => {
    if (activeKey !== null) {
      wasActiveRef.current = true;
      if (driverRef.current) {
        callbacksRef.current.onActiveDriver(activeKey, driverRef.current);
      }
      if (readingRef.current.phase !== "loading") {
        callbacksRef.current.onActiveReading(activeKey, readingRef.current);
      }
    } else if (wasActiveRef.current) {
      wasActiveRef.current = false;
      preseekedStartRef.current = null;
      driverRef.current?.pause();
    }
  }, [activeKey]);

  // If the user edited startSeconds while idle, allow re-preseeking to the new start.
  useEffect(() => {
    if (activeKey === null && preseekedStartRef.current !== null && preseekedStartRef.current !== slot.video.startSeconds) {
      preseekedStartRef.current = null;
      const reading = readingRef.current;
      const driver = driverRef.current;
      if (driver && ["ready", "paused"].includes(reading.phase) &&
          Math.abs(reading.seconds - slot.video.startSeconds) > 0.05 &&
          (reading.duration === 0 || slot.video.startSeconds < reading.duration)) {
        preseekedStartRef.current = slot.video.startSeconds;
        driver.pause();
        driver.seek(slot.video.startSeconds);
      }
    }
  }, [activeKey, slot.video.startSeconds]);

  const handleDriver = useCallback((driver: VideoDriver | null) => {
    driverRef.current = driver;
    if (activeKeyRef.current !== null) {
      callbacksRef.current.onActiveDriver(activeKeyRef.current, driver);
    }
  }, []);

  const handleReading = useCallback((reading: VideoReading) => {
    readingRef.current = reading;
    if (activeKeyRef.current !== null) {
      callbacksRef.current.onActiveReading(activeKeyRef.current, reading);
      return;
    }
    const driver = driverRef.current;
    if (!driver) return;
    if (reading.phase === "playing") {
      driver.pause();
    }
    const targetStart = targetStartRef.current;
    if (
      ["ready", "paused", "playing"].includes(reading.phase) &&
      preseekedStartRef.current !== targetStart &&
      (reading.duration === 0 || targetStart < reading.duration)
    ) {
      preseekedStartRef.current = targetStart;
      if (Math.abs(reading.seconds - targetStart) > 0.05) {
        driver.pause();
        driver.seek(targetStart);
      }
    }
  }, []);

  const effectiveVideo = isActive && activeSession ? activeSession.video : slot.video;
  const volume = isActive ? getNoteMediaVolume(effectiveVideo.volume) : 0;
  const playbackRate = noteMediaRate(effectiveVideo.mediaRate);

  return (
    <View
      testID={isActive ? "note-video-pool-active" : "note-video-pool-preloaded"}
      pointerEvents={isActive ? "auto" : "none"}
      style={isActive ? StyleSheet.absoluteFill : styles.hidden}
    >
      <NoteVideoPlayer
        source={effectiveVideo.source}
        volume={volume}
        playbackRate={playbackRate}
        onDriver={handleDriver}
        onReading={handleReading}
      />
    </View>
  );
}

export function NoteVideoPreloadPool({
  slots,
  activeEntryId,
  activeSession,
  onActiveDriver,
  onActiveReading,
}: {
  slots: readonly NoteVideoPreloadSlot[];
  activeEntryId: string | null;
  activeSession: NoteVideoPlayback | null;
  onActiveDriver: (key: number, driver: VideoDriver | null) => void;
  onActiveReading: (key: number, reading: VideoReading) => void;
}) {
  return (
    <View style={styles.pool}>
      {slots.map((slot) => (
        <NoteVideoPoolItem
          key={slot.key}
          slot={slot}
          activeSession={activeSession}
          isActive={activeSession !== null && activeEntryId === slot.entryId}
          onActiveDriver={onActiveDriver}
          onActiveReading={onActiveReading}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pool: { flex: 1, minHeight: 0, position: "relative" },
  hidden: { position: "absolute", width: 1, height: 1, opacity: 0.01, overflow: "hidden" },
});
