import React, { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { copyExtractedResult } from "@/lib/extracted-samples";
import type { ExtractedSample } from "@/lib/extracted-sample-types";
import { loadCustomSoundSets, saveCustomSoundSets, type CustomSoundSetConfig } from "@/lib/storage";
import { cleanupPromotedSetupDraftFile } from "@/lib/setup-draft-files";

type Role = "strong" | "accent" | "normal";
export function SoundLibrarySetBuilder({ samples, onClose, onChanged, onBusyChange }: {
  samples: ExtractedSample[]; onClose: () => void;
  onChanged?: (sets: Record<string, CustomSoundSetConfig>) => void;
  onBusyChange: (value: boolean) => void;
}) {
  const { colors: C } = useTheme(); const { t } = useLanguage();
  const text = (key: string) => t("sampleExtraction", key as "title");
  const [sets, setSets] = useState<Record<string, CustomSoundSetConfig>>({});
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [slot, setSlot] = useState("custom1"), [role, setRole] = useState<Role>("strong"), [name, setName] = useState("");
  const [chosen, setChosen] = useState<Partial<Record<Role, string>>>({});
  const active = useRef(true), writing = useRef(false);
  useEffect(() => {
    active.current = true;
    void loadCustomSoundSets().then(value => {
      if (!active.current) return;
      setSets(value); setSlot(["custom1", "custom2", "custom3"].find(id => !value[id]) ?? "custom1"); setReady(true);
    }).catch(() => { if (active.current) setError("loadError"); });
    return () => { active.current = false; };
  }, []);
  const button = (label: string, action: () => void, id: string, disabled = false, selected = false) =>
    <Pressable key={id} testID={id} onPress={action} disabled={disabled || busy}
      accessibilityRole="button" style={{ padding: 12, minHeight: 44, borderWidth: 1, borderColor: C.border,
        borderRadius: 8, backgroundColor: selected ? C.accentDim : C.surface, opacity: disabled || busy ? 0.5 : 1 }}>
      <Text style={{ color: C.text }}>{label}</Text>
    </Pressable>;
  const save = async () => {
    if (writing.current || !ready || !name.trim()) return;
    const roles = ["strong", "accent", "normal"] as const;
    if (roles.some(value => !samples.some(sample => sample.id === chosen[value]))) return;
    writing.current = true; setBusy(true); onBusyChange(true); setError("");
    const owned: string[] = []; let writeAttempted = false;
    try {
      const current = await loadCustomSoundSets();
      if (JSON.stringify(current[slot]) !== JSON.stringify(sets[slot])) throw new Error("saveConflict");
      const config = { name: name.trim() } as CustomSoundSetConfig;
      for (const value of roles) {
        const uri = await copyExtractedResult(samples.find(sample => sample.id === chosen[value])!); owned.push(uri);
        const sample = samples.find(item => item.id === chosen[value])!;
        config[value] = { type: "custom", sampleUri: uri, sampleName: sample.name, duration: sample.duration };
      }
      const updated = { ...current, [slot]: config };
      // The legacy writer reports errors separately. Once a write was
      // attempted, a failed readback cannot prove that these files are unused.
      writeAttempted = true;
      await saveCustomSoundSets(updated);
      const verified = await loadCustomSoundSets();
      if (roles.some(value => verified[slot]?.[value]?.sampleUri !== config[value].sampleUri)
        || verified[slot]?.name !== config.name) throw new Error("saveError");
      onChanged?.(verified);
      if (active.current) onClose();
    } catch (cause) {
      if (active.current) setError((cause as Error).message === "saveConflict" ? "saveConflict" : "saveError");
    } finally {
      if (!writeAttempted) await Promise.all(owned.map(uri => cleanupPromotedSetupDraftFile(uri).catch(() => {})));
      writing.current = false; onBusyChange(false); if (active.current) setBusy(false);
    }
  };
  return <View testID="library-metronome-builder" style={{ gap: 10 }}>
    <Text style={{ color: C.text, fontSize: 18, fontWeight: "700" }}>{text("createMetronomeSet")}</Text>
    <Text style={{ color: C.textSecondary }}>{text("optionalMetronomeHint")}</Text>
    {!!error && <Text accessibilityRole="alert" style={{ color: C.danger }}>{text(error)}</Text>}
    <TextInput testID="library-metronome-name" value={name} onChangeText={setName} maxLength={80} editable={!busy}
      accessibilityLabel={text("groupName")} placeholder={text("groupName")} placeholderTextColor={C.textSecondary}
      style={{ color: C.text, padding: 12, minHeight: 44, borderWidth: 1, borderColor: C.border }} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {["custom1", "custom2", "custom3"].map((id, index) => button(sets[id]?.name || `${text("customSet")} ${index + 1}`,
        () => setSlot(id), `library-target-${id}`, !ready, id === slot))}
    </View>
    {sets[slot] && <Text style={{ color: C.danger }}>{text("replaceSetWarning")}</Text>}
    {(["strong", "accent", "normal"] as const).map(value =>
      button(`${text(value)} · ${samples.find(sample => sample.id === chosen[value])?.name ?? text("chooseSound")}`,
        () => setRole(value), `library-role-${value}`, false, role === value))}
    <Text style={{ color: C.textSecondary }}>{text("chooseSound")} · {text(role)}</Text>
    {samples.map(sample => button(sample.name, () => setChosen(current => ({ ...current, [role]: sample.id })),
      `library-role-sound-${sample.id}`, false, chosen[role] === sample.id))}
    {button(text(sets[slot] ? "replaceSet" : "createMetronomeSet"), () => { void save(); }, "library-create-metronome",
      !ready || !name.trim() || !chosen.strong || !chosen.accent || !chosen.normal)}
    {button(text("back"), onClose, "library-builder-back")}
  </View>;
}
