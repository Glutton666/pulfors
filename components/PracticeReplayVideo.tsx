import React, { useEffect, useRef } from "react";
import { StyleSheet } from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";

/** Repeats the chosen part of the last recording inside the app. */
export function PracticeReplayVideo({ uri, trimStartSec, trimEndSec, onPassStart }: {
  uri: string;
  trimStartSec: number;
  trimEndSec: number;
  onPassStart: () => void;
}) {
  const player = useVideoPlayer(uri, (created) => {
    // The added clicks must stay audible next to the recording.
    created.audioMixingMode = "mixWithOthers";
    created.allowsExternalPlayback = false;
    created.timeUpdateEventInterval = 0.1;
  });
  const passStartRef = useRef(onPassStart);
  passStartRef.current = onPassStart;

  useEffect(() => {
    let waitingForSeek = false;
    const restart = () => {
      waitingForSeek = true;
      player.currentTime = trimStartSec;
      player.play();
      passStartRef.current();
    };
    const subscriptions = [
      player.addListener("timeUpdate", ({ currentTime }) => {
        // Reports from before the jump still carry the old position.
        if (waitingForSeek && currentTime >= trimEndSec - 0.05) return;
        waitingForSeek = false;
        if (currentTime >= trimEndSec - 0.05) restart();
      }),
      player.addListener("playToEnd", restart),
    ];
    restart();
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [player, trimStartSec, trimEndSec]);

  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} surfaceType="textureView" />;
}
