import React, { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ExtractedSample, SoundLibraryGroup } from "@/lib/extracted-sample-types";
import { loadSoundLibraryGroups, saveSoundLibraryGroup } from "@/lib/sound-library-groups";
import { deleteSoundLibraryGroup, deleteSoundLibrarySample } from "@/lib/sound-library-management";
import { confirmDestructive } from "@/lib/confirm";
import { loadAssetPCM } from "@/lib/audio-renderer";
import { useExtractionPreview } from "@/hooks/useExtractionPreview";
import type { CustomSoundSetConfig } from "@/lib/storage";
import { SoundLibrarySetBuilder } from "./SoundLibrarySetBuilder";

export function SoundLibraryPanel({ entries, onEntriesChange, onEdit, onNew, onUse, onCustomSoundSetsChange, onBusyChange, busy }: {
  entries: ExtractedSample[]; onEntriesChange: (samples: ExtractedSample[]) => void; onEdit: (sample: ExtractedSample) => void; onNew: () => void;
  onUse: (samples: ExtractedSample[], firstPad: number) => Promise<void>;
  onCustomSoundSetsChange?: (sets: Record<string, CustomSoundSetConfig>) => void;
  onBusyChange: (value: boolean) => void; busy: boolean;
}) {
  const { colors: C } = useTheme(); const { t } = useLanguage();
  const copy = (key: string) => t("sampleExtraction", key as "title");
  const [groups, setGroups] = useState<SoundLibraryGroup[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState(""), [padText, setPadText] = useState("1"), [error, setError] = useState("");
  const [builder, setBuilder] = useState<ExtractedSample[] | null>(null);
  const [editingGroup, setEditingGroup] = useState<string | undefined>();
  const preview = useExtractionPreview();
  const active = useRef(true), inFlight = useRef(false), generation = useRef(0);
  useEffect(() => {
    active.current = true;
    void loadSoundLibraryGroups().then(value => { if (active.current) setGroups(value); })
      .catch(() => { if (active.current) setError("loadError"); });
    return () => { active.current = false; generation.current++; };
  }, []);
  const run = async (action: () => Promise<void>, errorKey = "saveError") => {
    if (inFlight.current) return;
    inFlight.current = true; onBusyChange(true); setError("");
    try { await action(); }
    catch (cause) {
      if (active.current) setError(cause instanceof Error && cause.message === "deleteConflict" ? "deleteConflict" : errorKey);
    }
    finally { inFlight.current = false; onBusyChange(false); }
  };
  const button = (key: string, press: () => void, id = key, disabled = false) =>
    <Pressable key={id} testID={`library-${id}`} onPress={press} disabled={busy || disabled} accessibilityRole="button"
      style={{ minHeight: 44, padding: 12, borderWidth: 1, borderColor: C.border, borderRadius: 8, opacity: busy || disabled ? 0.45 : 1 }}>
      <Text style={{ color: C.accent }}>{copy(key)}</Text>
    </Pressable>;
  const audition = async (entry: ExtractedSample) => {
    const ticket = ++generation.current; preview.stop();
    try {
      const pcm = await loadAssetPCM(entry.sampleUri);
      if (active.current && ticket === generation.current) await preview.play(pcm, false);
    } catch { if (active.current && ticket === generation.current) setError("previewError"); }
  };
  const chosen = entries.filter(entry => selected.includes(entry.id));
  const pad = Number(padText);
  const requestDeleteSample = (entry: ExtractedSample) => {
    preview.stop(); generation.current++;
    const memberships = groups.filter(group => group.sampleIds.includes(entry.id));
    const memberSummary = memberships.length
      ? memberships.map(group => `${group.name}${group.sampleIds.length === 1 ? ` (${copy("emptySetAlsoRemoved")})` : ""}`).join(", ")
      : copy("noSetMembership");
    confirmDestructive(copy("deleteSampleConfirm")
      .replace("{name}", entry.name)
      .replace("{groups}", memberSummary), {
      title: copy("deleteSampleTitle"),
      confirmText: copy("deleteConfirmButton"),
      cancelText: copy("cancel"),
      onConfirm: () => {
        void run(async () => {
          const result = await deleteSoundLibrarySample(entry);
          if (!active.current) return;
          onEntriesChange(result.samples);
          setGroups(result.groups);
          setSelected(current => current.filter(id => id !== entry.id));
          if (editingGroup && !result.groups.some(group => group.id === editingGroup)) {
            setEditingGroup(undefined); setName("");
          }
          if (result.cleanupPending) setError("cleanupWarning");
        }, "deleteError");
      },
    });
  };
  const requestDeleteGroup = (group: SoundLibraryGroup) => {
    const members = group.sampleIds.map(id => entries.find(entry => entry.id === id)?.name).filter(Boolean).join(", ");
    confirmDestructive(copy("deleteGroupConfirm").replace("{name}", group.name).replace("{members}", members), {
      title: copy("deleteGroupTitle"),
      confirmText: copy("deleteConfirmButton"),
      cancelText: copy("cancel"),
      onConfirm: () => {
        void run(async () => {
          const updated = await deleteSoundLibraryGroup(group);
          if (!active.current) return;
          setGroups(updated);
          if (editingGroup === group.id) { setEditingGroup(undefined); setName(""); }
        }, "deleteError");
      },
    });
  };
  if (builder) return <SoundLibrarySetBuilder samples={builder} onClose={() => setBuilder(null)}
    onBusyChange={onBusyChange} onChanged={onCustomSoundSetsChange} />;
  return <View testID="sound-library" style={{ gap: 12 }}>
    <Text style={{ color: C.textSecondary }}>{copy("libraryHint")}</Text>
    {!!error && <Text accessibilityRole="alert" style={{ color: C.danger }}>{copy(error)}</Text>}
    {button("newSample", onNew, "new")}
    {entries.map(entry => <View key={entry.id} testID={`library-sound-${entry.id}`}
      style={{ padding: 12, gap: 8, borderWidth: 1, borderColor: selected.includes(entry.id) ? C.accent : C.border, borderRadius: 10 }}>
      <Pressable testID={`library-select-${entry.id}`} accessibilityRole="checkbox" accessibilityState={{ checked: selected.includes(entry.id) }}
        disabled={busy} style={{ minHeight: 44, justifyContent: "center" }}
        onPress={() => setSelected(current => current.includes(entry.id) ? current.filter(id => id !== entry.id) : [...current, entry.id])}>
        <Text style={{ color: C.text }}>{selected.includes(entry.id) ? "☑ " : "☐ "}{entry.name} · {entry.duration.toFixed(3)} s</Text>
      </Pressable>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {button("listen", () => { void audition(entry); }, `preview-${entry.id}`)}
        {button("edit", () => { preview.stop(); onEdit(entry); }, `edit-${entry.id}`)}
        {button("createMetronomeSet", () => { preview.stop(); setBuilder([entry]); }, `convert-${entry.id}`)}
        {button("deleteSound", () => requestDeleteSample(entry), `delete-sound-${entry.id}`)}
      </View>
    </View>)}
    {!entries.length && <Text style={{ color: C.textSecondary }}>{copy("empty")}</Text>}
    {button("stop", () => { generation.current++; preview.stop(); })}
    {!!preview.error && <Text style={{ color: C.danger }}>{copy("previewError")}</Text>}
    {!!chosen.length && <View style={{ gap: 10, padding: 12, borderWidth: 1, borderColor: C.accent }}>
      <Text style={{ color: C.text }}>{copy("selectedSounds")} · {chosen.length}</Text>
      <TextInput testID="library-group-name" value={name} onChangeText={setName} maxLength={80} editable={!busy}
        placeholder={copy("groupName")} accessibilityLabel={copy("groupName")} placeholderTextColor={C.textSecondary}
        style={{ minHeight: 44, padding: 12, borderWidth: 1, borderColor: C.border, color: C.text }} />
      {button("saveGroup", () => { void run(async () => {
        const group = await saveSoundLibraryGroup(name, chosen.map(item => item.id), editingGroup);
        if (!active.current) return;
        setGroups(current => [...current.filter(item => item.id !== group.id), group]); setName(""); setEditingGroup(undefined);
      }); }, "save-group", !name.trim())}
      {button("createMetronomeSet", () => { preview.stop(); setBuilder(chosen); })}
      <Text style={{ color: C.textSecondary }}>{copy("padTargetHint")}</Text>
      <TextInput testID="library-pad-number" accessibilityLabel={copy("padNumber")} keyboardType="number-pad" value={padText}
        onChangeText={setPadText} editable={!busy} style={{ minHeight: 44, padding: 12, color: C.text, borderWidth: 1, borderColor: C.border }} />
      {(!Number.isInteger(pad) || pad < 1 || pad > 16 || chosen.length > 17 - pad)
        && <Text style={{ color: C.danger }}>{copy("padLimit")}</Text>}
      {button("usePads", () => { preview.stop(); void run(() => onUse(chosen, pad - 1)); }, "use-pads",
        !Number.isInteger(pad) || pad < 1 || pad > 16 || chosen.length > 17 - pad)}
    </View>}
    <Text accessibilityRole="header" style={{ color: C.text, fontSize: 18 }}>{copy("soundGroups")}</Text>
    {groups.map(group => <View key={group.id} style={{ gap: 8, borderWidth: 1, borderColor: C.border, padding: 12 }}>
      <Text style={{ color: C.text }}>{group.name}</Text>
      <Text style={{ color: C.textSecondary }}>{group.sampleIds.map(id => entries.find(entry => entry.id === id)?.name ?? copy("loadError")).join(" · ")}</Text>
      {button("selectGroup", () => { setSelected([...group.sampleIds]); setName(group.name); setEditingGroup(group.id); }, `group-${group.id}`)}
      {button("deleteGroup", () => requestDeleteGroup(group), `delete-group-${group.id}`)}
    </View>)}
  </View>;
}
