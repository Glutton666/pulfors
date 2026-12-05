import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AnimatedModal } from "@/components/AnimatedModal";
import { SetupWizard } from "@/components/setup/SetupWizard";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useExtractionInput } from "@/hooks/useExtractionInput";
import { useExtractionPreview } from "@/hooks/useExtractionPreview";
import { useSetupDraft } from "@/hooks/useSetupDraft";
import { loadAssetPCM, releaseRenderedWav, saveRenderedWav } from "@/lib/audio-renderer";
import { loadExtractedSamples, saveExtractedSample } from "@/lib/extracted-samples";
import type { ExtractedSample } from "@/lib/extracted-sample-types";
import type { CustomSoundSetConfig } from "@/lib/storage";
import { parseExtractionBatchDraft, type ExtractionBatchDraft, type ExtractionClip } from "@/lib/extraction-batch-draft";
import { DEFAULT_EXTRACTION_EFFECTS, EXTRACTION_RATE, extractRange, retainExtractionSource } from "@/lib/sample-extraction-pure";
import { cleanupSetupDraftFiles, releaseSetupDraftFileLease, resolveSetupDraftFile, storeSetupDraftFile } from "@/lib/setup-draft-files";
import { ExtractionEditor } from "./ExtractionEditor";
import { SoundLibraryPanel } from "./SoundLibraryPanel";

