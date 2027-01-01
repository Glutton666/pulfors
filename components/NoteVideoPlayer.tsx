import React, { useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { isNoteAudioSource, readVideoReading, type NoteVideoSource, type VideoDriver, type VideoReading } from "@/lib/note-video";
import { resolveNoteVideoFile } from "@/lib/note-video-files";
import { NoteVideoLocal, NoteVideoFrame } from "./NoteVideoPlatform";

export interface VideoPlayerCallbacks {
  onDriver: (driver: VideoDriver | null) => void;
  onReading: (reading: VideoReading) => void;
}

// Only the validated video ID, our own origin and our own label enter this document.
// The embed starts loading right away, next to the API script instead of after it. Until it
// paints, its transparent frame lets the thumbnail and the label behind it show through, so
// nothing ever covers the player.
export function frameHtml(id: string, origin: string, loadingLabel: string) {
  const embed = `https://www.youtube.com/embed/${id}?playsinline=1&amp;rel=0&amp;enablejsapi=1&amp;origin=${encodeURIComponent(origin)}`;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
  <style>html,body,#player{width:100%;height:100%;margin:0;border:0;display:block}
  body{background:#000 url("https://i.ytimg.com/vi/${id}/hqdefault.jpg") center/cover no-repeat}
  #player{position:relative;z-index:1;background:transparent}
  #loading{position:fixed;left:0;right:0;bottom:12px;text-align:center;font:600 13px sans-serif;color:#fff}
  #loading span{display:inline-block;padding:6px 12px;border-radius:14px;background:#000b}</style>
  </head><body><div id="loading" role="status"><span>${loadingLabel}</span></div>
  <iframe id="player" title="YouTube" allow="autoplay; encrypted-media; fullscreen" allowfullscreen
    referrerpolicy="strict-origin-when-cross-origin" src="${embed}"></iframe><script>
  let p, failed='', ready=false, wasPlaying=false, seeking=false, held=false, silent=false;
  const send=(phase)=>{
    if(phase==='ready'||phase==='error')document.getElementById('loading').hidden=true;
    const seconds=Number(p?.getCurrentTime?.())||0;
    const duration=Number(p?.getDuration?.())||0;
    const loaded=duration*(Number(p?.getVideoLoadedFraction?.())||0);
    const data={phase,seconds,duration,rate:Number(p?.getPlaybackRate?.())||1,bufferedAheadSeconds:Math.max(0,loaded-seconds)};
    if(window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(data));
    else window.parent.postMessage(data,${JSON.stringify(origin)});
  };
  const sample=()=>{
    if(failed){send(failed);return}
    if(!ready)return;
    const state=p.getPlayerState();
    if(seeking && state===1)seeking=false;
    send(seeking?'seeking':state===1?'playing':state===3?'buffering':state===0?'ended':state===2?'paused':'ready');
  };
  window.noteVideoCommand=(msg)=>{
    if(!ready||!msg)return;
    if(msg.cmd==='volume' && Number.isFinite(msg.seconds) && msg.seconds>=0 && msg.seconds<=100){
      p.setVolume(msg.seconds);
      silent=msg.seconds===0;
      if(silent||held)p.mute();else p.unMute();
    }
    if(msg.cmd==='mute'){held=msg.seconds===1;if(held||silent)p.mute();else p.unMute()}
    if(msg.cmd==='seek' && Number.isFinite(msg.seconds)){
      seeking=true; send('seeking');
      p.seekTo(msg.seconds,true);
      if(!wasPlaying)p.pauseVideo();
      setTimeout(()=>{seeking=false;sample()},300);
    }
    if(msg.cmd==='pause'){wasPlaying=false;p.pauseVideo()}
    if(msg.cmd==='play'){failed='';wasPlaying=true;p.playVideo()}
  };
  window.addEventListener('message',(event)=>{
    if(event.source===window.parent && event.origin===${JSON.stringify(origin)})window.noteVideoCommand(event.data);
  });
  window.onYouTubeIframeAPIReady=()=>{
    p=new YT.Player('player',{
      events:{
        onReady:()=>{ready=true;send('ready');setInterval(sample,50)},
        onStateChange:(e)=>{if(e.data===1){failed='';wasPlaying=true}else if(e.data===2||e.data===0)wasPlaying=false;sample()},
        onError:()=>{failed='error';send(failed)},
        onAutoplayBlocked:()=>{failed='blocked';send(failed)}
      }});
  };
  setTimeout(()=>{if(!ready&&!failed){failed='error';send(failed)}},15000);
  </script><script src="https://www.youtube.com/iframe_api" onerror="failed='error';send(failed)"></script></body></html>`;
}

export function NoteVideoPlayer({ source, volume, playbackRate = 1, onDriver, onReading }: VideoPlayerCallbacks & {
  source: NoteVideoSource; volume: number; playbackRate?: number;
}) {
  const { colors: C } = useTheme(), { language } = useLanguage();
  const loadingLabel = language === "ko" ? "영상 불러오는 중…" : "Loading video…";
  const [resolved, setResolved] = useState<{ id: string; uri: string } | null>(null);
  const callbacks = useRef({ onDriver, onReading });
  callbacks.current = { onDriver, onReading };
  const assetId = source.kind === "file" ? source.assetId : null;
  const audioOnly = isNoteAudioSource(source);
  useEffect(() => {
    if (!assetId) return;
    let active = true;
    let release = () => {};
    void resolveNoteVideoFile(assetId).then((file) => {
      if (!active) { file.release(); return; }
      release = file.release;
      setResolved({ id: assetId, uri: file.uri });
    }).catch(() => {
      if (active) callbacks.current.onReading({ phase: "error", seconds: 0, duration: 0, rate: 1 });
    });
    return () => { active = false; release(); };
  }, [assetId]);

  const id = source.kind === "youtube" ? source.videoId : null;
  const origin = Platform.OS === "web" && typeof window !== "undefined"
    ? window.location.origin
    : "https://com.pulfors.app";
  const html = useMemo(() => id ? frameHtml(id, origin, loadingLabel) : null, [id, origin, loadingLabel]);
  const receive = (value: unknown) => {
    const reading = readVideoReading(value);
    if (reading) onReading(reading);
  };
  return <View style={[styles.frame, audioOnly && { backgroundColor: C.surface }]} testID="note-video-player">
    {html && id ? (
      <NoteVideoFrame key={id} html={html} origin={origin} volume={volume} onDriver={onDriver} onMessage={receive} />
    )
      : resolved && assetId === resolved.id
        ? <NoteVideoLocal key={assetId} uri={resolved.uri} volume={volume} playbackRate={playbackRate} audioOnly={audioOnly} onDriver={onDriver} onReading={onReading} />
        : null}
    {source.kind === "file" && audioOnly && <View style={styles.audioCard} testID="note-audio-card">
      <Ionicons name="musical-notes" size={30} color={C.accent} />
      <Text style={{ color: C.text, fontWeight: "600", textAlign: "center" }} numberOfLines={1}>
        {source.name}
      </Text>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  frame: { backgroundColor: "#080a0e", minHeight: 0, borderRadius: 12, overflow: "hidden", width: "100%", flex: 1 },
  audioCard: { flex: 1, minHeight: 0, justifyContent: "center", alignItems: "center", gap: 6, paddingHorizontal: 12 },
});
