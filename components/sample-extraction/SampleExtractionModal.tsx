import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { AnimatedModal } from "@/components/AnimatedModal";
import { SetupWizard } from "@/components/setup/SetupWizard";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useExtractionInput } from "@/hooks/useExtractionInput";
import { useSetupDraft } from "@/hooks/useSetupDraft";
import { loadAssetPCM, releaseRenderedWav, saveRenderedWav } from "@/lib/audio-renderer";
import { loadExtractedSamples, saveExtractedSample } from "@/lib/extracted-samples";
import type { ExtractedSample } from "@/lib/extracted-sample-types";
import {
  DEFAULT_EXTRACTION_EFFECTS, EXTRACTION_RATE, retainExtractionSource, type ExtractionEffects,
} from "@/lib/sample-extraction-pure";
import {
  cleanupSetupDraftFiles, isSetupDraftFileToken, releaseSetupDraftFileLease,
  resolveSetupDraftFile, storeSetupDraftFile,
} from "@/lib/setup-draft-files";
import { ExtractionEditor } from "./ExtractionEditor";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Role = "strong" | "accent" | "normal";
type Draft = { token: string | null; files: string[]; start: number; end: number; effects: ExtractionEffects; name: string; step: number; previousId: string | null };
export function SampleExtractionModal({ onClose, onApply, setNames, initialSet = "custom1" }: {
  onClose: () => void;
  onApply: (sample: ExtractedSample, role: Role, slot: string) => Promise<void>;
  setNames: Record<string, string>; initialSet?: string;
}) {
  const { colors: C } = useTheme(); const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const copy = (key: string) => t("sampleExtraction", key as "title");
  const [entries, setEntries] = useState<ExtractedSample[]>([]);
  const [library, setLibrary] = useState(true);
  const [pcm, setPCM] = useState<Float32Array | null>(null);
  const [start, setStart] = useState(0), [end, setEnd] = useState(0);
  const [effects, setEffects] = useState<ExtractionEffects>({ ...DEFAULT_EXTRACTION_EFFECTS });
  const [name, setName] = useState("");
  const [step, setStep] = useState(0);
  const [token, setToken] = useState<string | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [previous, setPrevious] = useState<ExtractedSample | undefined>();
  const [saved, setSaved] = useState<ExtractedSample | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [slot, setSlot] = useState(initialSet);
  const [role, setRole] = useState<Role>("strong");
  const [applied, setApplied] = useState(false);
  const lifetime = useRef(0), mounted = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const actionInFlight = useRef(false);
  const snapshot: Draft = { token, files, start, end, effects, name, step, previousId: previous?.id ?? null };
  const draft = useSetupDraft<Draft>({
    id: "sample-extraction", snapshot,
    validate: (value: unknown): value is Draft => {
      const d = value as Draft;
      return !!d && (d.token === null || isSetupDraftFileToken(d.token))
        && Array.isArray(d.files) && d.files.every(isSetupDraftFileToken)
        && (d.token === null || d.files.includes(d.token))
        && Number.isFinite(d.start) && Number.isFinite(d.end) && d.start >= 0 && d.end >= d.start
        && Number.isInteger(d.step) && d.step >= 0 && d.step <= 4
        && typeof d.name === "string" && d.name.length <= 80
        && (d.previousId === null || typeof d.previousId === "string")
        && !!d.effects
        && ["trimSilence", "fade", "normalize"].every(key => typeof (d.effects as unknown as Record<string, unknown>)[key] === "boolean");
    },
    restore: async d => {
      if (!d.token) return;
      const ticket = lifetime.current;
      const uri = await resolveSetupDraftFile(d.token);
      try {
        const samples = await loadAssetPCM(uri);
        if (samples.length > EXTRACTION_RATE * 120 || d.end > samples.length / EXTRACTION_RATE || d.end <= d.start) throw new Error("draftError");
        const list = await loadExtractedSamples();
        if (d.previousId && !list.some(entry => entry.id === d.previousId)) throw new Error("draftError");
        if (!mounted.current || ticket !== lifetime.current) return;
        setEntries(list); setPrevious(list.find(entry => entry.id === d.previousId));
        setPCM(samples); setToken(d.token); setFiles(d.files);
        setStart(d.start); setEnd(d.end); setEffects(d.effects); setName(d.name); setStep(d.step);
        setLibrary(false);
      } finally { releaseSetupDraftFileLease(d.token); }
    },
  });
  const input = useExtractionInput(samples => {
    draft.resume(); setPCM(samples); setStart(0); setEnd(samples.length / EXTRACTION_RATE);
    setToken(null); setStep(1); setSaved(null); setError("");
  });
  useEffect(() => {
    mounted.current = true;
    void loadExtractedSamples().then(list => { if (mounted.current) setEntries(list); })
      .catch(() => { if (mounted.current) setError("loadError"); });
    return () => { mounted.current = false; lifetime.current++; controller.current?.abort(); };
  }, []);
  const run = async (action: () => Promise<void>) => {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true); setError("");
    try { await action(); }
    catch (cause) { if (mounted.current) setError(["saveConflict", "libraryFull"].includes((cause as Error).message) ? (cause as Error).message : "saveError"); }
    finally { actionInFlight.current = false; if (mounted.current) setBusy(false); }
  };
  const button = (key: string, action: () => void, id = key, disabled = false) =>
    <Pressable testID={`extraction-${id}`} accessibilityRole="button" onPress={action} disabled={disabled}
      style={{ minHeight: 44, padding: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface, borderRadius: 10, opacity: disabled ? 0.4 : 1 }}>
      <Text style={{ color: C.accent }}>{copy(key)}</Text>
    </Pressable>;
  const close = () => {
    if (busy || input.recording) return;
    input.cancel(); lifetime.current++;
    void run(async () => { await draft.flush(); onClose(); });
  };
  const discard = () => { void run(async () => {
    input.cancel(); lifetime.current++;
    await draft.clear({ resume: true }); await cleanupSetupDraftFiles(files);
    setFiles([]); setToken(null); setPCM(null); setStart(0); setEnd(0);
    setEffects({ ...DEFAULT_EXTRACTION_EFFECTS }); setName(""); setStep(0); setPrevious(undefined); setSaved(null); setLibrary(true);
  }); };
  const moveStep = (next: number) => { void run(async () => {
    if (step === 1 && next > 1 && pcm) {
      const retained = retainExtractionSource(pcm, EXTRACTION_RATE, start, end);
      const uri = await saveRenderedWav(retained.pcm, `extraction-draft-${Date.now()}.wav`);
      try {
        const nextToken = await storeSetupDraftFile(uri, "audio/wav");
        if (!mounted.current) { await cleanupSetupDraftFiles([nextToken]); return; }
        setToken(nextToken); setFiles(current => [...current, nextToken]);
        setPCM(retained.pcm); setStart(retained.start); setEnd(retained.end);
      } finally { releaseRenderedWav(uri); }
    }
    if (mounted.current) setStep(next);
  }); };
  const edit = (entry: ExtractedSample) => { void run(async () => {
    const ticket = ++lifetime.current;
    const samples = await loadAssetPCM(entry.sourceUri);
    if (!mounted.current || ticket !== lifetime.current) return;
    if (samples.length > EXTRACTION_RATE * 120 || entry.end > samples.length / EXTRACTION_RATE) throw new Error("loadError");
    draft.resume(); setPCM(samples); setPrevious(entry); setStart(entry.start); setEnd(entry.end);
    setName(entry.name); setEffects(entry.effects); setStep(1); setLibrary(false); setSaved(null); setToken(null); setApplied(false);
  }); };
  const save = () => { void run(async () => {
    if (!pcm) return;
    controller.current = new AbortController();
    const entry = await saveExtractedSample({ pcm, start, end, effects, name, previous, signal: controller.current.signal });
    if (!mounted.current) return;
    setSaved(entry); setEntries(current => [...current.filter(item => item.id !== entry.id), entry]);
    // A successfully stored sample must remain successful even if draft cleanup needs retry.
    try { await draft.clear(); await cleanupSetupDraftFiles(files); }
    catch { setError("cleanupError"); }
  }); };
  const waiting = busy || input.busy || !draft.ready;
  return <AnimatedModal visible transparent onRequestClose={close}>
    <View style={{ flex: 1, backgroundColor: C.background, padding: 18, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: "700" }}>{copy("title")}</Text>
        {button("close", close, "close", busy || input.recording)}
      </View>
      {(busy || input.busy) && <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <ActivityIndicator color={C.accent} /><Text style={{ color: C.text }}>{copy("working")}</Text>
        {input.busy && button("cancel", input.cancel)}
      </View>}
      {!!(error || input.error || draft.error) && <Text accessibilityRole="alert" style={{ color: C.danger }}>
        {copy(error || input.error || "draftError")}
      </Text>}
      {!!draft.error && button("discard", discard, "recover-draft", busy)}
      {saved ? <ScrollView testID="extraction-saved" style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ gap: 14, paddingBottom: 12 }}>
        <Text style={{ color: C.text, fontSize: 18 }}>{copy("saved")} · {saved.name}</Text>
        <Text style={{ color: C.textSecondary }}>{copy("applyHint")}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {["custom1", "custom2", "custom3"].map((value, index) => <Pressable key={value} accessibilityRole="radio"
            accessibilityState={{ checked: slot === value }} onPress={() => setSlot(value)} style={{ minHeight: 44, padding: 12, backgroundColor: slot === value ? C.accentDim : C.surface }}>
            <Text style={{ color: C.text }}>{setNames[value] || `${copy("customSet")} ${index + 1}`}</Text>
          </Pressable>)}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {(["strong", "accent", "normal"] as const).map(value => <Pressable key={value} testID={`extraction-role-${value}`}
            accessibilityRole="radio" accessibilityState={{ checked: role === value }} onPress={() => setRole(value)}
            style={{ minHeight: 44, padding: 12, backgroundColor: role === value ? C.accentDim : C.surface }}>
            <Text style={{ color: C.text }}>{copy(value)}</Text>
          </Pressable>)}
        </View>
        {button("applyNow", () => { void run(async () => { await onApply(saved, role, slot); if (mounted.current) setApplied(true); }); }, "apply", busy)}
        {applied && <Text accessibilityLiveRegion="polite" style={{ color: C.accent }}>{copy("applied")}</Text>}
        {button("done", onClose, "done", busy)}
      </ScrollView> : library ? <View style={{ flex: 1, minHeight: 0 }}>
        <SetupWizard testID="extraction-library" steps={[]} step={0} busy={waiting} onStepChange={() => {}} onComplete={() => {
          draft.resume(); setLibrary(false); setStep(0); setError("");
        }} completeLabel={copy("newSample")} review={<View style={{ gap: 10 }}>
          {entries.map(entry => <Pressable key={entry.id} testID={`extraction-edit-${entry.id}`} onPress={() => edit(entry)}
            accessibilityRole="button" style={{ minHeight: 44, padding: 14, backgroundColor: C.surface, borderRadius: 10 }}>
            <Text style={{ color: C.text }}>{entry.name} · {copy("edit")}</Text>
          </Pressable>)}
          {!entries.length && <Text style={{ color: C.textSecondary }}>{copy("empty")}</Text>}
        </View>} />
      </View> : <SetupWizard testID="extraction-setup" step={step} onStepChange={moveStep}
        busy={waiting || input.recording} error={undefined} onComplete={save} onDiscard={discard}
        draftLoadFailed={!!draft.error} completeLabel={copy("save")}
        steps={[
          { id: "input", title: copy("import"), valid: !!pcm, content: <View style={{ gap: 12 }}>
            <Text style={{ color: C.textSecondary }}>{copy("inputHint")}</Text>
            {button("audioFile", () => { void input.pick(); }, "audio", waiting || input.recording)}
            {button("videoFile", () => { void input.pick(true); }, "video", waiting || input.recording || Platform.OS !== "web")}
            {Platform.OS !== "web" && <Text style={{ color: C.textSecondary }}>{copy("nativeVideo")}</Text>}
            {input.recording ? <>
              <Text style={{ color: C.text }}>{copy("recording")} · {input.seconds.toFixed(1)} s</Text>
              {button("stopRecording", () => { void input.stop(); })}
            </> : button("record", () => { void input.record(); }, "record", waiting)}
          </View> },
          { id: "region", title: copy("selectRegion"), valid: !!pcm && end > start, summary: `${start.toFixed(3)} – ${end.toFixed(3)} s`, content: pcm && <>
            <Text style={{ color: C.textSecondary }}>{copy("selectionHint")}</Text>
            <ExtractionEditor pcm={pcm} start={start} end={end} onChange={(a, b) => { setStart(a); setEnd(b); }} effects={effects} onEffectsChange={setEffects} disabled={waiting} />
          </> },
          { id: "effects", title: copy("effects"), valid: !!token, content: pcm && <>
            <Text style={{ color: C.textSecondary }}>{copy("retainedHint")}</Text>
            <ExtractionEditor pcm={pcm} start={start} end={end} onChange={(a, b) => { setStart(a); setEnd(b); }} effects={effects} onEffectsChange={setEffects} effectsOnly disabled={waiting} />
          </> },
          { id: "name", title: copy("name"), valid: !!name.trim() && name.length <= 80, summary: name, content: <>
            <TextInput testID="extraction-name" accessibilityLabel={copy("name")} value={name} onChangeText={setName} maxLength={80}
              placeholder={copy("name")} placeholderTextColor={C.textSecondary}
              style={{ color: C.text, borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 12, minHeight: 44 }} />
            <Text style={{ color: C.textSecondary }}>{copy("overlapHint")}</Text>
          </> },
        ]} review={<Text style={{ color: C.textSecondary }}>{copy("retainedHint")}</Text>} />}
    </View>
  </AnimatedModal>;
}