const freshId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
export function SampleExtractionModal({ onClose, onUse, onCustomSoundSetsChange }: {
  onClose: () => void;
  onUse: (samples: ExtractedSample[], firstPad: number) => Promise<void>;
  onCustomSoundSetsChange?: (sets: Record<string, CustomSoundSetConfig>) => void;
}) {
  const { colors: C } = useTheme(); const { t } = useLanguage(); const insets = useSafeAreaInsets();
  const copy = (key: string) => t("sampleExtraction", key as "title");
  const [entries, setEntries] = useState<ExtractedSample[]>([]), [library, setLibrary] = useState(true);
  const [source, setSource] = useState<Float32Array | null>(null), [sourceId, setSourceId] = useState<string | null>(null);
  const [start, setStart] = useState(0), [end, setEnd] = useState(0), [step, setStep] = useState(0);
  const [clips, setClips] = useState<ExtractionClip[]>([]), [files, setFiles] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null), [replacing, setReplacing] = useState<string | null>(null);
  const [editPCM, setEditPCM] = useState<Float32Array | null>(null), [loadingClip, setLoadingClip] = useState(false);
  const [loadedClipId, setLoadedClipId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [savedCount, setSavedCount] = useState(0);
  const mounted = useRef(true), lifetime = useRef(0), editGeneration = useRef(0), previewGeneration = useRef(0), inFlight = useRef(false);
  const abort = useRef<AbortController | null>(null), clipsRef = useRef(clips); clipsRef.current = clips;
  const preview = useExtractionPreview();
  const stopPreview = preview.stop;
  const snapshot: ExtractionBatchDraft = { version: 2, clips, files, step };
  const draft = useSetupDraft<ExtractionBatchDraft>({
    id: "sample-extraction", snapshot,
    validate: (value): value is ExtractionBatchDraft => { try { parseExtractionBatchDraft(value); return true; } catch { return false; } },
    restore: async value => {
      const parsed = parseExtractionBatchDraft(value);
      const existing = await loadExtractedSamples();
      for (const clip of parsed.clips) {
        if (clip.previousId) {
          const old = existing.find(entry => entry.id === clip.previousId);
          if (!old) throw new Error("draftError");
          clip.previous = old;
        }
      }
      if (!mounted.current) return;
      setEntries(existing); setClips(parsed.clips); setFiles(parsed.files);
      if (parsed.clips.length) { setActiveId(parsed.clips[0].id); setStep(2); setLibrary(false); }
    },
  });
  const input = useExtractionInput(pcm => {
    draft.resume(); preview.stop(); setSource(pcm); setSourceId(freshId()); setStart(0); setEnd(pcm.length / EXTRACTION_RATE);
    setReplacing(null); setStep(1); setError(""); setSavedCount(0);
  });
  useEffect(() => {
    mounted.current = true;
    void loadExtractedSamples().then(value => { if (mounted.current) setEntries(value); })
      .catch(() => { if (mounted.current) setError("loadError"); });
    return () => { mounted.current = false; lifetime.current++; previewGeneration.current++; abort.current?.abort(); };
  }, []);
  const active = clips.find(clip => clip.id === activeId);
  useEffect(() => {
    stopPreview();
    if (library || step !== 2 || !activeId) return;
    const clip = clipsRef.current.find(item => item.id === activeId);
    if (!clip) return;
    const ticket = ++editGeneration.current;
    setEditPCM(null); setLoadedClipId(null); setLoadingClip(true);
    void (async () => {
      const uri = await resolveSetupDraftFile(clip.token);
      try {
        const pcm = await loadAssetPCM(uri);
        if (pcm.length > EXTRACTION_RATE * 120 || clip.end > pcm.length / EXTRACTION_RATE) throw new Error("loadError");
        if (mounted.current && ticket === editGeneration.current) { setEditPCM(pcm); setLoadedClipId(clip.id); }
      } finally { releaseSetupDraftFileLease(clip.token); }
    })().catch(() => { if (mounted.current && ticket === editGeneration.current) setError("loadError"); })
      .finally(() => { if (mounted.current && ticket === editGeneration.current) setLoadingClip(false); });
    return () => { editGeneration.current++; };
  }, [activeId, step, library, stopPreview]);
  const run = async (action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try { await action(); }
    catch (cause) { if (mounted.current) setError(["saveConflict", "libraryFull", "clipLimit", "loadError"].includes((cause as Error).message) ? (cause as Error).message : "saveError"); }
    finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  };
  const waiting = busy || input.busy || !draft.ready;
  const button = (key: string, press: () => void, id = key, disabled = false) =>
    <Pressable key={id} testID={`extraction-${id}`} onPress={press} disabled={disabled}
      accessibilityRole="button" style={{ minHeight: 44, padding: 12, borderWidth: 1, borderColor: C.border, borderRadius: 10,
        backgroundColor: C.surface, opacity: disabled ? 0.45 : 1 }}>
      <Text style={{ color: C.accent }}>{copy(key)}</Text>
    </Pressable>;
  const close = () => {
    if (busy || input.recording) return;
    input.cancel(); preview.stop(); previewGeneration.current++; lifetime.current++;
    void run(async () => { await draft.flush(); onClose(); });
  };
  const discard = () => { void run(async () => {
    input.cancel(); preview.stop(); previewGeneration.current++; lifetime.current++;
    await draft.clear({ resume: true }); await cleanupSetupDraftFiles(files);
    setSource(null); setSourceId(null); setClips([]); setFiles([]); setActiveId(null); setReplacing(null); setLibrary(true); setStep(0);
  }); };
  const confirm = () => { void run(async () => {
    if (!source) return;
    if ((!replacing && clips.length >= 32) || files.length >= 128) throw new Error("clipLimit");
    const retained = retainExtractionSource(source, EXTRACTION_RATE, start, end);
    const uri = await saveRenderedWav(retained.pcm, `extraction-draft-${freshId()}.wav`);
    let token: string;
    try { token = await storeSetupDraftFile(uri, "audio/wav"); } finally { releaseRenderedWav(uri); }
    if (!mounted.current) { await cleanupSetupDraftFiles([token]); return; }
    const old = clips.find(clip => clip.id === replacing);
    const clip: ExtractionClip = {
      id: old?.id ?? freshId(), token, start: retained.start, end: retained.end, duration: retained.pcm.length / EXTRACTION_RATE,
      name: old?.name ?? `${copy("sound")} ${clips.length + 1}`, effects: old?.effects ?? { ...DEFAULT_EXTRACTION_EFFECTS },
      ...(old?.previous ? { previous: old.previous } : {}), originId: sourceId ?? undefined, originalStart: start, originalEnd: end,
    };
    draft.resume(); setFiles(current => [...current, token]);
    setClips(current => old ? current.map(item => item.id === old.id ? clip : item) : [...current, clip]);
    setReplacing(null); setSavedCount(0);
  }); };
  const listen = async (clip: ExtractionClip) => {
    const ticket = ++previewGeneration.current; preview.stop();
    let leased = false;
    try {
      const uri = await resolveSetupDraftFile(clip.token); leased = true;
      const pcm = await loadAssetPCM(uri);
      if (mounted.current && ticket === previewGeneration.current) await preview.play(extractRange(pcm, EXTRACTION_RATE, clip.start, clip.end), false);
    } catch { if (mounted.current && ticket === previewGeneration.current) setError("previewError"); }
    finally { if (leased) releaseSetupDraftFileLease(clip.token); }
  };
  const adjust = (clip: ExtractionClip) => { void run(async () => {
    preview.stop(); previewGeneration.current++;
    if (source && sourceId === clip.originId && clip.originalStart !== undefined && clip.originalEnd !== undefined) {
      setStart(clip.originalStart); setEnd(clip.originalEnd);
    } else {
      const uri = await resolveSetupDraftFile(clip.token);
      try {
        const pcm = await loadAssetPCM(uri);
        if (!mounted.current) return;
        if (clip.end > pcm.length / EXTRACTION_RATE || pcm.length > EXTRACTION_RATE * 120) throw new Error("loadError");
        setSource(pcm); setSourceId(freshId()); setStart(clip.start); setEnd(clip.end);
      } finally { releaseSetupDraftFileLease(clip.token); }
    }
    setReplacing(clip.id); setStep(1);
  }); };
  const edit = (entry: ExtractedSample) => { void run(async () => {
    if (clips.length) throw new Error("saveConflict");
    const token = await storeSetupDraftFile(entry.sourceUri, "audio/wav");
    if (!mounted.current) { await cleanupSetupDraftFiles([token]); return; }
    draft.resume();
    const clip = { id: freshId(), token, start: entry.start, end: entry.end, duration: entry.sourceDuration,
      name: entry.name, effects: entry.effects, previous: entry };
    setClips([clip]); setFiles([token]); setActiveId(clip.id); setLibrary(false); setStep(2);
  }); };
  const save = () => { void run(async () => {
    preview.stop(); previewGeneration.current++; abort.current = new AbortController();
    for (const clip of clips) {
      const uri = await resolveSetupDraftFile(clip.token);
      try {
        const pcm = await loadAssetPCM(uri, abort.current.signal);
        const entry = await saveExtractedSample({ pcm, start: clip.start, end: clip.end, name: clip.name,
          effects: clip.effects, previous: clip.previous, signal: abort.current.signal });
        if (!mounted.current) return;
        // Every completed sound is its own commit. Retry only the remaining
        // queue after an error; never duplicate an already saved sound.
        setEntries(current => [...current.filter(item => item.id !== entry.id), entry]);
        setClips(current => current.filter(item => item.id !== clip.id)); setSavedCount(count => count + 1);
      } finally { releaseSetupDraftFileLease(clip.token); }
    }
    await draft.clear();
    await cleanupSetupDraftFiles(files);
    if (mounted.current) { setFiles([]); setSource(null); setSourceId(null); setActiveId(null); setLibrary(true); setStep(0); }
  }); };
  const update = (change: Partial<ExtractionClip>) => {
    draft.resume(); setClips(current => current.map(clip => clip.id === activeId ? { ...clip, ...change } : clip));
  };
  const moveStep = (next: number) => {
    preview.stop(); previewGeneration.current++;
    if (next === 2 && !clips.some(clip => clip.id === activeId)) setActiveId(clips[0]?.id ?? null);
    setStep(next);
  };
  return <AnimatedModal visible transparent onRequestClose={close}>
    <View style={{ flex: 1, backgroundColor: C.background, padding: 18, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14, gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: "700", flex: 1 }}>{copy(library ? "libraryTitle" : "title")}</Text>
        {button("close", close, "close", busy || input.recording)}
      </View>
      {(busy || input.busy || loadingClip) && <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <ActivityIndicator color={C.accent} /><Text style={{ color: C.text }}>{copy("working")}</Text>
        {input.busy && button("cancel", input.cancel)}
      </View>}
      {!!(error || input.error || draft.error) && <Text accessibilityRole="alert" style={{ color: C.danger }}>{copy(error || input.error || "draftError")}</Text>}
      {!!draft.error && button("discard", discard, "recover-draft", busy)}
      {savedCount > 0 && <Text testID="extraction-saved" accessibilityLiveRegion="polite" style={{ color: C.accent }}>{copy("savedSeparately")} · {savedCount}</Text>}
      {library ? <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ paddingBottom: 14 }}>
        <SoundLibraryPanel entries={entries} onEntriesChange={setEntries} busy={waiting} onBusyChange={setBusy} onEdit={edit} onUse={onUse}
          onCustomSoundSetsChange={onCustomSoundSetsChange} onNew={() => { draft.resume(); setLibrary(false); setSavedCount(0); setStep(clips.length ? 1 : 0); }} />
      </ScrollView> : <SetupWizard testID="extraction-setup" step={step} onStepChange={moveStep} busy={waiting || input.recording || loadingClip}
        onComplete={save} onDiscard={discard} draftLoadFailed={!!draft.error} completeLabel={copy("saveSeparately")}
        steps={[
          { id: "input", title: copy("import"), valid: !!source || clips.length > 0, content: <View style={{ gap: 12 }}>
            <Text style={{ color: C.textSecondary }}>{copy("inputHint")}</Text>
            {button("audioFile", () => { void input.pick(); }, "audio", waiting || input.recording)}
            {button("videoFile", () => { void input.pick(true); }, "video", waiting || input.recording || Platform.OS !== "web")}
            {Platform.OS !== "web" && <Text style={{ color: C.textSecondary }}>{copy("nativeVideo")}</Text>}
            {input.recording ? <>
              <Text style={{ color: C.text }}>{copy("recording")} · {input.seconds.toFixed(1)} s</Text>
              {button("stopRecording", () => { void input.stop(); })}
            </> : button("record", () => { void input.record(); }, "record", waiting)}
          </View> },
          { id: "region", title: copy("selectRegion"), valid: clips.length > 0, summary: `${clips.length} ${copy("confirmedRegions")}`, content: <View style={{ gap: 12 }}>
            <Text style={{ color: C.textSecondary }}>{copy("batchSelectionHint")}</Text>
            {source ? <>
              <ExtractionEditor key={sourceId} pcm={source} start={start} end={end} onChange={(a, b) => { setStart(a); setEnd(b); }}
                effects={DEFAULT_EXTRACTION_EFFECTS} onEffectsChange={() => {}} disabled={waiting} previewController={preview} />
              {button("fullRegion", () => { setStart(0); setEnd(source.length / EXTRACTION_RATE); setReplacing(null); }, "full-region", waiting)}
              {button(replacing ? "updateRegion" : "confirmRegion", confirm, "confirm-region", waiting || end <= start)}
            </> : <Text style={{ color: C.textSecondary }}>{copy("restoredRegionsHint")}</Text>}
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 17 }}>{copy("confirmedRegions")} · {clips.length}</Text>
            {clips.map((clip, index) => <View key={clip.id} testID={`extraction-queued-${index}`} style={{ gap: 8, padding: 10, borderWidth: 1, borderColor: C.border }}>
              <Text style={{ color: C.text }}>{index + 1}. {clip.name} · {(clip.originalStart ?? clip.start).toFixed(3)} – {(clip.originalEnd ?? clip.end).toFixed(3)} s</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {button("listen", () => { void listen(clip); }, `queued-play-${index}`, waiting)}
                {button("adjustRegion", () => adjust(clip), `queued-adjust-${index}`, waiting)}
                {button("removeRegion", () => { preview.stop(); previewGeneration.current++; setClips(current => current.filter(item => item.id !== clip.id)); if (replacing === clip.id) setReplacing(null); }, `queued-remove-${index}`, waiting)}
              </View>
            </View>)}
          </View> },
          { id: "edit", title: copy("editIndividually"), valid: clips.length > 0 && clips.every(clip => !!clip.name.trim()), content: <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {clips.map((clip, index) => <Pressable key={clip.id} testID={`extraction-edit-clip-${index}`} disabled={waiting}
                onPress={() => setActiveId(clip.id)} style={{ padding: 12, minHeight: 44, borderWidth: 1, borderColor: C.border,
                  backgroundColor: activeId === clip.id ? C.accentDim : C.surface }}><Text style={{ color: C.text }}>{index + 1}. {clip.name}</Text></Pressable>)}
            </View>
            <Text style={{ color: C.textSecondary }}>{copy("retainedHint")}</Text>
            {active && editPCM && loadedClipId === active.id && <>
              <TextInput testID="extraction-name" value={active.name} onChangeText={name => update({ name })} maxLength={80} editable={!waiting}
                accessibilityLabel={copy("name")} placeholder={copy("name")} placeholderTextColor={C.textSecondary}
                style={{ color: C.text, borderWidth: 1, borderColor: C.border, padding: 12, minHeight: 44 }} />
              <ExtractionEditor key={active.id} pcm={editPCM} start={active.start} end={active.end}
                onChange={(a, b) => update({ start: a, end: b })} effects={active.effects} onEffectsChange={effects => update({ effects })}
                effectsOnly disabled={waiting} previewController={preview} />
            </>}
          </View> },
        ]} review={<View style={{ gap: 12 }}><Text style={{ color: C.textSecondary }}>{copy("independentSaveHint")}</Text>
          {clips.map(clip => <Text key={clip.id} style={{ color: C.text }}>{clip.name} · {(clip.end - clip.start).toFixed(3)} s</Text>)}
        </View>} />}
    </View>
  </AnimatedModal>;
}
